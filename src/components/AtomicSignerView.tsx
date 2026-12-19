import { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FolderOpen,
  KeyRound,
  ScanSearch,
  ShieldAlert,
  Upload,
} from 'lucide-react';
import {
  ApexTarget,
  KeystoreBundle,
  OutputMode,
  RomProject,
  SignerConfig,
  SignerDiagnosticsSummary,
  SigningCluster,
  VbmetaTarget,
} from '../types/myporter';
import {
  detectSharedUidConflicts,
  parsePortableKeyFile,
  patchMacPermissionsXml,
  serializePortableKeyFile,
} from '../engine/signerEngine';
import { downloadTextFile, formatShortHex } from '../utils/download';

export interface SignerApplyResult {
  status: 'ok' | 'tools-missing' | 'preview';
  outputMode: OutputMode;
  outputDir: string;
  backupDir?: string | null;
  signedOk: number;
  signedFailed: number;
  preservedCount: number;
  macReplacements: number;
  vbmetaPatched: number;
  error?: string;
}

interface AtomicSignerViewProps {
  keystore: KeystoreBundle | null;
  clusters: SigningCluster[];
  apexTargets: ApexTarget[];
  vbmetaTargets: VbmetaTarget[];
  config: SignerConfig;
  targetProject: RomProject | null;
  outputMode: OutputMode;
  onChangeOutputMode: (mode: OutputMode) => void;
  diagSummary?: SignerDiagnosticsSummary | null;
  lastApplyResult?: SignerApplyResult | null;
  onOpenFolder?: (dirPath: string) => void;
  onGenerateKeystore: (bundleName: string) => void;
  onLoadKeystore: (bundle: KeystoreBundle) => void;
  onToggleAutoLoadKey: (enabled: boolean) => void;
  onUpdateClusterResolution: (
    clusterId: string,
    resolution: SigningCluster['resolution']
  ) => void;
  onToggleApexAction: (id: string) => void;
  onUpdateConfig: (patch: Partial<SignerConfig>) => void;
  onDiagnoseKeys: () => void;
  isDiagnosingKeys?: boolean;
  isSigning?: boolean;
  onRunAtomicSign: () => void;
  onLog: (level: 'info' | 'ok' | 'warn' | 'error', module: string, message: string) => void;
}

type SignerTab = 'keystore' | 'clusters' | 'apex' | 'mac' | 'vbmeta';

export function AtomicSignerView({
  keystore,
  clusters,
  apexTargets,
  vbmetaTargets,
  config,
  targetProject,
  outputMode,
  onChangeOutputMode,
  diagSummary,
  lastApplyResult,
  onOpenFolder,
  onGenerateKeystore,
  onLoadKeystore,
  onToggleAutoLoadKey,
  onUpdateClusterResolution,
  onToggleApexAction,
  onUpdateConfig,
  onDiagnoseKeys,
  isDiagnosingKeys = false,
  isSigning = false,
  onRunAtomicSign,
  onLog,
}: AtomicSignerViewProps) {
  const [tab, setTab] = useState<SignerTab>('keystore');
  const [bundleName, setBundleName] = useState('myporter_aosp_vermeer');
  const fileInputRef = useRef<HTMLInputElement>(null);

  const sharedUidConflicts = useMemo(() => detectSharedUidConflicts(clusters), [clusters]);

  const macPreview = useMemo(() => {
    const rawMap = targetProject?.rawMacPermissions ?? {};
    const keys = keystore?.keys ?? [];
    return Object.entries(rawMap).map(([filePath, xml]) => {
      const { patchedXml, replacements } = patchMacPermissionsXml(xml, keys);
      return { filePath, originalXml: xml, patchedXml, replacements };
    });
  }, [targetProject, keystore]);

  const totalMacReplacements = macPreview.reduce((sum, f) => sum + f.replacements, 0);

  const handleImportKeyFile = async (files: FileList | null) => {
    const file = files?.[0];
    if (!file) return;
    try {
      const raw = await file.text();
      const parsed = parsePortableKeyFile(raw);
      onLoadKeystore(parsed);
      onLog('ok', 'Atomic signer', `Trousseau portable ${file.name} chargé sans mot de passe.`);
    } catch (err) {
      onLog(
        'error',
        'Atomic signer',
        `Fichier .key invalide : ${err instanceof Error ? err.message : String(err)}`
      );
    }
  };

  const handleExportKeyFile = () => {
    if (!keystore) return;
    downloadTextFile(
      keystore.fileName,
      serializePortableKeyFile(keystore),
      'application/json;charset=utf-8'
    );
    onLog('ok', 'Atomic signer', `Trousseau exporté : ${keystore.fileName} (ne jamais commiter).`);
  };

  const TABS: Array<{ id: SignerTab; label: string }> = [
    { id: 'keystore', label: 'Trousseau .key' },
    { id: 'clusters', label: 'Clusters APK / JAR' },
    { id: 'apex', label: 'APEX / CAPEX' },
    { id: 'mac', label: 'mac_permissions.xml' },
    { id: 'vbmeta', label: 'VBMeta' },
  ];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">
            Atomic signer
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Reconstruit la chaîne de confiance cryptographique en parallèle : trousseau AOSP portable <span className="font-mono">.key</span> sans mot de passe, clusterisation <span className="font-mono">sharedUserId</span>, <span className="font-mono">zipalign -P 16</span>, APEX/CAPEX, <span className="font-mono">*_mac_permissions.xml</span> et <span className="font-mono">vbmeta*.img</span>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setTab('clusters');
              onDiagnoseKeys();
            }}
            disabled={isDiagnosingKeys || !targetProject}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <ScanSearch className="h-4 w-4 text-[#2563EB]" />
            <span>{isDiagnosingKeys ? 'Scan des clés…' : 'Diagnostiquer les clés'}</span>
          </button>
          <select
            value={outputMode}
            onChange={(e) => onChangeOutputMode(e.target.value as OutputMode)}
            aria-label="Destination des fichiers re-signés"
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151]"
          >
            <option value="out">Sortie : Miroir OUT (MIO Kitchen)</option>
            <option value="target">Sortie : Sur place (+ sauvegarde)</option>
          </select>
          <button
            type="button"
            onClick={onRunAtomicSign}
            disabled={!keystore || sharedUidConflicts.length > 0 || isSigning}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] whitespace-nowrap shrink-0"
          >
            <KeyRound className="h-4 w-4" />
            <span>{isSigning ? 'Signature…' : 'Exécuter Atomic Sign'}</span>
          </button>
        </div>
      </div>

      {lastApplyResult && (
        <div
          className={`rounded-xl border px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] ${
            lastApplyResult.status === 'tools-missing' || lastApplyResult.signedFailed > 0
              ? 'bg-[#FEF2F2] border-[#FECACA] text-[#991B1B]'
              : 'bg-[#F0FDF4] border-[#BBF7D0] text-[#166534]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {lastApplyResult.status === 'tools-missing' || lastApplyResult.signedFailed > 0 ? (
              <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5 text-[#DC2626]" />
            ) : (
              <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#16A34A]" />
            )}
            <div>
              <div className="font-semibold">
                {lastApplyResult.status === 'tools-missing'
                  ? 'Outils de signature absents'
                  : lastApplyResult.status === 'preview'
                    ? 'Aperçu prêt (mode navigateur)'
                    : `${lastApplyResult.signedOk} archive(s) re-signée(s) · ${lastApplyResult.preservedCount} préservée(s) (hors chaîne)`}
              </div>
              {lastApplyResult.error ? (
                <div className="text-[12px] mt-0.5">{lastApplyResult.error}</div>
              ) : (
                <div className="text-[12px] mt-0.5">
                  mac_permissions.xml : {lastApplyResult.macReplacements} remplacement(s) · VBMeta : {lastApplyResult.vbmetaPatched} patché(s) · Échecs : {lastApplyResult.signedFailed}
                </div>
              )}
              <div className="font-mono text-[11.5px] mt-0.5 break-all">
                {lastApplyResult.outputDir}
              </div>
              {lastApplyResult.backupDir && (
                <div className="font-mono text-[11.5px] mt-0.5 break-all">
                  Sauvegarde : {lastApplyResult.backupDir}
                </div>
              )}
            </div>
          </div>
          {onOpenFolder && lastApplyResult.status !== 'preview' && (
            <button
              type="button"
              onClick={() => onOpenFolder(lastApplyResult.outputDir)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-current/25 bg-white px-3.5 py-1.5 text-[12.5px] font-medium hover:bg-white/80 shrink-0"
            >
              <FolderOpen className="h-3.5 w-3.5" />
              <span>Ouvrir le dossier</span>
            </button>
          )}
        </div>
      )}

      {diagSummary && (
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-3 flex flex-wrap items-center gap-x-6 gap-y-2 text-[12.5px] text-[#4B5563]">
          <span>
            <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.scannedArchives}</strong> archive(s) analysée(s)
          </span>
          <span>
            <strong className="text-[#2563EB] font-mono tabular-nums">{diagSummary.trustChainGroups}</strong> groupe(s) dans la chaîne de confiance
          </span>
          <span>
            <strong className="text-[#16A34A] font-mono tabular-nums">{diagSummary.standaloneGroups}</strong> hors chaîne (préservés)
          </span>
          <span>
            <strong className="text-[#D97706] font-mono tabular-nums">{diagSummary.vendorCollisionCount}</strong> partagé(s) vendor Base
          </span>
          <span>
            <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.macSignaturesFound}</strong> signature(s) dans mac_permissions.xml
          </span>
        </div>
      )}

      {sharedUidConflicts.length > 0 && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#991B1B]">
          <ShieldAlert className="h-4 w-4 shrink-0 mt-0.5" />
          <span>
            <strong>Conflit sharedUserId inter-partitions détecté :</strong>{' '}
            {sharedUidConflicts.map((c) => `${c.mappedKeyRole} (${c.sharedUserId})`).join(', ')}{' '}
            partage une signature avec le vendor conservé de BASE. Ouvrez « Clusters APK / JAR » pour synchroniser <span className="font-mono">vendor_mac_permissions.xml</span> ou préserver la clé d’origine.
          </span>
        </div>
      )}

      <div className="flex items-center gap-1 p-1 bg-[#E5E7EB]/60 rounded-xl w-fit max-w-full overflow-x-auto">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-3.5 py-1.5 text-[12.5px] font-medium rounded-lg whitespace-nowrap shrink-0 ${
              tab === t.id
                ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'text-[#4B5563] hover:text-[#111827]'
            }`}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'keystore' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-6">
          <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4">
            <div className="space-y-1">
              <h2 className="text-[16px] font-semibold font-mono text-[#111827]">
                generate_or_load_keystore()
              </h2>
              <p className="text-[13px] text-[#6B7280]">
                Crée ou recharge automatiquement les 6 clés AOSP (<span className="font-mono">platform, shared, media, networkstack, releasekey, sdk_sandbox</span>) dans un fichier portable <span className="font-mono">.key</span> sans mot de passe.
              </p>
            </div>

            <input
              ref={fileInputRef}
              type="file"
              accept=".key,.json"
              onChange={(e) => {
                void handleImportKeyFile(e.target.files);
                e.target.value = '';
              }}
              className="hidden"
              aria-label="Importer un fichier keystore .key"
            />

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              <input
                type="text"
                value={bundleName}
                onChange={(e) => setBundleName(e.target.value)}
                aria-label="Nom du fichier trousseau .key"
                placeholder="Nom du trousseau"
                className="w-48 rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[13px] font-mono text-[#111827]"
              />
              <button
                type="button"
                onClick={() => onGenerateKeystore(bundleName)}
                className="inline-flex items-center gap-2 rounded-lg border border-[#2563EB]/30 bg-[#EFF6FF] px-4 py-2 text-[13px] font-medium text-[#1D4ED8] hover:bg-[#DBEAFE] whitespace-nowrap shrink-0"
              >
                <KeyRound className="h-4 w-4" />
                <span>Générer .key</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
              >
                <Upload className="h-4 w-4" />
                <span>Charger .key</span>
              </button>
              {keystore && (
                <button
                  type="button"
                  onClick={handleExportKeyFile}
                  className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0"
                >
                  <Download className="h-4 w-4" />
                  <span>Télécharger</span>
                </button>
              )}
            </div>
          </div>

          <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-4 py-3 flex items-start gap-2.5 text-[12.5px] text-[#92400E]">
            <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
            <span>
              Le fichier <span className="font-mono">.key</span> portable fonctionne sans mot de passe pour simplifier vos portages. Sur Ubuntu, il est protégé en <span className="font-mono">chmod 0600</span> et exclu par <span className="font-mono">.gitignore</span> : ne le partagez jamais publiquement.
            </span>
          </div>

          {!keystore ? (
            <div className="py-8 text-center text-[13px] text-[#6B7280] border border-dashed border-[#D1D5DB] rounded-xl">
              Aucun trousseau chargé. Cliquez sur « Générer .key » pour créer instantanément les 6 clés AOSP portables.
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 text-[12.5px] text-[#4B5563]">
                <div>
                  Fichier actif :{' '}
                  <span className="font-mono font-semibold text-[#111827]">
                    {keystore.filePath}
                  </span>{' '}
                  · mode <span className="font-mono">{keystore.unixMode}</span> · sans mot de passe
                </div>
                <label className="inline-flex items-center gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={keystore.autoLoadOnStart}
                    onChange={(e) => onToggleAutoLoadKey(e.target.checked)}
                    className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                  />
                  <span>Charger automatiquement à l’ouverture</span>
                </label>
              </div>

              <div className="overflow-x-auto border border-[#E5E7EB] rounded-lg">
                <table className="w-full text-left border-collapse text-[12.5px]">
                  <thead>
                    <tr className="bg-[#F8F9FB] border-b border-[#E5E7EB] text-[#6B7280] font-medium">
                      <th className="py-2.5 px-4">Rôle AOSP</th>
                      <th className="py-2.5 px-4">Algorithme</th>
                      <th className="py-2.5 px-4">Ancienne empreinte (Hex)</th>
                      <th className="py-2.5 px-4">Nouvelle empreinte (Hex)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#F3F4F6] font-mono">
                    {keystore.keys.map((k) => (
                      <tr key={k.role} className="hover:bg-[#FAFBFD]">
                        <td className="py-2.5 px-4 font-semibold text-[#111827]">{k.role}</td>
                        <td className="py-2.5 px-4 text-[#4B5563]">{k.algorithm}</td>
                        <td className="py-2.5 px-4 text-[#6B7280]">
                          {formatShortHex(k.oldHexFingerprint)}
                        </td>
                        <td className="py-2.5 px-4 text-[#2563EB]">
                          {formatShortHex(k.newHexFingerprint)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </section>
      )}

      {tab === 'clusters' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold font-mono text-[#111827]">
                cluster_and_resign_apks()
              </h2>
              <p className="text-[12.5px] text-[#6B7280] mt-0.5">
                Regroupement par certificat d’origine + exécution parallèle zipalign -P 16 et apksigner.jar (v1/v2/v3).
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-[#374151]">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enableZipalign16k}
                  onChange={(e) => onUpdateConfig({ enableZipalign16k: e.target.checked })}
                  className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                />
                <span>zipalign -P 16</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={config.enableV1V2V3}
                  onChange={(e) => onUpdateConfig({ enableV1V2V3: e.target.checked })}
                  className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                />
                <span>Schémas v1/v2/v3</span>
              </label>
              <label className="inline-flex items-center gap-2">
                <span>Workers</span>
                <select
                  value={config.parallelWorkers}
                  onChange={(e) => onUpdateConfig({ parallelWorkers: Number(e.target.value) })}
                  className="rounded-md border border-[#E5E7EB] bg-white px-2 py-1 font-mono text-[12px]"
                >
                  {[2, 4, 8, 12, 16].map((n) => (
                    <option key={n} value={n}>
                      {n}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </div>

          <div className="divide-y divide-[#F3F4F6]">
            {clusters.map((cluster) => (
              <div key={cluster.id} className="px-6 py-4 space-y-2.5">
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                  <div>
                    <div className="flex flex-wrap items-center gap-2 text-[13px]">
                      <span className="font-mono font-semibold text-[#111827]">
                        Clé {cluster.mappedKeyRole}
                      </span>
                      <span
                        className={`text-[11.5px] font-medium ${
                          cluster.trustScope === 'standalone'
                            ? 'text-[#16A34A]'
                            : cluster.trustScope === 'vendor_shared'
                              ? 'text-[#D97706]'
                              : 'text-[#2563EB]'
                        }`}
                      >
                        {cluster.trustScope === 'standalone'
                          ? 'Hors chaîne (préservée)'
                          : cluster.trustScope === 'vendor_shared'
                            ? 'Partagée vendor Base'
                            : 'Chaîne de confiance'}
                      </span>
                      <span className="text-[11.5px] font-mono text-[#6B7280]">
                        SHA-256 : {formatShortHex(cluster.certFingerprint)}
                      </span>
                      {cluster.sharedUserId && (
                        <>
                          <span aria-hidden="true" className="text-[#D1D5DB]">
                            ·
                          </span>
                          <span className="font-mono text-[#4B5563]">{cluster.sharedUserId}</span>
                        </>
                      )}
                      <span aria-hidden="true" className="text-[#D1D5DB]">
                        ·
                      </span>
                      <span className="text-[#111827] font-medium tabular-nums">
                        {cluster.packages.length} app(s)
                      </span>
                      <span aria-hidden="true" className="text-[#D1D5DB]">
                        ·
                      </span>
                      <span className="text-[#6B7280] font-mono">
                        {cluster.partitions.join(', ')}
                      </span>
                    </div>
                    {cluster.trustReason && (
                      <p className="mt-1 text-[12px] text-[#374151]">{cluster.trustReason}</p>
                    )}
                    <p className="mt-1 text-[12px] font-mono text-[#6B7280] break-all">
                      {cluster.packages.slice(0, 12).join(', ')}
                      {cluster.packages.length > 12 ? ` … (+${cluster.packages.length - 12} autres)` : ''}
                    </p>
                  </div>

                  <select
                    value={cluster.resolution}
                    onChange={(e) =>
                      onUpdateClusterResolution(
                        cluster.id,
                        e.target.value as SigningCluster['resolution']
                      )
                    }
                    aria-label={`Stratégie de signature pour ${cluster.mappedKeyRole}`}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] text-[#111827] shrink-0"
                  >
                    <option value="sync_vendor_mac">Re-signer + synchroniser vendor_mac</option>
                    <option value="resign_with_cluster_key">Re-signer avec la clé .key</option>
                    <option value="preserve_original">Préserver certificat d’origine</option>
                  </select>
                </div>

                {cluster.conflictWarning && (
                  <div className="rounded-lg bg-[#FFFBEB] border border-[#FDE68A] px-3.5 py-2 text-[12px] text-[#92400E] flex items-start gap-2">
                    <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                    <span>{cluster.conflictWarning}</span>
                  </div>
                )}
              </div>
            ))}
          </div>
        </section>
      )}

      {tab === 'apex' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold font-mono text-[#111827]">
                resign_apex_containers()
              </h2>
              <p className="text-[12.5px] text-[#6B7280] mt-0.5">
                Extrait et re-signe apex_payload.img avec avbtool.py puis re-signe l’enveloppe des modules .apex et .capex.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-[12.5px] text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={config.resignApexContainers}
                onChange={(e) => onUpdateConfig({ resignApexContainers: e.target.checked })}
                className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
              />
              <span>Activer dans Atomic sign</span>
            </label>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280] font-medium">
                  <th className="py-3 px-6">Module APEX / CAPEX</th>
                  <th className="py-3 px-4">Partition</th>
                  <th className="py-3 px-4">Payload FS</th>
                  <th className="py-3 px-4">Statut</th>
                  <th className="py-3 px-6 text-right">Inclure</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {apexTargets.map((apex) => (
                  <tr key={apex.id} className="hover:bg-[#FAFBFD]">
                    <td className="py-3.5 px-6 font-mono font-medium text-[#111827]">
                      {apex.name}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#4B5563]">{apex.partition}</td>
                    <td className="py-3.5 px-4 font-mono text-[#4B5563]">
                      {apex.format} · {apex.payloadFs}
                    </td>
                    <td className="py-3.5 px-4">
                      <span
                        className={`text-[12px] font-medium ${
                          apex.status === 'signed'
                            ? 'text-[#16A34A]'
                            : apex.action === 'skip'
                              ? 'text-[#6B7280]'
                              : 'text-[#374151]'
                        }`}
                      >
                        {apex.status === 'signed'
                          ? 'Re-signé'
                          : apex.action === 'skip'
                            ? 'Ignoré'
                            : 'Prêt'}
                      </span>
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      <input
                        type="checkbox"
                        checked={apex.action === 'resign_payload_and_envelope'}
                        onChange={() => onToggleApexAction(apex.id)}
                        aria-label={`Re-signer ${apex.name}`}
                        className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {tab === 'mac' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5">
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold font-mono text-[#111827]">
                patch_mac_permissions()
              </h2>
              <p className="text-[12.5px] text-[#6B7280] mt-0.5">
                Remplace les anciennes empreintes hexadécimales dans tous les fichiers *_mac_permissions.xml de system, system_ext, product et vendor.
              </p>
            </div>
            <div className="text-[13px] font-mono tabular-nums text-[#2563EB] font-semibold">
              {totalMacReplacements} remplacement(s) prêt(s)
            </div>
          </div>

          {macPreview.length === 0 ? (
            <div className="py-8 text-center text-[13px] text-[#6B7280]">
              Aucun fichier *_mac_permissions.xml chargé. Importez le projet démo depuis l’Accueil pour voir l’aperçu XML patché.
            </div>
          ) : (
            <div className="space-y-4">
              {macPreview.map((item) => (
                <div key={item.filePath} className="rounded-lg border border-[#E5E7EB] overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 bg-[#F8F9FB] border-b border-[#E5E7EB]">
                    <span className="font-mono text-[12px] font-semibold text-[#111827]">
                      {item.filePath}
                    </span>
                    <div className="flex items-center gap-3">
                      <span className="text-[11.5px] text-[#16A34A] font-mono tabular-nums">
                        {item.replacements} empreinte(s) mise(s) à jour
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          downloadTextFile(
                            item.filePath.split('/').pop() || 'mac_permissions.xml',
                            item.patchedXml,
                            'application/xml;charset=utf-8'
                          )
                        }
                        className="text-[12px] font-medium text-[#2563EB] hover:underline"
                      >
                        Exporter XML
                      </button>
                    </div>
                  </div>
                  <pre className="p-4 font-mono text-[11.5px] text-[#374151] overflow-x-auto bg-white">
                    {item.patchedXml}
                  </pre>
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {tab === 'vbmeta' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
          <div className="px-6 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB] flex flex-wrap items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold font-mono text-[#111827]">
                patch_all_vbmeta()
              </h2>
              <p className="text-[12.5px] text-[#6B7280] mt-0.5">
                Détecte et patche tous les fichiers vbmeta*.img avec avbtool.py --flags 2 après sauvegarde .bak.
              </p>
            </div>
            <label className="inline-flex items-center gap-2 text-[12.5px] text-[#374151] cursor-pointer">
              <input
                type="checkbox"
                checked={config.patchAllVbmeta}
                onChange={(e) => onUpdateConfig({ patchAllVbmeta: e.target.checked })}
                className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
              />
              <span>Inclure --flags 2</span>
            </label>
          </div>

          <div className="px-6 py-3 bg-[#FFFBEB] border-b border-[#FDE68A] text-[12.5px] text-[#92400E] flex items-center gap-2">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>
              L’option <span className="font-mono">--flags 2</span> désactive AVB/dm-verity et nécessite un <strong>bootloader déverrouillé</strong> sur le téléphone cible.
            </span>
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-[12.5px]">
              <thead>
                <tr className="border-b border-[#E5E7EB] text-[#6B7280] font-medium">
                  <th className="py-3 px-6">Image</th>
                  <th className="py-3 px-4">Partitions liées</th>
                  <th className="py-3 px-4">Flags AVB</th>
                  <th className="py-3 px-4">Sauvegarde</th>
                  <th className="py-3 px-6 text-right">Statut</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#F3F4F6]">
                {vbmetaTargets.map((vb) => (
                  <tr key={vb.id} className="hover:bg-[#FAFBFD]">
                    <td className="py-3.5 px-6 font-mono font-medium text-[#111827]">
                      {vb.fileName}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#4B5563]">{vb.partition}</td>
                    <td className="py-3.5 px-4 font-mono tabular-nums text-[#111827]">
                      {vb.currentFlags} → {vb.targetFlags}
                    </td>
                    <td className="py-3.5 px-4 text-[#4B5563] font-mono">
                      {vb.backupPlanned ? `${vb.fileName}.bak` : 'Aucune'}
                    </td>
                    <td className="py-3.5 px-6 text-right">
                      {vb.status === 'patched' ? (
                        <span className="inline-flex items-center gap-1 text-[#16A34A] font-medium">
                          <CheckCircle2 className="h-3.5 w-3.5" />
                          <span>Patché</span>
                        </span>
                      ) : (
                        <span className="text-[#6B7280]">En attente</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}
