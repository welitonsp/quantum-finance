import { useState, useMemo } from 'react';
import Decimal from 'decimal.js';
import type { Transaction, Account, ModuleBalances, CategoryDataPoint } from '../shared/types/transaction';
import { budgetFlowCents, budgetFlowDirection, isCardPixBridge, isCardRefund, isIncome as checkIncome, isExpense as checkExpense, isInvoicePayment, isInvestmentMovement, isTransfer } from '../utils/transactionUtils';
import type { DashboardTotals } from './supabase/useDashboardTotalsSupabase';
import { getTransactionCentavos } from '../utils/transactionUtils';
import { fromCentavos, type Centavos } from '../shared/types/money';
import { normalizeCategoryName, type UserCategory } from '../shared/schemas/categorySchemas';
import { categoryGroupLookup, displayColorOf, sumByGroup } from '../shared/data/categoryCatalog';

interface FirestoreTimestamp { toDate: () => Date; }

function resolveDate(raw: unknown): Date | null {
  if (!raw) return null;
  if (typeof raw === 'object' && raw !== null && 'toDate' in raw) {
    return (raw as FirestoreTimestamp).toDate();
  }
  if (typeof raw === 'string' && !raw.includes('T')) {
    const [y = '1970', m = '1', d = '1'] = raw.split('T')[0]?.split('-') ?? [];
    return new Date(Number(y), Number(m) - 1, Number(d) || 1);
  }
  const d = new Date(raw as string | number);
  return isNaN(d.getTime()) ? null : d;
}

/**
 * Regra da lista do mês do topo (módulo de conta + mês/ano da data). Exportada
 * para que a exportação do histórico completo use exatamente o mesmo recorte.
 */
export function isInDisplayedMonth(t: Transaction, activeModule: string, currentMonth: number, currentYear: number): boolean {
  const txAccount = t.account || 'conta_corrente';
  if (activeModule !== 'geral' && txAccount !== activeModule) return false;
  const rawDate = t.date || t.createdAt;
  if (!rawDate) return false;
  const txDate = resolveDate(rawDate);
  return txDate !== null &&
         (txDate.getMonth() + 1 === currentMonth) &&
         (txDate.getFullYear() === currentYear);
}

function txValueCents(tx: Transaction): Centavos {
  return getTransactionCentavos(tx) ?? (0 as Centavos);
}

function txValueReais(tx: Transaction): number {
  return fromCentavos(txValueCents(tx));
}

const CATEGORY_FALLBACK_COLORS = ['#ef4444','#06b6d4','#a855f7','#f59e0b','#10b981','#3b82f6','#f43f5e'];

function categoryColor(name: string, categories: UserCategory[], index: number): string {
  const normalizedName = normalizeCategoryName(name);
  const meta = categories.find(category => category.normalizedName === normalizedName);
  // Categoria conhecida usa a cor dela (ou a do grupo, se foi criada sem cor).
  return meta ? displayColorOf(meta)
    : CATEGORY_FALLBACK_COLORS[index % CATEGORY_FALLBACK_COLORS.length] ?? CATEGORY_FALLBACK_COLORS[0]!;
}

// ─── Existing hook (kept for App.tsx compatibility) ──────────────────────────

export interface FinancialDataReturn {
  displayedTransactions: Transaction[];
  moduleBalances: ModuleBalances;
  categoryData: CategoryDataPoint[];
  topExpensesData: CategoryDataPoint[];
  allTransactions: Transaction[];
}

export function useFinancialData(
  transactions: Transaction[],
  activeModule: string,
  currentMonth: number,
  currentYear: number,
  accounts: Account[] = [],
  categories: UserCategory[] = [],
  /** Soma das faturas abertas de cartões em centavos inteiros (fonte: useCreditCards.totalFaturaCents). */
  cardOpenInvoicesCents?: Centavos,
  /**
   * Totais somados no servidor (todas as transações, não só as carregadas).
   * Quando presentes, valem para o módulo 'geral' no lugar da soma local.
   */
  serverTotals?: DashboardTotals | null,
  /**
   * Líquido de hoje dos lançamentos sem conta (Supabase, cash_position). Quando
   * presente, o saldo do módulo 'geral' é o saldo de CAIXA de hoje: saldo de hoje
   * das contas de ativo (que já inclui os lançamentos delas) + este valor. Sem
   * somar de novo o histórico e sem parcelas futuras.
   */
  unassignedCashCents?: Centavos,
): FinancialDataReturn {

  const displayedTransactions = useMemo(() => {
    if (!transactions) return [];
    return transactions.filter(t => isInDisplayedMonth(t, activeModule, currentMonth, currentYear));
  }, [transactions, activeModule, currentMonth, currentYear]);

  const moduleBalances = useMemo((): ModuleBalances => {
    if (!transactions) return { geral: { saldo: 0, receitas: 0, despesas: 0, patrimonio: 0, dividas: 0 } };

    let receitasMes    = new Decimal(0);
    let despesasMes    = new Decimal(0);
    let saldoAcumulado = new Decimal(0);

    transactions.forEach(tx => {
      const txAccount = tx.account || 'conta_corrente';
      if (activeModule !== 'geral' && txAccount !== activeModule) return;

      // Transferência entre contas próprias não é receita nem despesa: o saldo
      // das contas já reflete o movimento (create_transfer).
      if (isTransfer(tx.type)) return;

      const val = new Decimal(Math.abs(txValueCents(tx)));
      const isIncome  = checkIncome(tx.type);
      const isInvPay  = isInvoicePayment(tx);

      if (isIncome)           saldoAcumulado = saldoAcumulado.plus(val);
      else if (!isInvPay)     saldoAcumulado = saldoAcumulado.minus(val);

      const rawDate = tx.date || tx.createdAt;
      if (rawDate) {
        const txDate = resolveDate(rawDate);
        // Aplicação e resgate não são receita nem despesa do mês (mesma regra do
        // dashboard_totals); o saldo acumulado acima continua contando o caixa.
        if (txDate && txDate.getMonth() + 1 === currentMonth && txDate.getFullYear() === currentYear
          && !isInvestmentMovement(tx) && !isCardPixBridge(tx)) {
          if (isCardRefund(tx)) despesasMes = despesasMes.minus(val);
          else if (isIncome)    receitasMes = receitasMes.plus(val);
          else if (!isInvPay)   despesasMes = despesasMes.plus(val);
        }
      }
    });

    // FIX C: saldo inclui saldo de abertura das contas; patrimônio usa contas reais
    // balance vem em CENTAVOS do useAccounts — converter para reais antes de somar
    const openingBalance = accounts.reduce((sum, acc) => sum + acc.balance, 0);

    let ativos = 0, passivos = 0;
    accounts.forEach(acc => {
      const v = acc.balance;
      if (['corrente', 'poupanca', 'investimento'].includes(acc.type)) ativos += v;
      if (['cartao', 'divida'].includes(acc.type)) passivos += Math.abs(v);
    });

    // Faturas abertas de cartões de crédito são passivos correntes não reflectidos
    // nos saldos de conta — subtraí-las do patrimônio líquido evita dupla contagem.
    const invoicesCents =
      cardOpenInvoicesCents && Number.isFinite(cardOpenInvoicesCents) && cardOpenInvoicesCents > 0
        ? Math.abs(Math.trunc(cardOpenInvoicesCents))
        : 0;
    const totalPassivos = passivos + invoicesCents;

    if (serverTotals && activeModule === 'geral') {
      saldoAcumulado = new Decimal(serverTotals.netAllCents);
      receitasMes    = new Decimal(serverTotals.incomeCents);
      despesasMes    = new Decimal(serverTotals.expenseCents);
    }

    // Saldo de caixa (Supabase): contas de ativo já trazem os próprios lançamentos.
    const cashMode = unassignedCashCents !== undefined && activeModule === 'geral';
    const saldoCents = cashMode
      ? new Decimal(ativos).plus(new Decimal(unassignedCashCents))
      : saldoAcumulado.plus(new Decimal(openingBalance));

    return {
      geral: {
        saldo:      fromCentavos(saldoCents.toNumber()),
        receitas:   fromCentavos(receitasMes.toNumber()),
        despesas:   fromCentavos(despesasMes.toNumber()),
        patrimonio: fromCentavos(ativos - totalPassivos),
        dividas:    fromCentavos(totalPassivos),
      }
    };
  }, [transactions, activeModule, currentMonth, currentYear, accounts, cardOpenInvoicesCents, serverTotals, unassignedCashCents]);

  const categoryData = useMemo((): CategoryDataPoint[] => {
    const map: Record<string, number> = {};
    const groupOf = categoryGroupLookup(categories);
    displayedTransactions.forEach(tx => {
      // Pagamento de cartão: as compras já entraram uma a uma.
      if (groupOf(tx.category || 'Diversos').outOfSpending) return;
      const refund = isCardRefund(tx);
      if (refund || (checkExpense(tx.type) && !isInvoicePayment(tx) && !isCardPixBridge(tx))) {
        const cat = tx.category || 'Diversos';
        const current = map[cat] ? new Decimal(map[cat]) : new Decimal(0);
        const val = new Decimal(Math.abs(txValueCents(tx)));
        map[cat] = (refund ? current.minus(val) : current.plus(val)).toNumber();
      }
    });

    return Object.keys(map).filter(name => (map[name] ?? 0) > 0).map((name, idx) => ({
      name,
      value: fromCentavos(map[name] ?? 0),
      color: categoryColor(name, categories, idx),
    })).sort((a, b) => b.value - a.value);
  }, [categories, displayedTransactions]);

  const topExpensesData = useMemo(() => categoryData.slice(0, 4), [categoryData]);

  const allTransactionsDecrypted = useMemo(() => {
    return (transactions || []).map(tx => ({
      ...tx,
      value: txValueReais(tx)
    }));
  }, [transactions]);

  const displayedTransactionsDecrypted = useMemo(() => {
    return (displayedTransactions || []).map(tx => ({
      ...tx,
      value: txValueReais(tx)
    }));
  }, [displayedTransactions]);

  return {
    displayedTransactions: displayedTransactionsDecrypted,
    moduleBalances,
    categoryData,
    topExpensesData,
    allTransactions: allTransactionsDecrypted
  };
}

// ─── Dashboard Aggregation Hook ───────────────────────────────────────────────

export type TimeRange = '7d' | '30d' | '90d' | 'all';

export interface DashboardKPIs {
  totalBalance: number;
  totalIncome:  number;
  totalExpense: number;
}

export interface TimelineDataPoint {
  date:    string;
  income:  number;
  expense: number;
}

export interface CategoryChartPoint {
  name:  string;
  value: number;
  color?: string;
}

export interface DashboardDataReturn {
  kpis:         DashboardKPIs;
  timelineData: TimelineDataPoint[];
  categoryData: CategoryChartPoint[];
  /** As mesmas despesas somadas por grupo (Casa, Comida e bebida...). */
  groupData:    CategoryChartPoint[];
  timeRange:    TimeRange;
  setTimeRange: (r: TimeRange) => void;
  loading:      boolean;
}

const RANGE_DAYS: Record<Exclude<TimeRange, 'all'>, number> = {
  '7d': 7, '30d': 30, '90d': 90,
};

// FIX: single source of truth for transactions
export function useDashboardData(
  transactions: Transaction[],
  loading: boolean,
  categories: UserCategory[] = [],
): DashboardDataReturn {
  const [timeRange, setTimeRange] = useState<TimeRange>('30d');

  const filtered = useMemo(() => {
    if (!transactions.length) return [];
    if (timeRange === 'all') return transactions;
    const cutoff = new Date(Date.now() - RANGE_DAYS[timeRange] * 86_400_000);
    return transactions.filter(tx => {
      const d = resolveDate(tx.date || tx.createdAt);
      return d !== null && d >= cutoff;
    });
  }, [transactions, timeRange]);

  // Resultado do orçamento: transferências, quitação de fatura e movimentos
  // de principal de investimento não são renda ou consumo. Use a mesma base
  // para totais, evolução e categorias, sem mudar os lançamentos gravados.
  const budgetFlow = useMemo(() => filtered.flatMap(tx => {
    const direction = budgetFlowDirection(tx);
    return direction ? [{ tx, direction, cents: budgetFlowCents(tx) }] : [];
  }), [filtered]);

  const kpis = useMemo((): DashboardKPIs => {
    let totalBalance = new Decimal(0);
    let totalIncome  = new Decimal(0);
    let totalExpense = new Decimal(0);

    // Líquido dos lançamentos, não o saldo bancário: mantém aporte/resgate
    // como movimento, mas não lança transferência interna nem fatura em dobro.
    transactions.forEach(tx => {
      if (isTransfer(tx.type) || isInvoicePayment(tx)) return;
      const val = new Decimal(Math.abs(txValueCents(tx)));
      if (checkIncome(tx.type)) totalBalance = totalBalance.plus(val);
      else if (checkExpense(tx.type)) totalBalance = totalBalance.minus(val);
    });

    budgetFlow.forEach(({ direction, cents }) => {
      if (direction === 'income') totalIncome = totalIncome.plus(cents);
      else totalExpense = totalExpense.plus(cents);
    });

    return {
      totalBalance: fromCentavos(totalBalance.toNumber()),
      totalIncome:  fromCentavos(totalIncome.toNumber()),
      totalExpense: fromCentavos(totalExpense.toNumber()),
    };
  }, [transactions, budgetFlow]);

  const timelineData = useMemo((): TimelineDataPoint[] => {
    const map = new Map<string, { income: Decimal; expense: Decimal }>();

    budgetFlow.forEach(({ tx, direction, cents }) => {
      const d = resolveDate(tx.date || tx.createdAt);
      if (!d) return;
      const key   = d.toISOString().slice(0, 10);
      const entry = map.get(key) ?? { income: new Decimal(0), expense: new Decimal(0) };
      entry[direction] = entry[direction].plus(cents);
      map.set(key, entry);
    });

    return Array.from(map.entries())
      .map(([date, { income, expense }]) => ({
        date,
        income:  fromCentavos(income.toNumber()),
        expense: fromCentavos(expense.toNumber()),
      }))
      .sort((a, b) => a.date.localeCompare(b.date));
  }, [budgetFlow]);

  const categoryData = useMemo((): CategoryChartPoint[] => {
    const map = new Map<string, Decimal>();

    const groupOf = categoryGroupLookup(categories);
    budgetFlow.forEach(({ tx, direction, cents }) => {
      if (direction !== 'expense') return;
      const cat = tx.category || 'Diversos';
      // Pagamento de cartão: as compras já entraram uma a uma.
      if (groupOf(cat).outOfSpending) return;
      map.set(cat, (map.get(cat) ?? new Decimal(0)).plus(
        cents
      ));
    });

    return Array.from(map.entries())
      .filter(([, val]) => val.greaterThan(0))
      .map(([name, val], index) => ({
        name,
        value: fromCentavos(val.toNumber()),
        color: categoryColor(name, categories, index),
      }))
      .sort((a, b) => b.value - a.value);
  }, [categories, budgetFlow]);

  const groupData = useMemo(
    (): CategoryChartPoint[] => sumByGroup(categoryData, categoryGroupLookup(categories))
      .map(({ name, value, color }) => ({ name, value, color })),
    [categories, categoryData],
  );

  return { kpis, timelineData, categoryData, groupData, timeRange, setTimeRange, loading };
}
