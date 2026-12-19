import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Download,
  FolderOpen,
  Lock,
  RefreshCw,
  ScanSearch,
  Search,
} from 'lucide-react';
import {
  ApplyOutputResult,
  BuildPropConfig,
  OutputMode,
  PartitionName,
  PropDecision,
  PropDiffItem,
} from '../types/myporter';
import {
  detectSdkRegression,
  explainPropForHumans,
  serializeMergedBuildProp,
} from '../engine/propEngine';
import { downloadTextFile } from '../utils/download';

interface BuildProperViewProps {
  items: PropDiffItem[];
  config: BuildPropConfig;
  hasProjects: boolean;
  targetName?: string;
  baseName?: string;
  outputMode: OutputMode;
  onChangeOutputMode: (mode: OutputMode) => void;
  lastApplyResult: ApplyOutputResult | null;
  onDiagnose: () => void;
  isDiagnosing?: boolean;
  onUpdateConfig: (patch: Partial<BuildPropConfig>) => void;
  onRunAuto: () => void;
  onChangeDecision: (id: string, decision: PropDecision, customValue?: string) => void;
  onApply: () => void;
  onOpenFolder?: (dirPath: string) => void;
  onGoHome: () => void;
}

const STATUS_LABELS: Record<PropDiffItem['status'], string> = {
  conflict: 'Différence',
  only_base: 'Base seule',
  only_target: 'Cible seule',
  identical: 'Identique',
};

export function BuildProperView({
  items,
  config,
  hasProjects,
  targetName,
  baseName,
  outputMode,
  onChangeOutputMode,
  lastApplyResult,
  onDiagnose,
  isDiagnosing = false,
  onUpdateConfig,
  onRunAuto,
  onChangeDecision,
  onApply,
  onOpenFolder,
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
        const info = explainPropForHumans(item);
        return (
          item.key.toLowerCase().includes(q) ||
          info.humanTitle.toLowerCase().includes(q) ||
          (item.targetValue ?? '').toLowerCase().includes(q) ||
          (item.baseValue ?? '').toLowerCase().includes(q)
        );
      }
      return true;
    });
  }, [items, partitionFilter, statusFilter, search]);

  const diffsCount = items.filter((i) => i.status !== 'identical').length;
  const adoptedBaseCount = items.filter((i) => i.status !== 'identical' && i.decision === 'use_base').length;
  const keptTargetCount = items.filter((i) => i.status !== 'identical' && i.decision === 'keep_target').length;
  const conflictCount = items.filter((i) => i.status === 'conflict').length;
  const protectedCount = items.filter((i) => i.protected).length;

  const partitionBreakdown = useMemo(() => {
    const map = new Map<PartitionName, { total: number; diffs: number; conflicts: number }>();
    for (const item of items) {
      const cur = map.get(item.partition) ?? { total: 0, diffs: 0, conflicts: 0 };
      cur.total += 1;
      if (item.status !== 'identical') cur.diffs += 1;
      if (item.status === 'conflict') cur.conflicts += 1;
      map.set(item.partition, cur);
    }
    return Array.from(map.entries());
  }, [items]);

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
            Compare chaque ligne de réglage entre <strong className="text-[#111827]">{targetName || 'la Cible'}</strong> et <strong className="text-[#111827]">{baseName || 'la Base'}</strong> en français simple, puis génère les fichiers fusionnés sans risque.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onDiagnose}
            disabled={isDiagnosing}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <ScanSearch className="h-4 w-4 text-[#2563EB]" />
            <span>{isDiagnosing ? 'Analyse…' : 'Diagnostiquer'}</span>
          </button>

          <select
            value={outputMode}
            onChange={(e) => onChangeOutputMode(e.target.value as OutputMode)}
            aria-label="Destination des fichiers appliqués"
            className="rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 text-[12.5px] font-medium text-[#374151]"
          >
            <option value="out">Sortie : Dossier OUT (format original exact)</option>
            <option value="target">Sortie : Remplacer dans Cible (+ sauvegarde)</option>
          </select>

          <button
            type="button"
            onClick={onApply}
            disabled={regressions.length > 0 || items.length === 0}
            className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] disabled:bg-[#93C5FD] whitespace-nowrap shrink-0"
          >
            <Check className="h-4 w-4" />
            <span>Appliquer</span>
          </button>
        </div>
      </div>

      {lastApplyResult && (
        <div className="rounded-xl bg-[#F0FDF4] border border-[#BBF7D0] px-5 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-[13px] text-[#166534]">
          <div className="flex items-start gap-2.5">
            <CheckCircle2 className="h-4 w-4 shrink-0 mt-0.5 text-[#16A34A]" />
            <div>
              <div className="font-semibold">
                {lastApplyResult.writtenCount} fichier(s) enregistré(s) ({lastApplyResult.outputMode === 'out' ? 'dossier OUT séparé' : 'Cible mise à jour avec sauvegarde'})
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

      {regressions.length > 0 && (
        <div className="rounded-xl bg-[#FEF2F2] border border-[#FECACA] px-4 py-3 flex items-start gap-2.5 text-[13px] text-[#991B1B]">
          <AlertTriangle className="h-4 w-4 shrink-0 mt-0.5" />
          <div>
            <strong>Danger détecté :</strong> modifier{' '}
            {regressions.map((r) => r.key).join(', ')} peut empêcher le téléphone de démarrer. Repassez ces lignes sur « Garder Cible ».
          </div>
        </div>
      )}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Lignes comparées</div>
          <div className="mt-1 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {items.length}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Différences trouvées</div>
          <div className="mt-1 text-[22px] font-semibold text-[#D97706] font-mono tabular-nums">
            {diffsCount}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Gardées de la Cible</div>
          <div className="mt-1 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {keptTargetCount}
          </div>
        </div>
        <div className="rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Reprises de la Base</div>
          <div className="mt-1 text-[22px] font-semibold text-[#2563EB] font-mono tabular-nums">
            {adoptedBaseCount}
          </div>
        </div>
      </div>

      {partitionBreakdown.length > 0 && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-[14px] font-semibold text-[#111827]">
              Cartographie des écarts par partition
            </h2>
            <span className="text-[12px] text-[#6B7280]">
              {protectedCount} clé(s) critique(s) protégée(s) · {conflictCount} valeur(s) différente(s)
            </span>
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3">
            {partitionBreakdown.map(([part, stats]) => (
              <button
                key={part}
                type="button"
                onClick={() => setPartitionFilter(partitionFilter === part ? 'all' : part)}
                className={`text-left rounded-lg border px-3.5 py-2.5 transition-colors ${
                  partitionFilter === part
                    ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                    : 'border-[#E5E7EB] bg-[#F8F9FB] hover:bg-[#EEF2FF]/40'
                }`}
              >
                <div className="font-mono text-[12.5px] font-semibold text-[#111827]">{part}</div>
                <div className="mt-0.5 text-[11.5px] text-[#4B5563]">
                  <span className="font-mono font-semibold text-[#D97706] tabular-nums">{stats.diffs}</span> écart(s) / {stats.total}
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      <div className="flex items-center gap-1 p-1 bg-[#E5E7EB]/60 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => onUpdateConfig({ mode: 'auto' })}
          className={`px-3 py-1.5 text-[12.5px] font-medium rounded-md whitespace-nowrap ${
            config.mode === 'auto'
              ? 'bg-white text-[#111827] shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
              : 'text-[#6B7280] hover:text-[#111827]'
          }`}
        >
          Réglages automatiques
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
          Comparateur ligne par ligne
        </button>
      </div>

      {config.mode === 'auto' && (
        <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div>
              <h2 className="text-[15px] font-semibold text-[#111827]">
                Règles simples de fusion
              </h2>
              <p className="text-[12.5px] text-[#6B7280]">
                Cochez ce que MyPorter doit faire automatiquement, puis cliquez sur « Recalculer ».
              </p>
            </div>
            <button
              type="button"
              onClick={onRunAuto}
              className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-[#F8F9FB] px-3.5 py-2 text-[12.5px] font-medium text-[#111827] hover:bg-[#EEF0F3] whitespace-nowrap shrink-0"
            >
              <RefreshCw className="h-3.5 w-3.5 text-[#2563EB]" />
              <span>Recalculer</span>
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
            {[
              {
                key: 'preferBaseDeviceIdentity' as const,
                label: 'Garder le nom et modèle du téléphone de la Base',
                desc: 'Affiche votre vrai appareil dans Paramètres (ex. tucana au lieu de raphael), sans casser la ROM.',
              },
              {
                key: 'protectSystemApi' as const,
                label: 'Verrouiller SDK, VNDK, API level et Treble (Cible)',
                desc: 'Protège l’intégrité et le démarrage Android 12 à 17.',
              },
              {
                key: 'syncDisplayDensity' as const,
                label: 'Prendre l’affichage écran (DPI, couleurs) de la Base',
                desc: 'Évite les icônes trop grosses ou mal calibrées.',
              },
              {
                key: 'syncHardwareProps' as const,
                label: 'Prendre les réglages matériels (SoC, caméra, son, réseau) de la Base',
                desc: 'Assure la compatibilité physique avec le vendor de la Base.',
              },
              {
                key: 'preserveTargetFingerprint' as const,
                label: 'Garder l’empreinte logicielle (fingerprint) de la Cible',
                desc: 'Conserve la cohérence interne de la ROM portée (modifiez si besoin).',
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
          <p className="text-[12px] text-[#6B7280]">
            Format original 100 % préservé : aucun commentaire ajouté, aucun réordonnancement. Seules les valeurs modifiées sont remplacées dans leurs fichiers d’origine.
          </p>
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
                placeholder="Chercher un réglage (écran, photo, SDK)…"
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
              <option value="diffs">Écarts uniquement ({diffsCount})</option>
              <option value="conflict">Valeurs différentes ({conflictCount})</option>
              <option value="protected">Clés protégées ({protectedCount})</option>
              <option value="all">Toutes les lignes ({items.length})</option>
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
                <th className="py-3 px-5">Ce que c’est (et la clé technique)</th>
                <th className="py-3 px-4">Valeur Cible</th>
                <th className="py-3 px-4">Valeur Base</th>
                <th className="py-3 px-5 text-right">Choix final</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 px-6 text-center text-[#6B7280] space-y-3">
                    {items.length === 0 ? (
                      <>
                        <p className="font-medium text-[#111827]">
                          Aucun fichier build.prop n’a encore été lu dans vos projets.
                        </p>
                        <p className="text-[12.5px]">
                          Cliquez sur « Diagnostiquer » pour re-scanner les vrais fichiers build.prop de la Cible et de la Base.
                        </p>
                        <button
                          type="button"
                          onClick={onDiagnose}
                          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2 text-[12.5px] font-medium text-white hover:bg-[#1D4ED8]"
                        >
                          <ScanSearch className="h-4 w-4" />
                          <span>Diagnostiquer maintenant</span>
                        </button>
                      </>
                    ) : (
                      <p>Aucune propriété ne correspond à ce filtre. Essayez « Toutes les lignes ».</p>
                    )}
                  </td>
                </tr>
              ) : (
                filtered.map((item) => {
                  const human = explainPropForHumans(item);
                  const isDiff = item.status === 'conflict';
                  return (
                    <tr key={item.id} className="hover:bg-[#FAFBFD] align-top">
                      <td className="py-3.5 px-5 min-w-[260px]">
                        <div className="flex items-center gap-1.5 text-[13px] font-semibold text-[#111827]">
                          {item.protected && (
                            <Lock
                              className="h-3.5 w-3.5 text-[#2563EB] shrink-0"
                              aria-label="Clé protégée"
                            />
                          )}
                          <span>{human.humanTitle}</span>
                        </div>
                        <div className="mt-0.5 font-mono text-[11.5px] text-[#4B5563] break-all">
                          {item.key}
                        </div>
                        <div className="mt-1 text-[11.5px] text-[#6B7280] flex items-center gap-1.5">
                          <span className="font-mono">{item.partition}</span>
                          <span aria-hidden="true">·</span>
                          <span
                            className={
                              isDiff
                                ? 'text-[#D97706] font-medium'
                                : 'text-[#6B7280]'
                            }
                          >
                            {STATUS_LABELS[item.status]}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="text-[#2563EB] font-medium">
                            Conseil : {item.recommendedDecision === 'use_base' ? 'Base' : 'Cible'}
                          </span>
                        </div>
                        <p className="mt-1 text-[11.5px] text-[#4B5563] max-w-md leading-relaxed">
                          {item.riskReason || human.humanWhy}
                        </p>
                      </td>
                      <td
                        className={`py-3.5 px-4 font-mono break-all max-w-[220px] ${
                          item.decision === 'keep_target'
                            ? 'text-[#111827] font-semibold bg-[#F0FDF4]/60'
                            : 'text-[#6B7280]'
                        }`}
                      >
                        {item.targetValue ?? <span className="text-[#9CA3AF]">(absent)</span>}
                      </td>
                      <td
                        className={`py-3.5 px-4 font-mono break-all max-w-[220px] ${
                          item.decision === 'use_base'
                            ? 'text-[#1D4ED8] font-semibold bg-[#EFF6FF]/70'
                            : 'text-[#6B7280]'
                        }`}
                      >
                        {item.baseValue ?? <span className="text-[#9CA3AF]">(absent)</span>}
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
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
