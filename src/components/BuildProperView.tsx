import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  Download,
  Lock,
  RefreshCw,
  Search,
} from 'lucide-react';
import {
  BuildPropConfig,
  PartitionName,
  PropDecision,
  PropDiffItem,
} from '../types/myporter';
import {
  detectSdkRegression,
  serializeMergedBuildProp,
} from '../engine/propEngine';
import { downloadTextFile } from '../utils/download';

interface BuildProperViewProps {
  items: PropDiffItem[];
  config: BuildPropConfig;
  hasProjects: boolean;
  onUpdateConfig: (patch: Partial<BuildPropConfig>) => void;
  onRunAuto: () => void;
  onChangeDecision: (id: string, decision: PropDecision, customValue?: string) => void;
  onApply: () => void;
  onGoHome: () => void;
}

const STATUS_LABELS: Record<PropDiffItem['status'], string> = {
  conflict: 'Conflit',
  only_base: 'Base seule',
  only_target: 'Cible seule',
  identical: 'Identique',
};

export function BuildProperView({
  items,
  config,
  hasProjects,
  onUpdateConfig,
  onRunAuto,
  onChangeDecision,
  onApply,
  onGoHome,
}: BuildProperViewProps) {
  const [search, setSearch] = useState('');
  const [partitionFilter, setPartitionFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<string>('diffs');

  const regressions = useMemo(() => detectSdkRegression(items), [items]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return items.filter((item) => {
      if (partitionFilter !== 'all' && item.partition !== partitionFilter) return false;
      if (statusFilter === 'diffs' && item.status === 'identical') return false;
      if (statusFilter === 'protected' && !item.protected) return false;
      if (statusFilter === 'conflict' && item.status !== 'conflict') return false;
      if (q) {
        return (
          item.key.toLowerCase().includes(q) ||
          (item.targetValue ?? '').toLowerCase().includes(q) ||
          (item.baseValue ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, partitionFilter, statusFilter, search]);

  const adoptedBaseCount = items.filter((i) => i.decision === 'use_base').length;
  const conflictCount = items.filter((i) => i.status === 'conflict').length;
  const protectedCount = items.filter((i) => i.protected).length;

  const handleExport = (partition: PartitionName) => {
    const content = serializeMergedBuildProp(items, partition);
    downloadTextFile(`${partition}_build.prop`, content);
  };

  if (!hasProjects) {
    return (
      <div className="space-y-4">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">Build proper</h1>
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-10 text-center">
          <p className="text-[14.5px] font-medium text-[#111827]">
            Importez d’abord les projets Cible et Base
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            La comparaison automatique et manuelle des build.prop nécessite les deux projets synchronisés.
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
            Build proper
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Fusionnez les propriétés matérielles du vendor et system de base tout en préservant l’identité, l’API SDK et les essentiels de la cible.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <div className="flex items-center gap-1 p-1 bg-[#E5E7EB]/60 rounded-lg">
            <button
              type="button"
              onClick={() => onUpdateConfig({ mode: 'auto' })}
              className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap ${
                config.mode === 'auto'
                  ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Mode automatique
            </button>
            <button
              type="button"
              onClick={() => onUpdateConfig({ mode: 'manual' })}
              className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap ${
                config.mode === 'manual'
                  ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                  : 'text-[#6B7280] hover:text-[#111827]'
              }`}
            >
              Comparateur manuel
            </button>
          </div>
          <button
            type="button"
            onClick={onApply}
            disabled={regressions.length > 0}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" />
            <span>Appliquer</span>
          </button>
        </div>
      </div>

      {regressions.length > 0 && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Risque de régression critique détecté :</strong>{' '}
            {regressions.map((r) => r.key).join(', ')}. Repassez ces clés sur « Garder Cible » pour éviter un bootloop.
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Propriétés analysées</div>
          <div className="mt-1 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {items.length}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Conflits détectés</div>
          <div className="mt-1 text-[22px] font-semibold text-[#D97706] font-mono tabular-nums">
            {conflictCount}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Clés protégées</div>
          <div className="mt-1 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {protectedCount}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Adoptées depuis Base</div>
          <div className="mt-1 text-[22px] font-semibold text-[#2563EB] font-mono tabular-nums">
            {adoptedBaseCount}
          </div>
        </div>
      </div>

      {config.mode === 'auto' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Règles de fusion intelligente
              </h2>
              <p className="text-[12.5px] text-[#6B7280]">
                Ajustez le comportement automatique puis recalculez la sélection recommandée.
              </p>
            </div>
            <button
              type="button"
              onClick={onRunAuto}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2 text-[12.5px] font-medium text-[#111827] hover:bg-[#EEF0F3] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>Recalculer auto</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            {[
              {
                key: 'protectSystemApi' as const,
                label: 'Verrouiller SDK, VNDK, API level et Treble (recommandé)',
                desc: 'Empêche toute régression fatale sur Android 12 à 17.',
              },
              {
                key: 'preserveTargetFingerprint' as const,
                label: 'Préserver le fingerprint et le modèle cible',
                desc: 'Garde l’identité logicielle de la ROM cible.',
              },
              {
                key: 'syncDisplayDensity' as const,
                label: 'Synchroniser la densité écran (DPI) et SF de Base',
                desc: 'Adapte l’affichage au matériel physique de l’appareil de base.',
              },
              {
                key: 'syncHardwareProps' as const,
                label: 'Adopter les caractéristiques matérielles SoC/Audio/Caméra',
                desc: 'Aligne le framework cible avec le vendor conservé.',
              },
            ].map((rule) => (
              <label
                key={rule.key}
                className="flex items-start gap-3 rounded-lg border border-[#E5E7EB] p-3.5 cursor-pointer hover:bg-[#FAFBFD]"
              >
                <input
                  type="checkbox"
                  checked={config[rule.key]}
                  onChange={(e) => onUpdateConfig({ [rule.key]: e.target.checked })}
                  className="mt-0.5 h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB] focus:ring-[#2563EB]"
                />
                <span>
                  <span className="block font-medium text-[#111827]">{rule.label}</span>
                  <span className="block text-[12px] text-[#6B7280] mt-0.5">{rule.desc}</span>
                </span>
              </label>
            ))}
          </div>
        </section>
      )}

      <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#E5E7EB] bg-[#F8F9FB]">
          <div className="flex flex-wrap items-center gap-2.5 flex-1 min-w-[240px]">
            <div className="relative flex-1 max-w-xs">
              <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Rechercher une clé ou valeur…"
                aria-label="Rechercher une propriété build.prop"
                className="w-full rounded-lg border border-[#E5E7EB] bg-white pl-9 pr-3 py-1.5 text-[13px] text-[#111827] placeholder:text-[#9CA3AF] focus:outline-none focus:ring-2 focus:ring-[#2563EB]"
              />
            </div>

            <select
              value={partitionFilter}
              onChange={(e) => setPartitionFilter(e.target.value)}
              aria-label="Filtrer par partition"
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] text-[#374151]"
            >
              <option value="all">Toutes partitions</option>
              {config.targetPartitions.map((p) => (
                <option key={p} value={p}>
                  {p}
                </option>
              ))}
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              aria-label="Filtrer par statut"
              className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] text-[#374151]"
            >
              <option value="diffs">Écarts uniquement</option>
              <option value="conflict">Conflits</option>
              <option value="protected">Clés protégées</option>
              <option value="all">Toutes les clés</option>
            </select>
          </div>

          <button
            type="button"
            onClick={() => handleExport(partitionFilter === 'all' ? 'system' : (partitionFilter as PartitionName))}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[#E5E7EB] bg-white px-3 py-1.5 text-[12.5px] font-medium text-[#374151] hover:bg-[#EEF0F3] whitespace-nowrap shrink-0"
          >
            <Download className="h-3.5 w-3.5" />
            <span>
              Exporter {partitionFilter === 'all' ? 'system' : partitionFilter}/build.prop
            </span>
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-[#6B7280] font-medium bg-white">
                <th className="py-3 px-5">Clé & Partition</th>
                <th className="py-3 px-4">Cible</th>
                <th className="py-3 px-4">Base</th>
                <th className="py-3 px-5 text-right">Décision</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-[#6B7280]">
                    Aucune propriété ne correspond à ce filtre.
                  </td>
                </tr>
              ) : (
                filtered.map((item) => (
                  <tr key={item.id} className="hover:bg-[#FAFBFD] align-top">
                    <td className="py-3.5 px-5 min-w-[240px]">
                      <div className="flex items-center gap-1.5 font-mono text-[#111827] font-medium break-all">
                        {item.protected && (
                          <Lock
                            className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                            aria-label="Clé protégée"
                          />
                        )}
                        <span>{item.key}</span>
                      </div>
                      <div className="mt-1 text-[11.5px] text-[#6B7280] flex items-center gap-1.5">
                        <span className="font-mono">{item.partition}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            item.status === 'conflict'
                              ? 'text-[#D97706] font-medium'
                              : 'text-[#6B7280]'
                          }
                        >
                          {STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      {item.riskReason && (
                        <p className="mt-1 text-[11px] text-[#4B5563] max-w-sm">
                          {item.riskReason}
                        </p>
                      )}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#374151] break-all max-w-[220px]">
                      {item.targetValue ?? <span className="text-[#9CA3AF]">—</span>}
                    </td>
                    <td className="py-3.5 px-4 font-mono text-[#374151] break-all max-w-[220px]">
                      {item.baseValue ?? <span className="text-[#9CA3AF]">—</span>}
                    </td>
                    <td className="py-3.5 px-5 text-right whitespace-nowrap">
                      <div className="inline-flex flex-col items-end gap-1.5">
                        <div className="inline-flex items-center gap-1 p-0.5 rounded-lg bg-[#F3F4F6]">
                          <button
                            type="button"
                            onClick={() => onChangeDecision(item.id, 'keep_target')}
                            disabled={item.targetValue === null}
                            className={`px-2.5 py-1 text-[11.5px] font-medium rounded-md disabled:opacity-40 ${
                              item.decision === 'keep_target'
                                ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                                : 'text-[#6B7280] hover:text-[#111827]'
                            }`}
                          >
                            Cible
                          </button>
                          <button
                            type="button"
                            onClick={() => onChangeDecision(item.id, 'use_base')}
                            disabled={item.baseValue === null}
                            className={`px-2.5 py-1 text-[11.5px] font-medium rounded-md disabled:opacity-40 ${
                              item.decision === 'use_base'
                                ? 'bg-white text-[#2563EB] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                                : 'text-[#6B7280] hover:text-[#111827]'
                            }`}
                          >
                            Base
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onChangeDecision(
                                item.id,
                                'custom',
                                item.customValue ?? item.targetValue ?? item.baseValue ?? ''
                              )
                            }
                            className={`px-2.5 py-1 text-[11.5px] font-medium rounded-md ${
                              item.decision === 'custom'
                                ? 'bg-white text-[#111827] shadow-[0_1px_1px_rgba(0,0,0,0.06)]'
                                : 'text-[#6B7280] hover:text-[#111827]'
                            }`}
                          >
                            Manuel
                          </button>
                        </div>
                        {item.decision === 'custom' && (
                          <input
                            type="text"
                            value={item.customValue ?? ''}
                            onChange={(e) => onChangeDecision(item.id, 'custom', e.target.value)}
                            aria-label={`Valeur personnalisée pour ${item.key}`}
                            className="w-44 rounded-md border border-[#D1D5DB] bg-white px-2.5 py-1 font-mono text-[11.5px] text-[#111827]"
                          />
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
