import { lazy, Suspense, useMemo, type Ref } from 'react';
import {
  Menu, ChevronLeft, ChevronRight, Sun, Moon, Plus, Eye, EyeOff,
  Flame, CalendarClock, Wind, Command, ArrowRightLeft,
} from 'lucide-react';
import { motion } from 'framer-motion';
import { usePrivacy } from '../contexts/PrivacyContext';
import type { ImportResult, Transaction } from '../shared/types/transaction';
import { fromCentavos } from '../shared/types/money';
import { computeTopBarMetrics, type TopBarMetrics } from '../lib/topBarMetrics';
import { localToday } from '../lib/burnRate';

// A importação (leitores de arquivo, conferência, modal) fica fora do pacote inicial.
const ImportButton = lazy(() => import('../features/transactions/ImportButton'));

const PAGE_TITLES: Record<string, string> = {
  dashboard:          'Hoje',
  'hoje-metas':       'Hoje',
  'hoje-saude':       'Hoje',
  'hoje-projecoes':   'Hoje',
  history:            'Movimentações',
  reports:            'Relatórios',
  accounts:           'Contas',
  cards:              'Cartões de Crédito',
  recurring:          'Despesas Fixas',
  debts:              'Dívidas',
  simulation:         'Simulação de cenários',
  gemelo:             'Gêmeo Financeiro',
  ir:                 'Imposto de Renda',
  shopping:           'Compras Inteligentes',
  'purchase-simulator': 'Simulador de Compra',
  'shared-finance':   'Finanças Compartilhadas',
  quantum:            'Quantum AI',
  'anti-tarifa':      'Agente Anti-Tarifa',
  timeline:           'Timeline Financeira',
  planning:           'Planejamento',
  remuneracao:        'Remuneração',
  'remuneracao-anual': 'Remuneração',
  patrimonio:         'Patrimônio & Objetivos',
  copilot:            'Quantum Intelligence',
  cofre:              'Cofre & Governança',
  'cofre-ia':         'Cofre & Governança',
  'cofre-privacidade': 'Cofre & Governança',
  calendar:           'Calendário Financeiro',
};

// Só estas telas leem o mês do topo. Nas outras o seletor não mudava nada e, no
// celular, ocupava uma linha inteira.
const MONTH_PAGES = new Set([
  'dashboard', 'hoje-metas', 'hoje-saude', 'hoje-projecoes', 'history', 'reports', 'copilot', 'quantum', 'gemelo', 'simulation', 'purchase-simulator',
]);

// ─── HUD de Burn Rate ──────────────────────────────────────────────────────────
function BurnRateHUD({ metrics }: { metrics: TopBarMetrics }) {
  const { isPrivacyMode } = usePrivacy();
  const burnRate = fromCentavos(metrics.burnRateCents);
  const percentDoMes = metrics.percentDoMes;

  if (burnRate === 0) return null;

  const color = percentDoMes < 50
    ? { text: 'text-quantum-accent', bar: 'bg-quantum-accent' }
    : percentDoMes < 75
    ? { text: 'text-quantum-gold',   bar: 'bg-quantum-gold',   glow: 'rgba(255,184,0,0.5)' }
    : { text: 'text-quantum-red',    bar: 'bg-quantum-red',    glow: 'rgba(255,71,87,0.5)' };

  const formatted = isPrivacyMode
    ? '••••'
    : `R$ ${burnRate.toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/dia`;

  return (
    <div className="hidden lg:flex items-center gap-3 px-4 py-2 bg-quantum-bg border border-quantum-border rounded-xl" title="Gasto médio por dia no mês escolhido">
      <div className={`p-1.5 rounded-lg bg-quantum-bgSecondary ${color.text}`}>
        <Flame className="w-3.5 h-3.5" />
      </div>
      <div className="flex flex-col gap-1 min-w-[120px]">
        <div className="flex items-center justify-between">
          <span className="text-xs text-quantum-fgMuted font-medium">Gasto por dia</span>
          <span className={`text-xs font-semibold font-mono ${color.text}`}>{percentDoMes}% do mês</span>
        </div>
        <div className="w-full h-1 bg-quantum-border rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-colors duration-1000 ${color.bar}`}
            style={{ width: `${Math.min(percentDoMes, 100)}%` }}
          />
        </div>
        <span className={`text-xs font-semibold font-mono ${color.text}`}>
          {formatted}
        </span>
      </div>
    </div>
  );
}

// ─── KPIs de Sobrevivência ────────────────────────────────────────────────────
const staggerContainer = {
  hidden: {},
  show:   { transition: { staggerChildren: 0.08 } },
};
const kpiItem = {
  hidden: { opacity: 0, y: 6 },
  show:   { opacity: 1, y: 0, transition: { type: 'spring' as const, stiffness: 300, damping: 24 } },
};

function SurvivalKPIs({ metrics }: { metrics: TopBarMetrics }) {
  const { isPrivacyMode } = usePrivacy();
  const d2z = metrics.diasParaZero;
  const liberdadeDiaria = metrics.liberdadeDiariaCents === null ? null : fromCentavos(metrics.liberdadeDiariaCents);

  if (d2z === null && liberdadeDiaria === null) return null;

  const d2zIsStable = d2z === Infinity;
  const d2zDisplay  = isPrivacyMode ? '••' : d2zIsStable ? 'Estável' : `${d2z} dias`;

  const d2zColor = d2z === null
    ? { text: 'text-quantum-fgMuted' }
    : d2zIsStable
    ? { text: 'text-quantum-accent' }
    : (d2z as number) > 30
    ? { text: 'text-quantum-accent' }
    : (d2z as number) > 15
    ? { text: 'text-quantum-gold' }
    : { text: 'text-quantum-red' };

  const libColor = (liberdadeDiaria ?? 0) >= 0
    ? { text: 'text-quantum-accent' }
    : { text: 'text-quantum-red' };

  const fmtCurrency = (v: number) => isPrivacyMode
    ? '••••'
    : `R$ ${Math.abs(v).toLocaleString('pt-BR', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}/dia`;

  return (
    <motion.div variants={staggerContainer} initial="hidden" animate="show" className="hidden xl:flex items-center gap-2">
      {d2z !== null && (
        <motion.div
          variants={kpiItem}
          className="flex items-center gap-2.5 px-3.5 py-2 bg-quantum-bg border border-quantum-border rounded-xl"
          title="Dias até o saldo em caixa chegar a zero no ritmo de gasto de hoje"
        >
          <div className={`p-1.5 rounded-lg bg-quantum-bgSecondary ${d2zColor.text}`}>
            <CalendarClock className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs text-quantum-fgMuted font-medium leading-none mb-1">Saldo dura</span>
            <span className={`text-xs font-semibold font-mono leading-none ${d2zColor.text}`}>
              {d2zDisplay}
            </span>
          </div>
        </motion.div>
      )}

      {liberdadeDiaria !== null && (
        <motion.div
          variants={kpiItem}
          className="flex items-center gap-2.5 px-3.5 py-2 bg-quantum-bg border border-quantum-border rounded-xl"
          title="Valor disponível por dia até o fim do mês"
        >
          <div className={`p-1.5 rounded-lg bg-quantum-bgSecondary ${libColor.text}`}>
            <Wind className="w-3.5 h-3.5" />
          </div>
          <div className="flex flex-col">
            <span className="text-xs text-quantum-fgMuted font-medium leading-none mb-1">Livre por dia</span>
            <span className={`text-xs font-semibold font-mono leading-none ${libColor.text}`}>
              {fmtCurrency(liberdadeDiaria)}
            </span>
          </div>
        </motion.div>
      )}
    </motion.div>
  );
}

// ─── Header Principal ─────────────────────────────────────────────────────────
interface HeaderProps {
  currentPage: string;
  currentMonth: number;
  currentYear: number;
  handlePrevMonth: () => void;
  handleNextMonth: () => void;
  nomeMeses: string[];
  theme: string;
  resolvedTheme: 'light' | 'dark';
  toggleTheme: () => void;
  isSidebarCollapsed: boolean;
  setIsSidebarCollapsed: (v: boolean) => void;
  isMobileMenuOpen: boolean;
  setIsMobileMenuOpen: (v: boolean) => void;
  isFormOpen: boolean;
  setIsFormOpen: (v: boolean) => void;
  onOpenTransferForm?: () => void;
  user: { uid?: string } | null;
  transactions: Transaction[];
  /** Histórico completo (não só a janela carregada) para o ritmo de gasto. */
  allTransactions?: Transaction[];
  /** Saldo em caixa em centavos, o mesmo do card "Saldo em Caixa". */
  saldoCents?: number | null;
  handleImport: (txs: Partial<Transaction>[]) => Promise<ImportResult | undefined>;
  userRules?: import('../hooks/useCategoryRules').UserCategoryRule[];
  onOpenCommandPalette?: () => void;
  privacyToggleRef?: Ref<HTMLButtonElement>;
}

export default function Header({
  currentPage,
  currentMonth,
  currentYear,
  handlePrevMonth,
  handleNextMonth,
  nomeMeses,
  theme,
  resolvedTheme,
  toggleTheme,
  isSidebarCollapsed,
  setIsSidebarCollapsed,
  isMobileMenuOpen,
  setIsMobileMenuOpen,
  isFormOpen,
  setIsFormOpen,
  onOpenTransferForm,
  user,
  transactions,
  allTransactions,
  saldoCents = null,
  handleImport,
  userRules,
  onOpenCommandPalette,
  privacyToggleRef,
}: HeaderProps) {
  const { isPrivacyMode, togglePrivacy } = usePrivacy();
  const historyTx = allTransactions ?? transactions;
  const metrics = useMemo(
    () => computeTopBarMetrics(historyTx, saldoCents, currentMonth, currentYear, localToday()),
    [historyTx, saldoCents, currentMonth, currentYear],
  );
  const showMonth = MONTH_PAGES.has(currentPage);
  const showHud = currentPage === 'history' || currentPage === 'reports';
  const pageTitle = PAGE_TITLES[currentPage] ?? 'Quantum Finance';
  const focusRing = 'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-quantum-accent focus-visible:ring-offset-2 focus-visible:ring-offset-quantum-bg';
  const iconControl = `inline-flex h-11 min-w-11 shrink-0 items-center justify-center rounded-xl border transition-colors motion-reduce:transition-none ${focusRing}`;
  const neutralControl = 'border-transparent bg-transparent text-quantum-fgMuted hover:bg-quantum-cardHover hover:text-quantum-fg';

  return (
    <header className={`grid min-w-0 shrink-0 grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2 gap-y-2 border-b border-quantum-border bg-quantum-card px-3 pb-2 pt-[calc(0.5rem+env(safe-area-inset-top))] z-40 relative sm:px-4 2xl:grid-cols-[minmax(0,1fr)_auto_auto] 2xl:gap-x-4 ${showHud ? '' : 'xl:grid-cols-[minmax(0,1fr)_auto_auto] xl:gap-x-4'} md:px-6 xl:px-8 2xl:px-10 xl:pb-3 xl:pt-[calc(0.75rem+env(safe-area-inset-top))]`}>
      {/* Esquerda */}
      <div className="col-start-1 row-start-1 flex min-w-0 items-center gap-2 xl:gap-3">
        <button
          onClick={() => setIsMobileMenuOpen(true)}
          className={`${iconControl} ${neutralControl} lg:hidden`}
          aria-label="Abrir menu mobile"
          aria-controls="quantum-sidebar"
          aria-expanded={isMobileMenuOpen}
        >
          <Menu className="w-5 h-5" />
        </button>

        <button
          onClick={() => setIsSidebarCollapsed(!isSidebarCollapsed)}
          className={`${iconControl} ${neutralControl} hidden lg:flex`}
          title={isSidebarCollapsed ? 'Expandir Menu' : 'Recolher Menu'}
          aria-label={isSidebarCollapsed ? 'Expandir Menu' : 'Recolher Menu'}
          aria-controls="quantum-sidebar"
          aria-expanded={!isSidebarCollapsed}
        >
          <Menu className="w-5 h-5" />
        </button>

        <h2 className="min-w-0 truncate text-sm font-semibold tracking-tight text-quantum-fg sm:text-base xl:text-lg" title={pageTitle}>{pageTitle}</h2>
      </div>

      {/* Centro */}
      {showMonth && <div className={`col-span-2 row-start-2 flex min-w-0 items-center gap-3 2xl:col-span-1 2xl:col-start-2 2xl:row-start-1 ${showHud ? '' : 'xl:col-span-1 xl:col-start-2 xl:row-start-1'}`}>
        {/* Hoje já traz esses números no conteúdo, com o cálculo à vista. */}
        {showHud && (
          <div className="hidden items-center gap-2 lg:flex">
            <SurvivalKPIs metrics={metrics} />
            <BurnRateHUD metrics={metrics} />
          </div>
        )}

        <div className="inline-flex w-full items-center justify-between gap-1 rounded-xl border border-quantum-border bg-quantum-bg px-1 sm:w-auto">
          <button onClick={handlePrevMonth} className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted transition-colors hover:bg-quantum-cardHover hover:text-quantum-fg ${focusRing}`} aria-label="Mês anterior">
            <ChevronLeft className="w-4 md:w-5 h-4 md:h-5" />
          </button>
          <div className="flex min-w-[4rem] items-baseline justify-center gap-1.5 px-1 md:flex-col md:items-center md:gap-0 xl:min-w-[5.5rem]" aria-live="polite">
            <span className="text-sm font-semibold text-quantum-fg">
              {nomeMeses && currentMonth ? nomeMeses[currentMonth - 1] : 'MÊS'}
            </span>
            <span className="text-sm md:text-xs tabular-nums text-quantum-fgMuted">
              {currentYear || new Date().getFullYear()}
            </span>
          </div>
          <button onClick={handleNextMonth} className={`grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted transition-colors hover:bg-quantum-cardHover hover:text-quantum-fg ${focusRing}`} aria-label="Próximo mês">
            <ChevronRight className="w-4 md:w-5 h-4 md:h-5" />
          </button>
        </div>
      </div>}

      {/* Direita */}
      <div className={`col-start-2 row-start-1 flex shrink-0 items-center gap-1 sm:gap-2 2xl:col-start-3 ${showHud ? '' : 'xl:col-start-3'}`}>
        {onOpenCommandPalette && (
          <button
            onClick={onOpenCommandPalette}
            className={`${iconControl} ${neutralControl} hidden gap-1.5 px-2 lg:flex`}
            title="Paleta de Comandos (Ctrl+K)"
            aria-label="Abrir palete de comandos"
          >
            <Command className="w-3.5 h-3.5" />
            <span className="text-xs font-mono text-quantum-fgMuted">⌘K</span>
          </button>
        )}

        <button
          ref={privacyToggleRef}
          onClick={togglePrivacy}
          className={`${iconControl} ${isPrivacyMode ? 'border-quantum-accent/40 bg-quantum-accent/10 text-quantum-fg' : neutralControl}`}
          title="Modo Privacidade (Alt + P)"
          aria-label={isPrivacyMode ? 'Desativar modo privacidade' : 'Ativar modo privacidade'}
        >
          {isPrivacyMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>

        <button
          onClick={toggleTheme}
          className={`${iconControl} ${neutralControl}`}
          title={theme === 'system' ? 'Tema do sistema ativo' : resolvedTheme === 'dark' ? 'Ativar Modo Claro' : 'Ativar Modo Sistema'}
          aria-label={theme === 'system' ? 'Tema do sistema ativo' : resolvedTheme === 'dark' ? 'Ativar Modo Claro' : 'Ativar Modo Sistema'}
        >
          {resolvedTheme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
        </button>

        {currentPage === 'dashboard' && !isPrivacyMode && (
          <>
            <div className="hidden xl:block">
              <Suspense fallback={null}>
                <ImportButton onImportTransactions={handleImport} uid={user?.uid} existingTransactions={transactions} userRules={userRules} />
              </Suspense>
            </div>
            {onOpenTransferForm && (
              <button
                onClick={onOpenTransferForm}
                className={`${iconControl} ${neutralControl} gap-2 2xl:px-3`}
                title="Nova Transferência"
                aria-label="Registrar transferência entre contas"
              >
                <ArrowRightLeft className="w-4 h-4" />
                <span className="hidden text-sm font-semibold 2xl:inline">Transferência</span>
              </button>
            )}
            <button
              onClick={() => setIsFormOpen(!isFormOpen)}
              className={`btn-quantum-primary inline-flex h-11 min-w-11 shrink-0 items-center justify-center gap-2 !px-2 xl:!px-3 ${focusRing}`}
              title="Nova Transação (Alt + N)"
              aria-label="Adicionar nova transação"
            >
              <Plus className="w-4 h-4" />
              <span className="hidden whitespace-nowrap text-sm xl:inline">Nova Transação</span>
            </button>
          </>
        )}
      </div>
    </header>
  );
}
