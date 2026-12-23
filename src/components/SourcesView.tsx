import { useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Download,
  FileArchive,
  FolderOpen,
  GitBranch,
  HardDrive,
  RefreshCw,
  ShieldCheck,
  Smartphone,
  Upload,
} from 'lucide-react';
import {
  BaseRomData,
  DeviceProfile,
  TargetPartitionName,
  TargetProjectData,
  TargetRadarSummary,
} from '../types/myporter';
import { downloadTextFile } from '../utils/download';

interface SourcesViewProps {
  target: TargetProjectData;
  radar: TargetRadarSummary;
  baseRom: BaseRomData | null;
  profile: DeviceProfile;
  isDesktop: boolean;
  isFetchingTree: boolean;
  isSyncingTarget: boolean;
  isSyncingBase: boolean;
  lastError: string | null;
  onPickTargetDir: () => void;
  onImportTargetFiles: (files: FileList | null) => void;
  onLoadAuditPreset: () => void;
  onResetTargetPreset: () => void;
  onPickBaseDir: () => void;
  onImportBaseFiles: (files: FileList | null) => void;
  onClearBaseRom: () => void;
  onImportTreeZip: (files: FileList | null) => void;
  onFetchGithubTree: (url: string) => void;
  onImportLocalTreeFiles: (files: FileList | null) => void;
  onUpdateProfile: (patch: Partial<DeviceProfile>) => void;
  onLoadProfileJson: (profile: DeviceProfile) => void;
  onResetTucanaPreset: () => void;
  onContinue: () => void;
}

type BaseTab = 'rom' | 'tree' | 'profile';

export function SourcesView({
  target,
  radar,
  baseRom,
  profile,
  isDesktop,
  isFetchingTree,
  isSyncingTarget,
  isSyncingBase,
  lastError,
  onPickTargetDir,
  onImportTargetFiles,
  onLoadAuditPreset,
  onResetTargetPreset,
  onPickBaseDir,
  onImportBaseFiles,
  onClearBaseRom,
  onImportTreeZip,
  onFetchGithubTree,
  onImportLocalTreeFiles,
  onUpdateProfile,
  onLoadProfileJson,
  onResetTucanaPreset,
  onContinue,
}: SourcesViewProps) {
  const [baseTab, setBaseTab] = useState<BaseTab>('tree');
  const [repoUrl, setRepoUrl] = useState(
    profile.sourceUrl || 'https://github.com/LineageOS/android_device_xiaomi_tucana'
  );
  const [jsonError, setJsonError] = useState<string | null>(null);

  const targetFilesRef = useRef<HTMLInputElement>(null);
  const baseFilesRef = useRef<HTMLInputElement>(null);
  const treeZipRef = useRef<HTMLInputElement>(null);
  const localTreeRef = useRef<HTMLInputElement>(null);
  const profileJsonRef = useRef<HTMLInputElement>(null);

  const handleProfileImport = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    setJsonError(null);
    try {
      const parsed = JSON.parse(await file.text()) as Partial<DeviceProfile>;
      if (!parsed.codename || !parsed.model) {
        throw new Error('Fichier JSON incomplet (codename et model requis).');
      }
      onLoadProfileJson({
        ...profile,
        ...parsed,
        id: parsed.id || `json-${parsed.codename}-${Date.now()}`,
        sourceType: 'manual',
        sourceLabel: `Fiche importée · ${file.name}`,
        extractedProps: parsed.extractedProps ?? {},
        notes: parsed.notes ?? [],
        updatedAt: new Date().toISOString(),
      });
    } catch (err) {
      setJsonError(err instanceof Error ? err.message : 'Fiche JSON invalide.');
    }
  };

  const handleExportProfile = () => {
    downloadTextFile(
      `myporter-profile-${profile.codename}.json`,
      JSON.stringify(profile, null, 2),
      'application/json;charset=utf-8'
    );
  };

  const partLabels: Record<TargetPartitionName, string> = {
    system: 'system',
    product: 'product',
    system_ext: 'system_ext',
    system_dlkm: 'system_dlkm',
    mi_ext: 'mi_ext',
    vendor: 'vendor',
    vendor_dlkm: 'vendor_dlkm',
    odm: 'odm',
    odm_dlkm: 'odm_dlkm',
  };

  const hasResidualIdentity =
    radar.residualCodenames.length > 0 || radar.residualModels.length > 0;
  const hasSettingsOverlayHint =
    (profile.settingsOverlays?.length ?? 0) > 0 || radar.overlayApks.length > 0;
  const hasLibinitOverride = Boolean(target.libinitInfo?.detected);
  const showAboutPhoneAudit =
    hasLibinitOverride ||
    hasResidualIdentity ||
    radar.missingAuditPartitions.length > 0 ||
    hasSettingsOverlayHint;

  return (
    <div className="space-y-7">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#111827]">
            Sources &amp; diagnostic initial
          </h1>
          <p className="mt-1.5 text-[14px] text-[#4B5563] max-w-2xl leading-relaxed">
            Chargez les <span className="font-mono text-[13px]">build.prop</span> de toutes vos partitions (<span className="font-mono text-[13px]">system</span>, <span className="font-mono text-[13px]">product</span>, <span className="font-mono text-[13px]">system_ext</span>, <span className="font-mono text-[13px]">system_dlkm</span>, <span className="font-mono text-[13px]">vendor</span>, <span className="font-mono text-[13px]">odm</span>) et importez votre archive ZIP de Device Tree.
          </p>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#2563EB]"
        >
          <span>Voir le plan chirurgical</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {lastError && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-3 text-[13px] text-[#991B1B]">
          {lastError}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT COLUMN: TARGET ROM */}
        <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[16px] font-semibold text-[#111827]">
                1. ROM cible (à vérifier / corriger)
              </h2>
              <p className="mt-0.5 text-[13px] text-[#6B7280]">
                Dossier MIO Kitchen ou fichiers <span className="font-mono">build.prop</span> (DLKM inclus).
              </p>
            </div>
            <div className="flex items-center gap-3 shrink-0">
              {target.id !== 'target-lunaris-audit' && (
                <button
                  type="button"
                  onClick={onLoadAuditPreset}
                  className="text-[12px] text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap"
                >
                  Mon audit
                </button>
              )}
              {target.id !== 'target-lunaris-raphael' && (
                <button
                  type="button"
                  onClick={onResetTargetPreset}
                  className="text-[12px] text-[#6B7280] hover:text-[#111827] cursor-pointer whitespace-nowrap"
                >
                  Exemple complet
                </button>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            {isDesktop && (
              <button
                type="button"
                onClick={onPickTargetDir}
                disabled={isSyncingTarget}
                className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-50 cursor-pointer"
              >
                <FolderOpen className="h-4 w-4 text-[#2563EB]" />
                <span>{isSyncingTarget ? 'Analyse…' : 'Ouvrir dossier MIO'}</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => targetFilesRef.current?.click()}
              className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
            >
              <Upload className="h-4 w-4 text-[#4B5563]" />
              <span>Importer build.prop</span>
            </button>
            <input
              ref={targetFilesRef}
              type="file"
              multiple
              accept=".prop,.txt"
              className="hidden"
              onChange={(e) => {
                onImportTargetFiles(e.target.files);
                e.currentTarget.value = '';
              }}
            />
          </div>

          <div className="border-t border-[#F0F1F3] pt-4 space-y-3">
            <div>
              <div className="text-[14px] font-medium text-[#111827]">{target.name}</div>
              <div className="mt-0.5 text-[12px] text-[#6B7280] font-mono break-all">
                {target.path}
              </div>
            </div>

            <dl className="divide-y divide-[#F0F1F3] text-[13px]">
              <div className="py-2.5 flex items-start justify-between gap-4">
                <dt className="text-[#6B7280] shrink-0">Partitions chargées</dt>
                <dd className="font-mono text-[12.5px] text-[#111827] text-right">
                  {radar.partitionsPresent.map((p) => partLabels[p]).join(', ') || 'aucune'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Système détecté</dt>
                <dd className="text-[#111827] text-right">
                  {radar.detectedRomName ? `${radar.detectedRomName} ${radar.detectedRomVersion ?? ''}` : 'Custom ROM'}
                  {' · '}Android {radar.detectedAndroidVersion ?? '?'} (SDK {radar.detectedSdk ?? '?'})
                </dd>
              </div>
              <div className="py-2.5 flex items-start justify-between gap-4">
                <dt className="text-[#6B7280] shrink-0">Identité par partition</dt>
                <dd className="font-mono text-[12px] text-right space-y-0.5">
                  {radar.partitionsPresent.map((p) => {
                    const c = radar.codenamesByPartition[p];
                    const m = radar.modelsByPartition[p];
                    if (!c && !m) return null;
                    const isMismatch =
                      c && c.toLowerCase() !== profile.codename.toLowerCase();
                    const foundPath = target.buildPropPaths[p];
                    return (
                      <div key={p}>
                        <div className={isMismatch ? 'text-[#B45309] font-medium' : 'text-[#111827]'}>
                          {p}: {m ?? '?'} · {c ?? '?'}
                        </div>
                        {foundPath && (
                          <div className="text-[10.5px] text-[#9CA3AF] font-normal break-all">
                            {foundPath}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Occurrences d’identité</dt>
                <dd className="font-medium text-[#2563EB] tabular-nums">
                  {radar.identityHitsCount} ligne(s) trouvée(s)
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Clés Setup Wizard protégées</dt>
                <dd className="text-[#16A34A] font-medium tabular-nums inline-flex items-center gap-1.5">
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {radar.setupWizardKeysCount} verrouillée(s)
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Plateforme / arbre détecté</dt>
                <dd className="font-mono text-[#D97706] text-right">
                  {radar.detectedSocHint ?? 'non précisé'}
                  {radar.duplicateKeysCount > 0 ? ` · ${radar.duplicateKeysCount} doublon(s)` : ''}
                </dd>
              </div>
              {radar.detectedFingerprint && (
                <div className="py-2.5 flex flex-col gap-1">
                  <dt className="text-[#6B7280] flex items-center justify-between">
                    <span>Empreinte (Fingerprint)</span>
                    <span className="text-[12px] text-[#16A34A]">
                      {radar.isSpoofedFingerprint ? 'Spoof conservé intact' : 'Verrouillée'}
                    </span>
                  </dt>
                  <dd className="font-mono text-[11px] text-[#374151] [overflow-wrap:anywhere] leading-relaxed">
                    {radar.detectedFingerprint}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        {/* RIGHT COLUMN: BASE ROM + DEVICE TREE ZIP + PROFILE */}
        <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <h2 className="text-[16px] font-semibold text-[#111827]">
                2. Appareil de base ({profile.codename})
              </h2>
              <p className="mt-0.5 text-[13px] text-[#6B7280] truncate">
                Archive ZIP de Device Tree, ROM de base ou fiche appareil.
              </p>
            </div>
            <button
              type="button"
              onClick={onResetTucanaPreset}
              className="inline-flex items-center gap-1.5 text-[12.5px] text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5" />
              <span>Charger Tucana</span>
            </button>
          </div>

          {/* Interactive segmented tab selector */}
          <div className="flex items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
            <button
              type="button"
              onClick={() => setBaseTab('tree')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
                baseTab === 'tree'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <FileArchive className="h-3.5 w-3.5" />
              <span>Tree ZIP</span>
            </button>
            <button
              type="button"
              onClick={() => setBaseTab('rom')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
                baseTab === 'rom'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <HardDrive className="h-3.5 w-3.5" />
              <span>ROM de base</span>
            </button>
            <button
              type="button"
              onClick={() => setBaseTab('profile')}
              className={`flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
                baseTab === 'profile'
                  ? 'bg-white text-[#111827] shadow-xs'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              <Smartphone className="h-3.5 w-3.5" />
              <span>Fiche appareil</span>
            </button>
          </div>

          {/* TAB 1: DEVICE TREE ZIP (100% OFFLINE) */}
          {baseTab === 'tree' && (
            <div className="space-y-4">
              <div className="rounded-lg border border-dashed border-[#CBD5E1] bg-[#F8FAFC] p-4 space-y-3">
                <div className="space-y-1">
                  <div className="text-[13.5px] font-medium text-[#111827]">
                    Importer un ZIP de Device Tree (100 % hors-ligne)
                  </div>
                  <p className="text-[12.5px] text-[#6B7280] leading-relaxed">
                    Accepte un arbre seul (ex. <span className="font-mono text-[12px]">android_device_xiaomi_tucana-16.2.zip</span>) ou un ZIP regroupant plusieurs trees (<span className="font-mono text-[12px]">tucana</span> + <span className="font-mono text-[12px]">sm6150-common</span>). Analyse automatiquement <span className="font-mono text-[12px]">.mk</span>, <span className="font-mono text-[12px]">.prop</span>, <span className="font-mono text-[12px]">lineage.dependencies</span>, <span className="font-mono text-[12px]">board-info.txt</span> et les overlays <span className="font-mono text-[12px]">Settings</span>.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2.5">
                  <button
                    type="button"
                    onClick={() => treeZipRef.current?.click()}
                    disabled={isFetchingTree}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:opacity-50 cursor-pointer"
                  >
                    <FileArchive className="h-4 w-4" />
                    <span>{isFetchingTree ? 'Extraction…' : 'Choisir un fichier .zip'}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => localTreeRef.current?.click()}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                  >
                    <Upload className="h-4 w-4 text-[#4B5563]" />
                    <span>Importer .mk / .prop</span>
                  </button>
                  <input
                    ref={treeZipRef}
                    type="file"
                    accept=".zip,application/zip"
                    className="hidden"
                    onChange={(e) => {
                      onImportTreeZip(e.target.files);
                      e.currentTarget.value = '';
                    }}
                  />
                  <input
                    ref={localTreeRef}
                    type="file"
                    multiple
                    accept=".mk,.prop,.txt,.xml,.dependencies"
                    className="hidden"
                    onChange={(e) => {
                      onImportLocalTreeFiles(e.target.files);
                      e.currentTarget.value = '';
                    }}
                  />
                </div>
              </div>

              <details className="text-[12.5px] text-[#6B7280]">
                <summary className="cursor-pointer hover:text-[#111827] select-none">
                  Ou lire un dépôt GitHub en ligne (optionnel)
                </summary>
                <div className="mt-2.5 flex flex-col sm:flex-row gap-2">
                  <input
                    id="dt-github-url"
                    type="url"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="https://github.com/LineageOS/android_device_xiaomi_tucana"
                    className="flex-1 min-w-0 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] font-mono text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onFetchGithubTree(repoUrl)}
                    disabled={isFetchingTree || !repoUrl.trim()}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-[#F8F9FB] px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#EEF2F6] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="h-3.5 w-3.5 text-[#2563EB]" />
                    <span>Lire</span>
                  </button>
                </div>
              </details>

              <div className="border-t border-[#F0F1F3] pt-4 space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium text-[#111827] truncate">{profile.sourceLabel}</span>
                  <span className="font-mono text-[12px] text-[#6B7280] shrink-0">
                    {profile.socPlatform}
                  </span>
                </div>
                {profile.commonTreeRepo && (
                  <div className="text-[12px] text-[#4B5563] font-mono break-all">
                    Commun : {profile.commonTreeRepo.replace('https://github.com/', '')}
                  </div>
                )}
                {profile.settingsOverlays && profile.settingsOverlays.length > 0 && (
                  <div className="text-[12px] text-[#B45309] font-mono break-all">
                    Overlay Settings : {profile.settingsOverlays.join(', ')}
                  </div>
                )}
                {profile.rroOverlays && profile.rroOverlays.length > 0 && (
                  <div className="text-[12px] text-[#4B5563] font-mono break-all">
                    RRO : {profile.rroOverlays.join(', ')}
                  </div>
                )}
                {profile.notes.length > 0 && (
                  <ul className="space-y-1.5 pt-1 text-[12.5px] text-[#4B5563] leading-relaxed">
                    {profile.notes.map((n, i) => (
                      <li key={i} className="flex gap-2">
                        <span className="text-[#9CA3AF] select-none">·</span>
                        <span>{n}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
          )}

          {/* TAB 2: BASE ROM */}
          {baseTab === 'rom' && (
            <div className="space-y-4">
              <p className="text-[13px] text-[#4B5563] leading-relaxed">
                Chargez une ROM de base (dossier MIO Kitchen ou fichiers <span className="font-mono">build.prop</span>). Ses valeurs d’identité et de matériel complètent automatiquement le Device Tree, sans jamais écraser les clés critiques d’Android cible.
              </p>

              <div className="flex flex-wrap items-center gap-2.5">
                {isDesktop && (
                  <button
                    type="button"
                    onClick={onPickBaseDir}
                    disabled={isSyncingBase}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-50 cursor-pointer"
                  >
                    <FolderOpen className="h-4 w-4 text-[#2563EB]" />
                    <span>{isSyncingBase ? 'Lecture…' : 'Ouvrir dossier Base MIO'}</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => baseFilesRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-[#4B5563]" />
                  <span>Importer build.prop Base</span>
                </button>
                <input
                  ref={baseFilesRef}
                  type="file"
                  multiple
                  accept=".prop,.txt"
                  className="hidden"
                  onChange={(e) => {
                    onImportBaseFiles(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
                {baseRom && (
                  <button
                    type="button"
                    onClick={onClearBaseRom}
                    className="text-[12.5px] text-[#6B7280] hover:text-[#DC2626] cursor-pointer"
                  >
                    Retirer
                  </button>
                )}
              </div>

              {baseRom ? (
                <dl className="border-t border-[#F0F1F3] pt-3 divide-y divide-[#F0F1F3] text-[13px]">
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#6B7280]">ROM chargée</dt>
                    <dd className="font-medium text-[#111827]">{baseRom.name}</dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#6B7280]">Partitions lues</dt>
                    <dd className="font-mono text-[#111827]">
                      {Object.keys(baseRom.rawBuildProps).join(', ')}
                    </dd>
                  </div>
                  <div className="py-2 flex items-center justify-between gap-4">
                    <dt className="text-[#6B7280]">Chemin</dt>
                    <dd className="font-mono text-[12px] text-[#6B7280] truncate max-w-[260px]">
                      {baseRom.path}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="border-t border-[#F0F1F3] pt-3 text-[12.5px] text-[#6B7280]">
                  Aucune ROM de base chargée pour le moment. Le profil vérifié <strong>{profile.model} ({profile.codename})</strong> fournit déjà toutes les données essentielles.
                </p>
              )}
            </div>
          )}

          {/* TAB 3: EDITABLE DEVICE PROFILE */}
          {baseTab === 'profile' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-[13px]">
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">Nom de code (device)</span>
                  <input
                    type="text"
                    value={profile.codename}
                    onChange={(e) =>
                      onUpdateProfile({
                        codename: e.target.value,
                        flavor: `${e.target.value || 'device'}-user`,
                      })
                    }
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 font-mono text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">Modèle affiché</span>
                  <input
                    type="text"
                    value={profile.model}
                    onChange={(e) => onUpdateProfile({ model: e.target.value })}
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">Marque (brand)</span>
                  <input
                    type="text"
                    value={profile.brand}
                    onChange={(e) =>
                      onUpdateProfile({ brand: e.target.value, manufacturer: e.target.value })
                    }
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">Flavor de compilation</span>
                  <input
                    type="text"
                    value={profile.flavor}
                    onChange={(e) => onUpdateProfile({ flavor: e.target.value })}
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 font-mono text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">Netflix BSP (optionnel)</span>
                  <input
                    type="text"
                    value={profile.netflixBspRev ?? ''}
                    onChange={(e) => onUpdateProfile({ netflixBspRev: e.target.value })}
                    placeholder="Q6150-17263-1"
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 font-mono text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1">
                  <span className="text-[12px] font-medium text-[#4B5563]">DPI écran (optionnel)</span>
                  <input
                    type="text"
                    value={profile.lcdDensity ?? ''}
                    onChange={(e) => onUpdateProfile({ lcdDensity: e.target.value })}
                    placeholder="440"
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 font-mono text-[13px] text-[#111827]"
                  />
                </label>
                <label className="space-y-1 sm:col-span-2">
                  <span className="text-[12px] font-medium text-[#4B5563]">Mainteneur / « Who’s to blame » (optionnel)</span>
                  <input
                    type="text"
                    value={profile.maintainer ?? ''}
                    onChange={(e) => onUpdateProfile({ maintainer: e.target.value })}
                    placeholder="ex. Daniel (laisse ro.lunaris.maintainer intact si vide)"
                    className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 text-[13px] text-[#111827]"
                  />
                </label>
              </div>
              <label className="block space-y-1 text-[13px]">
                <span className="text-[12px] font-medium text-[#4B5563]">Build description (optionnel)</span>
                <input
                  type="text"
                  value={profile.buildDescription}
                  onChange={(e) => onUpdateProfile({ buildDescription: e.target.value })}
                  className="w-full rounded-lg border border-[#D1D5DB] px-3 py-1.5 font-mono text-[12px] text-[#111827]"
                />
              </label>

              {jsonError && (
                <p className="text-[12.5px] text-[#DC2626]">{jsonError}</p>
              )}

              <div className="flex flex-wrap items-center gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleExportProfile}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Exporter JSON</span>
                </button>
                <button
                  type="button"
                  onClick={() => profileJsonRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  <Upload className="h-3.5 w-3.5" />
                  <span>Importer JSON</span>
                </button>
                <input
                  ref={profileJsonRef}
                  type="file"
                  accept=".json"
                  className="hidden"
                  onChange={(e) => {
                    handleProfileImport(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
              </div>
            </div>
          )}
        </section>
      </div>

      {/* DIAGNOSTIC: WHY "MI 9T" CAN STILL APPEAR IN ABOUT PHONE */}
      {showAboutPhoneAudit && (
        <section className="bg-[#FFFBEB] border border-[#FDE68A] rounded-xl p-5 space-y-3">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
            <div className="space-y-2 text-[13px] text-[#78350F] leading-relaxed">
              <h2 className="text-[14.5px] font-semibold text-[#92400E]">
                {hasLibinitOverride
                  ? `Cause confirmée : ${target.libinitInfo?.binaryPath ?? '/system/bin/init'} (libinit) écrase vos build.prop en RAM`
                  : radar.residualModels.length > 0
                    ? `Pourquoi « ${radar.residualModels[0]} » (ou un autre nom) peut encore s’afficher dans À propos`
                    : 'Pourquoi l’ancien nom du téléphone peut encore s’afficher dans À propos'}
              </h2>
              <ul className="space-y-1.5">
                {hasLibinitOverride && (
                  <li>
                    <strong>Override <span className="font-mono">libinit</span> détecté dans <span className="font-mono">{target.libinitInfo?.binaryPath ?? '/system/bin/init'}</span> :</strong>{' '}
                    chaînes codées en dur{' '}
                    <span className="font-mono text-[12px]">
                      {target.libinitInfo?.foundStrings.join(', ') || 'identités matériel'}
                    </span>
                    . Même lorsque tous les <span className="font-mono">build.prop</span> disent <span className="font-mono">{profile.model}</span>, <span className="font-mono">init</span> les réécrit en mémoire à chaque démarrage. Pour corriger directement le système déballé sans Magisk ni remplacer le binaire, utilisez le <strong>patcher à taille strictement identique</strong> dans <strong>3. Diff &amp; Sortie</strong>.
                  </li>
                )}
                {hasResidualIdentity && (
                  <li>
                    <strong>Identité résiduelle détectée dans vos build.prop :</strong>{' '}
                    <span className="font-mono">
                      {[...radar.residualModels, ...radar.residualCodenames].join(' · ')}
                    </span>
                    . Passez à l’étape <strong>Plan chirurgical</strong> pour aligner automatiquement les lignes restantes (notamment <span className="font-mono">system_dlkm</span>).
                  </li>
                )}
                {radar.missingAuditPartitions.length > 0 && (
                  <li>
                    <strong>Partitions non inspectées :</strong>{' '}
                    <span className="font-mono">{radar.missingAuditPartitions.join(', ')}</span>.
                    Dans Android, <span className="font-mono">odm</span>, <span className="font-mono">vendor</span> et <span className="font-mono">vendor_dlkm</span> sont souvent lues <em>avant</em> <span className="font-mono">system</span> (un <span className="font-mono">ro.product.vendor.model</span> ou <span className="font-mono">marketname</span> y affiche le nom du téléphone).
                  </li>
                )}
                {profile.settingsOverlays && profile.settingsOverlays.length > 0 && (
                  <li>
                    <strong>Overlay Paramètres repéré dans le Device Tree :</strong>{' '}
                    <span className="font-mono text-[12px]">
                      {profile.settingsOverlays.join(', ')}
                    </span>
                    . Sur Lunaris / LineageOS, le nom commercial dans <em>À propos</em> provient souvent de ce fichier XML compilé en APK d’overlay (dans <span className="font-mono">product/overlay/</span> ou <span className="font-mono">system_ext/overlay/</span>), même si tous les <span className="font-mono">build.prop</span> disent <span className="font-mono">{profile.model}</span>.
                  </li>
                )}
                {radar.overlayApks.length > 0 && (
                  <li>
                    <strong>APK d’overlay trouvés dans la cible :</strong>{' '}
                    <span className="font-mono text-[12px]">
                      {radar.overlayApks.slice(0, 6).join(', ')}
                      {radar.overlayApks.length > 6 ? ` (+${radar.overlayApks.length - 6})` : ''}
                    </span>
                  </li>
                )}
              </ul>
            </div>
          </div>
        </section>
      )}

      {/* QUIET ESSENTIALS STRIP FOR ACTIVE PROFILE */}
      <section className="bg-white border border-[#E5E7EB] rounded-xl px-6 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-[13px] text-[#4B5563]">
          <span className="font-semibold text-[#111827]">Données actives :</span>{' '}
          <span>{profile.brand} {profile.model}</span>
          <span aria-hidden="true" className="mx-2 text-[#D1D5DB]">·</span>
          <span className="font-mono text-[#111827]">{profile.codename}</span>
          {profile.modelCode && (
            <>
              <span aria-hidden="true" className="mx-2 text-[#D1D5DB]">·</span>
              <span className="font-mono">{profile.modelCode}</span>
            </>
          )}
          {profile.socMarketing && (
            <>
              <span aria-hidden="true" className="mx-2 text-[#D1D5DB]">·</span>
              <span>{profile.socMarketing}</span>
            </>
          )}
          {profile.netflixBspRev && (
            <>
              <span aria-hidden="true" className="mx-2 text-[#D1D5DB]">·</span>
              <span className="font-mono">BSP {profile.netflixBspRev}</span>
            </>
          )}
        </div>
        <div className="text-[12.5px] text-[#6B7280] shrink-0">
          Format original 100 % préservé
        </div>
      </section>
    </div>
  );
}
