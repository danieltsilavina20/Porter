import { useMemo } from 'react';
import { AlertTriangle, Cpu, Play, ScanSearch, ShieldCheck } from 'lucide-react';
import { ArtCacheItem, ArtConfig } from '../types/myporter';
import { buildArtExecutionSummary } from '../engine/artEngine';

interface ArtRegeneratorViewProps {
  items: ArtCacheItem[];
  config: ArtConfig;
  hasProjects: boolean;
  onUpdateConfig: (patch: Partial<ArtConfig>) => void;
  onDiagnoseArt: () => void;
  isDiagnosingArt?: boolean;
  onRunArt: () => void;
  onGoHome: () => void;
}

export function ArtRegeneratorView({
  items,
  config,
  hasProjects,
  onUpdateConfig,
  onDiagnoseArt,
  isDiagnosingArt = false,
  onRunArt,
  onGoHome,
}: ArtRegeneratorViewProps) {
  const summary = useMemo(() => buildArtExecutionSummary(items, config), [items, config]);

  if (!hasProjects) {
    return (
      <div className="space-y-4">
        <h1 className="text-[24px] font-semibold tracking-tight text-[#111827]">
          Module art_regenerator
        </h1>
        <div className="rounded-xl bg-white border border-[#E5E7EB] p-10 text-center">
          <p className="text-[14.5px] font-medium text-[#111827]">
            Importez d’abord les projets Cible et Base
          </p>
          <p className="mt-1 text-[13px] text-[#6B7280]">
            L’inventaire des fichiers .odex, .vdex, .art et .prof sera généré automatiquement.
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
            Module art_regenerator
          </h1>
          <p className="mt-1 text-[14px] text-[#6B7280] max-w-2xl leading-relaxed">
            Évite les crashs de bytecode Java/Kotlin et les bootloops zygote en nettoyant ou en précompilant les caches ART incompatibles entre la cible et la base.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onDiagnoseArt}
            disabled={isDiagnosingArt}
            className="inline-flex items-center gap-2 rounded-lg border border-[#E5E7EB] bg-white px-3.5 py-2 text-[13px] font-medium text-[#111827] hover:bg-[#F8F9FB] disabled:opacity-60 whitespace-nowrap shrink-0"
          >
            <ScanSearch className="h-4 w-4 text-[#2563EB]" />
            <span>{isDiagnosingArt ? 'Diagnostic…' : 'Diagnostiquer ART'}</span>
          </button>
          <button
            type="button"
            onClick={onRunArt}
            className="inline-flex items-center justify-center gap-2 self-start sm:self-auto w-fit rounded-lg bg-[#2563EB] px-4 py-2 text-[13px] font-medium text-white hover:bg-[#1D4ED8] whitespace-nowrap shrink-0"
          >
            <Play className="h-4 w-4" />
            <span>Exécuter art_regenerator</span>
          </button>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4 items-stretch">
        <div className="flex flex-col justify-between rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Artefacts détectés</div>
          <div className="mt-1.5 text-[22px] font-semibold text-[#111827] font-mono tabular-nums">
            {summary.totalArtifacts}
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Incompatibles Base</div>
          <div className="mt-1.5 text-[22px] font-semibold text-[#D97706] font-mono tabular-nums">
            {summary.incompatibleCount}
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">
            {config.strategy === 'safe_clean' ? 'À nettoyer' : 'À précompiler'}
          </div>
          <div className="mt-1.5 text-[22px] font-semibold text-[#2563EB] font-mono tabular-nums">
            {config.strategy === 'safe_clean' ? summary.toCleanCount : summary.toRecompileCount}
          </div>
        </div>
        <div className="flex flex-col justify-between rounded-xl bg-white border border-[#E5E7EB] px-5 py-4">
          <div className="text-[12px] text-[#6B7280]">Espace libéré (estimé)</div>
          <div className="mt-1.5 text-[22px] font-semibold text-[#16A34A] font-mono tabular-nums">
            {summary.estimatedFreedMb.toFixed(1)} Mo
          </div>
        </div>
      </div>

      <section className="rounded-xl bg-white border border-[#E5E7EB] p-6 space-y-5">
        <h2 className="text-[15px] font-semibold text-[#111827]">
          Stratégie de régénération ART (Ubuntu x86_64 → ARM64)
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <button
            type="button"
            onClick={() => onUpdateConfig({ strategy: 'safe_clean' })}
            className={`text-left rounded-xl border p-4 transition-colors ${
              config.strategy === 'safe_clean'
                ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                : 'border-[#E5E7EB] bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-[14px] text-[#111827]">
              <ShieldCheck className="h-4 w-4 text-[#16A34A]" />
              <span>Safe-clean (recommandé anti-bootloop)</span>
            </div>
            <p className="mt-1.5 text-[12.5px] text-[#4B5563] leading-relaxed">
              Supprime uniquement les caches .odex/.vdex/.art incompatibles et préserve les profils .prof/.dm pour une recompilation propre au premier démarrage du téléphone.
            </p>
          </button>

          <button
            type="button"
            onClick={() => onUpdateConfig({ strategy: 'dex2oat_assisted' })}
            className={`text-left rounded-xl border p-4 transition-colors ${
              config.strategy === 'dex2oat_assisted'
                ? 'border-[#2563EB] bg-[#EFF6FF]/60'
                : 'border-[#E5E7EB] bg-white hover:bg-[#FAFBFD]'
            }`}
          >
            <div className="flex items-center gap-2 font-semibold text-[14px] text-[#111827]">
              <Cpu className="h-4 w-4 text-[#2563EB]" />
              <span>Précompilation dex2oat assistée</span>
            </div>
            <p className="mt-1.5 text-[12.5px] text-[#4B5563] leading-relaxed">
              Utilise un binaire host dex2oat64 compatible avec com.android.art de la cible (ou QEMU user-mode arm64) pour générer les nouveaux oat avant le flash.
            </p>
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-6 pt-1 text-[13px] text-[#374151]">
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.preserveBaseProfiles}
              onChange={(e) => onUpdateConfig({ preserveBaseProfiles: e.target.checked })}
              className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
            />
            <span>Conserver les profils de base (.prof / .dm)</span>
          </label>
          <label className="inline-flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={config.clearDalvikOnFirstBoot}
              onChange={(e) => onUpdateConfig({ clearDalvikOnFirstBoot: e.target.checked })}
              className="h-4 w-4 rounded border-[#D1D5DB] text-[#2563EB]"
            />
            <span>Prévoir la purge dalvik-cache au premier boot</span>
          </label>
        </div>

        {config.strategy === 'dex2oat_assisted' && (
          <div className="space-y-2 pt-1">
            <label
              htmlFor="dex2oat-path"
              className="block text-[12.5px] font-medium text-[#374151]"
            >
              Chemin du binaire dex2oat64 compatible (Ubuntu)
            </label>
            <input
              id="dex2oat-path"
              type="text"
              value={config.hostDex2oatPath}
              onChange={(e) => onUpdateConfig({ hostDex2oatPath: e.target.value })}
              className="w-full max-w-lg rounded-lg border border-[#E5E7EB] bg-white px-3 py-2 font-mono text-[12.5px] text-[#111827]"
            />
            <div className="flex items-start gap-2 text-[12px] text-[#92400E] pt-1">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0 mt-0.5" />
              <span>{summary.safetyNote}</span>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-xl bg-white border border-[#E5E7EB] overflow-hidden">
        <div className="px-6 py-3.5 border-b border-[#E5E7EB] bg-[#F8F9FB] flex items-center justify-between">
          <h2 className="text-[14px] font-semibold text-[#111827]">
            Inventaire des caches ART
          </h2>
          <span className="text-[12px] text-[#6B7280] font-mono tabular-nums">
            {summary.totalSizeMb.toFixed(1)} Mo au total
          </span>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse text-[12.5px]">
            <thead>
              <tr className="border-b border-[#E5E7EB] text-[#6B7280] font-medium">
                <th className="py-3 px-6">Fichier</th>
                <th className="py-3 px-4">Type</th>
                <th className="py-3 px-4">ISA</th>
                <th className="py-3 px-4 text-right">Taille</th>
                <th className="py-3 px-6 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#F3F4F6]">
              {items.map((item) => (
                <tr key={item.id} className="hover:bg-[#FAFBFD]">
                  <td className="py-3 px-6 font-mono text-[#111827] break-all">
                    {item.artifactPath}
                  </td>
                  <td className="py-3 px-4 font-mono text-[#4B5563]">.{item.kind}</td>
                  <td className="py-3 px-4 font-mono text-[#4B5563]">{item.isa}</td>
                  <td className="py-3 px-4 font-mono tabular-nums text-right text-[#374151]">
                    {item.sizeMb.toFixed(1)} Mo
                  </td>
                  <td className="py-3 px-6 text-right font-medium">
                    <span
                      className={
                        item.action === 'clean'
                          ? 'text-[#DC2626]'
                          : item.action === 'recompile'
                            ? 'text-[#2563EB]'
                            : 'text-[#16A34A]'
                      }
                    >
                      {item.action === 'clean'
                        ? 'Nettoyer'
                        : item.action === 'recompile'
                          ? 'Précompiler'
                          : 'Conserver'}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
