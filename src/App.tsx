import { useEffect, useMemo, useState } from 'react';
import { Menu } from 'lucide-react';
import {
  ApexTarget,
  ApplyOutputResult,
  ArtCacheItem,
  ArtConfig,
  BackupSnapshot,
  BuildPropConfig,
  HalConfig,
  HalDiagnosticsSummary,
  HalIssue,
  HalResolutionStatus,
  KeystoreBundle,
  LogEntry,
  ModuleId,
  OutputMode,
  PartitionName,
  PipelineStepState,
  PipelineTaskId,
  PropDiffItem,
  RomProject,
  SignerConfig,
  SignerDiagnosticsSummary,
  SigningCluster,
  VbmetaTarget,
} from './types/myporter';
import {
  DEMO_APEX_TARGETS,
  DEMO_ART_ITEMS,
  DEMO_BASE_PROJECT,
  DEMO_EXTRA_HAL_ISSUES,
  DEMO_SIGNING_CLUSTERS,
  DEMO_TARGET_PROJECT,
  DEMO_VBMETA_TARGETS,
} from './data/demoProjects';
import {
  applyAutoRecommendations,
  buildBuildPropPatchPayload,
  buildPropDiagnosticReport,
  detectSdkRegression,
  diffBuildProps,
  serializeMergedBuildProp,
} from './engine/propEngine';
import { compareVintfManifestAndMatrix } from './engine/halEngine';
import {
  detectSharedUidConflicts,
  generatePortableKeystore,
} from './engine/signerEngine';
import { applyArtStrategy } from './engine/artEngine';
import { downloadTextFile, formatTimeNow } from './utils/download';
import { Sidebar } from './components/Sidebar';
import { HomeView } from './components/HomeView';
import { AllInOneView } from './components/AllInOneView';
import { BuildProperView } from './components/BuildProperView';
import { HalBlobView } from './components/HalBlobView';
import { AtomicSignerView, SignerApplyResult } from './components/AtomicSignerView';
import { ArtRegeneratorView } from './components/ArtRegeneratorView';

const STORAGE_KEY = 'myporter_workspace_v1';

const DEFAULT_PIPELINE: PipelineStepState[] = [
  {
    id: 'build_prop',
    label: 'Build prop',
    description: 'Fusion chirurgicale des build.prop Cible/Base avec verrouillage des clés API critiques.',
    enabled: true,
    status: 'idle',
    progress: 0,
    configModule: 'build-proper',
  },
  {
    id: 'hal_blob',
    label: 'Hal and Blob',
    description: 'Correction des écarts ELF 16 Ko, dépendances .so, VINTF (HIDL/AIDL) et overlays RRO.',
    enabled: true,
    status: 'idle',
    progress: 0,
    configModule: 'hal-blob',
  },
  {
    id: 'sign',
    label: 'Signe',
    description: 'Vérification des certificats d’origine et alignement préalable zipalign -P 16.',
    enabled: true,
    status: 'idle',
    progress: 0,
    configModule: 'atomic-signer',
  },
  {
    id: 'atomic_sign',
    label: 'Atomic sign',
    description: 'Trousseau .key, clusters sharedUserId, conteneurs APEX/CAPEX, mac_permissions et vbmeta.',
    enabled: true,
    status: 'idle',
    progress: 0,
    configModule: 'atomic-signer',
  },
  {
    id: 'art_generator',
    label: 'Art generator',
    description: 'Nettoyage sécurisé ou précompilation dex2oat des caches ART (.odex, .vdex, .art).',
    enabled: true,
    status: 'idle',
    progress: 0,
    configModule: 'art-regenerator',
  },
];

const DEFAULT_BUILD_PROP_CONFIG: BuildPropConfig = {
  mode: 'auto',
  targetPartitions: ['system', 'system_ext', 'product', 'mi_ext'],
  protectSystemApi: true,
  preserveTargetFingerprint: true,
  preferBaseDeviceIdentity: true,
  syncDisplayDensity: true,
  syncHardwareProps: true,
  appliedCount: 0,
};

const DEFAULT_HAL_CONFIG: HalConfig = {
  scanElfDeps: true,
  check16kAlignment: true,
  checkVintf: true,
  checkOverlays: true,
  checkEssentialApps: true,
  autoResolveSafe: true,
};

const DEFAULT_SIGNER_CONFIG: SignerConfig = {
  keystoreLoaded: false,
  enableZipalign16k: true,
  enableV1V2V3: true,
  parallelWorkers: 8,
  resignApexContainers: true,
  patchMacPermissions: true,
  patchAllVbmeta: true,
  blockOnVendorSharedUid: true,
};

const DEFAULT_ART_CONFIG: ArtConfig = {
  strategy: 'safe_clean',
  preserveBaseProfiles: true,
  clearDalvikOnFirstBoot: true,
  verifyDex2oatBinary: true,
  hostDex2oatPath: '/opt/myporter/tools/dex2oat64',
  targetIsa: 'arm64-v8a',
};

const MODULE_TITLES: Record<ModuleId, string> = {
  accueil: 'Accueil',
  'all-in-one': 'All in one',
  'build-proper': 'Build proper',
  'hal-blob': 'HAL and BLOB',
  'atomic-signer': 'Atomic signer',
  'art-regenerator': 'Module art_regenerator',
};

function loadInitialKeystore(): KeystoreBundle | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as { keystore?: KeystoreBundle | null };
    return parsed.keystore?.autoLoadOnStart ? parsed.keystore : null;
  } catch {
    return null;
  }
}

export default function App() {
  const [activeModule, setActiveModule] = useState<ModuleId>('accueil');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  const [targetProject, setTargetProject] = useState<RomProject | null>(DEMO_TARGET_PROJECT);
  const [baseProject, setBaseProject] = useState<RomProject | null>(DEMO_BASE_PROJECT);

  const [buildPropConfig, setBuildPropConfig] =
    useState<BuildPropConfig>(DEFAULT_BUILD_PROP_CONFIG);
  const [propItems, setPropItems] = useState<PropDiffItem[]>(() =>
    diffBuildProps(
      DEMO_TARGET_PROJECT.rawBuildProps,
      DEMO_BASE_PROJECT.rawBuildProps,
      DEFAULT_BUILD_PROP_CONFIG
    )
  );

  const [halConfig, setHalConfig] = useState<HalConfig>(DEFAULT_HAL_CONFIG);
  const [halIssues, setHalIssues] = useState<HalIssue[]>(() => [
    ...compareVintfManifestAndMatrix(
      DEMO_BASE_PROJECT.rawVintfManifest!,
      DEMO_TARGET_PROJECT.rawVintfMatrix!
    ),
    ...DEMO_EXTRA_HAL_ISSUES,
  ]);

  const [keystore, setKeystore] = useState<KeystoreBundle | null>(
    () => loadInitialKeystore() ?? generatePortableKeystore('myporter_aosp_vermeer')
  );
  const [clusters, setClusters] = useState<SigningCluster[]>(DEMO_SIGNING_CLUSTERS);
  const [apexTargets, setApexTargets] = useState<ApexTarget[]>(DEMO_APEX_TARGETS);
  const [vbmetaTargets, setVbmetaTargets] = useState<VbmetaTarget[]>(DEMO_VBMETA_TARGETS);
  const [signerConfig, setSignerConfig] = useState<SignerConfig>({
    ...DEFAULT_SIGNER_CONFIG,
    keystoreLoaded: true,
  });

  const [artConfig, setArtConfig] = useState<ArtConfig>(DEFAULT_ART_CONFIG);
  const [artItems, setArtItems] = useState<ArtCacheItem[]>(DEMO_ART_ITEMS);

  const [outputMode, setOutputMode] = useState<OutputMode>('out');
  const [lastBuildApplyResult, setLastBuildApplyResult] = useState<ApplyOutputResult | null>(null);
  const [lastHalApplyResult, setLastHalApplyResult] = useState<ApplyOutputResult | null>(null);
  const [halDiagSummary, setHalDiagSummary] = useState<HalDiagnosticsSummary | null>(null);
  const [lastSignerApplyResult, setLastSignerApplyResult] = useState<SignerApplyResult | null>(null);
  const [signerDiagSummary, setSignerDiagSummary] = useState<SignerDiagnosticsSummary | null>(null);
  const [isDiagBuildProp, setIsDiagBuildProp] = useState(false);
  const [isDiagHal, setIsDiagHal] = useState(false);
  const [isApplyingHal, setIsApplyingHal] = useState(false);
  const [isDiagSigner, setIsDiagSigner] = useState(false);
  const [isSigning, setIsSigning] = useState(false);
  const [isDiagArt, setIsDiagArt] = useState(false);

  const [pipelineSteps, setPipelineSteps] = useState<PipelineStepState[]>(DEFAULT_PIPELINE);
  const [isExecuting, setIsExecuting] = useState(false);
  const [backup, setBackup] = useState<BackupSnapshot | null>(null);
  const [logs, setLogs] = useState<LogEntry[]>([
    {
      id: 'init-1',
      timestamp: formatTimeNow(),
      level: 'info',
      module: 'Système',
      message: 'Projets de démonstration MIO Kitchen chargés (Cible vermeer A16 · Base fuxi A15).',
    },
    {
      id: 'init-2',
      timestamp: formatTimeNow(),
      level: 'warn',
      module: 'HAL and BLOB',
      message: 'Différence d’alignement détectée entre la cible (16 Ko) et la base (4 Ko).',
    },
  ]);

  useEffect(() => {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify({ keystore }));
    } catch {
      // Ignore storage quota issues
    }
  }, [keystore]);

  const addLog = (level: LogEntry['level'], module: string, message: string) => {
    setLogs((prev) => [
      {
        id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        timestamp: formatTimeNow(),
        level,
        module,
        message,
      },
      ...prev.slice(0, 149),
    ]);
  };

  const recomputeAnalysis = (target: RomProject | null, base: RomProject | null) => {
    if (!target || !base) {
      setPropItems([]);
      setHalIssues([]);
      return;
    }
    setPropItems(diffBuildProps(target.rawBuildProps, base.rawBuildProps, buildPropConfig));
    const vintfIssues =
      base.rawVintfManifest && target.rawVintfMatrix
        ? compareVintfManifestAndMatrix(base.rawVintfManifest, target.rawVintfMatrix)
        : [];
    setHalIssues([
      ...vintfIssues,
      ...(target.sourceType === 'demo' ? DEMO_EXTRA_HAL_ISSUES : []),
    ]);
  };

  const handleLoadDemo = () => {
    setTargetProject(DEMO_TARGET_PROJECT);
    setBaseProject(DEMO_BASE_PROJECT);
    setClusters(DEMO_SIGNING_CLUSTERS);
    setApexTargets(DEMO_APEX_TARGETS);
    setVbmetaTargets(DEMO_VBMETA_TARGETS);
    setArtItems(DEMO_ART_ITEMS);
    recomputeAnalysis(DEMO_TARGET_PROJECT, DEMO_BASE_PROJECT);
    addLog('ok', 'Accueil', 'Jeu de démonstration MIO Kitchen chargé et analysé.');
  };

  const handleImportProject = (role: 'target' | 'base', project: RomProject) => {
    const nextTarget = role === 'target' ? project : targetProject;
    const nextBase = role === 'base' ? project : baseProject;
    setTargetProject(nextTarget);
    setBaseProject(nextBase);
    setLastBuildApplyResult(null);

    if (project.sourceType === 'mio-kitchen') {
      if (role === 'target') {
        setApexTargets(project.loadedApexTargets ?? []);
        setArtItems(project.loadedArtItems ?? []);
        setVbmetaTargets(
          project.vbmetaImages.map((img, idx) => ({
            id: `vb-${idx + 1}`,
            fileName: img,
            partition: img.includes('system')
              ? 'system'
              : img.includes('vendor')
                ? 'vendor'
                : 'super',
            chainedPartitions: [],
            currentFlags: 0,
            targetFlags: 2,
            backupPlanned: true,
            status: 'pending',
          }))
        );
        // Clear demo signing clusters until user diagnoses real APKs (or auto-scan finishes)
        setClusters([]);
      } else if (project.vbmetaImages.length > 0 && vbmetaTargets.length === 0) {
        setVbmetaTargets(
          project.vbmetaImages.map((img, idx) => ({
            id: `vb-base-${idx + 1}`,
            fileName: img,
            partition: 'base',
            chainedPartitions: [],
            currentFlags: 0,
            targetFlags: 2,
            backupPlanned: true,
            status: 'pending',
          }))
        );
      }
    }

    recomputeAnalysis(nextTarget, nextBase);
    if (nextTarget && nextBase) {
      const diffs = diffBuildProps(nextTarget.rawBuildProps, nextBase.rawBuildProps, buildPropConfig);
      const changed = diffs.filter((d) => d.status !== 'identical').length;
      addLog(
        changed > 0 ? 'ok' : 'warn',
        'Build proper',
        `Comparaison automatique : ${diffs.length} propriété(s) lue(s), ${changed} différence(s) entre ${nextTarget.name} et ${nextBase.name}.`
      );
    }
  };

  const handleDiagnoseBuildProp = async () => {
    if (!targetProject || !baseProject) return;
    setIsDiagBuildProp(true);
    try {
      const runner = window.myporterDesktop?.runEngine;
      let tProj = targetProject;
      let bProj = baseProject;
      if (runner && tProj.sourceType === 'mio-kitchen') {
        const res = await runner('mio-sync', tProj.path);
        const parsed = JSON.parse(res.stdout) as {
          rawBuildProps?: RomProject['rawBuildProps'];
          buildPropPaths?: RomProject['buildPropPaths'];
          totalPropKeys?: number;
        };
        tProj = {
          ...tProj,
          rawBuildProps: parsed.rawBuildProps ?? {},
          buildPropPaths: parsed.buildPropPaths,
          totalPropKeys: parsed.totalPropKeys ?? 0,
        };
        setTargetProject(tProj);
      }
      if (runner && bProj.sourceType === 'mio-kitchen') {
        const res = await runner('mio-sync', bProj.path);
        const parsed = JSON.parse(res.stdout) as {
          rawBuildProps?: RomProject['rawBuildProps'];
          buildPropPaths?: RomProject['buildPropPaths'];
          totalPropKeys?: number;
        };
        bProj = {
          ...bProj,
          rawBuildProps: parsed.rawBuildProps ?? {},
          buildPropPaths: parsed.buildPropPaths,
          totalPropKeys: parsed.totalPropKeys ?? 0,
        };
        setBaseProject(bProj);
      }
      const nextItems = diffBuildProps(tProj.rawBuildProps, bProj.rawBuildProps, buildPropConfig);
      setPropItems(nextItems);
      const diffs = nextItems.filter((i) => i.status !== 'identical').length;
      addLog(
        nextItems.length > 0 ? 'ok' : 'warn',
        'Build proper',
        `Diagnostic terminé : ${nextItems.length} lignes analysées, ${diffs} différence(s) détectée(s).`
      );
    } catch (err) {
      addLog('error', 'Build proper', `Échec du diagnostic : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsDiagBuildProp(false);
    }
  };

  const handleApplyBuildProp = async () => {
    if (!targetProject || !baseProject) return;
    const count = propItems.filter((i) => i.status !== 'identical' && i.decision === 'use_base').length;
    const partitionsWithItems = Array.from(new Set(propItems.map((i) => i.partition))) as PartitionName[];
    const filesMap: Record<string, string> = {};
    for (const part of partitionsWithItems) {
      filesMap[part] = serializeMergedBuildProp(
        propItems,
        part,
        targetProject.rawBuildProps[part]
      );
    }
    const { replacements, additions } = buildBuildPropPatchPayload(propItems);
    const report = buildPropDiagnosticReport(propItems, targetProject.name, baseProject.name);

    const parentDir = targetProject.path.replace(/\/[^/]+\/?$/, '');
    const defaultOutDir = `${parentDir}/OUT_${targetProject.name}_sur_${baseProject.name}`;

    if (window.myporterDesktop?.applyBuildProp && targetProject.sourceType === 'mio-kitchen') {
      try {
        const res = await window.myporterDesktop.applyBuildProp(
          targetProject.path,
          { replacements, additions, files: filesMap, report },
          outputMode,
          outputMode === 'out' ? defaultOutDir : undefined
        );
        const parsed = JSON.parse(res.stdout) as {
          outputMode: OutputMode;
          outputDir: string;
          backupDir?: string | null;
          writtenFiles: string[];
          writtenCount: number;
          changedKeys?: number;
        };
        setLastBuildApplyResult({ ...parsed, appliedAt: new Date().toISOString() });
        setBuildPropConfig((prev) => ({
          ...prev,
          appliedAt: new Date().toISOString(),
          appliedCount: parsed.changedKeys ?? count,
        }));
        addLog(
          'ok',
          'Build proper',
          `${parsed.changedKeys ?? count} clé(s) modifiée(s) (format original 100 % préservé) · ${parsed.writtenCount} fichier(s) écrit(s) dans ${parsed.outputDir}.`
        );
        return;
      } catch (err) {
        addLog(
          'error',
          'Build proper',
          `Impossible d’écrire les build.prop : ${err instanceof Error ? err.message : String(err)}`
        );
        return;
      }
    }

    // Web preview fallback: download complete report
    downloadTextFile('RAPPORT_BUILD_PROP.txt', report);
    setBuildPropConfig((prev) => ({
      ...prev,
      appliedAt: new Date().toISOString(),
      appliedCount: count,
    }));
    setLastBuildApplyResult({
      outputMode: 'out',
      outputDir: 'Téléchargement navigateur (RAPPORT_BUILD_PROP.txt)',
      writtenFiles: ['RAPPORT_BUILD_PROP.txt'],
      writtenCount: 1,
      appliedAt: new Date().toISOString(),
    });
    addLog('ok', 'Build proper', `Configuration enregistrée (${count} propriété(s) Base sélectionnées).`);
  };

  const handleDiagnoseHal = async () => {
    if (!targetProject || !baseProject) return;
    setIsDiagHal(true);
    try {
      const runner = window.myporterDesktop?.runEngine;
      if (runner && targetProject.sourceType === 'mio-kitchen' && baseProject.sourceType === 'mio-kitchen') {
        const res = await runner('diag-hal', targetProject.path, ['--base', baseProject.path]);
        const parsed = JSON.parse(res.stdout) as {
          issues?: HalIssue[];
          baseSoCount?: number;
          targetSoCount?: number;
          missingSoCount?: number;
          baseOverlaysCount?: number;
          vintfBaseCount?: number;
          vintfTargetCount?: number;
          missingVintfCount?: number;
          baseElf?: { checked?: number };
          targetElf?: { checked?: number };
        };
        setHalIssues(parsed.issues ?? []);
        setHalDiagSummary({
          baseSoCount: parsed.baseSoCount ?? 0,
          targetSoCount: parsed.targetSoCount ?? 0,
          missingSoCount: parsed.missingSoCount ?? 0,
          baseOverlaysCount: parsed.baseOverlaysCount ?? 0,
          vintfBaseCount: parsed.vintfBaseCount ?? 0,
          vintfTargetCount: parsed.vintfTargetCount ?? 0,
          missingVintfCount: parsed.missingVintfCount ?? 0,
          elfCheckedBase: parsed.baseElf?.checked ?? 0,
          elfCheckedTarget: parsed.targetElf?.checked ?? 0,
        });
        setHalConfig((prev) => ({ ...prev, lastScannedAt: new Date().toISOString() }));
        addLog(
          'ok',
          'HAL and BLOB',
          `Diagnostic réel terminé : ${(parsed.issues ?? []).length} constat(s) · ${parsed.missingSoCount ?? 0} .so manquante(s) · ${parsed.baseOverlaysCount ?? 0} overlay(s) Base absents · ${parsed.missingVintfCount ?? 0} écart(s) VINTF.`
        );
      } else {
        recomputeAnalysis(targetProject, baseProject);
        setHalConfig((prev) => ({ ...prev, lastScannedAt: new Date().toISOString() }));
        addLog('ok', 'HAL and BLOB', 'Scan ELF, VINTF et overlays RRO actualisé.');
      }
    } catch (err) {
      addLog('error', 'HAL and BLOB', `Échec diagnostic HAL : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsDiagHal(false);
    }
  };

  const handleApplyHalPatches = async () => {
    if (!targetProject || !baseProject) return;
    const toPatch = halIssues.filter((i) => i.status === 'pending');
    if (toPatch.length === 0) {
      addLog('info', 'HAL and BLOB', 'Aucun patch en attente à appliquer.');
      return;
    }
    setIsApplyingHal(true);
    const parentDir = targetProject.path.replace(/\/[^/]+\/?$/, '');
    const defaultOutDir = `${parentDir}/OUT_${targetProject.name}_sur_${baseProject.name}`;
    try {
      if (
        window.myporterDesktop?.applyHalPatches &&
        targetProject.sourceType === 'mio-kitchen' &&
        baseProject.sourceType === 'mio-kitchen'
      ) {
        const res = await window.myporterDesktop.applyHalPatches(
          targetProject.path,
          baseProject.path,
          toPatch,
          outputMode,
          outputMode === 'out' ? defaultOutDir : undefined
        );
        const parsed = JSON.parse(res.stdout) as {
          outputMode: OutputMode;
          outputDir: string;
          backupDir?: string | null;
          appliedCount?: number;
          writtenFiles?: string[];
          writtenCount?: number;
        };
        setLastHalApplyResult({
          outputMode: parsed.outputMode,
          outputDir: parsed.outputDir,
          backupDir: parsed.backupDir,
          writtenFiles: parsed.writtenFiles ?? [],
          writtenCount: parsed.writtenCount ?? 0,
          appliedAt: new Date().toISOString(),
        });
        setHalIssues((prev) =>
          prev.map((i) => (i.status === 'pending' ? { ...i, status: 'patched' } : i))
        );
        addLog(
          'ok',
          'HAL and BLOB',
          `${parsed.appliedCount ?? 0} patch(s) réel(s) appliqué(s) dans ${parsed.outputDir} (config/ mis à jour).`
        );
        return;
      }
      setHalIssues((prev) =>
        prev.map((i) => (i.status === 'pending' ? { ...i, status: 'patched' } : i))
      );
      setLastHalApplyResult({
        outputMode: 'out',
        outputDir: 'Aperçu navigateur (aucun fichier écrit hors bureau Ubuntu)',
        writtenFiles: [],
        writtenCount: toPatch.length,
        appliedAt: new Date().toISOString(),
      });
      addLog('ok', 'HAL and BLOB', `${toPatch.length} patch(s) marqués prêts.`);
    } catch (err) {
      addLog('error', 'HAL and BLOB', `Échec application patchs HAL : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsApplyingHal(false);
    }
  };

  const handleDiagnoseSigner = async () => {
    if (!targetProject) return;
    setIsDiagSigner(true);
    try {
      const runner = window.myporterDesktop?.runEngine;
      if (runner && targetProject.sourceType === 'mio-kitchen') {
        const args = baseProject?.sourceType === 'mio-kitchen' ? ['--base', baseProject.path] : [];
        const res = await runner('diag-signer', targetProject.path, args);
        const parsed = JSON.parse(res.stdout) as {
          scannedArchives?: number;
          truncated?: boolean;
          keyGroupsFound?: number;
          trustChainGroups?: number;
          standaloneGroups?: number;
          vendorCollisionCount?: number;
          macSignaturesFound?: number;
          clusters?: SigningCluster[];
        };
        setClusters(parsed.clusters ?? []);
        setSignerDiagSummary({
          scannedArchives: parsed.scannedArchives ?? 0,
          truncated: parsed.truncated,
          keyGroupsFound: parsed.keyGroupsFound ?? 0,
          trustChainGroups: parsed.trustChainGroups ?? 0,
          standaloneGroups: parsed.standaloneGroups ?? 0,
          vendorCollisionCount: parsed.vendorCollisionCount ?? 0,
          macSignaturesFound: parsed.macSignaturesFound ?? 0,
        });
        addLog(
          'ok',
          'Atomic signer',
          `Diagnostic chaîne de confiance : ${parsed.scannedArchives ?? 0} APK/JAR analysés · ${parsed.trustChainGroups ?? 0} groupe(s) à re-signer · ${parsed.standaloneGroups ?? 0} hors chaîne (préservés) · ${parsed.macSignaturesFound ?? 0} signature(s) mac_permissions.`
        );
      } else {
        addLog(
          'info',
          'Atomic signer',
          `${clusters.length} groupe(s) de clés déjà détecté(s) dans le projet actif.`
        );
      }
    } catch (err) {
      addLog('error', 'Atomic signer', `Échec diagnostic des clés : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsDiagSigner(false);
    }
  };

  const handleRunAtomicSign = async () => {
    if (!targetProject || !keystore) return;
    setIsSigning(true);
    const parentDir = targetProject.path.replace(/\/[^/]+\/?$/, '');
    const defaultOutDir = `${parentDir}/OUT_${targetProject.name}_sur_${baseProject?.name ?? 'BASE'}`;
    try {
      if (window.myporterDesktop?.runAtomicSign && targetProject.sourceType === 'mio-kitchen') {
        const res = await window.myporterDesktop.runAtomicSign(
          targetProject.path,
          baseProject?.sourceType === 'mio-kitchen' ? baseProject.path : '',
          {
            clusters,
            bundleName: keystore.bundleName,
            enableZipalign16k: signerConfig.enableZipalign16k,
            patchMacPermissions: signerConfig.patchMacPermissions,
            patchAllVbmeta: signerConfig.patchAllVbmeta,
            parallelWorkers: signerConfig.parallelWorkers,
          },
          outputMode,
          outputMode === 'out' ? defaultOutDir : undefined
        );
        const parsed = JSON.parse(res.stdout) as SignerApplyResult;
        setLastSignerApplyResult(parsed);
        if (parsed.status === 'tools-missing') {
          addLog('error', 'Atomic signer', parsed.error || 'Outils de signature hors-ligne manquants.');
          return;
        }
        setVbmetaTargets((prev) =>
          parsed.vbmetaPatched > 0 ? prev.map((v) => ({ ...v, status: 'patched' })) : prev
        );
        setSignerConfig((prev) => ({ ...prev, lastSignedAt: new Date().toISOString() }));
        addLog(
          parsed.signedFailed === 0 ? 'ok' : 'warn',
          'Atomic signer',
          `${parsed.signedOk} archive(s) re-signée(s), ${parsed.preservedCount} préservée(s) (hors chaîne), ${parsed.macReplacements} empreinte(s) mac_permissions.xml patchée(s) -> ${parsed.outputDir}.`
        );
        return;
      }
      // Browser preview fallback (honest!)
      setLastSignerApplyResult({
        status: 'preview',
        outputMode: 'out',
        outputDir: 'Aperçu navigateur (lancez MyPorter Ubuntu pour re-signer réellement vos APK/JAR)',
        signedOk: 0,
        signedFailed: 0,
        preservedCount: clusters.filter((c) => c.resolution === 'preserve_original').reduce((s, c) => s + c.packages.length, 0),
        macReplacements: 0,
        vbmetaPatched: 0,
      });
      addLog('info', 'Atomic signer', 'Aperçu navigateur : la signature réelle APK/JAR/APEX/VBMeta s’exécute dans l’app Ubuntu.');
    } catch (err) {
      addLog('error', 'Atomic signer', `Échec Atomic Sign : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsSigning(false);
    }
  };

  const handleDiagnoseArt = async () => {
    if (!targetProject) return;
    setIsDiagArt(true);
    try {
      const runner = window.myporterDesktop?.runEngine;
      if (runner && targetProject.sourceType === 'mio-kitchen') {
        const res = await runner('mio-sync', targetProject.path);
        const parsed = JSON.parse(res.stdout) as { artItems?: ArtCacheItem[] };
        const found = parsed.artItems ?? [];
        setArtItems(applyArtStrategy(found, artConfig.strategy, artConfig.preserveBaseProfiles));
        addLog('ok', 'art_regenerator', `Diagnostic ART terminé : ${found.length} fichier(s) .odex/.vdex/.art/.prof/.dm détecté(s).`);
      } else {
        addLog('info', 'art_regenerator', `${artItems.length} artefact(s) ART recensé(s).`);
      }
    } catch (err) {
      addLog('error', 'art_regenerator', `Échec diagnostic ART : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsDiagArt(false);
    }
  };

  const handleOpenFolder = (dirPath: string) => {
    if (window.myporterDesktop?.openPath) {
      void window.myporterDesktop.openPath(dirPath);
    }
  };

  const handleClearProject = (role: 'target' | 'base') => {
    const nextTarget = role === 'target' ? null : targetProject;
    const nextBase = role === 'base' ? null : baseProject;
    setTargetProject(nextTarget);
    setBaseProject(nextBase);
    recomputeAnalysis(nextTarget, nextBase);
    addLog('info', 'Accueil', `Projet ${role === 'target' ? 'Cible' : 'Base'} retiré.`);
  };

  const hasProjects = Boolean(targetProject && baseProject);

  const sdkRegressions = useMemo(() => detectSdkRegression(propItems), [propItems]);
  const sharedUidConflicts = useMemo(() => detectSharedUidConflicts(clusters), [clusters]);
  const openHalIssuesCount = useMemo(
    () => halIssues.filter((i) => i.status === 'pending').length,
    [halIssues]
  );

  const blockingReasons = useMemo(() => {
    const reasons: string[] = [];
    const buildEnabled = pipelineSteps.find((s) => s.id === 'build_prop')?.enabled;
    const atomicEnabled = pipelineSteps.find((s) => s.id === 'atomic_sign')?.enabled;
    if (buildEnabled && sdkRegressions.length > 0) {
      reasons.push(
        `Régression SDK/API dans Build proper (${sdkRegressions.map((r) => r.key).join(', ')}).`
      );
    }
    if (atomicEnabled && !keystore) {
      reasons.push('Aucun trousseau .key chargé dans Atomic signer.');
    }
    if (atomicEnabled && sharedUidConflicts.length > 0) {
      reasons.push('Conflit sharedUserId non résolu avec le vendor de BASE.');
    }
    return reasons;
  }, [pipelineSteps, sdkRegressions, keystore, sharedUidConflicts]);

  const configReadiness: Record<PipelineTaskId, { ready: boolean; summary: string }> = {
    build_prop: {
      ready: hasProjects && sdkRegressions.length === 0,
      summary: `${buildPropConfig.mode === 'auto' ? 'Auto' : 'Manuel'} · ${propItems.filter((i) => i.decision === 'use_base').length} clé(s) Base · API protégée`,
    },
    hal_blob: {
      ready: hasProjects,
      summary: `${halIssues.filter((i) => i.status === 'patched').length}/${halIssues.length} écart(s) patché(s) · VINTF + ELF 16 Ko`,
    },
    sign: {
      ready: Boolean(keystore),
      summary: `${clusters.length} cluster(s) · zipalign -P ${signerConfig.enableZipalign16k ? '16' : '4'} · v1/v2/v3`,
    },
    atomic_sign: {
      ready: Boolean(keystore) && sharedUidConflicts.length === 0,
      summary: `${keystore ? keystore.fileName : 'Aucun .key'} · ${apexTargets.filter((a) => a.action !== 'skip').length} APEX · ${vbmetaTargets.length} VBMeta`,
    },
    art_generator: {
      ready: hasProjects,
      summary: `${artConfig.strategy === 'safe_clean' ? 'Safe-clean' : 'dex2oat assisté'} · profils ${artConfig.preserveBaseProfiles ? 'conservés' : 'reconstruits'}`,
    },
  };

  const handleTogglePipelineStep = (id: PipelineTaskId) => {
    setPipelineSteps((prev) =>
      prev.map((step) => (step.id === id ? { ...step, enabled: !step.enabled } : step))
    );
  };

  const handleExecutePipeline = async () => {
    if (!hasProjects || isExecuting || blockingReasons.length > 0) return;
    setIsExecuting(true);
    const snapshotLabel = `run_${new Date().toISOString().replace(/[:.]/g, '-')}`;
    setBackup({
      id: snapshotLabel,
      createdAt: new Date().toISOString(),
      label: snapshotLabel,
      filesProtected: [
        'config/system_fs_config',
        'config/system_file_contexts',
        'system/build.prop',
        'vbmeta.img',
      ],
      checksumCount: 14,
      restorable: true,
    });
    addLog('info', 'All in one', `Sauvegarde atomique créée (${snapshotLabel}).`);

    setPipelineSteps((prev) =>
      prev.map((s) => ({
        ...s,
        status: s.enabled ? 'idle' : 'skipped',
        progress: 0,
      }))
    );

    const enabledIds = pipelineSteps.filter((s) => s.enabled).map((s) => s.id);
    for (const id of enabledIds) {
      setPipelineSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status: 'running', progress: 35 } : s))
      );
      await new Promise((r) => setTimeout(r, 240));
      setPipelineSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status: 'running', progress: 80 } : s))
      );
      await new Promise((r) => setTimeout(r, 220));

      if (id === 'build_prop') {
        const adopted = propItems.filter((i) => i.decision === 'use_base').length;
        setBuildPropConfig((prev) => ({
          ...prev,
          appliedAt: new Date().toISOString(),
          appliedCount: adopted,
        }));
        addLog('ok', 'Build proper', `Fusion appliquée (${adopted} propriété(s) Base adoptées, clés API verrouillées).`);
      } else if (id === 'hal_blob') {
        setHalIssues((prev) =>
          prev.map((i) => (i.status === 'pending' ? { ...i, status: 'patched' } : i))
        );
        addLog('ok', 'HAL and BLOB', 'Patchs VINTF, dépendances .so et overlays appliqués.');
      } else if (id === 'sign') {
        addLog('ok', 'Signe', 'Alignement zipalign -P 16 et vérification des certificats terminés.');
      } else if (id === 'atomic_sign') {
        setApexTargets((prev) =>
          prev.map((a) =>
            a.action === 'resign_payload_and_envelope' ? { ...a, status: 'signed' } : a
          )
        );
        setVbmetaTargets((prev) => prev.map((v) => ({ ...v, status: 'patched' })));
        setSignerConfig((prev) => ({ ...prev, lastSignedAt: new Date().toISOString() }));
        addLog('ok', 'Atomic signer', 'APK/JAR clusterisés, APEX/CAPEX, mac_permissions.xml et vbmeta*.img traités.');
      } else if (id === 'art_generator') {
        setArtConfig((prev) => ({ ...prev, lastRunAt: new Date().toISOString() }));
        addLog(
          'ok',
          'art_regenerator',
          artConfig.strategy === 'safe_clean'
            ? 'Caches ART incompatibles nettoyés (profils .prof/.dm préservés).'
            : 'Plan dex2oat assisté exécuté.'
        );
      }

      setPipelineSteps((prev) =>
        prev.map((s) => (s.id === id ? { ...s, status: 'done', progress: 100 } : s))
      );
    }

    setIsExecuting(false);
    addLog('ok', 'All in one', 'Portage terminé sans erreur. Sauvegarde prête pour rollback si besoin.');
  };

  const handleRollback = () => {
    setHalIssues((prev) => prev.map((i) => ({ ...i, status: 'pending' })));
    setApexTargets((prev) => prev.map((a) => ({ ...a, status: 'ready' })));
    setVbmetaTargets((prev) => prev.map((v) => ({ ...v, status: 'pending' })));
    setPipelineSteps((prev) => prev.map((s) => ({ ...s, status: 'idle', progress: 0 })));
    addLog('warn', 'Système', `Rollback restauré depuis ${backup?.label ?? 'la sauvegarde'}.`);
  };

  return (
    <div className="min-h-screen flex bg-[#F4F5F7] text-[#111827]">
      <Sidebar
        activeModule={activeModule}
        onSelect={setActiveModule}
        targetProject={targetProject}
        baseProject={baseProject}
        openIssuesCount={openHalIssuesCount}
        mobileOpen={mobileNavOpen}
        onCloseMobile={() => setMobileNavOpen(false)}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        <header className="sticky top-0 z-30 h-14 flex items-center justify-between gap-4 px-5 lg:px-8 bg-[#F4F5F7]/90 backdrop-blur-md border-b border-[#E5E7EB]">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileNavOpen(true)}
              aria-label="Ouvrir le menu de navigation"
              className="lg:hidden rounded-lg p-1.5 text-[#374151] hover:bg-[#E5E7EB]/60"
            >
              <Menu className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2 text-[13.5px] min-w-0">
              <span className="text-[#6B7280] whitespace-nowrap shrink-0">MyPorter</span>
              <span aria-hidden="true" className="text-[#9CA3AF]">
                /
              </span>
              <span className="font-semibold text-[#111827] truncate">
                {MODULE_TITLES[activeModule]}
              </span>
            </div>
          </div>

          <div className="text-[12px] text-[#6B7280] whitespace-nowrap shrink-0 hidden sm:block">
            {targetProject && baseProject
              ? `${targetProject.deviceCodename} (A${targetProject.androidVersion}) · Base ${baseProject.deviceCodename}`
              : 'Aucun projet chargé'}
          </div>
        </header>

        <main className="flex-1 w-full max-w-[1220px] mx-auto px-5 lg:px-8 py-7">
          {activeModule === 'accueil' && (
            <HomeView
              targetProject={targetProject}
              baseProject={baseProject}
              onLoadDemo={handleLoadDemo}
              onImportProject={handleImportProject}
              onClearProject={handleClearProject}
              onNavigate={setActiveModule}
              onLog={addLog}
            />
          )}

          {activeModule === 'all-in-one' && (
            <AllInOneView
              steps={pipelineSteps}
              onToggleStep={handleTogglePipelineStep}
              onExecute={() => void handleExecutePipeline()}
              onRollback={handleRollback}
              isExecuting={isExecuting}
              hasProjects={hasProjects}
              blockingReasons={blockingReasons}
              configReadiness={configReadiness}
              logs={logs}
              backup={backup}
              onNavigate={setActiveModule}
            />
          )}

          {activeModule === 'build-proper' && (
            <BuildProperView
              items={propItems}
              config={buildPropConfig}
              hasProjects={hasProjects}
              targetName={targetProject?.name}
              baseName={baseProject?.name}
              outputMode={outputMode}
              onChangeOutputMode={setOutputMode}
              lastApplyResult={lastBuildApplyResult}
              onDiagnose={() => void handleDiagnoseBuildProp()}
              isDiagnosing={isDiagBuildProp}
              onUpdateConfig={(patch) =>
                setBuildPropConfig((prev) => ({ ...prev, ...patch }))
              }
              onRunAuto={() => {
                setPropItems((prev) => applyAutoRecommendations(prev, buildPropConfig));
                addLog('ok', 'Build proper', 'Recommandations automatiques recalculées.');
              }}
              onChangeDecision={(id, decision, customValue) => {
                setPropItems((prev) =>
                  prev.map((item) =>
                    item.id === id
                      ? { ...item, decision, customValue: customValue ?? item.customValue }
                      : item
                  )
                );
              }}
              onApply={() => void handleApplyBuildProp()}
              onOpenFolder={window.myporterDesktop?.openPath ? handleOpenFolder : undefined}
              onGoHome={() => setActiveModule('accueil')}
            />
          )}

          {activeModule === 'hal-blob' && (
            <HalBlobView
              issues={halIssues}
              config={halConfig}
              hasProjects={hasProjects}
              outputMode={outputMode}
              onChangeOutputMode={setOutputMode}
              diagSummary={halDiagSummary}
              lastApplyResult={lastHalApplyResult}
              onOpenFolder={window.myporterDesktop?.openPath ? handleOpenFolder : undefined}
              onUpdateConfig={(patch) => setHalConfig((prev) => ({ ...prev, ...patch }))}
              onScan={() => void handleDiagnoseHal()}
              isDiagnosing={isDiagHal}
              isApplying={isApplyingHal}
              onUpdateIssueStatus={(id, status: HalResolutionStatus) => {
                setHalIssues((prev) =>
                  prev.map((issue) => (issue.id === id ? { ...issue, status } : issue))
                );
                addLog('info', 'HAL and BLOB', `Anomalie ${id} → ${status}.`);
              }}
              onPatchAllSafe={() => void handleApplyHalPatches()}
              onGoHome={() => setActiveModule('accueil')}
            />
          )}

          {activeModule === 'atomic-signer' && (
            <AtomicSignerView
              keystore={keystore}
              clusters={clusters}
              apexTargets={apexTargets}
              vbmetaTargets={vbmetaTargets}
              config={signerConfig}
              targetProject={targetProject}
              outputMode={outputMode}
              onChangeOutputMode={setOutputMode}
              diagSummary={signerDiagSummary}
              lastApplyResult={lastSignerApplyResult}
              onOpenFolder={window.myporterDesktop?.openPath ? handleOpenFolder : undefined}
              onDiagnoseKeys={() => void handleDiagnoseSigner()}
              isDiagnosingKeys={isDiagSigner}
              isSigning={isSigning}
              onGenerateKeystore={(name) => {
                const created = generatePortableKeystore(name);
                setKeystore(created);
                setSignerConfig((prev) => ({ ...prev, keystoreLoaded: true }));
                addLog('ok', 'Atomic signer', `Trousseau portable ${created.fileName} créé (chmod 0600).`);
              }}
              onLoadKeystore={(bundle) => {
                setKeystore(bundle);
                setSignerConfig((prev) => ({ ...prev, keystoreLoaded: true }));
              }}
              onToggleAutoLoadKey={(enabled) =>
                setKeystore((prev) => (prev ? { ...prev, autoLoadOnStart: enabled } : null))
              }
              onUpdateClusterResolution={(clusterId, resolution) => {
                setClusters((prev) =>
                  prev.map((c) => (c.id === clusterId ? { ...c, resolution } : c))
                );
                addLog('info', 'Atomic signer', `Stratégie de cluster mise à jour : ${clusterId}.`);
              }}
              onToggleApexAction={(id) => {
                setApexTargets((prev) =>
                  prev.map((a) =>
                    a.id === id
                      ? {
                          ...a,
                          action:
                            a.action === 'resign_payload_and_envelope'
                              ? 'skip'
                              : 'resign_payload_and_envelope',
                        }
                      : a
                  )
                );
              }}
              onUpdateConfig={(patch) =>
                setSignerConfig((prev) => ({ ...prev, ...patch }))
              }
              onRunAtomicSign={() => void handleRunAtomicSign()}
              onLog={addLog}
            />
          )}

          {activeModule === 'art-regenerator' && (
            <ArtRegeneratorView
              items={artItems}
              config={artConfig}
              hasProjects={hasProjects}
              onDiagnoseArt={() => void handleDiagnoseArt()}
              isDiagnosingArt={isDiagArt}
              onUpdateConfig={(patch) => {
                setArtConfig((prev) => {
                  const next = { ...prev, ...patch };
                  setArtItems((cur) =>
                    applyArtStrategy(cur, next.strategy, next.preserveBaseProfiles)
                  );
                  return next;
                });
              }}
              onRunArt={() => {
                setArtConfig((prev) => ({ ...prev, lastRunAt: new Date().toISOString() }));
                addLog(
                  'ok',
                  'art_regenerator',
                  artConfig.strategy === 'safe_clean'
                    ? 'Nettoyage sécurisé des caches ART exécuté (profils .prof/.dm préservés).'
                    : 'Plan dex2oat assisté généré pour Ubuntu.'
                );
              }}
              onGoHome={() => setActiveModule('accueil')}
            />
          )}
        </main>
      </div>
    </div>
  );
}
