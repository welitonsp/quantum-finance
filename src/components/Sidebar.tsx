import { useEffect, useRef, useState } from 'react';
import { useNavigation } from '../contexts/NavigationContext';
import {
  LayoutDashboard, Clock, Target, ShieldCheck, Settings, LogOut,
  BrainCircuit, ShoppingBag,
  PieChart, X, ChevronRight, Search,
  type LucideIcon,
} from 'lucide-react';

interface NavItem {
  id: string;
  icon: LucideIcon;
  label: string;
}

interface NavGroup {
  title: string;
  items: NavItem[];
}

interface Props {
  user: { uid: string; displayName?: string | null; photoURL?: string | null } | null;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (open: boolean) => void;
  isSidebarCollapsed: boolean;
  setIsSettingsOpen: (open: boolean) => void;
  handleLogout: () => void;
  onOpenCommandPalette?: () => void;
}

const SIDEBAR_GROUPS_STORAGE_KEY = 'quantum_sidebar_groups';
const DEFAULT_OPEN = new Set(['Navegação']); // grupo único sempre aberto

/** Navegação final: 7 destinos principais (F-12 PR-C6) */
const NAV_GROUPS: NavGroup[] = [
  {
    title: 'Navegação',
    items: [
      { id: 'dashboard', icon: LayoutDashboard, label: 'Hoje'            },
      { id: 'history',   icon: Clock,           label: 'Movimentações'   },
      { id: 'planning',  icon: Target,          label: 'Planejamento'    },
      { id: 'reports',   icon: PieChart,        label: 'Análises'        },
      { id: 'shopping',  icon: ShoppingBag,     label: 'Compras'         },
      { id: 'copilot',   icon: BrainCircuit,    label: 'IA'              },
      { id: 'cofre',     icon: ShieldCheck,     label: 'Governança'      },
    ],
  },
];

export default function Sidebar({
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  isSidebarCollapsed,
  setIsSettingsOpen,
  handleLogout,
  onOpenCommandPalette,
}: Props) {
  const { currentPage, setCurrentPage } = useNavigation();
  const sidebarRef = useRef<HTMLDivElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const compact = isSidebarCollapsed && !isMobileMenuOpen;
  const navControl = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-quantum-accent';

  const [openGroups, setOpenGroups] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem(SIDEBAR_GROUPS_STORAGE_KEY);
      if (stored) return new Set(JSON.parse(stored) as string[]);
    } catch { /* ignore */ }
    return new Set(DEFAULT_OPEN);
  });

  const toggleGroup = (title: string) => {
    setOpenGroups(prev => {
      const next = new Set(prev);
      if (next.has(title)) next.delete(title); else next.add(title);
      try { localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  };

  // Garante que o grupo do item ativo esteja aberto (não esconder a rota atual).
  useEffect(() => {
    const activeGroup = NAV_GROUPS.find(g => g.items.some(item => item.id === currentPage));
    if (!activeGroup) return;
    setOpenGroups(prev => {
      if (prev.has(activeGroup.title)) return prev;
      const next = new Set(prev);
      next.add(activeGroup.title);
      try { localStorage.setItem(SIDEBAR_GROUPS_STORAGE_KEY, JSON.stringify([...next])); } catch { /* ignore */ }
      return next;
    });
  }, [currentPage]);

  useEffect(() => {
    if (!isMobileMenuOpen) return;
    const sidebar = sidebarRef.current;
    const opener = document.activeElement;
    const desktop = window.matchMedia('(min-width: 1024px)');
    const closeOnDesktop = () => { if (desktop.matches) setIsMobileMenuOpen(false); };
    desktop.addEventListener('change', closeOnDesktop);
    closeOnDesktop();
    closeButtonRef.current?.focus();

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        event.stopPropagation();
        setIsMobileMenuOpen(false);
        return;
      }
      if (event.key !== 'Tab' || !sidebar) return;
      const buttons = Array.from(sidebar.querySelectorAll<HTMLButtonElement>('button:not([disabled])'))
        .filter((button) => button.getClientRects().length > 0);
      const first = buttons[0];
      const last = buttons[buttons.length - 1];
      if (!first || !last) return;
      const active = document.activeElement;
      if (!sidebar.contains(active) || active === (event.shiftKey ? first : last)) {
        event.preventDefault();
        (event.shiftKey ? last : first).focus();
      }
    };
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      desktop.removeEventListener('change', closeOnDesktop);
      document.removeEventListener('keydown', onKeyDown, true);
      if ((sidebar?.contains(document.activeElement) || document.activeElement === document.body) &&
          opener instanceof HTMLElement && opener.isConnected && opener.getClientRects().length) {
        opener.focus();
      }
    };
  }, [isMobileMenuOpen, setIsMobileMenuOpen]);

  const handleNavClick = (page: string) => {
    setCurrentPage(page);
    setIsMobileMenuOpen(false);
  };

  const sidebarClasses = `fixed inset-y-0 left-0 z-[60] flex max-w-[calc(100vw-2rem)] shrink-0
    flex-col border-r border-quantum-border bg-quantum-card shadow-xl backdrop-blur-xl
    transition-transform duration-200 ease-out motion-reduce:transition-none
    lg:visible lg:static lg:translate-x-0 lg:shadow-none
    ${isMobileMenuOpen ? 'visible translate-x-0' : 'invisible -translate-x-full'}
    ${compact ? 'w-20' : 'w-64'}`;

  return (
    <>
      {isMobileMenuOpen && (
        <div
          className="fixed inset-0 bg-black/60 backdrop-blur-sm z-50 lg:hidden"
          onClick={() => setIsMobileMenuOpen(false)}
          aria-hidden="true"
        />
      )}

      <div
        ref={sidebarRef}
        id="quantum-sidebar"
        className={sidebarClasses}
        role={isMobileMenuOpen ? 'dialog' : 'complementary'}
        aria-modal={isMobileMenuOpen || undefined}
        aria-label="Navegação principal"
      >
        {/* Logo */}
        <div className={`px-4 py-4 flex shrink-0 items-center ${compact ? 'justify-center' : 'justify-between'}`}>
          {!compact && (
            <div className="flex items-center gap-2">
              <div className="h-9 w-9 shrink-0 rounded-xl bg-quantum-accent/10 border border-quantum-accent/25 flex items-center justify-center">
                <BrainCircuit className="w-5 h-5 text-quantum-fg" />
              </div>
              <span className="text-lg font-semibold text-quantum-fg tracking-tight">
                Quantum
              </span>
            </div>
          )}
          {compact && (
            <div className="h-9 w-9 rounded-xl bg-quantum-accent/10 border border-quantum-accent/25 flex items-center justify-center">
              <BrainCircuit className="w-5 h-5 text-quantum-fg" />
            </div>
          )}
          <button
            ref={closeButtonRef}
            type="button"
            className={`grid h-11 w-11 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary lg:hidden ${navControl}`}
            onClick={() => setIsMobileMenuOpen(false)}
            aria-label="Fechar menu"
          >
            <X className="w-6 h-6" />
          </button>
        </div>

        {/* Busca ⌘K */}
        {!compact && onOpenCommandPalette && (
          <div className="px-4 pb-2">
            <button
              type="button"
              onClick={() => { setIsMobileMenuOpen(false); onOpenCommandPalette(); }}
              className={`flex min-h-11 w-full items-center gap-2 rounded-xl border border-quantum-border bg-quantum-bgSecondary/50 px-3 text-sm text-quantum-fgMuted hover:text-quantum-fg ${navControl}`}
            >
              <Search className="w-3.5 h-3.5 flex-shrink-0" />
              <span className="flex-1 text-left">Buscar…</span>
              <kbd className="text-[10px] font-mono opacity-60">⌘K</kbd>
            </button>
          </div>
        )}

        {/* Grupos de navegação */}
        <nav className="min-h-0 flex-1 overflow-y-auto py-3 space-y-3" aria-label="Módulos do sistema">
          {NAV_GROUPS.map((group) => (
            <div key={group.title} className="px-4">
              {!compact && (
                <button
                  type="button"
                  aria-expanded={openGroups.has(group.title)}
                  aria-controls={`nav-group-${group.title}`}
                  onClick={() => toggleGroup(group.title)}
                  className={`mb-1 flex min-h-11 w-full items-center justify-between rounded-lg px-2 text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg ${navControl}`}
                >
                  <span>{group.title}</span>
                  <ChevronRight
                    className={`w-3 h-3 transition-transform duration-200 ${openGroups.has(group.title) ? 'rotate-90' : ''} motion-reduce:transition-none`}
                  />
                </button>
              )}
              <div
                id={!compact ? `nav-group-${group.title}` : undefined}
                hidden={!compact && !openGroups.has(group.title)}
                className="space-y-1"
              >
                {group.items.map((item) => {
                  const Icon = item.icon;
                  const isActive = currentPage === item.id;
                  return (
                    <button
                      key={item.id}
                      onClick={() => handleNavClick(item.id)}
                      title={compact ? item.label : undefined}
                      aria-label={item.label}
                      aria-current={isActive ? 'page' : undefined}
                      className={`w-full flex items-center ${
                        compact ? 'justify-center px-0' : 'px-4'
                      } min-h-11 rounded-xl transition-colors motion-reduce:transition-none ${navControl} ${
                        isActive
                          ? 'border border-quantum-accent/25 bg-quantum-accent/10 text-quantum-fg'
                          : 'text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg border border-transparent'
                      }`}
                    >
                      <Icon
                        className={`w-4 h-4 flex-shrink-0 ${compact ? '' : 'mr-3'} ${isActive ? 'text-quantum-fg' : 'text-quantum-fgMuted'}`}
                      />
                      {!compact && (
                        <span className="font-semibold text-sm truncate">{item.label}</span>
                      )}
                    </button>
                  );
                })}
              </div>
            </div>
          ))}
        </nav>

        {/* Rodapé */}
        <div className="shrink-0 space-y-1 border-t border-quantum-border p-4 pb-[calc(1rem+env(safe-area-inset-bottom))]">
          <button
            onClick={() => { setIsMobileMenuOpen(false); setIsSettingsOpen(true); }}
            title={compact ? 'Configurações' : undefined}
            aria-label="Configurações"
            className={`w-full flex items-center ${
              compact ? 'justify-center px-0' : 'px-4'
            } min-h-11 ${navControl} text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg rounded-xl transition-colors border border-transparent`}
          >
            <Settings className={`w-4 h-4 flex-shrink-0 ${compact ? '' : 'mr-3'}`} />
            {!compact && <span className="font-semibold text-sm">Configurações</span>}
          </button>

          <button
            onClick={handleLogout}
            title={compact ? 'Sair' : undefined}
            aria-label="Sair do sistema"
            className={`w-full flex items-center ${
              compact ? 'justify-center px-0' : 'px-4'
            } min-h-11 ${navControl} text-[var(--q-badge-danger-fg)] hover:bg-red-500/10 rounded-xl transition-colors border border-transparent`}
          >
            <LogOut className={`w-4 h-4 flex-shrink-0 ${compact ? '' : 'mr-3'}`} />
            {!compact && <span className="font-semibold text-sm">Sair</span>}
          </button>
        </div>
      </div>
    </>
  );
}
