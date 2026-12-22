import { useEffect, useMemo, useState } from 'react';
import {
  FileDiff,
  FolderGit2,
  Menu,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import {
  BaseRomData,
  DeviceProfile,
  InitPatchEntry,
  InitPatchMode,
  InitScanResult,
  LibinitInfo,
  OutputMode,
  PartitionName,
  PropTargetHit,
  PropZone,
  StepId,
  TargetPartitionName,
  TargetProjectData,
  TrialRecord,
} from './types/myporter';
import {
  PRELOADED_TARGET_RAPHAEL,
  PRELOADED_TARGET_USER_AUDIT,
  TUCANA_DEVICE_PROFILE,
} from './data/realPresets';
import {
  TARGET_PARTITIONS,
  buildDiagnosticReport,
  buildPatchPayload,
  buildResetpropModuleZip,
  buildSurgicalPlan,
  buildTargetRadar,
  patchBuildPropContentExact,
} from './engine/propEngine';
import {
  hydrateInitSlotSuggestions,
  patchInitBinary,
  recomputeArm64SsoEdits,
  scanInitBinary,
  selectActiveInitEntries,
} from './engine/initPatcher';
import {
  extractDeviceTreeFromFiles,
  extractDeviceTreeFromZipFile,
  fetchGithubDeviceTree,
} from './engine/deviceTreeEngine';
import { downloadBinaryFile, downloadTextFile } from './utils/download';
import { SourcesView } from './components/SourcesView';
import { SurgicalPlanView } from './components/SurgicalPlanView';
import { DiffOutputView } from './components/DiffOutputView';

const STORAGE_KEY = 'myporter_buildprop_v2';

function detectPartitionFromFilename(name: string): PartitionName | null {
  const low = name.toLowerCase();
  if (low.includes('system_dlkm') || low.includes('systemdklm') || low.includes('systemdlkm')) {
    return 'system_dlkm';
  }
  if (low.includes('vendor_dlkm') || low.includes('vendordklm') || low.includes('vendordlkm')) {
    return 'vendor_dlkm';
  }
  if (low.includes('odm_dlkm') || low.includes('odmdklm') || low.includes('odmdlkm')) {
    return 'odm_dlkm';
  }
  if (low.includes('system_ext') || low.includes('systemext')) return 'system_ext';
  if (low.includes('mi_ext') || low.includes('miext')) return 'mi_ext';
  if (low.includes('product')) return 'product';
  if (low.includes('vendor')) return 'vendor';
  if (low.includes('odm')) return 'odm';
  if (low.includes('system') || low === 'build.prop' || low.endsWith('.prop') || low.endsWith('.txt')) {
    return 'system';
  }
  return null;
}

function detectPartitionSmart(fileName: string, content: string): PartitionName {
  if (/ro\.product\.system_dlkm\./.test(content)) return 'system_dlkm';
  if (/ro\.product\.vendor_dlkm\./.test(content)) return 'vendor_dlkm';
  if (/ro\.product\.odm_dlkm\./.test(content)) return 'odm_dlkm';
  if (/ro\.product\.system_ext\./.test(content)) return 'system_ext';
  if (/ro\.product\.product\./.test(content)) return 'product';
  if (/ro\.product\.vendor\./.test(content)) return 'vendor';
  if (/ro\.product\.odm\./.test(content)) return 'odm';
  if (/ro\.product\.system\./.test(content)) return 'system';
  return detectPartitionFromFilename(fileName) ?? 'system';
}

function normalizeBuildPropPaths(
  raw?: Partial<Record<TargetPartitionName, string | string[]>>
): Partial<Record<TargetPartitionName, string>> {
  const out: Partial<Record<TargetPartitionName, string>> = {};
  if (!raw) return out;
  for (const [k, v] of Object.entries(raw)) {
    if (Array.isArray(v)) out[k as TargetPartitionName] = v.join(', ');
    else if (typeof v === 'string') out[k as TargetPartitionName] = v;
  }
  return out;
}

export function App() {
  const isDesktop = Boolean(window.myporterDesktop?.isDesktop);

  const [step, setStep] = useState<StepId>('sources');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  const [target, setTarget] = useState<TargetProjectData>(PRELOADED_TARGET_USER_AUDIT);
  const [baseRom, setBaseRom] = useState<BaseRomData | null>(null);
  const [profile, setProfile] = useState<DeviceProfile>(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as { profile?: DeviceProfile };
        if (parsed.profile?.codename) return parsed.profile;
      }
    } catch {
      // ignore storage error
    }
    return TUCANA_DEVICE_PROFILE;
  });

  const [includeDescription, setIncludeDescription] = useState(false);
  const [includeRomDeviceKeys, setIncludeRomDeviceKeys] = useState(true);
  const [hits, setHits] = useState<PropTargetHit[]>([]);
  const [outputMode, setOutputMode] = useState<OutputMode>('out');

  const [isSyncingTarget, setIsSyncingTarget] = useState(false);
  const [isSyncingBase, setIsSyncingBase] = useState(false);
  const [isFetchingTree, setIsFetchingTree] = useState(false);
  const [isApplying, setIsApplying] = useState(false);

  const [trials, setTrials] = useState<TrialRecord[]>([]);
  const [lastError, setLastError] = useState<string | null>(null);
  const [lastSuccess, setLastSuccess] = useState<TrialRecord | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);

  const [initMode, setInitMode] = useState<InitPatchMode>('nop');
  const [initBytes, setInitBytes] = useState<Uint8Array | null>(null);
  const [initScan, setInitScan] = useState<InitScanResult | null>(null);
  const [initNopEntries, setInitNopEntries] = useState<InitPatchEntry[]>([]);
  const [initKeyEntries, setInitKeyEntries] = useState<InitPatchEntry[]>([]);
  const [initValueEntries, setInitValueEntries] = useState<InitPatchEntry[]>([]);
  const [initError, setInitError] = useState<string | null>(null);

  const radar = useMemo(() => buildTargetRadar(target), [target]);

  // Persist user's saved base profile & trials locally
  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ profile }));
    } catch {
      // ignore quota errors
    }
  }, [profile]);

  // Recompute surgical plan whenever Target, Base ROM, Profile, or global options change
  useEffect(() => {
    setHits(
      buildSurgicalPlan(target, profile, baseRom, {
        includeDescription,
        includeRomDeviceKeys,
      })
    );
  }, [target, profile, baseRom, includeDescription, includeRomDeviceKeys]);

  // Keep auto-detected desktop init suggestions synced with the active Device Profile
  useEffect(() => {
    if (initBytes) return;
    if (target.libinitInfo?.slots && target.libinitInfo.slots.length > 0) {
      const hydrated = hydrateInitSlotSuggestions(target.libinitInfo.slots, profile);
      const nops = hydrated.filter((e) => e.category === 'arm64_nop' || e.kind === 'arm64_nop');
      const keys = hydrated.filter(
        (e) => e.category !== 'value_replace' && e.category !== 'arm64_nop' && e.kind !== 'arm64_nop'
      );
      const vals = hydrated.filter((e) => e.category === 'value_replace');
      setInitNopEntries(nops);
      setInitKeyEntries(keys);
      setInitValueEntries(vals);
      setInitMode(nops.some((n) => n.enabled) ? 'nop' : 'replace');
    } else if (target.sourceType === 'mio-kitchen') {
      setInitNopEntries([]);
      setInitKeyEntries([]);
      setInitValueEntries([]);
    }
  }, [target.libinitInfo, target.sourceType, profile, initBytes]);

  const activeModificationsCount = useMemo(
    () => buildPatchPayload(hits).changedKeysList.length,
    [hits]
  );

  const notify = (msg: string) => {
    setStatusNotice(msg);
    setLastError(null);
    window.setTimeout(() => {
      setStatusNotice((prev) => (prev === msg ? null : prev));
    }, 4500);
  };

  const handlePickTargetDir = async () => {
    if (!window.myporterDesktop) return;
    const dir = await window.myporterDesktop.pickDirectory('Sélectionner le projet MIO Kitchen Cible');
    if (!dir) return;
    setIsSyncingTarget(true);
    setLastError(null);
    try {
      const res = await window.myporterDesktop.runEngine('mio-sync', dir);
      const parsed = JSON.parse(res.stdout) as {
        projectName?: string;
        projectPath?: string;
        rawBuildProps?: Partial<Record<TargetPartitionName, string>>;
        buildPropPaths?: Partial<Record<TargetPartitionName, string | string[]>>;
        overlayApks?: string[];
        libinitInfo?: LibinitInfo;
      };
      setTarget({
        id: `mio-${Date.now()}`,
        name: parsed.projectName || dir.split('/').pop() || 'Projet Cible',
        path: parsed.projectPath || dir,
        sourceType: 'mio-kitchen',
        rawBuildProps: parsed.rawBuildProps ?? {},
        buildPropPaths: normalizeBuildPropPaths(parsed.buildPropPaths),
        overlayApks: parsed.overlayApks ?? [],
        libinitInfo: parsed.libinitInfo,
        importedAt: new Date().toISOString(),
      });
      setInitBytes(null);
      setInitScan(null);
      setInitError(null);
      if (parsed.libinitInfo?.slots && parsed.libinitInfo.slots.length > 0) {
        const hydrated = hydrateInitSlotSuggestions(parsed.libinitInfo.slots, profile);
        const nops = hydrated.filter((e) => e.category === 'arm64_nop' || e.kind === 'arm64_nop');
        const keys = hydrated.filter(
          (e) => e.category !== 'value_replace' && e.category !== 'arm64_nop' && e.kind !== 'arm64_nop'
        );
        const vals = hydrated.filter((e) => e.category === 'value_replace');
        setInitNopEntries(nops);
        setInitKeyEntries(keys);
        setInitValueEntries(vals);
        setInitMode(nops.some((n) => n.enabled) ? 'nop' : 'replace');
      } else {
        setInitNopEntries([]);
        setInitKeyEntries([]);
        setInitValueEntries([]);
      }
      setLastSuccess(null);
      notify(`Projet cible chargé : ${parsed.projectName || dir}`);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSyncingTarget(false);
    }
  };

  const handleImportTargetFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const rawBuildProps: Partial<Record<TargetPartitionName, string>> = {};
    const buildPropPaths: Partial<Record<TargetPartitionName, string>> = {};
    for (const file of Array.from(files)) {
      const text = await file.text();
      const detected = detectPartitionSmart(file.name, text);
      if (TARGET_PARTITIONS.includes(detected as TargetPartitionName)) {
        const part = detected as TargetPartitionName;
        rawBuildProps[part] = text;
        buildPropPaths[part] = file.name;
      }
    }
    if (Object.keys(rawBuildProps).length === 0) {
      setLastError('Aucun fichier build.prop compatible détecté.');
      return;
    }
    setTarget({
      id: `files-${Date.now()}`,
      name: `${Object.keys(rawBuildProps).length} fichier(s) build.prop importé(s)`,
      path: Array.from(files).map((f) => f.name).join(', '),
      sourceType: 'files',
      rawBuildProps,
      buildPropPaths,
      importedAt: new Date().toISOString(),
    });
    setLastSuccess(null);
    notify(`Cible importée (${Object.keys(rawBuildProps).join(', ')}).`);
  };

  const handlePickBaseDir = async () => {
    if (!window.myporterDesktop) return;
    const dir = await window.myporterDesktop.pickDirectory('Sélectionner la ROM de Base (MIO Kitchen)');
    if (!dir) return;
    setIsSyncingBase(true);
    setLastError(null);
    try {
      const res = await window.myporterDesktop.runEngine('mio-sync', dir);
      const parsed = JSON.parse(res.stdout) as {
        projectName?: string;
        projectPath?: string;
        rawBuildProps?: Partial<Record<PartitionName, string>>;
        buildPropPaths?: Partial<Record<PartitionName, string | string[]>>;
      };
      setBaseRom({
        id: `base-${Date.now()}`,
        name: parsed.projectName || dir.split('/').pop() || 'ROM de Base',
        path: parsed.projectPath || dir,
        sourceType: 'mio-kitchen',
        rawBuildProps: parsed.rawBuildProps ?? {},
        buildPropPaths: normalizeBuildPropPaths(parsed.buildPropPaths),
        importedAt: new Date().toISOString(),
      });
      notify(`ROM de base chargée : ${parsed.projectName || dir}`);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsSyncingBase(false);
    }
  };

  const handleImportBaseFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const rawBuildProps: Partial<Record<PartitionName, string>> = {};
    const buildPropPaths: Partial<Record<PartitionName, string>> = {};
    for (const file of Array.from(files)) {
      const text = await file.text();
      const part = detectPartitionSmart(file.name, text);
      rawBuildProps[part] = text;
      buildPropPaths[part] = file.name;
    }
    setBaseRom({
      id: `base-files-${Date.now()}`,
      name: `${Object.keys(rawBuildProps).length} build.prop de base`,
      path: Array.from(files).map((f) => f.name).join(', '),
      sourceType: 'files',
      rawBuildProps,
      buildPropPaths,
      importedAt: new Date().toISOString(),
    });
    notify(`ROM de base importée (${Object.keys(rawBuildProps).join(', ')}).`);
  };

  const handleFetchGithubTree = async (url: string) => {
    setIsFetchingTree(true);
    setLastError(null);
    try {
      const fetched = await fetchGithubDeviceTree(url);
      setProfile(fetched);
      notify(`Device Tree chargé : ${fetched.model} (${fetched.codename}).`);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastError(`Lecture GitHub impossible : ${msg}`);
    } finally {
      setIsFetchingTree(false);
    }
  };

  const handleImportTreeZip = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setIsFetchingTree(true);
    setLastError(null);
    try {
      const extracted = await extractDeviceTreeFromZipFile(file);
      setProfile(extracted);
      notify(
        `Archive ZIP analysée : ${extracted.model} (${extracted.codename})${
          extracted.settingsOverlays?.length ? ` · ${extracted.settingsOverlays.length} overlay(s) Settings repéré(s)` : ''
        }.`
      );
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setLastError(`Lecture du ZIP impossible : ${msg}`);
    } finally {
      setIsFetchingTree(false);
    }
  };

  const handleImportLocalTreeFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    const fileMap: Record<string, string> = {};
    for (const f of Array.from(files)) {
      fileMap[f.name] = await f.text();
    }
    const extracted = extractDeviceTreeFromFiles(fileMap, {
      sourceType: 'local-tree',
      sourceLabel: `Fichiers locaux (${Object.keys(fileMap).length})`,
    });
    setProfile(extracted);
    notify(`Device Tree local analysé : ${extracted.model} (${extracted.codename}).`);
  };

  const handleToggleHit = (id: string) => {
    setHits((prev) =>
      prev.map((h) => (h.id === id && !h.locked ? { ...h, enabled: !h.enabled } : h))
    );
  };

  const handleUpdateHitValue = (id: string, value: string) => {
    setHits((prev) =>
      prev.map((h) => (h.id === id && !h.locked ? { ...h, customValue: value } : h))
    );
  };

  const handleEnableZone = (zone: PropZone, enabled: boolean) => {
    setHits((prev) =>
      prev.map((h) => (h.zone === zone && !h.locked ? { ...h, enabled } : h))
    );
  };

  const handleApply = async () => {
    setIsApplying(true);
    setLastError(null);
    const { replacements, additions, changedKeysList } = buildPatchPayload(hits);
    const report = buildDiagnosticReport(target, radar, profile, hits);
    const touchedParts = Array.from(
      new Set([...Object.keys(replacements), ...Object.keys(additions)])
    ) as TargetPartitionName[];

    try {
      if (isDesktop && target.sourceType === 'mio-kitchen' && window.myporterDesktop) {
        const defaultOut = target.path.replace(/\/+$/, '') + '_OUT';
        const validInitReplacements = selectActiveInitEntries(
          initMode,
          initKeyEntries,
          initValueEntries,
          initNopEntries
        ).map((e) =>
          e.kind === 'arm64_nop' || e.category === 'arm64_nop'
            ? {
                oldValue: e.oldValue,
                newValue: e.newValue,
                kind: 'arm64_nop' as const,
                blOffset: e.blOffset ?? e.offsets[0],
                expectedHex: e.expectedHex,
              }
            : e.kind === 'arm64_sso'
              ? {
                  oldValue: e.oldValue,
                  newValue: e.newValue,
                  kind: 'arm64_sso' as const,
                  insnEdits: e.insnEdits,
                }
              : { oldValue: e.oldValue, newValue: e.newValue }
        );
        const res = await window.myporterDesktop.applyBuildProp(
          target.path,
          {
            replacements,
            additions,
            files: {},
            report,
            initPatches:
              validInitReplacements.length > 0
                ? {
                    relativePath: target.libinitInfo?.relativePath,
                    replacements: validInitReplacements,
                  }
                : undefined,
          },
          outputMode,
          outputMode === 'out' ? defaultOut : undefined
        );
        const parsed = JSON.parse(res.stdout) as {
          outputDir: string;
          backupDir?: string | null;
          changedKeys?: number;
          initPatch?: { appliedEntries?: number; relativePath?: string } | null;
        };
        const initApplied = parsed.initPatch?.appliedEntries ?? 0;
        const record: TrialRecord = {
          id: `trial-${Date.now()}`,
          label: `Essai ${trials.length + 1} · ${profile.codename}${initApplied > 0 ? ' + init' : ''}`,
          createdAt: new Date().toISOString(),
          outputMode,
          outputDir: parsed.outputDir,
          backupDir: parsed.backupDir ?? null,
          changedCount: (parsed.changedKeys ?? changedKeysList.length) + initApplied,
          changedKeys: changedKeysList,
          partitions: touchedParts,
          baseLabel: `${profile.brand} ${profile.model} (${profile.codename})`,
        };
        setLastSuccess(record);
        setTrials((prev) => [record, ...prev]);
        notify(
          `${parsed.changedKeys ?? changedKeysList.length} ligne(s) build.prop${
            initApplied > 0
              ? ` + ${initApplied} patch(s) dans ${parsed.initPatch?.relativePath || 'init'}`
              : ''
          } appliquée(s) dans ${parsed.outputDir}`
        );
        return;
      }

      // Browser mode: download each modified partition preserving 100% original format
      for (const part of touchedParts) {
        const orig = target.rawBuildProps[part] ?? '';
        const patched = patchBuildPropContentExact(
          orig,
          replacements[part] ?? {},
          additions[part] ?? {}
        );
        downloadTextFile(`${part}_build.prop`, patched);
      }
      downloadTextFile('RAPPORT_BUILD_PROP.txt', report);

      const record: TrialRecord = {
        id: `trial-${Date.now()}`,
        label: `Essai ${trials.length + 1} · ${profile.codename}`,
        createdAt: new Date().toISOString(),
        outputMode: 'out',
        outputDir: `Téléchargements navigateur (${touchedParts.map((p) => `${p}_build.prop`).join(', ')})`,
        changedCount: changedKeysList.length,
        changedKeys: changedKeysList,
        partitions: touchedParts,
        baseLabel: `${profile.brand} ${profile.model} (${profile.codename})`,
      };
      setLastSuccess(record);
      setTrials((prev) => [record, ...prev]);
      notify(`${changedKeysList.length} ligne(s) exportée(s) au format original exact.`);
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    } finally {
      setIsApplying(false);
    }
  };

  const handleRestoreTrial = async (trial: TrialRecord) => {
    if (!trial.backupDir || !window.myporterDesktop?.restoreBuildPropBackup) return;
    setLastError(null);
    try {
      await window.myporterDesktop.restoreBuildPropBackup(target.path, trial.backupDir);
      notify(`Sauvegarde restaurée depuis ${trial.backupDir}`);
      if (target.sourceType === 'mio-kitchen') {
        const res = await window.myporterDesktop.runEngine('mio-sync', target.path);
        const parsed = JSON.parse(res.stdout) as {
          rawBuildProps?: Partial<Record<TargetPartitionName, string>>;
        };
        setTarget((prev) => ({
          ...prev,
          rawBuildProps: parsed.rawBuildProps ?? prev.rawBuildProps,
        }));
      }
    } catch (err) {
      setLastError(err instanceof Error ? err.message : String(err));
    }
  };

  const navItems: Array<{
    id: StepId;
    label: string;
    subtitle: string;
    icon: typeof FolderGit2;
  }> = [
    {
      id: 'sources',
      label: '1. Sources',
      subtitle: 'Cible, Base & Tree',
      icon: FolderGit2,
    },
    {
      id: 'plan',
      label: '2. Plan chirurgical',
      subtitle: `${activeModificationsCount} actif(s)`,
      icon: SlidersHorizontal,
    },
    {
      id: 'diff',
      label: '3. Diff & Sortie',
      subtitle: 'Aperçu & export',
      icon: FileDiff,
    },
  ];

  const stepLabels: Record<StepId, string> = {
    sources: 'Sources',
    plan: 'Plan chirurgical',
    diff: 'Diff & Sortie',
  };

  return (
    <div className="min-h-screen bg-[#F4F5F7] text-[#111827] flex">
      {/* Mobile overlay */}
      {mobileMenuOpen && (
        <div
          className="fixed inset-0 z-40 bg-black/25 lg:hidden"
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      {/* Clean focused desktop sidebar */}
      <aside
        className={`fixed inset-y-0 left-0 z-50 w-64 bg-white border-r border-[#E5E7EB] flex flex-col justify-between transition-transform lg:static lg:translate-x-0 ${
          mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
        }`}
      >
        <div className="p-5 space-y-8">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="h-8 w-8 rounded-lg bg-[#2563EB] text-white text-[13px] font-semibold flex items-center justify-center">
                MP
              </div>
              <div>
                <div className="text-[15px] font-semibold tracking-tight text-[#111827] leading-tight">
                  MyPorter
                </div>
                <div className="text-[11.5px] text-[#6B7280] leading-tight">
                  Éditeur build.prop
                </div>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="lg:hidden p-1.5 text-[#6B7280] hover:text-[#111827]"
              aria-label="Fermer le menu"
            >
              <X className="h-5 w-5" />
            </button>
          </div>

          <nav aria-label="Étapes de portage" className="space-y-1">
            {navItems.map((item) => {
              const Icon = item.icon;
              const active = step === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    setStep(item.id);
                    setMobileMenuOpen(false);
                  }}
                  className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-left cursor-pointer ${
                    active
                      ? 'bg-[#EFF6FF] text-[#1D4ED8]'
                      : 'text-[#374151] hover:bg-[#F3F4F6]'
                  }`}
                >
                  <Icon
                    className={`h-4 w-4 shrink-0 ${
                      active ? 'text-[#2563EB]' : 'text-[#6B7280]'
                    }`}
                  />
                  <div className="min-w-0">
                    <div className="text-[13.5px] font-medium truncate">
                      {item.label}
                    </div>
                    <div className="text-[11.5px] text-[#6B7280] truncate">
                      {item.subtitle}
                    </div>
                  </div>
                </button>
              );
            })}
          </nav>
        </div>

        <div className="p-5 border-t border-[#F0F1F3] space-y-2 text-[12px]">
          <div className="font-medium text-[#6B7280]">Portage actif</div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6B7280]">Cible</span>
            <span className="font-mono text-[#111827] truncate">
              {radar.detectedCodename ?? '—'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6B7280]">Base</span>
            <span className="font-mono text-[#2563EB] truncate">
              {profile.codename}
            </span>
          </div>
          <div className="pt-1 text-[11.5px] text-[#9CA3AF]">
            Format original 100 % préservé
          </div>
        </div>
      </aside>

      {/* Main workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        <header className="h-14 bg-white border-b border-[#E5E7EB] px-5 lg:px-8 flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-1.5 -ml-1.5 text-[#4B5563] hover:text-[#111827]"
              aria-label="Ouvrir le menu"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="text-[13.5px] text-[#6B7280] truncate">
              <span>MyPorter</span>
              <span aria-hidden="true" className="mx-2 text-[#D1D5DB]">/</span>
              <span className="font-medium text-[#111827]">{stepLabels[step]}</span>
            </div>
          </div>

          <div className="text-[12.5px] text-[#6B7280] font-mono whitespace-nowrap">
            {radar.detectedCodename ?? 'cible'}
            {radar.residualCodenames.length > 0 ? (
              <span className="text-[#B45309]"> (+ {radar.residualCodenames.join(', ')})</span>
            ) : null}
            {' → '}
            {profile.codename}
          </div>
        </header>

        <main className="flex-1 overflow-y-auto px-5 py-7 lg:px-8 lg:py-8">
          <div className="max-w-6xl mx-auto space-y-6">
            {statusNotice && (
              <div className="rounded-lg border border-[#BBF7D0] bg-[#F0FDF4] px-4 py-2.5 text-[13px] text-[#166534]">
                {statusNotice}
              </div>
            )}

            {step === 'sources' && (
              <SourcesView
                target={target}
                radar={radar}
                baseRom={baseRom}
                profile={profile}
                isDesktop={isDesktop}
                isFetchingTree={isFetchingTree}
                isSyncingTarget={isSyncingTarget}
                isSyncingBase={isSyncingBase}
                lastError={lastError}
                onPickTargetDir={handlePickTargetDir}
                onImportTargetFiles={handleImportTargetFiles}
                onLoadAuditPreset={() => {
                  setTarget(PRELOADED_TARGET_USER_AUDIT);
                  setLastSuccess(null);
                  notify('Votre audit 4 partitions (system_dlkm encore raphael) chargé.');
                }}
                onResetTargetPreset={() => {
                  setTarget(PRELOADED_TARGET_RAPHAEL);
                  setLastSuccess(null);
                  notify('Exemple complet Lunaris raphael (4 partitions) chargé.');
                }}
                onPickBaseDir={handlePickBaseDir}
                onImportBaseFiles={handleImportBaseFiles}
                onClearBaseRom={() => {
                  setBaseRom(null);
                  notify('ROM de base retirée.');
                }}
                onImportTreeZip={handleImportTreeZip}
                onFetchGithubTree={handleFetchGithubTree}
                onImportLocalTreeFiles={handleImportLocalTreeFiles}
                onUpdateProfile={(patch) =>
                  setProfile((prev) => ({
                    ...prev,
                    ...patch,
                    updatedAt: new Date().toISOString(),
                  }))
                }
                onLoadProfileJson={(p) => {
                  setProfile(p);
                  notify(`Fiche chargée : ${p.model} (${p.codename}).`);
                }}
                onResetTucanaPreset={() => {
                  setProfile(TUCANA_DEVICE_PROFILE);
                  notify('Profil vérifié Xiaomi Mi Note 10 (tucana-16.2) chargé.');
                }}
                onContinue={() => setStep('plan')}
              />
            )}

            {step === 'plan' && (
              <SurgicalPlanView
                hits={hits}
                profile={profile}
                includeDescription={includeDescription}
                includeRomDeviceKeys={includeRomDeviceKeys}
                onToggleIncludeDescription={setIncludeDescription}
                onToggleIncludeRomDeviceKeys={setIncludeRomDeviceKeys}
                onToggleHit={handleToggleHit}
                onUpdateHitValue={handleUpdateHitValue}
                onEnableZone={handleEnableZone}
                onContinue={() => setStep('diff')}
              />
            )}

            {step === 'diff' && (
              <DiffOutputView
                target={target}
                profileCodename={profile.codename}
                hits={hits}
                outputMode={outputMode}
                isDesktop={isDesktop}
                isApplying={isApplying}
                trials={trials}
                lastError={lastError}
                lastSuccess={lastSuccess}
                initMode={initMode}
                initScan={initScan}
                initNopEntries={initNopEntries}
                initKeyEntries={initKeyEntries}
                initValueEntries={initValueEntries}
                initError={initError}
                hasInitBytes={Boolean(initBytes)}
                onChangeInitMode={setInitMode}
                onImportInitFile={async (files) => {
                  const file = files?.[0];
                  if (!file) return;
                  setInitError(null);
                  try {
                    const buf = new Uint8Array(await file.arrayBuffer());
                    const result = scanInitBinary(buf, profile, file.name);
                    setInitScan(result);
                    if (!result.isElf) {
                      setInitBytes(null);
                      setInitNopEntries([]);
                      setInitKeyEntries([]);
                      setInitValueEntries([]);
                      setInitError(result.error ?? 'Fichier ELF invalide.');
                      return;
                    }
                    setInitBytes(buf);
                    setInitNopEntries(result.nopEntries);
                    setInitKeyEntries(result.keyEntries);
                    setInitValueEntries(result.entries);
                    setInitMode(result.nopEntries.some((n) => n.enabled) ? 'nop' : 'replace');
                    const ssoCount = result.entries.filter((e) => e.kind === 'arm64_sso').length;
                    notify(
                      `${file.name} analysé (${result.nopEntries.length} site(s) BL→NOP · ${result.entries.length} valeur(s)${
                        ssoCount > 0 ? ` dont ${ssoCount} MOVZ/MOVK` : ''
                      } · ${result.keyEntries.length} clé(s)${
                        result.refAnalysis === 'arm64' ? ' · ARM64 ELF64' : ''
                      }).`
                    );
                  } catch (err) {
                    setInitError(err instanceof Error ? err.message : String(err));
                  }
                }}
                onToggleInitEntry={(id) => {
                  const updater = (prev: InitPatchEntry[]) =>
                    prev.map((e) => (e.id === id ? { ...e, enabled: !e.enabled } : e));
                  if (id.startsWith('nop:')) setInitNopEntries(updater);
                  else if (id.startsWith('key:')) setInitKeyEntries(updater);
                  else setInitValueEntries(updater);
                }}
                onUpdateInitEntryValue={(id, value) => {
                  const updater = (prev: InitPatchEntry[]) =>
                    prev.map((e) => {
                      if (e.id !== id) return e;
                      if (e.kind === 'arm64_sso' && e.insnEdits) {
                        const recomputed = recomputeArm64SsoEdits(e.insnEdits, value);
                        return {
                          ...e,
                          newValue: value,
                          insnEdits: recomputed ?? e.insnEdits,
                        };
                      }
                      return { ...e, newValue: value };
                    });
                  if (id.startsWith('nop:')) setInitNopEntries(updater);
                  else if (id.startsWith('key:')) setInitKeyEntries(updater);
                  else setInitValueEntries(updater);
                }}
                onDownloadPatchedInit={() => {
                  if (!initBytes) return;
                  setInitError(null);
                  try {
                    const activeList = selectActiveInitEntries(
                      initMode,
                      initKeyEntries,
                      initValueEntries,
                      initNopEntries
                    );
                    const res = patchInitBinary(initBytes, activeList);
                    const outName = initScan?.fileName || 'init';
                    downloadBinaryFile(outName, res.bytes, 'application/octet-stream');
                    notify(
                      `${outName} patché (${res.appliedEntries} entrée(s), ${res.replacedOccurrences} occurrence(s), taille identique ${res.bytes.byteLength} octets).`
                    );
                  } catch (err) {
                    setInitError(err instanceof Error ? err.message : String(err));
                  }
                }}
                onChangeOutputMode={setOutputMode}
                onApply={handleApply}
                onOpenFolder={(p) => window.myporterDesktop?.openPath(p)}
                onRestoreTrial={handleRestoreTrial}
                onDownloadResetpropModule={() => {
                  const mod = buildResetpropModuleZip(profile);
                  downloadBinaryFile(mod.fileName, mod.bytes, 'application/zip');
                  notify(`Module Magisk / KSU généré : ${mod.fileName}`);
                }}
                onDownloadReport={() =>
                  downloadTextFile(
                    'RAPPORT_BUILD_PROP.txt',
                    buildDiagnosticReport(target, radar, profile, hits)
                  )
                }
              />
            )}
          </div>
        </main>
      </div>
    </div>
  );
}
export default App;
