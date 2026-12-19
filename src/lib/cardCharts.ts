/**
 * cardCharts.ts — Dados dos gráficos da tela do cartão. Motor puro, centavos inteiros.
 * Tudo sai das faturas de `buildCardStatement`, então os gráficos batem com a lista.
 */
import type { Centavos } from '../shared/types/money';
import { getTransactionAbsCentavos, isExpense } from '../utils/transactionUtils';
import type { CardStatementInvoice } from './cardStatement';

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** "jan/27": mês em que a fatura vence (ou fecha, sem vencimento). */
export function invoiceMonthLabel(inv: Pick<CardStatementInvoice, 'dueDateISO' | 'closingDateISO'>): string {
  const ref = inv.dueDateISO ?? inv.closingDateISO;
  return `${MESES[Number(ref.slice(5, 7)) - 1] ?? '?'}/${ref.slice(2, 4)}`;
}

export interface CategorySlice { category: string; cents: Centavos }

/** Compras da fatura por categoria, maiores primeiro; além de `max`, o resto vira "Outras". */
export function invoiceByCategory(inv: CardStatementInvoice, max = 5): CategorySlice[] {
  const byCat = new Map<string, number>();
  for (const tx of inv.purchases) {
    if (!isExpense(tx.type)) continue;
    const cat = tx.category?.trim() || 'Diversos';
    byCat.set(cat, (byCat.get(cat) ?? 0) + getTransactionAbsCentavos(tx));
  }
  const sorted = [...byCat.entries()]
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'pt-BR'))
    .map(([category, cents]) => ({ category, cents: cents as Centavos }));
  if (sorted.length <= max) return sorted;
  const rest = sorted.slice(max - 1).reduce((sum, s) => sum + s.cents, 0);
  return [...sorted.slice(0, max - 1), { category: 'Outras', cents: rest as Centavos }];
}

export interface InvoiceHistoryPoint {
  competencia: string;
  label: string;
  /** Compras menos estornos; pode ser zero ou negativo. */
  chargesCents: Centavos;
  paymentsCents: Centavos;
  /** Quantas compras e estornos a fatura tem (zero = só pagamento). */
  purchaseCount: number;
}

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

/**
 * Faturas dos últimos `months` meses de calendário até a fatura atual
 * (`currentCompetencia`, YYYY-MM), da mais antiga para a mais nova, sem as
 * futuras. Um buraco no histórico não puxa faturas mais velhas para dentro.
 * Fatura só com pagamento (compras não lançadas) entra com compras zeradas.
 */
export function invoiceHistory(
  invoices: readonly CardStatementInvoice[],
  currentCompetencia: string,
  months = 12,
): InvoiceHistoryPoint[] {
  const oldest = shiftMonth(currentCompetencia, -(months - 1));
  return invoices
    .filter(inv => inv.competencia <= currentCompetencia && inv.competencia >= oldest)
    .reverse()
    .map(inv => ({
      competencia: inv.competencia,
      label: invoiceMonthLabel(inv),
      chargesCents: (inv.chargesCents - inv.creditsCents) as Centavos,
      paymentsCents: inv.paymentsCents,
      purchaseCount: inv.purchases.length,
    }));
}

export interface FutureInstallmentPoint { competencia: string; label: string; cents: Centavos }

/** Quanto já está comprometido em cada fatura futura, da mais próxima para a mais distante. */
export function futureCommitments(invoices: readonly CardStatementInvoice[]): FutureInstallmentPoint[] {
  return invoices
    .filter(inv => inv.status === 'futura' && inv.netCents > 0)
    .reverse()
    .map(inv => ({ competencia: inv.competencia, label: invoiceMonthLabel(inv), cents: inv.netCents }));
}
