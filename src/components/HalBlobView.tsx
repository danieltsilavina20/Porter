import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  FolderOpen,
  RotateCcw,
  ScanSearch,
  Wrench,
} from 'lucide-react';
import {
  ApplyOutputResult,
  HalConfig,
  HalDiagnosticsSummary,
  HalIssue,
  HalIssueType,
  HalResolutionStatus,
  OutputMode,
} from '../types/myporter';
import { buildHalSummary } from '../engine/halEngine';

interface HalBlobViewProps {
  issues: HalIssue[];
  config: HalConfig;
  hasProjects: boolean;
  outputMode: OutputMode;
  onChangeOutputMode: (mode: OutputMode) => void;
  diagSummary?: HalDiagnosticsSummary | null;
  lastApplyResult?: ApplyOutputResult | null;
  onOpenFolder?: (dirPath: string) => void;
  onUpdateConfig: (patch: Partial<HalConfig>) => void;
  onScan: () => void;
  isDiagnosing?: boolean;
  isApplying?: boolean;
  onUpdateIssueStatus: (id: string, status: HalResolutionStatus) => void;
  onPatchAllSafe: () => void;
  onGoHome: () => void;
}

const TYPE_LABELS: Record<HalIssueType, string> = {
  missing_so: 'Librairie .so manquante',
  elf_alignment_16k: 'Alignement ELF 16 Ko',
  vintf_hidl: 'VINTF HIDL',
  vintf_aidl: 'VINTF AIDL',
  overlay_rro: 'Overlay RRO',
  essential_app: 'App essentielle',
};

export function HalBlobView({
  issues,
  config,
  hasProjects,
  outputMode,
  onChangeOutputMode,
  diagSummary,
  lastApplyResult,
  onOpenFolder,
  onUpdateConfig,
  onScan,
  isDiagnosing = false,
  isApplying = false,
  onUpdateIssueStatus,
  onPatchAllSafe,
  onGoHome,
}: HalBlobViewProps) {
  const [typeFilter, setTypeFilter] = useState<'all' | HalIssueType>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | HalResolutionStatus>('all');
  const [selectedId, setSelectedId] = useState<string | null>(null);

  const summary = useMemo(() => buildHalSummary(issues), [issues]);

  const filtered = useMemo(() => {
    return issues.filter((i) => {
      if (typeFilter !== 'all' && i.type !== typeFilter) return false;
      if (statusFilter !== 'all' && i.status !== statusFilter) return false;
      return true;
    });
  }, [issues, typeFilter, statusFilter]);

  const selectedIssue = useMemo(
    () => issues.find((i) => i.id === selectedId) ?? filtered[0] ?? null,
    [issues, selectedId, filtered]
  );

  if (!hasProjects) {
    return (
      <div className="space-y-4">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">HAL and BLOB</h1>
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-10 text-center">
          <p className="text-[14.5px] font-medium text-[#111827]">
            Importez d’abord les projets Cible et Base
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            L’inspection des dépendances ELF, des manifestes VINTF et des overlays RRO nécessite les deux projets.
          </p>
          <button
            type="button"
            onClick={onGoHome}
            className="mt-4 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
          >
            Ouvrir l’Accueil
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">
            HAL and BLOB
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Détecte les écarts de dépendances ELF, l’alignement mémoire 16 Ko, les incompatibilités VINTF (HIDL/AIDL), les overlays RRO et les apps système essentielles entre Cible et Base.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onScan}
            disabled={isDiagnosing}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <ScanSearch className="h-4 w-4 text-[#2563EB]" />
            <span>{isDiagnosing ? 'Diagnostic…' : 'Diagnostiquer'}</span>
          </button>
          <select
            value={outputMode}
            onChange={(e) => onChangeOutputMode(e.target.value as OutputMode)}
            aria-label="Destination des patchs HAL et BLOB"
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151]"
          >
            <option value="out">Sortie : Miroir OUT (MIO Kitchen)</option>
            <option value="target">Sortie : Dans la Cible (+ sauvegarde)</option>
          </select>
          <button
            type="button"
            onClick={onPatchAllSafe}
            disabled={isApplying}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] whitespace-nowrap shrink-0"
          >
            <Wrench className="h-4 w-4" />
            <span>{isApplying ? 'Application…' : 'Appliquer les patchs'}</span>
          </button>
        </div>
      </div>

      {lastApplyResult && (
        <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#166534]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#16A34A]" />
            <div>
              <div className="font-semibold">
                {lastApplyResult.writtenCount} fichier(s) traité(s) ({lastApplyResult.outputMode === 'out' ? 'miroir OUT prêt pour MIO Kitchen' : 'Cible patchée avec sauvegarde'})
              </div>
              <div className="font-mono text-[11.5px] mt-0.5 break-all">
                {lastApplyResult.outputDir}
              </div>
              {lastApplyResult.backupDir && (
                <div className="text-[11.5px] mt-0.5 font-mono">
                  Sauvegarde : {lastApplyResult.backupDir}
                </div>
              )}
            </div>
          </div>
          {onOpenFolder && (
            <button
              type="button"
              onClick={() => onOpenFolder(lastApplyResult.outputDir)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#86EFAC] bg-white px-3.5 py-1.5 text-[12.5px] font-medium text-[#166534] hover:bg-[#DCFCE7] shrink-0"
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
            <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.baseSoCount}</strong> .so Base ·{' '}
            <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.targetSoCount}</strong> .so Cible
          </span>
          <span>
            <strong className={`font-mono tabular-nums ${diagSummary.missingSoCount > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'}`}>
              {diagSummary.missingSoCount}
            </strong>{' '}
            librairie(s) manquante(s)
          </span>
          <span>
            <strong className="text-[#D97706] font-mono tabular-nums">{diagSummary.baseOverlaysCount}</strong> overlay(s) RRO Base absents
          </span>
          <span>
            VINTF : <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.vintfBaseCount}</strong> Base /{' '}
            <strong className="text-[#111827] font-mono tabular-nums">{diagSummary.vintfTargetCount}</strong> Cible (
            <strong className="text-[#D97706] font-mono tabular-nums">{diagSummary.missingVintfCount}</strong> écart(s))
          </span>
          <span>
            ELF contrôlés : {diagSummary.elfCheckedBase} Base / {diagSummary.elfCheckedTarget} Cible
          </span>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Écarts détectés</div>
          <div className="mt-1 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {summary.total}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Bloquants restants</div>
          <div
            className={`mt-1 text-[22px] font-semibold font-mono tabular-nums ${
              summary.remainingBlocking > 0 ? 'text-[#DC2626]' : 'text-[#16A34A]'
            }`}
          >
            {summary.remainingBlocking}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Avertissements</div>
          <div className="mt-1 text-[22px] font-semibold text-[#D97706] font-mono tabular-nums">
            {summary.warning}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Patchés / résolus</div>
          <div className="mt-1 text-[22px] font-semibold text-[#16A34A] font-mono tabular-nums">
            {summary.patched}
          </div>
        </div>
      </div>

      <section className="rounded-xl bg-white border border-[#E5E7EB] px-6 py-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-2.5 text-[13px]">
          {[
            { key: 'scanElfDeps' as const, label: 'Dépendances ELF (.so)' },
            { key: 'check16kAlignment' as const, label: 'Alignement PT_LOAD 16 Ko' },
            { key: 'checkVintf' as const, label: 'VINTF (HIDL / AIDL)' },
            { key: 'checkOverlays' as const, label: 'Overlays RRO' },
            { key: 'checkEssentialApps' as const, label: 'Apps essentielles' },
          ].map((opt) => (
            <label key={opt.key} className="inline-flex items-center gap-2 cursor-pointer text-[#374151]">
              <input
                type="checkbox"
                checked={config[opt.key]}
                onChange={(e) => onUpdateConfig({ [opt.key]: e.target.checked })}
                className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
              />
              <span>{opt.label}</span>
            </label>
          ))}
        </div>
      </section>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <section className="xl:col-span-7 rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5 border-b border-[#E5E7EB] bg-[#F8F9FB]">
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={typeFilter}
                onChange={(e) => setTypeFilter(e.target.value as 'all' | HalIssueType)}
                aria-label="Filtrer par catégorie HAL"
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] text-[#374151]"
              >
                <option value="all">Toutes catégories</option>
                <option value="missing_so">Librairies .so</option>
                <option value="elf_alignment_16k">Alignement 16 Ko</option>
                <option value="vintf_aidl">VINTF AIDL</option>
                <option value="vintf_hidl">VINTF HIDL</option>
                <option value="overlay_rro">Overlays RRO</option>
                <option value="essential_app">Apps essentielles</option>
              </select>
              <select
                value={statusFilter}
                onChange={(e) => setStatusFilter(e.target.value as 'all' | HalResolutionStatus)}
                aria-label="Filtrer par statut de résolution"
                className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] text-[#374151]"
              >
                <option value="all">Tous statuts</option>
                <option value="pending">En attente</option>
                <option value="patched">Patché</option>
                <option value="ignored">Ignoré</option>
              </select>
            </div>
            <span className="text-[12px] text-[#6B7280] font-mono tabular-nums">
              {filtered.length} élément(s)
            </span>
          </div>

          <div className="divide-y divide-[#F3F4F6]">
            {filtered.length === 0 ? (
              <div className="p-8 text-center text-[13px] text-[#6B7280]">
                Aucune anomalie dans cette vue.
              </div>
            ) : (
              filtered.map((issue) => {
                const active = selectedIssue?.id === issue.id;
                const severityLabel =
                  issue.severity === 'blocking'
                    ? 'Bloquant'
                    : issue.severity === 'warning'
                      ? 'Avertissement'
                      : 'Info';
                const severityColor =
                  issue.severity === 'blocking'
                    ? 'text-[#DC2626]'
                    : issue.severity === 'warning'
                      ? 'text-[#D97706]'
                      : 'text-[#2563EB]';

                return (
                  <button
                    key={issue.id}
                    type="button"
                    onClick={() => setSelectedId(issue.id)}
                    className={`w-full text-left px-5 py-4 transition-colors ${
                      active ? 'bg-[#EFF6FF]/60' : 'hover:bg-[#FAFBFD]'
                    }`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <div className="font-mono text-[13px] font-semibold text-[#111827] break-all">
                          {issue.component}
                        </div>
                        <div className="mt-1 flex flex-wrap items-center gap-1.5 text-[11.5px] text-[#6B7280]">
                          <span>{TYPE_LABELS[issue.type]}</span>
                          <span aria-hidden="true">·</span>
                          <span className="font-mono">{issue.partition}</span>
                          <span aria-hidden="true">·</span>
                          <span className={`font-medium ${severityColor}`}>{severityLabel}</span>
                        </div>
                      </div>
                      <span
                        className={`text-[11.5px] font-medium shrink-0 ${
                          issue.status === 'patched'
                            ? 'text-[#16A34A]'
                            : issue.status === 'ignored'
                              ? 'text-[#6B7280]'
                              : 'text-[#374151]'
                        }`}
                      >
                        {issue.status === 'patched'
                          ? 'Patché'
                          : issue.status === 'ignored'
                            ? 'Ignoré'
                            : 'En attente'}
                      </span>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </section>

        <section className="xl:col-span-5 rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5">
          {!selectedIssue ? (
            <div className="py-12 text-center text-[13px] text-[#6B7280]">
              Sélectionnez une anomalie dans la liste pour inspecter le diagnostic et le correctif.
            </div>
          ) : (
            <>
              <div className="space-y-1.5">
                <div className="text-[12px] text-[#6B7280]">{TYPE_LABELS[selectedIssue.type]}</div>
                <h2 className="text-[16px] font-semibold font-mono text-[#111827] break-all">
                  {selectedIssue.component}
                </h2>
                <p className="text-[12.5px] font-mono text-[#6B7280] break-all">
                  {selectedIssue.sourceRef}
                </p>
              </div>

              <div className="space-y-3 border-t border-[#F3F4F6] pt-4 text-[13px]">
                <div>
                  <div className="text-[12px] font-medium text-[#6B7280]">Diagnostic</div>
                  <p className="mt-1 text-[#111827] leading-relaxed">{selectedIssue.detail}</p>
                </div>
                <div>
                  <div className="text-[12px] font-medium text-[#6B7280]">Solution recommandée</div>
                  <p className="mt-1 text-[#374151] leading-relaxed">
                    {selectedIssue.proposedAction}
                  </p>
                </div>
                {selectedIssue.patchCommand && (
                  <div>
                    <div className="text-[12px] font-medium text-[#6B7280]">
                      Commande moteur hors-ligne
                    </div>
                    <pre className="mt-1.5 rounded-lg bg-[#F8F9FB] border border-[#E5E7EB] p-3 font-mono text-[11.5px] text-[#111827] overflow-x-auto whitespace-pre-wrap break-all">
                      {selectedIssue.patchCommand}
                    </pre>
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2.5 pt-2 border-t border-[#F3F4F6]">
                {selectedIssue.status !== 'patched' ? (
                  <button
                    type="button"
                    onClick={() => onUpdateIssueStatus(selectedIssue.id, 'patched')}
                    className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8]"
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    <span>Marquer / Appliquer le patch</span>
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => onUpdateIssueStatus(selectedIssue.id, 'pending')}
                    className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-4 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB]"
                  >
                    <RotateCcw className="h-4 w-4" />
                    <span>Réouvrir</span>
                  </button>
                )}
                {selectedIssue.status !== 'ignored' && (
                  <button
                    type="button"
                    onClick={() => onUpdateIssueStatus(selectedIssue.id, 'ignored')}
                    className="rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#4B5563] hover:bg-[#F8F9FB]"
                  >
                    Ignorer
                  </button>
                )}
              </div>
            </>
          )}
        </section>
      </div>
    </div>
  );
}
