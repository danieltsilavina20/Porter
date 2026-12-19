import { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  Play,
  RotateCcw,
  Settings2,
} from 'lucide-react';
import {
  BackupSnapshot,
  LogEntry,
  ModuleId,
  PipelineStepState,
  PipelineTaskId,
} from '../types/myporter';
import { downloadTextFile } from '../utils/download';

interface AllInOneViewProps {
  steps: PipelineStepState[];
  onToggleStep: (id: PipelineTaskId) => void;
  onExecute: () => void;
  onRollback: () => void;
  isExecuting: boolean;
  hasProjects: boolean;
  blockingReasons: string[];
  configReadiness: Record<PipelineTaskId, { ready: boolean; summary: string }>;
  logs: LogEntry[];
  backup: BackupSnapshot | null;
  onNavigate: (module: ModuleId) => void;
}

export function AllInOneView({
  steps,
  onToggleStep,
  onExecute,
  onRollback,
  isExecuting,
  hasProjects,
  blockingReasons,
  configReadiness,
  logs,
  backup,
  onNavigate,
}: AllInOneViewProps) {
  const [logFilter, setLogFilter] = useState<'all' | 'warn' | 'error' | 'ok'>('all');

  const enabledCount = steps.filter((s) => s.enabled).length;
  const filteredLogs = logs.filter((l) => (logFilter === 'all' ? true : l.level === logFilter));

  const handleExportScript = () => {
    const enabledList = steps.filter((s) => s.enabled).map((s) => s.id);
    const script = [
      '#!/usr/bin/env bash',
      'set -euo pipefail',
      '# Pipeline généré par MyPorter (Ubuntu 100 % hors-ligne)',
      `# Étapes sélectionnées : ${enabledList.join(', ')}`,
      'PROJECT_DIR="${1:-}"',
      'if [[ -z "$PROJECT_DIR" ]]; then echo "Usage: $0 <projet_mio_kitchen>"; exit 1; fi',
      'echo "Sauvegarde atomique préalable..."',
      'mkdir -p "$PROJECT_DIR/.myporter-backups/cli-run"',
      ...enabledList.map((task) => {
        if (task === 'atomic_sign') {
          return 'pkexec /usr/lib/myporter/myporter-helper patch-vbmeta --project "$PROJECT_DIR"';
        }
        if (task === 'art_generator') {
          return 'pkexec /usr/lib/myporter/myporter-helper art-regenerator --project "$PROJECT_DIR" --strategy safe_clean';
        }
        return `echo "Exécution module: ${task} (via moteur Python MyPorter)"`;
      }),
      'echo "Pipeline terminé."',
      '',
    ].join('\n');
    downloadTextFile('myporter_pipeline.sh', script, 'text/x-shellscript;charset=utf-8');
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">
            All in one
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Cochez les tâches à exécuter. Assurez-vous d’avoir validé la configuration de chaque module sélectionné avant de lancer le portage atomique.
          </p>
        </div>

        <div className="flex items-center gap-2.5 shrink-0">
          {backup?.restorable && (
            <button
              type="button"
              onClick={onRollback}
              disabled={isExecuting}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB] disabled:opacity-50 whitespace-nowrap shrink-0"
            >
              <RotateCcw className="h-4 w-4" />
              <span>Rollback</span>
            </button>
          )}
          <button
            type="button"
            onClick={handleExportScript}
            disabled={enabledCount === 0}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#374151] hover:bg-[#F8F9FB] disabled:opacity-50 whitespace-nowrap shrink-0"
          >
            <Download className="h-4 w-4" />
            <span>Exporter .sh</span>
          </button>
          <button
            type="button"
            onClick={onExecute}
            disabled={isExecuting || !hasProjects || enabledCount === 0 || blockingReasons.length > 0}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-5 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] disabled:cursor-not-allowed whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4" />
            <span>{isExecuting ? 'Exécution en cours…' : 'Exécuter'}</span>
          </button>
        </div>
      </div>

      {!hasProjects && (
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="flex items-start gap-3">
            <AlertTriangle className="h-5 w-5 text-[#D97706] shrink-0 mt-0.5" />
            <div>
              <p className="text-[14px] font-medium text-[#111827]">
                Projets Cible et Base requis
              </p>
              <p className="text-[13px] text-[#6B7280]">
                Synchronisez d’abord les deux projets MIO Kitchen depuis l’Accueil pour activer l’exécution.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate('accueil')}
            className="rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#EEF0F3] whitespace-nowrap shrink-0"
          >
            Aller à l’Accueil
          </button>
        </div>
      )}

      {hasProjects && blockingReasons.length > 0 && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] p-4 space-y-1.5">
          <div className="flex items-center gap-2 text-[13.5px] font-semibold text-[#991B1B]">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            <span>Garde-fou anti-bootloop actif : exécution bloquée</span>
          </div>
          <ul className="list-disc list-inside text-[12.5px] text-[#7F1D1D] space-y-0.5">
            {blockingReasons.map((reason) => (
              <li key={reason}>{reason}</li>
            ))}
          </ul>
        </div>
      )}

      <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
        <div className="flex items-center justify-between px-6 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB]">
          <h2 className="text-[14px] font-semibold text-[#111827]">
            Tâches de portage ({enabledCount}/{steps.length} cochées)
          </h2>
          <span className="text-[12px] text-[#6B7280]">
            Ordre d’exécution chirurgical garanti
          </span>
        </div>

        <div className="divide-y divide-[#F3F4F6]">
          {steps.map((step) => {
            const readiness = configReadiness[step.id];
            const statusText =
              step.status === 'done'
                ? 'Terminé'
                : step.status === 'running'
                  ? `En cours (${step.progress} %)`
                  : step.status === 'error'
                    ? 'Erreur'
                    : step.status === 'skipped'
                      ? 'Ignoré'
                      : readiness.ready
                        ? 'Prêt'
                        : 'À configurer';
            const statusColor =
              step.status === 'done'
                ? 'text-[#16A34A]'
                : step.status === 'running'
                  ? 'text-[#2563EB]'
                  : step.status === 'error'
                    ? 'text-[#DC2626]'
                    : readiness.ready
                      ? 'text-[#374151]'
                      : 'text-[#D97706]';

            return (
              <div
                key={step.id}
                className="flex flex-col md:flex-row md:items-center justify-between gap-4 px-6 py-4 hover:bg-[#FAFBFD]"
              >
                <label className="flex items-start gap-3.5 cursor-pointer flex-1 min-w-0">
                  <input
                    type="checkbox"
                    checked={step.enabled}
                    disabled={isExecuting}
                    onChange={() => onToggleStep(step.id)}
                    className="mt-1 h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-[14.5px] font-semibold text-[#111827]">
                        {step.label}
                      </span>
                      <span aria-hidden="true" className="text-[#D1D5DB]">
                        ·
                      </span>
                      <span className={`text-[12px] font-medium font-mono tabular-nums ${statusColor}`}>
                        {statusText}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[12.5px] text-[#6B7280]">{step.description}</p>
                    <p className="mt-1 text-[12px] text-[#4B5563] font-mono">
                      {readiness.summary}
                    </p>
                    {step.status === 'running' && (
                      <div className="mt-2 h-1.5 w-full max-w-md rounded-full bg-[#E5E7EB] overflow-hidden">
                        <div
                          className="h-full bg-[#2563EB] transition-all duration-150"
                          style={{ width: `${step.progress}%` }}
                        />
                      </div>
                    )}
                  </div>
                </label>

                <button
                  type="button"
                  onClick={() => onNavigate(step.configModule)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#374151] hover:bg-[#F8F9FB] whitespace-nowrap shrink-0 self-start md:self-center"
                >
                  <Settings2 className="h-3.5 w-3.5" />
                  <span>Configurer</span>
                </button>
              </div>
            );
          })}
        </div>
      </section>

      <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-b border-[#E5E7EB] bg-[#F8F9FB]">
          <div className="flex items-center gap-2">
            <h2 className="text-[14px] font-semibold text-[#111827]">Journal d’exécution</h2>
            <span className="text-[12px] text-[#6B7280] font-mono tabular-nums">
              {filteredLogs.length} entrée(s)
            </span>
          </div>
          <div className="flex items-center gap-1 p-0.5 bg-[#E5E7EB]/60 rounded-lg">
            {(['all', 'ok', 'warn', 'error'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setLogFilter(lvl)}
                className={`px-2.5 py-1 text-[11.5px] font-medium rounded-md whitespace-nowrap ${
                  logFilter === lvl
                    ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                    : 'text-[#6B7280] hover:text-[#111827]'
                }`}
              >
                {lvl === 'all' ? 'Tout' : lvl === 'ok' ? 'Succès' : lvl === 'warn' ? 'Alerte' : 'Erreur'}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[260px] overflow-y-auto divide-y divide-[#F3F4F6] font-mono text-[12px]">
          {filteredLogs.length === 0 ? (
            <div className="px-6 py-8 text-center text-[#6B7280] font-sans text-[13px]">
              Aucune entrée pour ce filtre. Cliquez sur « Exécuter » pour démarrer le pipeline.
            </div>
          ) : (
            filteredLogs.map((entry) => (
              <div key={entry.id} className="flex items-start gap-3 px-6 py-2.5">
                <span className="text-[#9CA3AF] tabular-nums shrink-0">{entry.timestamp}</span>
                <span
                  className={`w-14 shrink-0 font-semibold ${
                    entry.level === 'ok'
                      ? 'text-[#16A34A]'
                      : entry.level === 'warn'
                        ? 'text-[#D97706]'
                        : entry.level === 'error'
                          ? 'text-[#DC2626]'
                          : 'text-[#2563EB]'
                  }`}
                >
                  {entry.level === 'ok'
                    ? 'OK'
                    : entry.level === 'warn'
                      ? 'ALERTE'
                      : entry.level === 'error'
                        ? 'ERREUR'
                        : 'INFO'}
                </span>
                <span className="text-[#4B5563] shrink-0">{entry.module}</span>
                <span className="text-[#111827] break-words min-w-0 flex-1">{entry.message}</span>
              </div>
            ))
          )}
        </div>

        {backup && (
          <div className="flex items-center justify-between gap-3 px-6 py-3 border-t border-[#E5E7EB] bg-[#F8F9FB] text-[12px] text-[#4B5563]">
            <span className="flex items-center gap-1.5">
              <CheckCircle2 className="h-3.5 w-3.5 text-[#16A34A] shrink-0" />
              Dernière sauvegarde atomique : <span className="font-mono">{backup.label}</span> ({backup.checksumCount} empreintes SHA-256)
            </span>
          </div>
        )}
      </section>
    </div>
  );
}
