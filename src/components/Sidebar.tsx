import {
  Cpu,
  FolderSync,
  Home,
  KeyRound,
  Layers,
  PlayCircle,
  SlidersHorizontal,
  X,
} from 'lucide-react';
import { ModuleId, RomProject } from '../types/myporter';

interface SidebarProps {
  activeModule: ModuleId;
  onSelect: (id: ModuleId) => void;
  targetProject: RomProject | null;
  baseProject: RomProject | null;
  openIssuesCount: number;
  mobileOpen: boolean;
  onCloseMobile: () => void;
}

const NAV_ITEMS: Array<{ id: ModuleId; label: string; icon: typeof Home }> = [
  { id: 'accueil', label: 'Accueil', icon: Home },
  { id: 'all-in-one', label: 'All in one', icon: PlayCircle },
  { id: 'build-proper', label: 'Build proper', icon: SlidersHorizontal },
  { id: 'hal-blob', label: 'HAL and BLOB', icon: Layers },
  { id: 'atomic-signer', label: 'Atomic signer', icon: KeyRound },
  { id: 'art-regenerator', label: 'Module art_regenerator', icon: Cpu },
];

export function Sidebar({
  activeModule,
  onSelect,
  targetProject,
  baseProject,
  openIssuesCount,
  mobileOpen,
  onCloseMobile,
}: SidebarProps) {
  const sidebarBody = (
    <div className="flex h-full flex-col bg-[#F8F9FB] border-r border-[#E5E7EB]">
      <div className="flex items-center justify-between px-5 pt-6 pb-5">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#2563EB] text-white font-semibold text-sm">
            MP
          </div>
          <span className="font-[var(--font-display)] text-[17px] font-semibold tracking-tight text-[#111827] whitespace-nowrap shrink-0">
            MyPorter
          </span>
        </div>
        <button
          type="button"
          onClick={onCloseMobile}
          aria-label="Fermer la navigation"
          className="lg:hidden rounded-md p-1.5 text-[#6B7280] hover:bg-[#E5E7EB]/60 hover:text-[#111827]"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <nav aria-label="Modules MyPorter" className="flex-1 px-3 py-1 space-y-1 overflow-y-auto">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeModule === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                onSelect(item.id);
                onCloseMobile();
              }}
              aria-current={active ? 'page' : undefined}
              className={`w-full flex items-center justify-between gap-2.5 rounded-lg px-3 py-2.5 text-left text-[13.5px] font-medium whitespace-nowrap transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#2563EB] ${
                active
                  ? 'bg-[#FFFFFF] text-[#111827] border border-[#E5E7EB] shadow-[0_1px_2px_rgba(17,24,39,0.04)]'
                  : 'text-[#4B5563] border border-transparent hover:bg-[#EEF0F3] hover:text-[#111827]'
              }`}
            >
              <span className="flex items-center gap-2.5 min-w-0">
                <Icon
                  className={`h-4 w-4 shrink-0 ${active ? 'text-[#2563EB]' : 'text-[#6B7280]'}`}
                  strokeWidth={1.85}
                />
                <span className="truncate">{item.label}</span>
              </span>
              {item.id === 'hal-blob' && openIssuesCount > 0 && (
                <span className="font-mono text-[11px] tabular-nums text-[#D97706] shrink-0">
                  {openIssuesCount}
                </span>
              )}
            </button>
          );
        })}
      </nav>

      <div className="border-t border-[#E5E7EB] px-4 py-4 space-y-2.5 text-[12px]">
        <div className="flex items-center gap-1.5 text-[#6B7280] font-medium">
          <FolderSync className="h-3.5 w-3.5 shrink-0" />
          <span>Projets synchronisés</span>
        </div>
        <div className="space-y-1.5 text-[#374151]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6B7280] shrink-0">Cible</span>
            <span className="font-mono text-[11.5px] truncate text-right">
              {targetProject ? targetProject.deviceCodename : 'Non importé'}
            </span>
          </div>
          <div className="flex items-center justify-between gap-2">
            <span className="text-[#6B7280] shrink-0">Base</span>
            <span className="font-mono text-[11.5px] truncate text-right">
              {baseProject ? baseProject.deviceCodename : 'Non importé'}
            </span>
          </div>
        </div>
        <p className="pt-1 text-[11px] text-[#6B7280]">
          Android 12–17 · 100 % hors-ligne
        </p>
      </div>
    </div>
  );

  return (
    <>
      <aside className="hidden lg:block w-[248px] shrink-0 h-screen sticky top-0">
        {sidebarBody}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <button
            type="button"
            aria-label="Fermer le menu"
            onClick={onCloseMobile}
            className="fixed inset-0 bg-[#111827]/25"
          />
          <aside className="relative z-10 w-[264px] max-w-[82vw] h-full shadow-xl">
            {sidebarBody}
          </aside>
        </div>
      )}
    </>
  );
}
