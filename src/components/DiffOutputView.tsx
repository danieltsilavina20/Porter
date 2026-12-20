import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FolderOpen,
  History,
  RotateCcw,
} from 'lucide-react';
import {
  InitPatchEntry,
  InitPatchMode,
  InitScanResult,
  OutputMode,
  PropTargetHit,
  TargetPartitionName,
  TargetProjectData,
  TrialRecord,
} from '../types/myporter';
import {
  TARGET_PARTITIONS,
  buildPartitionLineDiff,
} from '../engine/propEngine';
import { selectActiveInitEntries } from '../engine/initPatcher';
import { downloadTextFile } from '../utils/download';
import { InitPatchCard } from './InitPatchCard';

interface DiffOutputViewProps {
  target: TargetProjectData;
  profileCodename: string;
  hits: PropTargetHit[];
  outputMode: OutputMode;
  isDesktop: boolean;
  isApplying: boolean;
  trials: TrialRecord[];
  lastError: string | null;
  lastSuccess: TrialRecord | null;
  initMode: InitPatchMode;
  initScan: InitScanResult | null;
  initNopEntries: InitPatchEntry[];
  initKeyEntries: InitPatchEntry[];
  initValueEntries: InitPatchEntry[];
  initError: string | null;
  hasInitBytes: boolean;
  onChangeInitMode: (mode: InitPatchMode) => void;
  onImportInitFile: (files: FileList | null) => void;
  onToggleInitEntry: (id: string) => void;
  onUpdateInitEntryValue: (id: string, value: string) => void;
  onDownloadPatchedInit: () => void;
  onChangeOutputMode: (mode: OutputMode) => void;
  onApply: () => void;
  onOpenFolder: (path: string) => void;
  onRestoreTrial: (trial: TrialRecord) => void;
  onDownloadResetpropModule: () => void;
  onDownloadReport: () => void;
}

export function DiffOutputView({
  target,
  profileCodename,
  hits,
  outputMode,
  isDesktop,
  isApplying,
  trials,
  lastError,
  lastSuccess,
  initMode,
  initScan,
  initNopEntries,
  initKeyEntries,
  initValueEntries,
  initError,
  hasInitBytes,
  onChangeInitMode,
  onImportInitFile,
  onToggleInitEntry,
  onUpdateInitEntryValue,
  onDownloadPatchedInit,
  onChangeOutputMode,
  onApply,
  onOpenFolder,
  onRestoreTrial,
  onDownloadResetpropModule,
  onDownloadReport,
}: DiffOutputViewProps) {
  const availablePartitions = useMemo(
    () => TARGET_PARTITIONS.filter((p) => typeof target.rawBuildProps[p] === 'string'),
    [target]
  );
  const [selectedPart, setSelectedPart] = useState<TargetPartitionName | null>(null);
  const [showFullFile, setShowFullFile] = useState(false);

  const diffsByPart = useMemo(() => {
    const out: Partial<
      Record<TargetPartitionName, ReturnType<typeof buildPartitionLineDiff>>
    > = {};
    for (const p of availablePartitions) {
      out[p] = buildPartitionLineDiff(p, target.rawBuildProps[p] ?? '', hits);
    }
    return out;
  }, [availablePartitions, target, hits]);

  const totalModified = availablePartitions.reduce(
    (sum, p) => sum + (diffsByPart[p]?.modifiedCount ?? 0) + (diffsByPart[p]?.addedCount ?? 0),
    0
  );

  const activeInitCount = useMemo(
    () =>
      selectActiveInitEntries(initMode, initKeyEntries, initValueEntries, initNopEntries).length,
    [initMode, initKeyEntries, initValueEntries, initNopEntries]
  );

  const firstChangedPart = availablePartitions.find(
    (p) => (diffsByPart[p]?.modifiedCount ?? 0) + (diffsByPart[p]?.addedCount ?? 0) > 0
  );

  const activePart =
    selectedPart && availablePartitions.includes(selectedPart)
      ? selectedPart
      : firstChangedPart ?? availablePartitions[0] ?? 'system';
  const activeDiff = diffsByPart[activePart];

  const handleDownloadActiveFile = () => {
    if (!activeDiff) return;
    downloadTextFile(`${activePart}_build.prop`, activeDiff.patchedContent);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#111827]">
            Aperçu diff &amp; sortie
          </h1>
          <p className="mt-1.5 text-[14px] text-[#4B5563] max-w-2xl leading-relaxed">
            Seules les <strong className="text-[#111827] tabular-nums">{totalModified}</strong> ligne(s) ci-dessous changent. Aucun commentaire ajouté, aucun réordonnancement, doublons préservés.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <select
            value={outputMode}
            onChange={(e) => onChangeOutputMode(e.target.value as OutputMode)}
            aria-label="Destination de sortie"
            className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-2.5 text-[13px] font-medium text-[#111827]"
          >
            <option value="out">Sortie : Dossier OUT (MIO Kitchen)</option>
            <option value="target">Sortie : Remplacer dans Cible (+ sauvegarde)</option>
          </select>
          <button
            type="button"
            onClick={onApply}
            disabled={isApplying || (totalModified === 0 && !(isDesktop && activeInitCount > 0))}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] whitespace-nowrap cursor-pointer"
          >
            <CheckCircle2 className="h-4 w-4" />
            <span>
              {isApplying
                ? 'Application…'
                : isDesktop
                  ? activeInitCount > 0
                    ? totalModified > 0
                      ? 'Appliquer (build.prop + init)'
                      : 'Patcher init sur place'
                    : 'Appliquer les modifications'
                  : 'Exporter les build.prop'}
            </span>
          </button>
        </div>
      </div>

      {lastError && (
        <div className="rounded-xl border border-[#FECACA] bg-[#FEF2F2] px-5 py-3.5 text-[13px] text-[#991B1B]">
          {lastError}
        </div>
      )}

      {lastSuccess && (
        <div className="rounded-xl border border-[#BBF7D0] bg-[#F0FDF4] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#166534]">
          <div>
            <div className="font-semibold">
              {lastSuccess.changedCount} modification(s) appliquée(s) ({lastSuccess.label}) — format original préservé.
            </div>
            <div className="mt-0.5 font-mono text-[12px] break-all">
              {lastSuccess.outputDir}
            </div>
            {lastSuccess.outputMode === 'out' && isDesktop && (
              <div className="mt-1 text-[12px] text-[#15803D]">
                Pensez à copier le contenu du dossier OUT dans votre projet MIO Kitchen avant de repacker la ROM.
              </div>
            )}
          </div>
          {isDesktop && (
            <button
              type="button"
              onClick={() => onOpenFolder(lastSuccess.outputDir)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#86EFAC] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#166534] hover:bg-[#F0FDF4] cursor-pointer whitespace-nowrap"
            >
              <FolderOpen className="h-4 w-4" />
              <span>Ouvrir le dossier</span>
            </button>
          )}
        </div>
      )}

      <InitPatchCard
        target={target}
        profileCodename={profileCodename}
        isDesktop={isDesktop}
        initMode={initMode}
        initScan={initScan}
        initNopEntries={initNopEntries}
        initKeyEntries={initKeyEntries}
        initValueEntries={initValueEntries}
        initError={initError}
        hasInitBytes={hasInitBytes}
        onChangeInitMode={onChangeInitMode}
        onImportInitFile={onImportInitFile}
        onToggleEntry={onToggleInitEntry}
        onUpdateEntryValue={onUpdateInitEntryValue}
        onDownloadPatchedInit={onDownloadPatchedInit}
        onDownloadResetpropModule={onDownloadResetpropModule}
      />

      {/* Diff viewer */}
      <section className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
        <div className="px-5 py-3.5 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#F3F4F6] rounded-lg">
            {availablePartitions.map((p) => {
              const count =
                (diffsByPart[p]?.modifiedCount ?? 0) + (diffsByPart[p]?.addedCount ?? 0);
              return (
                <button
                  key={p}
                  type="button"
                  onClick={() => setSelectedPart(p)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-medium rounded-md cursor-pointer ${
                    activePart === p
                      ? 'bg-white text-[#111827] shadow-xs'
                      : 'text-[#6B7280] hover:text-[#111827]'
                  }`}
                >
                  <span className="font-mono">{p}</span>
                  <span className="text-[12px] text-[#6B7280] tabular-nums">{count}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <label className="inline-flex items-center gap-2 text-[12.5px] text-[#4B5563] cursor-pointer">
              <input
                type="checkbox"
                checked={showFullFile}
                onChange={(e) => setShowFullFile(e.target.checked)}
                className="rounded border-[#D1D5DB] text-[#2563EB]"
              />
              <span>Fichier complet</span>
            </label>
            <button
              type="button"
              onClick={handleDownloadActiveFile}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>{activePart}_build.prop</span>
            </button>
            <button
              type="button"
              onClick={onDownloadReport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Rapport</span>
            </button>
          </div>
        </div>

        <div className="font-mono text-[12px] leading-relaxed overflow-x-auto max-h-[460px] overflow-y-auto">
          {showFullFile ? (
            <pre className="p-5 text-[#1F2937] whitespace-pre">
              {activeDiff?.patchedContent ?? ''}
            </pre>
          ) : !activeDiff || activeDiff.rows.length === 0 ? (
            <div className="py-12 text-center font-sans text-[13px] text-[#6B7280]">
              Aucune ligne modifiée dans <span className="font-mono">{activePart}</span>. Le fichier original reste identique octet pour octet.
            </div>
          ) : (
            <div className="divide-y divide-[#F0F1F3]">
              {activeDiff.rows.map((row) => (
                <div key={`${row.lineNumber}-${row.type}`} className="px-5 py-2.5 space-y-1">
                  <div className="text-[11px] text-[#6B7280] tabular-nums">
                    Ligne {row.lineNumber}
                    {row.type === 'added' ? ' · ajout en fin de fichier' : ' · remplacement in-place'}
                  </div>
                  {row.oldLine && (
                    <div className="bg-[#FEF2F2] text-[#991B1B] px-2.5 py-1 rounded">
                      - {row.oldLine}
                    </div>
                  )}
                  <div className="bg-[#F0FDF4] text-[#166534] px-2.5 py-1 rounded">
                    + {row.newLine}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      {/* Trial history & 1-click rollback */}
      <section className="bg-white border border-[#E5E7EB] rounded-xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#4B5563]" />
          <h2 className="text-[15px] font-semibold text-[#111827]">
            Journal des essais &amp; restauration
          </h2>
        </div>

        {trials.length === 0 ? (
          <p className="text-[13px] text-[#6B7280]">
            Aucun essai appliqué pour le moment. Chaque application est enregistrée ici pour tester progressivement et revenir en arrière en 1 clic si besoin.
          </p>
        ) : (
          <div className="divide-y divide-[#F0F1F3] text-[13px]">
            {trials.map((trial) => (
              <div
                key={trial.id}
                className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
              >
                <div className="space-y-0.5">
                  <div className="font-medium text-[#111827]">
                    {trial.label} · {trial.changedCount} ligne(s)
                  </div>
                  <div className="text-[12px] text-[#6B7280] font-mono break-all">
                    {trial.outputMode === 'out' ? 'OUT' : 'Cible'} · {trial.outputDir}
                  </div>
                </div>
                {trial.backupDir && isDesktop && (
                  <button
                    type="button"
                    onClick={() => onRestoreTrial(trial)}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#111827] hover:bg-[#F8F9FB] cursor-pointer whitespace-nowrap"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    <span>Restaurer</span>
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
