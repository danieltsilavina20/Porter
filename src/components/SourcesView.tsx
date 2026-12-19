import { useRef, useState } from 'react';
import {
  ArrowRight,
  Download,
  ExternalLink,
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
  onPickTargetDir: () => void;
  onImportTargetFiles: (files: FileList | null) => void;
  onResetTargetPreset: () => void;
  onPickBaseDir: () => void;
  onImportBaseFiles: (files: FileList | null) => void;
  onClearBaseRom: () => void;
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
  onPickTargetDir,
  onImportTargetFiles,
  onResetTargetPreset,
  onPickBaseDir,
  onImportBaseFiles,
  onClearBaseRom,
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
    mi_ext: 'mi_ext',
  };

  return (
    <div className="space-y-8">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#111827]">
            Sources &amp; diagnostic initial
          </h1>
          <p className="mt-1.5 text-[14px] text-[#4B5563] max-w-2xl leading-relaxed">
            Chargez les <span className="font-mono text-[13px]">build.prop</span> de votre ROM cible, puis combinez librement une ROM de base, un Device Tree GitHub et votre fiche appareil.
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

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
        {/* LEFT COLUMN: TARGET ROM */}
        <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between gap-4">
            <div>
              <h2 className="text-[16px] font-semibold text-[#111827]">
                1. ROM cible (à modifier)
              </h2>
              <p className="mt-0.5 text-[13px] text-[#6B7280]">
                Dossier MIO Kitchen ou fichiers <span className="font-mono">build.prop</span> seuls.
              </p>
            </div>
            {target.sourceType !== 'preset' && (
              <button
                type="button"
                onClick={onResetTargetPreset}
                className="text-[12.5px] text-[#6B7280] hover:text-[#111827] cursor-pointer whitespace-nowrap"
              >
                Exemple raphael
              </button>
            )}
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
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Partitions chargées</dt>
                <dd className="font-mono text-[#111827]">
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
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Identité actuelle trouvée</dt>
                <dd className="font-mono text-[#111827] text-right">
                  {radar.detectedModel ?? '—'} · {radar.detectedCodename ?? '—'}
                </dd>
              </div>
              <div className="py-2.5 flex items-center justify-between gap-4">
                <dt className="text-[#6B7280]">Occurrences à adapter</dt>
                <dd className="font-medium text-[#2563EB] tabular-nums">
                  {radar.identityHitsCount} ligne(s) d’identité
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
                  {radar.duplicateKeysCount > 0 ? ` · ${radar.duplicateKeysCount} doublon(s) préservé(s)` : ''}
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
                  <dd className="font-mono text-[11.5px] text-[#374151] break-all">
                    {radar.detectedFingerprint}
                  </dd>
                </div>
              )}
            </dl>
          </div>
        </section>

        {/* RIGHT COLUMN: BASE ROM + DEVICE TREE + PROFILE */}
        <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
            <div>
              <h2 className="text-[16px] font-semibold text-[#111827]">
                2. Appareil de base ({profile.codename})
              </h2>
              <p className="mt-0.5 text-[13px] text-[#6B7280]">
                Combinez une ROM de base, un Device Tree GitHub et la fiche appareil.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onResetTucanaPreset();
                setRepoUrl('https://github.com/LineageOS/android_device_xiaomi_tucana');
              }}
              className="inline-flex items-center gap-1.5 text-[12.5px] text-[#2563EB] hover:text-[#1D4ED8] cursor-pointer whitespace-nowrap"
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
              <GitBranch className="h-3.5 w-3.5" />
              <span>Device Tree</span>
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

          {/* TAB 1: DEVICE TREE */}
          {baseTab === 'tree' && (
            <div className="space-y-4">
              <div className="space-y-2">
                <label
                  htmlFor="dt-github-url"
                  className="block text-[12.5px] font-medium text-[#374151]"
                >
                  Lien GitHub du Device Tree (lit automatiquement le dépôt <span className="font-mono">*-common</span>)
                </label>
                <div className="flex flex-col sm:flex-row gap-2">
                  <input
                    id="dt-github-url"
                    type="url"
                    value={repoUrl}
                    onChange={(e) => setRepoUrl(e.target.value)}
                    placeholder="https://github.com/LineageOS/android_device_xiaomi_tucana"
                    className="flex-1 min-w-0 rounded-lg border border-[#D1D5DB] bg-white px-3 py-2 text-[13px] font-mono text-[#111827] focus:border-[#2563EB] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => onFetchGithubTree(repoUrl)}
                    disabled={isFetchingTree || !repoUrl.trim()}
                    className="inline-flex items-center justify-center gap-2 rounded-lg border border-[#D1D5DB] bg-[#F8F9FB] px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#EEF2F6] disabled:opacity-50 whitespace-nowrap cursor-pointer"
                  >
                    <GitBranch className="h-4 w-4 text-[#2563EB]" />
                    <span>{isFetchingTree ? 'Lecture…' : 'Lire le dépôt'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => localTreeRef.current?.click()}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#D1D5DB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
                >
                  <Upload className="h-4 w-4 text-[#4B5563]" />
                  <span>Importer .mk / .prop locaux</span>
                </button>
                <input
                  ref={localTreeRef}
                  type="file"
                  multiple
                  accept=".mk,.prop,.txt"
                  className="hidden"
                  onChange={(e) => {
                    onImportLocalTreeFiles(e.target.files);
                    e.currentTarget.value = '';
                  }}
                />
                {profile.sourceUrl && (
                  <a
                    href={profile.sourceUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1.5 text-[12.5px] text-[#2563EB] hover:underline"
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    <span>Ouvrir sur GitHub</span>
                  </a>
                )}
              </div>

              <div className="border-t border-[#F0F1F3] pt-4 space-y-2.5 text-[13px]">
                <div className="flex items-center justify-between gap-4">
                  <span className="font-medium text-[#111827]">{profile.sourceLabel}</span>
                  <span className="font-mono text-[12px] text-[#6B7280]">{profile.socPlatform}</span>
                </div>
                {profile.commonTreeRepo && (
                  <div className="text-[12px] text-[#4B5563] font-mono break-all">
                    Commun : {profile.commonTreeRepo.replace('https://github.com/', '')}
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
