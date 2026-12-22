import { useRef } from 'react';
import { Download, ShieldCheck, Upload } from 'lucide-react';
import {
  InitPatchEntry,
  InitPatchMode,
  InitScanResult,
  TargetProjectData,
} from '../types/myporter';
import { byteLengthUtf8, selectActiveInitEntries } from '../engine/initPatcher';

interface InitPatchCardProps {
  target: TargetProjectData;
  profileCodename: string;
  isDesktop: boolean;
  initMode: InitPatchMode;
  initScan: InitScanResult | null;
  initNopEntries: InitPatchEntry[];
  initKeyEntries: InitPatchEntry[];
  initValueEntries: InitPatchEntry[];
  initError: string | null;
  hasInitBytes: boolean;
  onChangeInitMode: (mode: InitPatchMode) => void;
  onImportInitFile: (files: FileList | null) => void;
  onToggleEntry: (id: string) => void;
  onUpdateEntryValue: (id: string, value: string) => void;
  onDownloadPatchedInit: () => void;
  onDownloadResetpropModule: () => void;
}

function formatFileSize(bytes: number): string {
  if (bytes >= 1024 * 1024) return `${(bytes / (1024 * 1024)).toFixed(2)} Mo`;
  if (bytes >= 1024) return `${Math.round(bytes / 1024)} Ko`;
  return `${bytes} o`;
}

function RefBadge({ entry }: { entry: InitPatchEntry }) {
  if (entry.refCount === undefined) return null;
  const color =
    entry.refRisk === 'high'
      ? 'text-[#B91C1C]'
      : entry.refRisk === 'caution'
        ? 'text-[#B45309]'
        : 'text-[#15803D]';
  return (
    <span className={`font-mono text-[11px] tabular-nums shrink-0 ${color}`}>
      {entry.refCount} réf. ARM64
    </span>
  );
}

export function InitPatchCard({
  target,
  profileCodename,
  isDesktop,
  initMode,
  initScan,
  initNopEntries,
  initKeyEntries,
  initValueEntries,
  initError,
  hasInitBytes,
  onChangeInitMode,
  onImportInitFile,
  onToggleEntry,
  onUpdateEntryValue,
  onDownloadPatchedInit,
  onDownloadResetpropModule,
}: InitPatchCardProps) {
  const fileRef = useRef<HTMLInputElement>(null);

  const visibleEntries = initMode === 'neutralize' ? initKeyEntries : initValueEntries;
  const modelBrandKeys = initKeyEntries.filter((e) => e.category !== 'other_identity');
  const otherKeys = initKeyEntries.filter((e) => e.category === 'other_identity');
  const safeNopCount = initNopEntries.filter((e) => e.refRisk === 'safe').length;
  const ssoCount = initValueEntries.filter((e) => e.kind === 'arm64_sso').length;

  const hasOverLimit =
    initMode !== 'nop' &&
    visibleEntries.some((e) => e.enabled && byteLengthUtf8(e.newValue) > e.maxBytes);
  const activeValidCount = selectActiveInitEntries(
    initMode,
    initKeyEntries,
    initValueEntries,
    initNopEntries
  ).length;
  const modelFallbackEntries = initValueEntries.filter((e) =>
    /^(mi 9t pro|minote 1o|mi 9t|redmi k20 pro|redmi k20)$/i.test(e.oldValue)
  );

  const isDesktopProjectWithInit =
    isDesktop &&
    target.sourceType === 'mio-kitchen' &&
    Boolean(target.libinitInfo?.detected);

  const renderEntryRow = (entry: InitPatchEntry) => {
    const usedBytes = byteLengthUtf8(entry.newValue);
    const overLimit = usedBytes > entry.maxBytes;
    const isKey = initMode === 'neutralize';
    const isSso = entry.kind === 'arm64_sso';
    const isSafeSso = entry.refRisk === 'safe';
    const ssoOffsetHex =
      isSso && entry.offsets[0] !== undefined
        ? `0x${entry.offsets[0].toString(16)}`
        : null;
    return (
      <div
        key={entry.id}
        className={`px-4 py-3 flex flex-col lg:flex-row gap-3 text-[13px] ${
          isSso ? 'lg:items-start' : 'lg:items-center'
        }`}
      >
        <label
          className={`inline-flex items-center gap-2.5 lg:w-72 shrink-0 cursor-pointer ${
            isSso ? 'lg:pt-1.5' : ''
          }`}
        >
          <input
            type="checkbox"
            checked={entry.enabled}
            onChange={() => onToggleEntry(entry.id)}
            className="rounded border-[#D1D5DB] text-[#2563EB]"
          />
          <span className="font-mono text-[#991B1B] bg-[#FEF2F2] px-2 py-0.5 rounded text-[11.5px] break-all">
            {isSso ? `MOVZ ${entry.oldValue}` : entry.oldValue}
          </span>
          <span className="text-[11px] text-[#9CA3AF] tabular-nums shrink-0 font-mono">
            {ssoOffsetHex ? `${ssoOffsetHex} · ×${entry.occurrences}` : `×${entry.occurrences}`}
          </span>
        </label>

        <div className="flex-1 flex flex-col gap-1 min-w-0">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2 min-w-0">
            <span className="hidden sm:inline text-[#9CA3AF]">→</span>
            {isKey ? (
              <span className="font-mono text-[11.5px] text-[#166534] bg-[#F0FDF4] px-2 py-0.5 rounded break-all shrink-0">
                {entry.newValue}
              </span>
            ) : (
              <input
                type="text"
                value={entry.newValue}
                onChange={(e) => onUpdateEntryValue(entry.id, e.target.value)}
                disabled={!entry.enabled}
                placeholder={`Max ${entry.maxBytes} octets`}
                className={`w-full sm:w-52 rounded-lg border px-2.5 py-1.5 font-mono text-[12.5px] disabled:bg-[#F9FAFB] disabled:text-[#9CA3AF] ${
                  overLimit
                    ? 'border-[#DC2626] bg-[#FEF2F2] text-[#991B1B]'
                    : 'border-[#D1D5DB] bg-white text-[#111827]'
                }`}
              />
            )}
            <span
              className={`font-mono text-[11px] tabular-nums shrink-0 ${
                overLimit ? 'text-[#DC2626] font-semibold' : 'text-[#6B7280]'
              }`}
            >
              {usedBytes}/{entry.maxBytes} o
            </span>
            {!isSso && <RefBadge entry={entry} />}
            {!isSso && entry.note && (
              <span className="text-[12px] text-[#6B7280] leading-snug">
                {entry.note}
              </span>
            )}
            {isSso && entry.insnEdits && (
              <span className="font-mono text-[11px] text-[#6B7280] tabular-nums shrink-0">
                · {entry.insnEdits.length} instr.
              </span>
            )}
          </div>
          {isSso && (entry.safetyReason || entry.note) && (
            <div
              className={`text-[12px] leading-snug sm:pl-5 ${
                isSafeSso ? 'text-[#15803D]' : 'text-[#B45309]'
              }`}
            >
              {entry.safetyReason ?? entry.note}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderNopRow = (entry: InitPatchEntry) => {
    const blOffHex = `0x${(entry.blOffset ?? entry.offsets[0] ?? 0).toString(16)}`;
    const isSafe = entry.refRisk === 'safe';
    return (
      <div
        key={entry.id}
        className="px-4 py-3 flex flex-col lg:flex-row lg:items-start gap-2.5 text-[13px]"
      >
        <label className="inline-flex items-center gap-2.5 lg:w-52 shrink-0 cursor-pointer">
          <input
            type="checkbox"
            checked={entry.enabled}
            onChange={() => onToggleEntry(entry.id)}
            className="rounded border-[#D1D5DB] text-[#2563EB]"
          />
          <span className="font-mono text-[#991B1B] bg-[#FEF2F2] px-2 py-0.5 rounded text-[11.5px] whitespace-nowrap">
            {blOffHex} · {entry.oldValue}
          </span>
        </label>

        <div className="flex-1 flex flex-col gap-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="hidden sm:inline text-[#9CA3AF]">→</span>
            <span className="font-mono text-[11.5px] text-[#166534] bg-[#F0FDF4] px-2 py-0.5 rounded whitespace-nowrap shrink-0">
              NOP (1f2003d5)
            </span>
            <span className="font-mono text-[11px] text-[#6B7280] tabular-nums shrink-0">
              4/4 o
            </span>
            {entry.argReg && entry.targetString && (
              <span className="font-mono text-[11.5px] text-[#374151] shrink-0">
                {entry.argReg} ← « {entry.targetString} »
              </span>
            )}
          </div>
          <div
            className={`text-[12px] leading-snug sm:pl-5 ${
              isSafe ? 'text-[#15803D]' : 'text-[#B45309]'
            }`}
          >
            {entry.safetyReason ?? entry.note}
          </div>
        </div>
      </div>
    );
  };

  return (
    <section className="rounded-xl border border-[#E5E7EB] bg-white p-5 space-y-4">
      <div className="flex flex-col md:flex-row md:items-start justify-between gap-4">
        <div className="space-y-1 text-[13px] text-[#4B5563] leading-relaxed max-w-3xl">
          <div className="font-semibold text-[#111827] text-[15px] flex items-center gap-2">
            <ShieldCheck className="h-4.5 w-4.5 text-[#2563EB] shrink-0" />
            <span>
              Détection &amp; patch automatiques de <span className="font-mono text-[13.5px]">/system/bin/init</span> (sans Magisk)
            </span>
          </div>
          <p>
            {isDesktopProjectWithInit ? (
              <>
                Détecté automatiquement dans votre dossier MIO Kitchen (<span className="font-mono text-[12px]">{target.libinitInfo?.relativePath ?? '/system/bin/init'}</span>). Cliquez simplement sur le bouton principal en haut : MyPorter sauvegarde l’original puis patche <strong>build.prop et init en une seule passe</strong> (taille ELF identique, droits <span className="font-mono text-[12px]">0755</span> préservés).
              </>
            ) : (
              <>
                Dans l’application Ubuntu (<strong>.deb</strong>), <strong>aucun fichier supplémentaire à importer</strong> : ouvrez uniquement votre dossier MIO Kitchen et MyPorter repère et patche automatiquement <span className="font-mono text-[12px]">build.prop</span> et <span className="font-mono text-[12px]">/system/bin/init</span> sur place (avec sauvegarde unique et restauration en 1 clic).
              </>
            )}
          </p>
        </div>

        {hasInitBytes && (
          <button
            type="button"
            onClick={onDownloadPatchedInit}
            disabled={activeValidCount === 0 || hasOverLimit}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-3.5 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Télécharger init patché</span>
          </button>
        )}
      </div>

      {/* Mode selector */}
      {(isDesktopProjectWithInit || hasInitBytes) && (
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
          <button
            type="button"
            onClick={() => onChangeInitMode('nop')}
            className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
              initMode === 'nop'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Appel ARM64 BL→NOP (nom complet{safeNopCount > 0 ? ` · ${safeNopCount}` : ''})
          </button>
          <button
            type="button"
            onClick={() => onChangeInitMode('replace')}
            className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
              initMode === 'replace'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Valeurs seules{ssoCount > 0 ? ' (modèle + SSO)' : ' (≤ 9 o)'}
          </button>
          <button
            type="button"
            onClick={() => onChangeInitMode('neutralize')}
            className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
              initMode === 'neutralize'
                ? 'bg-white text-[#111827] shadow-xs'
                : 'text-[#6B7280] hover:text-[#111827]'
            }`}
          >
            Renommer des clés (risqué)
          </button>
        </div>
      )}

      {initMode === 'nop' && (isDesktopProjectWithInit || hasInitBytes) && (
        <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-[12.5px] text-[#1E40AF]">
          Remplace uniquement l’instruction <span className="font-mono">BL</span> qui charge le modèle codé en dur par <span className="font-mono">NOP (1f2003d5)</span> : <strong>0 clé inventée</strong> (SELinux <span className="font-mono">property_contexts</span> intact), aucune troncature (<span className="font-mono">build.prop</span> gagne avec le nom complet). Conservez <span className="font-mono">init.bak</span> et testez le 1er démarrage avec DSU Sideloader.
        </div>
      )}

      {initMode === 'replace' && ssoCount > 0 && (isDesktopProjectWithInit || hasInitBytes) && (
        <div className="rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] px-4 py-2.5 text-[12.5px] text-[#1E40AF]">
          Met à jour en une passe les chaînes autonomes et le codename <span className="font-mono">libc++ std::string</span> inliné en ARM64 (<span className="font-mono">MOVZ/MOVK</span> + tag de longueur SSO <span className="font-mono">0x0e → 0x0c</span>) : <strong>0 clé propriété modifiée</strong>, empreinte fingerprint intacte. Conservez <span className="font-mono">init.bak</span> et testez le 1er démarrage avec DSU Sideloader.
        </div>
      )}

      {initMode === 'neutralize' && (isDesktopProjectWithInit || hasInitBytes) && (
        <div className="rounded-lg border border-[#FCD34D] bg-[#FFFBEB] px-4 py-2.5 text-[12.5px] text-[#92400E]">
          Attention : renommer des clés système (<span className="font-mono">ro.xroduct.*</span>, <span className="font-mono">*_namx</span>) crée des propriétés absentes de <span className="font-mono">property_contexts</span> et a provoqué un retour vers recovery sur Android 16. Préférez <strong>Appel ARM64 BL→NOP</strong> ou <strong>Valeurs seules</strong>.
        </div>
      )}

      {initError && (
        <div className="rounded-lg border border-[#FECACA] bg-[#FEF2F2] px-4 py-2.5 text-[12.5px] text-[#991B1B]">
          {initError}
        </div>
      )}

      {(initNopEntries.length > 0 || initKeyEntries.length > 0 || initValueEntries.length > 0) && (
        <div className="border border-[#E5E7EB] rounded-lg overflow-hidden">
          <div className="bg-[#F9FAFB] px-4 py-2 border-b border-[#E5E7EB] flex flex-wrap items-center justify-between gap-2 text-[12px] text-[#6B7280]">
            <span>
              {initScan
                ? `${initScan.fileName} · ${formatFileSize(initScan.fileSize)} · ${
                    initScan.refAnalysis === 'arm64'
                      ? 'analyse ELF64 ARM64 active'
                      : 'frontières C-string vérifiées'
                  }`
                : `${target.libinitInfo?.binaryPath ?? '/system/bin/init'}${
                    target.libinitInfo?.fileSize
                      ? ` · ${formatFileSize(target.libinitInfo.fileSize)}`
                      : ''
                  } · appliqué automatiquement avec le bouton principal`}
            </span>
            <span className="font-mono text-[#111827] tabular-nums">
              {activeValidCount} action(s) prête(s)
            </span>
          </div>

          {initMode === 'nop' ? (
            initNopEntries.length === 0 ? (
              <div className="px-4 py-5 text-[12.5px] text-[#6B7280]">
                Aucun appel direct <span className="font-mono">BL</span> ARM64 vers le modèle n’a été détecté dans ce binaire (la chaîne peut être rangée dans un tableau de données <span className="font-mono">.data</span>). Utilisez l’onglet <strong>Valeurs seules{ssoCount > 0 ? ' (modèle + SSO)' : ' (≤ 9 o)'}</strong> : aucune clé modifiée.
              </div>
            ) : (
              <div className="divide-y divide-[#F0F1F3]">
                {initNopEntries.map(renderNopRow)}
              </div>
            )
          ) : initMode === 'neutralize' ? (
            visibleEntries.length === 0 && modelFallbackEntries.length === 0 ? (
              <div className="px-4 py-5 text-[12.5px] text-[#6B7280]">
                Aucune clé autonome de <span className="font-mono">libinit</span> trouvée dans ce fichier. Essayez l’onglet <strong>Valeurs seules</strong>.
              </div>
            ) : (
              <div>
                {modelBrandKeys.length > 0 && (
                  <div className="divide-y divide-[#F0F1F3]">
                    {modelBrandKeys.map(renderEntryRow)}
                  </div>
                )}
                {modelFallbackEntries.length > 0 && (
                  <div className="border-t border-[#E5E7EB]">
                    <div className="px-4 py-2 bg-[#F9FAFB] text-[12px] text-[#4B5563]">
                      Double sécurité : valeurs modèle autonomes aussi remplacées si <span className="font-mono">set_ro_build_prop</span> est utilisé
                    </div>
                    <div className="divide-y divide-[#F0F1F3]">
                      {modelFallbackEntries.map(renderEntryRow)}
                    </div>
                  </div>
                )}
                {otherKeys.length > 0 && (
                  <details className="border-t border-[#E5E7EB]">
                    <summary className="px-4 py-2.5 bg-[#F9FAFB] text-[12.5px] text-[#4B5563] cursor-pointer hover:text-[#111827] select-none">
                      Autres clés détectées (optionnel — décochées par défaut) · {otherKeys.length}
                    </summary>
                    <div className="divide-y divide-[#F0F1F3]">
                      {otherKeys.map(renderEntryRow)}
                    </div>
                  </details>
                )}
              </div>
            )
          ) : initValueEntries.length === 0 ? (
            <div className="px-4 py-5 text-[12.5px] text-[#6B7280]">
              Aucune valeur autonome connue (modèle / codename / MIUI) trouvée dans ce fichier.
            </div>
          ) : (
            <div className="divide-y divide-[#F0F1F3]">
              {initValueEntries.map(renderEntryRow)}
            </div>
          )}
        </div>
      )}

      {initScan &&
        initScan.isElf &&
        initNopEntries.length === 0 &&
        initKeyEntries.length === 0 &&
        initValueEntries.length === 0 && (
          <p className="text-[12.5px] text-[#6B7280]">
            Aucune clé ou chaîne autonome de <span className="font-mono">libinit</span> n’a été trouvée dans ce fichier ELF ({formatFileSize(initScan.fileSize)}).
          </p>
        )}

      {initScan && initScan.embeddedWarnings.length > 0 && initMode === 'replace' && (
        <ul className="space-y-1 text-[12px] text-[#6B7280]">
          {initScan.embeddedWarnings.map((w, idx) => (
            <li key={idx}>· {w}</li>
          ))}
        </ul>
      )}

      <div className="flex flex-col sm:flex-row sm:items-start gap-x-6 gap-y-2 text-[12px] text-[#6B7280] pt-1">
        {!isDesktopProjectWithInit && (
          <details>
            <summary className="cursor-pointer hover:text-[#111827] select-none">
              Aperçu navigateur : tester un fichier init ici (optionnel)
            </summary>
            <div className="mt-2 flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-[12px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
              >
                <Upload className="h-3.5 w-3.5 text-[#2563EB]" />
                <span>{hasInitBytes ? 'Changer le fichier' : 'Tester un binaire init'}</span>
              </button>
              <input
                ref={fileRef}
                type="file"
                className="hidden"
                onChange={(e) => {
                  onImportInitFile(e.target.files);
                  e.currentTarget.value = '';
                }}
              />
            </div>
          </details>
        )}

        <details>
          <summary className="cursor-pointer hover:text-[#111827] select-none">
            Alternative optionnelle : module Magisk / KernelSU (.zip)
          </summary>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <span>
              Réapplique <span className="font-mono">{profileCodename}</span> en RAM sans modifier <span className="font-mono">init</span>.
            </span>
            <button
              type="button"
              onClick={onDownloadResetpropModule}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-2.5 py-1 text-[12px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Télécharger le .zip optionnel</span>
            </button>
          </div>
        </details>
      </div>
    </section>
  );
}
