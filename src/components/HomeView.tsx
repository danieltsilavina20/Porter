import { useRef } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  FolderOpen,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Trash2,
  Upload,
} from 'lucide-react';
import { ModuleId, RomProject } from '../types/myporter';
import { parseBuildProp } from '../engine/propEngine';
import { validateMioConfigIntegrity } from '../engine/mioEngine';

interface HomeViewProps {
  targetProject: RomProject | null;
  baseProject: RomProject | null;
  onLoadDemo: () => void;
  onImportProject: (role: 'target' | 'base', project: RomProject) => void;
  onClearProject: (role: 'target' | 'base') => void;
  onNavigate: (module: ModuleId) => void;
  onLog: (level: 'info' | 'ok' | 'warn' | 'error', module: string, message: string) => void;
}

declare global {
  interface Window {
    myporterDesktop?: {
      isDesktop: boolean;
      platform: string;
      pickDirectory: (title?: string) => Promise<string | null>;
      runPrivileged: (
        action: string,
        projectPath: string,
        extraArgs?: string[]
      ) => Promise<{ stdout: string; stderr: string }>;
      runEngine?: (
        action: string,
        projectPath: string,
        extraArgs?: string[]
      ) => Promise<{ stdout: string; stderr: string }>;
      applyBuildProp?: (
        projectPath: string,
        payload: Record<string, unknown>,
        mode: 'out' | 'target',
        outDir?: string
      ) => Promise<{ stdout: string; stderr: string }>;
      applyHalPatches?: (
        projectPath: string,
        basePath: string,
        issues: unknown[],
        mode: 'out' | 'target',
        outDir?: string
      ) => Promise<{ stdout: string; stderr: string }>;
      runAtomicSign?: (
        projectPath: string,
        basePath: string,
        payload: Record<string, unknown>,
        mode: 'out' | 'target',
        outDir?: string
      ) => Promise<{ stdout: string; stderr: string }>;
      openPath?: (targetPath: string) => Promise<boolean>;
    };
  }
}

export function HomeView({
  targetProject,
  baseProject,
  onLoadDemo,
  onImportProject,
  onClearProject,
  onNavigate,
  onLog,
}: HomeViewProps) {
  const targetInputRef = useRef<HTMLInputElement>(null);
  const baseInputRef = useRef<HTMLInputElement>(null);

  const syncDesktopDirectory = async (role: 'target' | 'base', dirPath: string) => {
    const runner = window.myporterDesktop?.runEngine ?? window.myporterDesktop?.runPrivileged;
    if (!runner) return;
    try {
      onLog('info', 'Accueil', `Analyse en cours de ${dirPath}…`);
      const res = await runner('mio-sync', dirPath);
      const parsed = JSON.parse(res.stdout) as {
        projectPath: string;
        projectName?: string;
        mioConfigSynced: boolean;
        configFiles: string[];
        partitions: string[];
        partitionStats?: Record<string, { fileCount: number; hasBuildProp: boolean; propCount: number }>;
        vbmetaImages: string[];
        rawBuildProps?: RomProject['rawBuildProps'];
        buildPropPaths?: RomProject['buildPropPaths'];
        rawFsConfigs?: RomProject['rawFsConfigs'];
        rawFileContexts?: RomProject['rawFileContexts'];
        rawVintfManifest?: string;
        rawVintfMatrix?: string;
        rawMacPermissions?: Record<string, string>;
        apexTargets?: RomProject['loadedApexTargets'];
        artItems?: RomProject['loadedArtItems'];
        elfInfo?: RomProject['elfSummary'];
        totalPropKeys?: number;
        metadata?: {
          deviceCodename?: string;
          romBrand?: string;
          androidVersion?: string;
          sdkLevel?: number;
          vndkVersion?: number;
          boardApiLevel?: number;
          securityPatch?: string;
          fingerprint?: string;
          pageSize?: '16KB' | '4KB' | 'mixed';
        };
      };
      const name = parsed.projectName || dirPath.split('/').filter(Boolean).pop() || role;
      const meta = parsed.metadata ?? {};
      const rawBuildProps = parsed.rawBuildProps ?? {};
      const totalKeys = parsed.totalPropKeys ?? 0;

      const imported: RomProject = {
        id: `${role}-${Date.now()}`,
        role,
        name,
        path: parsed.projectPath,
        sourceType: 'mio-kitchen',
        deviceCodename: meta.deviceCodename || name.slice(0, 24),
        romBrand: meta.romBrand || (role === 'target' ? 'Cible MIO Kitchen' : 'Base MIO Kitchen'),
        androidVersion: meta.androidVersion || '?',
        sdkLevel: meta.sdkLevel || 0,
        vndkVersion: meta.vndkVersion || 0,
        boardApiLevel: meta.boardApiLevel || 0,
        architecture: 'arm64-v8a',
        pageSize: meta.pageSize || 'mixed',
        dynamicPartitions: true,
        securityPatch: meta.securityPatch || 'Non détecté',
        fingerprint: meta.fingerprint || 'Non détecté',
        mioConfigSynced: parsed.mioConfigSynced,
        mioConfigFiles: parsed.configFiles,
        partitions: parsed.partitions.map((p) => {
          const stats = parsed.partitionStats?.[p];
          return {
            name: p as RomProject['partitions'][number]['name'],
            fsType: p === 'boot' ? 'boot' : 'erofs',
            sizeMb: 0,
            fileCount: stats?.fileCount ?? 0,
            hasFsConfig: parsed.configFiles.some((f) => f.includes(`${p}_fs_config`)),
            hasFileContexts: parsed.configFiles.some((f) => f.includes(`${p}_file_contexts`)),
            preservedFromBase: role === 'base' && (p === 'vendor' || p === 'boot' || p === 'odm'),
            hasBuildProp: Boolean(stats?.hasBuildProp ?? rawBuildProps[p as keyof typeof rawBuildProps]),
            pageAlignment: meta.pageSize || 'mixed',
          };
        }),
        vbmetaImages: parsed.vbmetaImages,
        rawBuildProps,
        buildPropPaths: parsed.buildPropPaths,
        totalPropKeys: totalKeys,
        rawFsConfigs: parsed.rawFsConfigs ?? {},
        rawFileContexts: parsed.rawFileContexts ?? {},
        rawVintfManifest: parsed.rawVintfManifest,
        rawVintfMatrix: parsed.rawVintfMatrix,
        rawMacPermissions: parsed.rawMacPermissions ?? {},
        loadedApexTargets: parsed.apexTargets ?? [],
        loadedArtItems: parsed.artItems ?? [],
        elfSummary: parsed.elfInfo,
        importedAt: new Date().toISOString(),
      };
      onImportProject(role, imported);
      onLog(
        totalKeys > 0 ? 'ok' : 'warn',
        'Accueil',
        `${role === 'target' ? 'Cible' : 'Base'} « ${name} » chargée : ${totalKeys} clés build.prop, ${parsed.configFiles.length} config(s), ${(parsed.apexTargets ?? []).length} APEX, ${parsed.vbmetaImages.length} VBMeta.`
      );
    } catch (err) {
      onLog(
        'error',
        'Accueil',
        `Impossible de synchroniser le dossier MIO Kitchen : ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleDesktopPick = async (role: 'target' | 'base') => {
    if (!window.myporterDesktop?.pickDirectory) {
      if (role === 'target') targetInputRef.current?.click();
      else baseInputRef.current?.click();
      return;
    }
    const dirPath = await window.myporterDesktop.pickDirectory(
      role === 'target'
        ? 'Sélectionner le projet MIO Kitchen (CIBLE)'
        : 'Sélectionner le projet MIO Kitchen (BASE)'
    );
    if (!dirPath) return;
    await syncDesktopDirectory(role, dirPath);
  };

  const handleFileUpload = async (role: 'target' | 'base', files: FileList | null) => {
    if (!files || files.length === 0) return;
    const rawBuildProps: RomProject['rawBuildProps'] = {};
    const rawFsConfigs: RomProject['rawFsConfigs'] = {};
    const rawFileContexts: RomProject['rawFileContexts'] = {};
    const configFiles: string[] = [];
    let rawVintfManifest: string | undefined;
    let rawVintfMatrix: string | undefined;
    const rawMacPermissions: Record<string, string> = {};

    for (const file of Array.from(files)) {
      const text = await file.text();
      const lower = file.name.toLowerCase();
      if (lower.includes('build') && lower.endsWith('.prop')) {
        const part = lower.includes('product')
          ? 'product'
          : lower.includes('system_ext')
            ? 'system_ext'
            : lower.includes('vendor')
              ? 'vendor'
              : lower.includes('mi_ext')
                ? 'mi_ext'
                : 'system';
        rawBuildProps[part] = text;
      } else if (lower.includes('fs_config')) {
        rawFsConfigs.system = text;
        configFiles.push(`config/${file.name}`);
      } else if (lower.includes('file_contexts')) {
        rawFileContexts.system = text;
        configFiles.push(`config/${file.name}`);
      } else if (lower.includes('mac_permissions') && lower.endsWith('.xml')) {
        rawMacPermissions[file.name] = text;
      } else if (lower.includes('manifest') && lower.endsWith('.xml')) {
        rawVintfManifest = text;
      } else if (lower.includes('matrix') && lower.endsWith('.xml')) {
        rawVintfMatrix = text;
      }
    }

    const parsedSys = parseBuildProp(rawBuildProps.system ?? '');
    const sdk = Number(parsedSys['ro.system.build.version.sdk'] || parsedSys['ro.build.version.sdk'] || 35);
    const release = parsedSys['ro.system.build.version.release'] || parsedSys['ro.build.version.release'] || '15';
    const codename = parsedSys['ro.product.device'] || (role === 'target' ? 'custom_target' : 'stock_base');

    const imported: RomProject = {
      id: `${role}-files-${Date.now()}`,
      role,
      name: `${codename}_${role}`,
      path: `/local-import/${codename}_${role}`,
      sourceType: 'imported-files',
      deviceCodename: codename,
      romBrand: parsedSys['ro.product.manufacturer'] || (role === 'target' ? 'Cible importée' : 'Base importée'),
      androidVersion: release,
      sdkLevel: Number.isNaN(sdk) ? 35 : sdk,
      vndkVersion: Number(parsedSys['ro.vndk.version'] || 34),
      boardApiLevel: Number(parsedSys['ro.board.api_level'] || 34),
      architecture: 'arm64-v8a',
      pageSize: 'mixed',
      dynamicPartitions: true,
      securityPatch: parsedSys['ro.build.version.security_patch'] || 'Détecté',
      fingerprint: parsedSys['ro.system.build.fingerprint'] || parsedSys['ro.build.fingerprint'] || 'Non renseigné',
      mioConfigSynced: configFiles.length > 0,
      mioConfigFiles: configFiles,
      partitions: (Object.keys(rawBuildProps).length > 0
        ? (Object.keys(rawBuildProps) as RomProject['partitions'][number]['name'][])
        : role === 'base'
          ? (['vendor', 'boot', 'system'] as const)
          : (['system', 'system_ext', 'product'] as const)
      ).map((name) => ({
        name,
        fsType: name === 'boot' ? 'boot' : 'erofs',
        sizeMb: 0,
        fileCount: 0,
        hasFsConfig: Boolean(rawFsConfigs.system),
        hasFileContexts: Boolean(rawFileContexts.system),
        preservedFromBase: role === 'base' && (name === 'vendor' || name === 'boot'),
        hasBuildProp: name !== 'boot',
        pageAlignment: 'mixed',
      })),
      vbmetaImages: ['vbmeta.img', 'vbmeta_system.img', 'vbmeta_vendor.img'],
      rawBuildProps,
      rawFsConfigs,
      rawFileContexts,
      rawVintfManifest,
      rawVintfMatrix,
      rawMacPermissions,
      importedAt: new Date().toISOString(),
    };

    onImportProject(role, imported);
    onLog(
      'ok',
      'Accueil',
      `${files.length} fichier(s) importé(s) pour le projet ${role === 'target' ? 'Cible' : 'Base'} (${codename}).`
    );
  };

  const renderProjectPane = (role: 'target' | 'base', project: RomProject | null) => {
    const isTarget = role === 'target';
    const title = isTarget ? 'Projet principal (Cible)' : 'Projet de référence (Base)';
    const subtitle = isTarget
      ? 'Partitions system, system_ext, product et mi_ext (MIO Kitchen).'
      : 'Source matérielle : le vendor et le boot de la base restent intacts.';

    const firstFsConfig = project ? Object.values(project.rawFsConfigs)[0] ?? '' : '';
    const firstFileContexts = project ? Object.values(project.rawFileContexts)[0] ?? '' : '';
    const integrity =
      project && (firstFsConfig || firstFileContexts)
        ? validateMioConfigIntegrity(firstFsConfig, firstFileContexts)
        : null;

    return (
      <section className="flex flex-col rounded-xl bg-white border border-[#E5E7EB] p-6">
        <div className="flex items-start justify-between gap-4 pb-4 border-b border-[#F3F4F6] min-h-[82px]">
          <div className="min-w-0">
            <h2 className="text-[16px] font-semibold text-[#111827]">{title}</h2>
            <p className="mt-1 text-[13px] text-[#6B7280] leading-relaxed">{subtitle}</p>
          </div>
          {project && (
            <button
              type="button"
              onClick={() => onClearProject(role)}
              aria-label={`Retirer le projet ${isTarget ? 'Cible' : 'Base'}`}
              className="rounded-lg p-2 text-[#6B7280] hover:bg-[#FEE2E2]/60 hover:text-[#DC2626] shrink-0"
            >
              <Trash2 className="h-4 w-4" />
            </button>
          )}
        </div>

        <input
          ref={isTarget ? targetInputRef : baseInputRef}
          type="file"
          multiple
          accept=".prop,.xml,.txt,.img,*"
          onChange={(e) => {
            void handleFileUpload(role, e.target.files);
            e.target.value = '';
          }}
          className="hidden"
          aria-label={`Importer des fichiers pour ${title}`}
        />

        {!project ? (
          <div className="flex-1 flex flex-col items-center justify-center py-10 text-center">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#F4F5F7] border border-[#E5E7EB] text-[#4B5563]">
              <FolderOpen className="h-5 w-5" />
            </div>
            <p className="mt-3 text-[14px] font-medium text-[#111827]">
              Aucun projet {isTarget ? 'Cible' : 'Base'} synchronisé
            </p>
            <p className="mt-1 max-w-xs text-[12.5px] text-[#6B7280]">
              Importez un projet MIO Kitchen complet ou des fichiers de configuration (build.prop, fs_config, XML).
            </p>
            <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
              <button
                type="button"
                onClick={() => void handleDesktopPick(role)}
                className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
              >
                <FolderOpen className="h-4 w-4" />
                <span>Importer {isTarget ? 'Cible' : 'Base'}</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  isTarget ? targetInputRef.current?.click() : baseInputRef.current?.click()
                }
                className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                <span>Fichiers</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="mt-4 flex-1 flex flex-col justify-between gap-5">
            <div className="space-y-4">
              <div>
                <div className="text-[15px] font-semibold text-[#111827] font-mono break-all">
                  {project.name}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-2 text-[12.5px] text-[#6B7280]">
                  <span>Android {project.androidVersion}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">SDK {project.sdkLevel}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">{project.architecture}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono">Page {project.pageSize}</span>
                </div>
              </div>

              <div className="border-t border-[#F3F4F6] pt-3 space-y-2 text-[12.5px]">
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">Synchronisation MIO Kitchen</span>
                  <span
                    className={`font-medium ${
                      project.mioConfigSynced ? 'text-[#16A34A]' : 'text-[#D97706]'
                    }`}
                  >
                    {project.mioConfigSynced
                      ? `${project.mioConfigFiles.length} fichier(s) détecté(s)`
                      : 'Configuration partielle'}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">Partitions détectées</span>
                  <span className="font-mono text-[#111827] text-right">
                    {project.partitions.map((p) => p.name).join(', ')}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">Clés build.prop lues</span>
                  <span
                    className={`font-mono font-semibold tabular-nums ${
                      (project.totalPropKeys ?? Object.keys(project.rawBuildProps).length) > 0
                        ? 'text-[#16A34A]'
                        : 'text-[#DC2626]'
                    }`}
                  >
                    {project.totalPropKeys !== undefined
                      ? `${project.totalPropKeys} clé(s)`
                      : `${Object.keys(project.rawBuildProps).length} partition(s)`}
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">Images VBMeta</span>
                  <span className="font-mono text-[#111827] tabular-nums">
                    {project.vbmetaImages.length} image(s)
                  </span>
                </div>
                <div className="flex items-center justify-between gap-3">
                  <span className="text-[#6B7280]">Patch de sécurité</span>
                  <span className="font-mono text-[#111827] tabular-nums">
                    {project.securityPatch}
                  </span>
                </div>
                {integrity && (
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-[#6B7280]">Intégrité config/</span>
                    <span className={integrity.valid ? 'text-[#16A34A] font-medium' : 'text-[#DC2626] font-medium'}>
                      {integrity.valid
                        ? `Valide (${integrity.entryCount} règles · ${integrity.contextCount} SELinux)`
                        : `${integrity.errors.length} erreur(s)`}
                    </span>
                  </div>
                )}
              </div>

              <div className="rounded-lg bg-[#F8F9FB] border border-[#E5E7EB] px-3.5 py-2.5 text-[11.5px] font-mono text-[#4B5563] break-all">
                {project.path}
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  if (project.sourceType === 'mio-kitchen' && window.myporterDesktop?.runEngine) {
                    void syncDesktopDirectory(role, project.path);
                  } else {
                    void handleDesktopPick(role);
                  }
                }}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
              >
                <RefreshCw className="h-3.5 w-3.5" />
                <span>Re-synchroniser</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  isTarget ? targetInputRef.current?.click() : baseInputRef.current?.click()
                }
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[12.5px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Ajouter des fichiers</span>
              </button>
            </div>
          </div>
        )}
      </section>
    );
  };

  const bothReady = Boolean(targetProject && baseProject);
  const pageSizeMismatch =
    bothReady && targetProject?.pageSize === '16KB' && baseProject?.pageSize === '4KB';

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">
            Accueil et synchronisation MIO Kitchen
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Importez le projet cible et la ROM de base. MyPorter conserve automatiquement le vendor et le boot de la base et lit les fichiers fs_config et file_contexts sans altérer la structure MIO Kitchen.
          </p>
        </div>
        <div className="flex items-center gap-2.5 shrink-0">
          {!bothReady && (
            <button
              type="button"
              onClick={onLoadDemo}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
            >
              <HardDrive className="h-4 w-4 text-[#2563EB]" />
              <span>Charger projets démo</span>
            </button>
          )}
          {bothReady && (
            <button
              type="button"
              onClick={() => onNavigate('all-in-one')}
              className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
            >
              <span>Ouvrir All in one</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-2 gap-5 items-stretch">
        {renderProjectPane('target', targetProject)}
        {renderProjectPane('base', baseProject)}
      </div>

      {bothReady && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-4">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-[15px] font-semibold text-[#111827]">
              Bilan de compatibilité initial
            </h2>
            <span className="text-[12.5px] text-[#6B7280] font-mono tabular-nums">
              {targetProject?.deviceCodename} ← {baseProject?.deviceCodename}
            </span>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 pt-1 text-[13px]">
            <div className="space-y-1">
              <div className="text-[#6B7280]">Écart Android / SDK</div>
              <div className="text-[15px] font-semibold text-[#111827] font-mono tabular-nums">
                A{targetProject?.androidVersion} (SDK {targetProject?.sdkLevel}) / A{baseProject?.androidVersion} (SDK {baseProject?.sdkLevel})
              </div>
              <p className="text-[12px] text-[#6B7280]">
                Les clés d’API critiques restent verrouillées dans Build proper.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-[#6B7280]">Partitions préservées (Base)</div>
              <div className="text-[15px] font-semibold text-[#111827] font-mono">
                vendor, odm, boot
              </div>
              <p className="text-[12px] text-[#6B7280]">
                Portage concentré sur system, system_ext, product et mi_ext.
              </p>
            </div>
            <div className="space-y-1">
              <div className="text-[#6B7280]">Alignement mémoire</div>
              <div
                className={`text-[15px] font-semibold font-mono ${
                  pageSizeMismatch ? 'text-[#D97706]' : 'text-[#16A34A]'
                }`}
              >
                {pageSizeMismatch ? 'Attention : 16 Ko vs 4 Ko' : 'Cohérent'}
              </div>
              <p className="text-[12px] text-[#6B7280]">
                {pageSizeMismatch
                  ? 'Inspectez les segments ELF PT_LOAD dans HAL and BLOB avant signature.'
                  : 'Prêt pour l’analyse HAL et l’alignement zipalign -P 16.'}
              </p>
            </div>
          </div>

          <div className="flex items-start gap-2.5 pt-3 border-t border-[#F3F4F6] text-[12.5px] text-[#4B5563]">
            {pageSizeMismatch ? (
              <ShieldCheck className="h-4 w-4 text-[#D97706] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="h-4 w-4 text-[#16A34A] shrink-0 mt-0.5" />
            )}
            <span>
              Toute opération d’écriture sur Ubuntu passe par une sauvegarde atomique dans{' '}
              <span className="font-mono text-[#111827]">.myporter-backups/</span> et une élévation{' '}
              <span className="font-mono text-[#111827]">pkexec</span> à la demande uniquement.
            </span>
          </div>
        </section>
      )}
    </div>
  );
}
