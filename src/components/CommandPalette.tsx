import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Search, Plus, BarChart2, Clock, CalendarRange, CalendarDays, Target, Wallet, ShieldCheck, Landmark, BrainCircuit,
  Eye, EyeOff, CreditCard, Repeat, CalendarCheck,
  TrendingUp, Zap, Command,
  TrendingDown, FlaskConical, Receipt, ShoppingBag, ShoppingCart, Users, ShieldAlert, Banknote,
  type LucideIcon,
} from 'lucide-react';
import { usePrivacy } from '../contexts/PrivacyContext';
import { DATA_BACKEND } from '../shared/config/backend';
import { PAGE_NAMES } from '../shared/config/pageNames';
import { useNavigation } from '../contexts/NavigationContext';

interface CommandItem {
  id: string;
  label: string;
  description: string;
  icon: LucideIcon;
  shortcut: string | null;
  group: string;
  action: () => void;
}

const NAV_IDS = new Set([
  'go-dashboard','go-history','go-reports','go-accounts','go-cards',
  'go-recurring','go-contas-a-pagar','go-debts','go-simulation','go-ir',
  'go-shopping','go-purchase-simulator','go-shared-finance',
  'go-quantum','go-anti-tarifa','go-timeline','go-planning','go-remuneracao','go-remuneracao-anual','go-patrimonio','go-investimentos','go-copilot','go-cofre','go-calendar',
]);

interface BuildCommandsArgs {
  navigate: (page: string) => void;
  togglePrivacy: () => void;
  isPrivacyMode: boolean;
  onNewTransaction: () => void;
}

function buildCommands({ navigate, togglePrivacy, isPrivacyMode, onNewTransaction }: BuildCommandsArgs): CommandItem[] {
  const go = (page: keyof typeof PAGE_NAMES) => { navigate(page); toast.success(PAGE_NAMES[page]); };
  return [
    ...(isPrivacyMode ? [] : [{
      id: 'new-transaction', label: 'Nova Transação', description: 'Adicionar receita ou despesa',
      icon: Plus, shortcut: 'Alt+N', group: 'Ações', action: onNewTransaction,
    }]),
    { id: 'go-dashboard', label: PAGE_NAMES.dashboard, description: 'Início: resumo do mês, metas, saúde e projeções',                icon: TrendingUp,   shortcut: null,    group: 'Navegar',  action: () => go('dashboard') },
    { id: 'go-history', label: PAGE_NAMES.history, description: 'Histórico completo de transações',           icon: Clock,        shortcut: null,    group: 'Navegar',  action: () => go('history') },
    { id: 'go-reports', label: PAGE_NAMES.reports, description: 'Gráficos e análises financeiras',            icon: BarChart2,    shortcut: null,    group: 'Navegar',  action: () => go('reports') },
    { id: 'go-accounts', label: PAGE_NAMES.accounts, description: 'Gerenciar contas bancárias',                 icon: Landmark,     shortcut: null,    group: 'Navegar',  action: () => go('accounts') },
    { id: 'go-cards', label: PAGE_NAMES.cards, description: 'Cartões de crédito e faturas',                icon: CreditCard,   shortcut: null,    group: 'Navegar',  action: () => go('cards') },
    DATA_BACKEND === 'supabase'
      ? { id: 'go-contas-a-pagar', label: PAGE_NAMES['contas-a-pagar'], description: 'O que vence, o que foi pago e as despesas fixas', icon: CalendarCheck, shortcut: null, group: 'Navegar', action: () => go('contas-a-pagar') }
      : { id: 'go-recurring', label: PAGE_NAMES.recurring, description: 'Gerenciar assinaturas e recorrências', icon: Repeat, shortcut: null, group: 'Navegar', action: () => go('recurring') },
    { id: 'go-debts', label: PAGE_NAMES.debts, description: 'Plano de quitação de dívidas',               icon: TrendingDown, shortcut: null,    group: 'Navegar',  action: () => go('debts') },
    { id: 'go-simulation', label: PAGE_NAMES.simulation, description: 'Simulação Monte Carlo só com o seu histórico',           icon: FlaskConical, shortcut: null,    group: 'Navegar',  action: () => go('simulation') },
    { id: 'go-ir', label: PAGE_NAMES.ir, description: 'Em Remuneração: ajuste anual, ganho de capital e DARF',               icon: Receipt,      shortcut: null,    group: 'Navegar',  action: () => go('ir') },
    { id: 'go-shopping', label: PAGE_NAMES.shopping, description: 'Listas e histórico de preços',               icon: ShoppingBag,  shortcut: null,    group: 'Navegar',  action: () => go('shopping') },
    { id: 'go-purchase-simulator', label: PAGE_NAMES['purchase-simulator'], description: 'Decidir se vale a pena comprar agora',       icon: ShoppingCart, shortcut: null,    group: 'Navegar',  action: () => go('purchase-simulator') },
    { id: 'go-shared-finance', label: PAGE_NAMES['shared-finance'], description: 'Dividir despesas em grupo',             icon: Users,        shortcut: null,    group: 'Navegar',  action: () => go('shared-finance') },
    { id: 'go-quantum', label: PAGE_NAMES.quantum, description: 'Inteligência artificial financeira',         icon: BrainCircuit, shortcut: null,    group: 'Navegar',  action: () => go('quantum') },
    { id: 'go-anti-tarifa', label: PAGE_NAMES['anti-tarifa'], description: 'Detectar cobranças bancárias ocultas',       icon: ShieldAlert,   shortcut: null,    group: 'Navegar',  action: () => go('anti-tarifa') },
    { id: 'go-timeline', label: PAGE_NAMES.timeline, description: 'Passado registrado + futuro projetado 90d',  icon: CalendarRange, shortcut: null,    group: 'Navegar',  action: () => go('timeline') },
    { id: 'go-planning', label: PAGE_NAMES.planning, description: 'Orçamentos por categoria e metas de poupança', icon: Target,       shortcut: null,    group: 'Navegar',  action: () => go('planning') },
    { id: 'go-remuneracao', label: PAGE_NAMES.remuneracao, description: 'Em Remuneração: conferir o contracheque mensal do RHNet', icon: Banknote,     shortcut: null,    group: 'Navegar',  action: () => go('remuneracao') },
    { id: 'go-remuneracao-anual', label: PAGE_NAMES['remuneracao-anual'], description: 'Em Remuneração: ficha financeira anual do RHNet', icon: Banknote,     shortcut: null,    group: 'Navegar',  action: () => go('remuneracao-anual') },
    { id: 'go-patrimonio', label: PAGE_NAMES.patrimonio, description: 'O que você tem e o que você deve', icon: Wallet,       shortcut: null,    group: 'Navegar',  action: () => go('patrimonio') },
    ...(DATA_BACKEND === 'supabase'
      ? [{ id: 'go-investimentos', label: PAGE_NAMES.investimentos, description: 'Quanto rendeu cada investimento por período', icon: TrendingUp, shortcut: null, group: 'Navegar', action: () => go('investimentos') }]
      : []),
    { id: 'go-copilot', label: PAGE_NAMES.copilot, description: 'Análises locais e ferramentas de IA', icon: BrainCircuit, shortcut: null,    group: 'Navegar',  action: () => go('copilot') },
    { id: 'go-cofre', label: PAGE_NAMES.cofre, description: 'Cofre: LGPD, auditoria, permissões da IA e histórico',         icon: ShieldCheck,  shortcut: null,    group: 'Navegar',  action: () => go('cofre') },
    { id: 'go-calendar', label: PAGE_NAMES.calendar, description: 'Vencimentos, fechamentos de cartão e prazos de metas', icon: CalendarDays, shortcut: null,    group: 'Navegar',  action: () => go('calendar') },
    {
      id:          'toggle-privacy',
      label:       isPrivacyMode ? 'Desativar Modo Privacidade' : 'Ativar Modo Privacidade',
      description: isPrivacyMode ? 'Voltar a exibir os dados ocultos' : 'Ocultar dados nas áreas compatíveis',
      icon:        isPrivacyMode ? Eye : EyeOff,
      shortcut:    'Alt+P',
      group:       'Preferências',
      action: () => { togglePrivacy(); toast.success(isPrivacyMode ? 'Privacidade desativada' : 'Privacidade ativada'); },
    },
  ];
}

interface Props {
  isOpen: boolean;
  onClose: () => void;
  onNewTransaction: () => void;
}

export default function CommandPalette({ isOpen, onClose, onNewTransaction }: Props) {
  const [query,    setQuery]    = useState('');
  const [focusIdx, setFocusIdx] = useState(0);
  const inputRef               = useRef<HTMLInputElement>(null);
  const listRef                = useRef<HTMLDivElement>(null);

  const { togglePrivacy, isPrivacyMode } = usePrivacy();
  const { setCurrentPage }               = useNavigation();

  const navigate = useCallback((page: string) => { setCurrentPage(page); onClose(); }, [setCurrentPage, onClose]);

  const allCommands = useMemo<CommandItem[]>(() => {
    return buildCommands({ navigate, togglePrivacy, isPrivacyMode, onNewTransaction });
  }, [navigate, togglePrivacy, isPrivacyMode, onNewTransaction]);

  const filtered = useMemo<CommandItem[]>(() => {
    if (!query.trim()) return allCommands;
    const q = query.toLowerCase();
    return allCommands.filter(c => c.label.toLowerCase().includes(q) || c.description.toLowerCase().includes(q));
  }, [query, allCommands]);

  // A seleção volta ao primeiro item na mesma atualização do texto: se ficasse para
  // um efeito, um Enter logo após digitar usaria a posição da lista antiga e não abriria nada.
  const search = (text: string) => { setQuery(text); setFocusIdx(0); };

  // Foco robusto ao abrir: imediato (input já montado no commit), reforçado no
  // próximo frame e após um pequeno atraso — cobre a montagem animada do
  // AnimatePresence e o carregamento lazy. Timers limpos ao fechar/desmontar.
  // (`autoFocus` não é usado: `jsx-a11y/no-autofocus` é gate de regressão F-12.)
  useEffect(() => {
    if (!isOpen) return undefined;
    setQuery(''); setFocusIdx(0);
    const focusInput = () => inputRef.current?.focus();
    focusInput();
    const rafId     = window.requestAnimationFrame(focusInput);
    const timeoutId = window.setTimeout(focusInput, 50);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.clearTimeout(timeoutId);
    };
  }, [isOpen]);

  useEffect(() => {
    const el = listRef.current?.children[focusIdx] as HTMLElement | undefined;
    el?.scrollIntoView({ block: 'nearest' });
  }, [focusIdx]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'ArrowDown')  { e.preventDefault(); setFocusIdx(i => Math.min(i + 1, filtered.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setFocusIdx(i => Math.max(i - 1, 0)); }
    else if (e.key === 'Enter') {
      e.preventDefault();
      const cmd = filtered[focusIdx];
      if (cmd) { cmd.action(); if (!NAV_IDS.has(cmd.id)) onClose(); }
    } else if (e.key === 'Escape') {
      // Closing can synchronously restore the editor's Escape listener.
      // Keep this event in the palette even when the query is already empty.
      e.preventDefault();
      e.stopPropagation();
      if (query !== '') search('');
      else onClose();
    }
  };

  const groups = useMemo(() => {
    const map = new Map<string, CommandItem[]>();
    filtered.forEach(cmd => {
      if (!map.has(cmd.group)) map.set(cmd.group, []);
      map.get(cmd.group)!.push(cmd);
    });
    return map;
  }, [filtered]);

  const flatItems = useMemo<CommandItem[]>(() => {
    const arr: CommandItem[] = [];
    groups.forEach(cmds => cmds.forEach(c => arr.push(c)));
    return arr;
  }, [groups]);

  return (
    <AnimatePresence>
      {isOpen && (
        <>
          <motion.div
            key="cp-overlay"
            initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}
            transition={{ duration: 0.15 }}
            className="fixed inset-0 z-[200] bg-quantum-bg/60 backdrop-blur-sm"
            onClick={onClose}
            aria-hidden="true"
          />

          <motion.div
            key="cp-modal"
            role="dialog" aria-modal="true"
            aria-label="Paleta de Comandos"
            initial={{ opacity: 0, scale: 0.95, y: -8 }}
            animate={{ opacity: 1, scale: 1,    y: 0   }}
            exit={{   opacity: 0, scale: 0.95, y: -8   }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            // Centraliza por margem: o framer-motion escreve o próprio `transform`
            // e anularia um `-translate-x-1/2`, jogando a paleta para fora no celular.
            className="fixed top-[max(1rem,8dvh)] sm:top-[15%] inset-x-0 mx-auto z-[201] w-full max-w-xl"
          >
            <div className="mx-4 rounded-2xl overflow-hidden backdrop-blur-xl shadow-2xl shadow-black/60 bg-quantum-card/80 border border-quantum-border">

              <div
                role="combobox" aria-expanded={true} aria-haspopup="listbox" aria-controls="cp-listbox" aria-owns="cp-listbox"
                className="flex items-center gap-3 px-4 py-3.5 border-b border-quantum-border"
              >
                <Search className="w-4 h-4 text-quantum-fgMuted shrink-0" aria-hidden="true" />
                <input
                  ref={inputRef}
                  id="cp-input" type="text" role="searchbox"
                  aria-label="Paleta de Comandos"
                  aria-autocomplete="list" aria-controls="cp-listbox"
                  aria-activedescendant={filtered.length > 0 ? `command-item-${focusIdx}` : undefined}
                  value={query}
                  onChange={e => search(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Pesquisar comandos…"
                  className="flex-1 bg-transparent text-quantum-fg text-base sm:text-sm outline-none placeholder-slate-500"
                  autoComplete="off" spellCheck={false}
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-xs font-mono bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted">
                    <Command className="w-2.5 h-2.5" />K
                  </kbd>
                </div>
              </div>

              <div ref={listRef} id="cp-listbox" role="listbox" aria-label="Comandos disponíveis" className="max-h-[min(360px,50dvh)] overflow-y-auto overscroll-contain custom-scrollbar py-2">
                {filtered.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-quantum-fgMuted">
                    <Zap className="w-8 h-8 opacity-30" />
                    <span className="text-sm">Nenhum comando encontrado</span>
                  </div>
                ) : (
                  Array.from(groups.entries()).map(([groupName, cmds]) => (
                    <div key={groupName}>
                      <div className="px-4 py-1.5 text-xs font-semibold flex items-center gap-1.5 text-quantum-fgMuted">
                        {groupName}
                      </div>

                      {cmds.map(cmd => {
                        const globalIdx = flatItems.findIndex(c => c.id === cmd.id);
                        const isActive  = globalIdx === focusIdx;
                        const Icon      = cmd.icon;
                        return (
                          <button
                            key={cmd.id}
                            id={`command-item-${globalIdx}`}
                            role="option" aria-selected={isActive}
                            onClick={() => { cmd.action(); onClose(); }}
                            // Só o mouse em movimento escolhe: a lista pode surgir debaixo de um cursor parado.
                            onMouseMove={() => setFocusIdx(globalIdx)}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 min-h-11 text-left transition-colors ${isActive ? 'bg-quantum-accent/15 text-quantum-fg' : 'text-quantum-fg hover:bg-quantum-bgSecondary'}`}
                          >
                            <div className={`p-1.5 rounded-lg shrink-0 ${isActive ? 'bg-quantum-accent/20 text-quantum-accent' : 'bg-quantum-bgSecondary text-quantum-fgMuted'}`}>
                              <Icon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{cmd.label}</div>
                              <div className="text-xs text-quantum-fgMuted truncate">{cmd.description}</div>
                            </div>
                            {cmd.shortcut && (
                              <kbd className="shrink-0 hidden sm:inline-flex px-1.5 py-0.5 rounded bg-quantum-bgSecondary border border-quantum-border text-xs text-quantum-fgMuted font-mono">
                                {cmd.shortcut}
                              </kbd>
                            )}
                          </button>
                        );
                      })}
                    </div>
                  ))
                )}
              </div>

              <div className="hidden sm:flex items-center justify-between px-4 py-2.5 border-t border-quantum-border text-xs text-quantum-fgMuted">
                <div className="flex items-center gap-3">
                  <span><kbd className="font-mono">↑↓</kbd> navegar</span>
                  <span><kbd className="font-mono">Enter</kbd> executar</span>
                  <span><kbd className="font-mono">Esc</kbd> {query ? 'limpar' : 'fechar'}</span>
                </div>
                <span className="text-quantum-fgMuted">{filtered.length} {filtered.length === 1 ? 'comando' : 'comandos'}</span>
              </div>
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
