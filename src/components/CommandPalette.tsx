import { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import toast from 'react-hot-toast';
import {
  Search, Plus, BarChart2, Clock, CalendarRange, CalendarDays, Target, Wallet, ShieldCheck, Landmark, BrainCircuit,
  Eye, EyeOff, CreditCard, Repeat,
  TrendingUp, Zap, Command, Scissors, HeartPulse, FileText,
  TrendingDown, FlaskConical, Receipt, ShoppingBag, ShoppingCart, Users, ShieldAlert, Banknote,
  type LucideIcon,
} from 'lucide-react';
import { usePrivacy } from '../contexts/PrivacyContext';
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

const QUICK_ACTION_COMMANDS: CommandItem[] = [
  {
    id:          'cmd-cut-lazer',
    label:       'Simular corte de 15% em lazer',
    description: 'Projeta economia mensal com redução de gastos em lazer — use o Centro de Simulação',
    icon:        Scissors,
    shortcut:    null,
    group:       'Ações Rápidas',
    action: () => {
      toast('Simulação de corte disponível no Centro de Simulação (Monte Carlo).', { icon: '✂️', duration: 5000 });
    },
  },
  {
    id:          'cmd-killer-habit',
    label:       'Qual hábito está me matando?',
    description: 'Análise de padrões — em breve via Quantum AI',
    icon:        HeartPulse,
    shortcut:    null,
    group:       'Ações Rápidas',
    action: () => {
      toast('Funcionalidade em desenvolvimento. Em breve disponível no Quantum AI.', { icon: '🧠', duration: 5000 });
    },
  },
  {
    id:          'cmd-debt-report',
    label:       'Exportar relatório de endividamento',
    description: 'Gera PDF com análise de exposição a dívidas e projeções — em breve',
    icon:        FileText,
    shortcut:    null,
    group:       'Ações Rápidas',
    action: () => {
      toast('Exportação de relatório de endividamento em desenvolvimento.', { icon: '📊', duration: 5000 });
    },
  },
];

const NAV_IDS = new Set([
  'go-dashboard','go-history','go-reports','go-accounts','go-cards',
  'go-recurring','go-debts','go-simulation','go-ir',
  'go-shopping','go-purchase-simulator','go-shared-finance',
  'go-quantum','go-anti-tarifa','go-timeline','go-planning','go-remuneracao','go-patrimonio','go-copilot','go-cofre','go-calendar',
]);

interface BuildCommandsArgs {
  navigate: (page: string) => void;
  togglePrivacy: () => void;
  isPrivacyMode: boolean;
  onNewTransaction: () => void;
}

function buildCommands({ navigate, togglePrivacy, isPrivacyMode, onNewTransaction }: BuildCommandsArgs): CommandItem[] {
  return [
    ...(isPrivacyMode ? [] : [{
      id: 'new-transaction', label: 'Nova Transação', description: 'Adicionar receita ou despesa',
      icon: Plus, shortcut: 'Alt+N', group: 'Ações', action: onNewTransaction,
    }]),
    { id: 'go-dashboard',         label: 'Início',                    description: 'Ir para o painel principal',                icon: TrendingUp,   shortcut: null,    group: 'Navegar',  action: () => { navigate('dashboard');          toast.success('Início'); } },
    { id: 'go-history',           label: 'Movimentações',             description: 'Histórico completo de transações',           icon: Clock,        shortcut: null,    group: 'Navegar',  action: () => { navigate('history');            toast.success('Movimentações'); } },
    { id: 'go-reports',           label: 'BI & Relatórios',           description: 'Gráficos e análises financeiras',            icon: BarChart2,    shortcut: null,    group: 'Navegar',  action: () => { navigate('reports');            toast.success('BI & Relatórios'); } },
    { id: 'go-accounts',          label: 'Contas',                    description: 'Gerenciar contas bancárias',                 icon: Landmark,     shortcut: null,    group: 'Navegar',  action: () => { navigate('accounts');           toast.success('Contas'); } },
    { id: 'go-cards',             label: 'Cartões de Crédito',        description: 'Gerenciar cartões e faturas',                icon: CreditCard,   shortcut: null,    group: 'Navegar',  action: () => { navigate('cards');              toast.success('Cartões de Crédito'); } },
    { id: 'go-recurring',         label: 'Despesas Fixas',            description: 'Gerenciar assinaturas e recorrências',       icon: Repeat,       shortcut: null,    group: 'Navegar',  action: () => { navigate('recurring');          toast.success('Despesas Fixas'); } },
    { id: 'go-debts',             label: 'Dívidas',                   description: 'Plano de quitação de dívidas',               icon: TrendingDown, shortcut: null,    group: 'Navegar',  action: () => { navigate('debts');              toast.success('Dívidas'); } },
    { id: 'go-simulation',        label: 'Simulação Monte Carlo',     description: 'Simulador de cenários financeiros',           icon: FlaskConical, shortcut: null,    group: 'Navegar',  action: () => { navigate('simulation');         toast.success('Simulação Monte Carlo'); } },
    { id: 'go-ir',                label: 'Imposto de Renda',          description: 'Em Remuneração: ajuste anual, ganho de capital e DARF',               icon: Receipt,      shortcut: null,    group: 'Navegar',  action: () => { navigate('ir');                 toast.success('Imposto de Renda'); } },
    { id: 'go-shopping',          label: 'Compras Inteligentes',      description: 'Listas e histórico de preços',               icon: ShoppingBag,  shortcut: null,    group: 'Navegar',  action: () => { navigate('shopping');           toast.success('Compras Inteligentes'); } },
    { id: 'go-purchase-simulator',label: 'Simulador de Compra',       description: 'Decidir se vale a pena comprar agora',       icon: ShoppingCart, shortcut: null,    group: 'Navegar',  action: () => { navigate('purchase-simulator'); toast.success('Simulador de Compra'); } },
    { id: 'go-shared-finance',    label: 'Finanças Compartilhadas',   description: 'Split de despesas entre grupos',             icon: Users,        shortcut: null,    group: 'Navegar',  action: () => { navigate('shared-finance');     toast.success('Finanças Compartilhadas'); } },
    { id: 'go-quantum',           label: 'Quantum AI',                description: 'Inteligência artificial financeira',         icon: BrainCircuit, shortcut: null,    group: 'Navegar',  action: () => { navigate('quantum');            toast.success('Quantum AI'); } },
    { id: 'go-anti-tarifa',       label: 'Agente Anti-Tarifa',        description: 'Detectar cobranças bancárias ocultas',       icon: ShieldAlert,   shortcut: null,    group: 'Navegar',  action: () => { navigate('anti-tarifa');        toast.success('Agente Anti-Tarifa'); } },
    { id: 'go-timeline',          label: 'Timeline Financeira',       description: 'Passado registrado + futuro projetado 90d',  icon: CalendarRange, shortcut: null,    group: 'Navegar',  action: () => { navigate('timeline');           toast.success('Timeline Financeira'); } },
    { id: 'go-planning',          label: 'Planejamento',              description: 'Orçamentos por categoria e metas de poupança', icon: Target,       shortcut: null,    group: 'Navegar',  action: () => { navigate('planning');           toast.success('Planejamento'); } },
    { id: 'go-remuneracao',       label: 'Contracheque',              description: 'Em Remuneração: conferir o contracheque mensal do RHNet', icon: Banknote,     shortcut: null,    group: 'Navegar',  action: () => { navigate('remuneracao');        toast.success('Contracheque'); } },
    { id: 'go-remuneracao-anual', label: 'Ficha anual',               description: 'Em Remuneração: ficha financeira anual do RHNet', icon: Banknote,     shortcut: null,    group: 'Navegar',  action: () => { navigate('remuneracao-anual');  toast.success('Ficha anual'); } },
    { id: 'go-patrimonio',        label: 'Patrimônio & Objetivos',    description: 'Visão consolidada de ativos, passivos e metas', icon: Wallet,       shortcut: null,    group: 'Navegar',  action: () => { navigate('patrimonio');         toast.success('Patrimônio & Objetivos'); } },
    { id: 'go-copilot',           label: 'Quantum Intelligence',                description: 'Análises locais e ferramentas de IA', icon: BrainCircuit, shortcut: null,    group: 'Navegar',  action: () => { navigate('copilot');            toast.success('Quantum Intelligence'); } },
    { id: 'go-cofre',             label: 'Cofre & Governança',        description: 'LGPD, auditoria, permissões IA e histórico',         icon: ShieldCheck,  shortcut: null,    group: 'Navegar',  action: () => { navigate('cofre');              toast.success('Cofre & Governança'); } },
    { id: 'go-calendar',          label: 'Calendário Financeiro',     description: 'Vencimentos, fechamentos de cartão e prazos de metas', icon: CalendarDays, shortcut: null,    group: 'Navegar',  action: () => { navigate('calendar');           toast.success('Calendário Financeiro'); } },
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
    const base = buildCommands({ navigate, togglePrivacy, isPrivacyMode, onNewTransaction });
    return [...QUICK_ACTION_COMMANDS, ...base];

  }, [navigate, togglePrivacy, isPrivacyMode, onNewTransaction]);

  const filtered = useMemo<CommandItem[]>(() => {
    if (!query.trim()) return allCommands;
    const q = query.toLowerCase();
    return allCommands.filter(c => c.label.toLowerCase().includes(q) || c.description.toLowerCase().includes(q));
  }, [query, allCommands]);

  useEffect(() => { setFocusIdx(0); }, [filtered.length]);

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
      if (query !== '') setQuery('');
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
            aria-label="Palete de Comandos"
            initial={{ opacity: 0, scale: 0.95, y: -8 }}
            animate={{ opacity: 1, scale: 1,    y: 0   }}
            exit={{   opacity: 0, scale: 0.95, y: -8   }}
            transition={{ type: 'spring', stiffness: 380, damping: 28 }}
            className="fixed top-[15%] left-1/2 -translate-x-1/2 z-[201] w-full max-w-xl"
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
                  onChange={e => setQuery(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Pesquisar comandos…"
                  className="flex-1 bg-transparent text-quantum-fg text-sm outline-none placeholder-slate-500"
                  autoComplete="off" spellCheck={false}
                />
                <div className="flex items-center gap-1.5 shrink-0">
                  <kbd className="hidden sm:inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-mono bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted">
                    <Command className="w-2.5 h-2.5" />K
                  </kbd>
                </div>
              </div>

              <div ref={listRef} id="cp-listbox" role="listbox" aria-label="Comandos disponíveis" className="max-h-[360px] overflow-y-auto overscroll-contain custom-scrollbar py-2">
                {filtered.length === 0 ? (
                  <div className="flex flex-col items-center gap-2 py-10 text-quantum-fgMuted">
                    <Zap className="w-8 h-8 opacity-30" />
                    <span className="text-sm">Nenhum comando encontrado</span>
                  </div>
                ) : (
                  Array.from(groups.entries()).map(([groupName, cmds]) => (
                    <div key={groupName}>
                      <div className="px-4 py-1.5 text-[11px] font-semibold flex items-center gap-1.5 text-quantum-fgMuted">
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
                            onMouseEnter={() => setFocusIdx(globalIdx)}
                            className={`w-full flex items-center gap-3 px-4 py-2.5 text-left transition-colors ${isActive ? 'bg-quantum-accent/15 text-quantum-fg' : 'text-quantum-fg hover:bg-quantum-bgSecondary'}`}
                          >
                            <div className={`p-1.5 rounded-lg shrink-0 ${isActive ? 'bg-quantum-accent/20 text-quantum-accent' : 'bg-quantum-bgSecondary text-quantum-fgMuted'}`}>
                              <Icon className="w-3.5 h-3.5" />
                            </div>
                            <div className="flex-1 min-w-0">
                              <div className="text-sm font-medium truncate">{cmd.label}</div>
                              <div className="text-[11px] text-quantum-fgMuted truncate">{cmd.description}</div>
                            </div>
                            {cmd.shortcut && (
                              <kbd className="shrink-0 hidden sm:inline-flex px-1.5 py-0.5 rounded bg-quantum-bgSecondary border border-quantum-border text-[11px] text-quantum-fgMuted font-mono">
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

              <div className="flex items-center justify-between px-4 py-2.5 border-t border-quantum-border text-[11px] text-quantum-fgMuted">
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
