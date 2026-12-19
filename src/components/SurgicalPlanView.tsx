import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ArrowRight,
  Lock,
  Search,
  ShieldCheck,
} from 'lucide-react';
import {
  DeviceProfile,
  PropTargetHit,
  PropZone,
  TargetPartitionName,
} from '../types/myporter';

interface SurgicalPlanViewProps {
  hits: PropTargetHit[];
  profile: DeviceProfile;
  includeDescription: boolean;
  includeRomDeviceKeys: boolean;
  onToggleIncludeDescription: (val: boolean) => void;
  onToggleIncludeRomDeviceKeys: (val: boolean) => void;
  onToggleHit: (id: string) => void;
  onUpdateHitValue: (id: string, value: string) => void;
  onEnableZone: (zone: PropZone, enabled: boolean) => void;
  onContinue: () => void;
}

const ZONE_META: Record<
  PropZone,
  { label: string; shortLabel: string; description: string }
> = {
  identity: {
    label: 'Identité « À propos »',
    shortLabel: 'Identité',
    description:
      'Synchronise le nom, modèle et nom de code sur toutes les partitions (zéro risque pour Setup Wizard).',
  },
  protected: {
    label: 'Clés verrouillées',
    shortLabel: 'Protégées',
    description:
      'Setup Wizard, fingerprint Play Integrity, SDK/API, ART/dexopt et versions ROM restent intacts.',
  },
  hardware: {
    label: 'Matériel / SoC (optionnel)',
    shortLabel: 'Matériel',
    description:
      'Décochées par sécurité : à activer une par une uniquement après un premier boot + Setup Wizard réussis.',
  },
  only_base: {
    label: 'Ajouts Base uniquement',
    shortLabel: 'Ajouts Base',
    description:
      'Clés absentes de la cible : jamais ajoutées automatiquement pour éviter les crashs dans Android 16.',
  },
  other: {
    label: 'Autres clés intactes',
    shortLabel: 'Autres',
    description: 'Lignes système non modifiées.',
  },
};

const SOURCE_TEXT: Record<PropTargetHit['valueSource'], string> = {
  'base-rom': 'ROM de base',
  'device-tree': 'Device Tree',
  profile: 'Profil',
  derived: 'Déduit',
  none: 'Intact',
};

export function SurgicalPlanView({
  hits,
  profile,
  includeDescription,
  includeRomDeviceKeys,
  onToggleIncludeDescription,
  onToggleIncludeRomDeviceKeys,
  onToggleHit,
  onUpdateHitValue,
  onEnableZone,
  onContinue,
}: SurgicalPlanViewProps) {
  const [activeZone, setActiveZone] = useState<PropZone>('identity');
  const [partitionFilter, setPartitionFilter] = useState<'all' | TargetPartitionName>('all');
  const [query, setQuery] = useState('');

  const counts = useMemo(() => {
    const map: Record<PropZone, number> = {
      identity: 0,
      protected: 0,
      hardware: 0,
      only_base: 0,
      other: 0,
    };
    let activeTotal = 0;
    for (const h of hits) {
      map[h.zone] += 1;
      if (h.enabled && !h.locked) activeTotal += 1;
    }
    return { map, activeTotal };
  }, [hits]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return hits.filter((h) => {
      if (h.zone !== activeZone) return false;
      if (partitionFilter !== 'all' && h.partition !== partitionFilter) return false;
      if (!q) return true;
      return (
        h.key.toLowerCase().includes(q) ||
        h.label.toLowerCase().includes(q) ||
        h.currentValue.toLowerCase().includes(q) ||
        h.proposedValue.toLowerCase().includes(q)
      );
    });
  }, [hits, activeZone, partitionFilter, query]);

  const zoneTabs: PropZone[] = ['identity', 'protected', 'hardware', 'only_base'];

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-4">
        <div>
          <h1 className="text-[26px] font-semibold tracking-tight text-[#111827]">
            Plan chirurgical
          </h1>
          <p className="mt-1.5 text-[14px] text-[#4B5563] max-w-2xl leading-relaxed">
            <strong className="text-[#111827] font-semibold tabular-nums">{counts.activeTotal}</strong> modification(s) prête(s) vers{' '}
            <span className="font-mono text-[13px]">{profile.codename}</span> ({profile.model}). Les clés Setup Wizard et Play Integrity sont verrouillées.
          </p>
        </div>

        <button
          type="button"
          onClick={onContinue}
          className="inline-flex items-center gap-2 rounded-lg bg-[#2563EB] px-4 py-2.5 text-[13.5px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Aperçu diff &amp; sortie</span>
          <ArrowRight className="h-4 w-4" />
        </button>
      </div>

      {/* Zone tabs + quick options */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="inline-flex flex-wrap items-center gap-1 p-1 bg-[#E9ECEF] rounded-lg">
          {zoneTabs.map((zone) => {
            const active = activeZone === zone;
            return (
              <button
                key={zone}
                type="button"
                onClick={() => setActiveZone(zone)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-[13px] font-medium rounded-md cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-white text-[#111827] shadow-xs'
                    : 'text-[#4B5563] hover:text-[#111827]'
                }`}
              >
                <span>{ZONE_META[zone].shortLabel}</span>
                <span className="font-mono text-[12px] text-[#6B7280] tabular-nums">
                  {counts.map[zone]}
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="relative">
            <Search className="h-4 w-4 text-[#9CA3AF] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filtrer une clé…"
              aria-label="Filtrer une clé build.prop"
              className="rounded-lg border border-[#D1D5DB] bg-white pl-9 pr-3 py-1.5 text-[13px] text-[#111827] w-52 focus:border-[#2563EB] focus:outline-none"
            />
          </div>
          <select
            value={partitionFilter}
            onChange={(e) => setPartitionFilter(e.target.value as 'all' | TargetPartitionName)}
            aria-label="Filtrer par partition"
            className="rounded-lg border border-[#D1D5DB] bg-white px-3 py-1.5 text-[13px] text-[#111827]"
          >
            <option value="all">Toutes partitions</option>
            <option value="system">system</option>
            <option value="product">product</option>
            <option value="system_ext">system_ext</option>
            <option value="system_dlkm">system_dlkm</option>
            <option value="mi_ext">mi_ext</option>
            <option value="vendor">vendor</option>
            <option value="vendor_dlkm">vendor_dlkm</option>
            <option value="odm">odm</option>
            <option value="odm_dlkm">odm_dlkm</option>
          </select>
        </div>
      </div>

      {/* Zone description + targeted controls */}
      <div className="bg-white border border-[#E5E7EB] rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[#E5E7EB] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="text-[15px] font-semibold text-[#111827] inline-flex items-center gap-2">
              {activeZone === 'protected' && <ShieldCheck className="h-4 w-4 text-[#16A34A]" />}
              {activeZone === 'hardware' && <AlertTriangle className="h-4 w-4 text-[#D97706]" />}
              <span>{ZONE_META[activeZone].label}</span>
            </h2>
            <p className="mt-0.5 text-[12.5px] text-[#6B7280]">
              {ZONE_META[activeZone].description}
            </p>
          </div>

          {activeZone === 'identity' && (
            <div className="flex flex-wrap items-center gap-4 text-[12.5px] text-[#374151] shrink-0">
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeRomDeviceKeys}
                  onChange={(e) => onToggleIncludeRomDeviceKeys(e.target.checked)}
                  className="rounded border-[#D1D5DB] text-[#2563EB]"
                />
                <span>Clés ROM (lineage / lunaris)</span>
              </label>
              <label className="inline-flex items-center gap-2 cursor-pointer">
                <input
                  type="checkbox"
                  checked={includeDescription}
                  onChange={(e) => onToggleIncludeDescription(e.target.checked)}
                  className="rounded border-[#D1D5DB] text-[#2563EB]"
                />
                <span>ro.build.description</span>
              </label>
            </div>
          )}

          {(activeZone === 'hardware' || activeZone === 'only_base') && (
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => onEnableZone(activeZone, false)}
                className="text-[12.5px] font-medium text-[#4B5563] hover:text-[#111827] px-2.5 py-1.5 rounded-md border border-[#E5E7EB] cursor-pointer"
              >
                Tout décocher
              </button>
            </div>
          )}
        </div>

        {/* Clean single-table layout (no nested card soup) */}
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5E7EB] bg-[#F8F9FB] text-[12px] font-medium text-[#6B7280]">
                <th className="py-2.5 pl-5 pr-3 w-12">Actif</th>
                <th className="py-2.5 px-3">Clé &amp; explication</th>
                <th className="py-2.5 px-3 w-48">Valeur actuelle</th>
                <th className="py-2.5 pl-3 pr-5 w-64">Nouvelle valeur</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F0F1F3] text-[13px]">
              {filtered.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-10 text-center text-[#6B7280]">
                    Aucune clé dans cette vue.
                  </td>
                </tr>
              ) : (
                filtered.map((hit) => {
                  const displayVal = hit.customValue ?? hit.proposedValue;
                  const canEdit = !hit.locked;
                  return (
                    <tr
                      key={hit.id}
                      className={hit.enabled ? 'bg-[#F8FAFF]' : 'hover:bg-[#FAFAFB]'}
                    >
                      <td className="py-3 pl-5 pr-3 align-top">
                        {hit.locked ? (
                          <Lock
                            className="h-4 w-4 text-[#16A34A] mt-0.5"
                            aria-label="Clé verrouillée"
                          />
                        ) : (
                          <input
                            type="checkbox"
                            checked={hit.enabled}
                            onChange={() => onToggleHit(hit.id)}
                            aria-label={`Activer ${hit.key}`}
                            className="h-4 w-4 mt-0.5 rounded border-[#D1D5DB] text-[#2563EB] cursor-pointer"
                          />
                        )}
                      </td>
                      <td className="py-3 px-3 align-top">
                        <div className="font-medium text-[#111827]">{hit.label}</div>
                        <div className="mt-0.5 font-mono text-[12px] text-[#2563EB] break-all">
                          {hit.key}
                        </div>
                        <div className="mt-1 text-[12px] text-[#6B7280] flex flex-wrap items-center gap-1.5">
                          <span className="font-mono">{hit.partition}</span>
                          {hit.lineNumber > 0 && (
                            <>
                              <span aria-hidden="true">·</span>
                              <span className="font-mono tabular-nums">L{hit.lineNumber}</span>
                            </>
                          )}
                          <span aria-hidden="true">·</span>
                          <span>{SOURCE_TEXT[hit.valueSource]}</span>
                        </div>
                        <p className="mt-1 text-[12px] text-[#4B5563] max-w-xl leading-relaxed">
                          {hit.reason}
                        </p>
                      </td>
                      <td className="py-3 px-3 align-top font-mono text-[12px] text-[#4B5563] break-all">
                        {hit.currentValue}
                      </td>
                      <td className="py-3 pl-3 pr-5 align-top">
                        {canEdit ? (
                          <input
                            type="text"
                            value={displayVal}
                            onChange={(e) => onUpdateHitValue(hit.id, e.target.value)}
                            aria-label={`Nouvelle valeur pour ${hit.key}`}
                            className={`w-full rounded-md border px-2.5 py-1.5 font-mono text-[12px] ${
                              hit.enabled
                                ? 'border-[#2563EB] bg-white text-[#111827]'
                                : 'border-[#E5E7EB] bg-[#F8F9FB] text-[#4B5563]'
                            }`}
                          />
                        ) : (
                          <span className="font-mono text-[12px] text-[#6B7280] break-all">
                            {hit.currentValue}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
