import { LayoutDashboard, Clock, Target, BrainCircuit, Menu } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';

export interface MobileNavItem {
  /** id de página (`currentPage`/NavigationContext) */
  id: string;
  label: string;
  shortLabel?: string;
  icon: LucideIcon;
}

interface Props {
  activeSection?: string;
  currentPage: string;
  onNavigate: (page: string) => void;
  /** Abre o menu completo (Sidebar mobile) — item "Mais" */
  onOpenMenu: () => void;
  isMenuOpen?: boolean;
  /** Itens principais (default: 4 atalhos essenciais) */
  items?: MobileNavItem[];
}

const DEFAULT_ITEMS: MobileNavItem[] = [
  { id: 'dashboard', label: 'Hoje',         icon: LayoutDashboard },
  { id: 'history',   label: 'Movimentações', shortLabel: 'Histórico', icon: Clock },
  { id: 'planning',  label: 'Planejar',     icon: Target },
  { id: 'copilot',   label: 'IA',           icon: BrainCircuit },
];

/**
 * Navegação inferior do mobile (PR 6 — UI/UX premium). Renderizada no slot
 * `bottomNav` do AppShell, em uma linha própria na base e visível só no mobile (`lg:hidden`).
 * Reusa o roteamento por `currentPage` (sem react-router). Inclui o item "Mais"
 * que abre o menu completo (Sidebar mobile). Acessível: `<nav>` + `aria-current`.
 */
export function MobileBottomNav({ activeSection, currentPage, onNavigate, onOpenMenu, isMenuOpen = false, items = DEFAULT_ITEMS }: Props) {
  const cell =
    'flex flex-col items-center justify-center gap-1 flex-1 min-w-0 min-h-11 py-2 ' +
    'text-[11px] transition-colors motion-reduce:transition-none focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-current rounded-lg';

  return (
    <nav
      aria-label="Navegação principal"
      className="lg:hidden relative z-40 flex shrink-0 items-stretch gap-1 px-2 pt-1.5 pb-[calc(0.375rem+env(safe-area-inset-bottom))] bg-quantum-card border-t border-quantum-border"
    >
      {items.map(({ id, label, shortLabel, icon: Icon }) => {
        const active = (activeSection ?? currentPage) === id;
        return (
          <button
            key={id}
            type="button"
            onClick={() => onNavigate(id)}
            aria-label={label}
            aria-current={currentPage === id ? 'page' : active ? 'location' : undefined}
            className={`${cell} ${active ? 'bg-quantum-accentDim text-quantum-accent font-bold' : 'font-medium text-quantum-fgMuted hover:text-quantum-fg'}`}
          >
            <Icon aria-hidden="true" strokeWidth={active ? 2.2 : 1.7} className="w-5 h-5 shrink-0" />
            <span className="max-w-full break-words leading-tight">{shortLabel ?? label}</span>
          </button>
        );
      })}
      <button
        type="button"
        onClick={onOpenMenu}
        className={`${cell} font-medium text-quantum-fgMuted hover:text-quantum-fg`}
        aria-label="Abrir menu completo"
        aria-controls="quantum-sidebar"
        aria-expanded={isMenuOpen}
      >
        <Menu strokeWidth={1.7} className="w-5 h-5 shrink-0" />
        <span>Mais</span>
      </button>
    </nav>
  );
}
