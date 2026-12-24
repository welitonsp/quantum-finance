// Importar a fatura do cartão direto no cartão. Motor puro, sem I/O.
//
// O seletor da importação guarda o destino num texto só: o id da conta, ou
// `card:<id>` para um cartão. Na fatura:
//   - compra (saída) entra no cartão, sem conta;
//   - estorno claro ("ESTORNO", "CASHBACK"...) entra como crédito do cartão;
//   - outra entrada é o pagamento da fatura, que já está no extrato da conta:
//     fica de fora para não contar duas vezes;
//   - toda linha cai na fatura escolhida. Parcela antiga (data da compra
//     original) anda de mês em mês, no mesmo dia, até a janela dessa fatura,
//     igual ao que o app faz com uma compra parcelada lançada à mão;
//   - compra à vista a poucos dias da janela (o banco fechou antes do dia
//     cadastrado) vai só até a borda, sem pular um mês inteiro.
import type { CreditCard } from '../../../shared/types/transaction';
import { closedInvoiceDueDate, invoiceCompetenciaForDate, isExplicitCardCreditLine } from '../../../lib/cardProjection';
import { isExpense, isIncome } from '../../../utils/transactionUtils';
import type { ParsedTransaction } from './importTypes';

export const CARD_TARGET_PREFIX = 'card:';

export const cardTarget = (cardId: string) => `${CARD_TARGET_PREFIX}${cardId}`;

/** Id do cartão quando o destino é um cartão; senão null. */
export function cardIdFromTarget(target: string): string | null {
  return target.startsWith(CARD_TARGET_PREFIX) ? target.slice(CARD_TARGET_PREFIX.length) || null : null;
}

type CardForImport = Pick<CreditCard, 'id' | 'closingDay' | 'dueDay'>;

function shiftMonth(ym: string, delta: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const total = y * 12 + (m - 1) + delta;
  return `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
}

function monthsBetween(from: string, to: string): number {
  const [fy, fm] = from.split('-').map(Number) as [number, number];
  const [ty, tm] = to.split('-').map(Number) as [number, number];
  return (ty - fy) * 12 + (tm - fm);
}

function clampedDate(ym: string, day: number): string {
  const [y, m] = ym.split('-').map(Number) as [number, number];
  const d = Math.min(day, new Date(y, m, 0).getDate());
  return `${ym}-${String(d).padStart(2, '0')}`;
}

const dateOf = (tx: Pick<ParsedTransaction, 'date'>) => String(tx.date ?? '').slice(0, 10);
const VALID_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Pagamento da fatura dentro da própria fatura (entrada sem ser estorno claro). */
export function isCardStatementPayment(tx: Pick<ParsedTransaction, 'type' | 'description'>): boolean {
  return isIncome(tx.type) && !isExplicitCardCreditLine(tx.description);
}

/** O arquivo parece fatura de cartão (o leitor de PDF marca as linhas). */
export function looksLikeCardStatement(rows: readonly Pick<ParsedTransaction, 'account'>[]): boolean {
  return rows.length > 0 && rows.every(row => row.account === 'cartao_credito');
}

/**
 * Fatura mais provável do arquivo: a que recebe mais compras pela data delas
 * (parcelas antigas espalham as datas, mas as compras do mês são a maioria).
 * Empate: a mais recente.
 */
export function guessInvoiceCompetencia(rows: readonly ParsedTransaction[], closingDay: number): string | null {
  const counts = new Map<string, number>();
  for (const tx of rows) {
    const date = dateOf(tx);
    if (!isExpense(tx.type) || !VALID_DATE.test(date)) continue;
    const comp = invoiceCompetenciaForDate(date, closingDay);
    counts.set(comp, (counts.get(comp) ?? 0) + 1);
  }
  let best: string | null = null;
  let bestCount = 0;
  for (const [comp, count] of counts) {
    if (count > bestCount || (count === bestCount && best !== null && comp > best)) { best = comp; bestCount = count; }
  }
  return best;
}

/**
 * Fatura (competência) cujo vencimento cai no mesmo mês do vencimento impresso
 * no arquivo. O dia pode diferir do cadastro do cartão; o mês decide.
 */
export function competenciaForDueDate(card: CardForImport, dueDateISO: string): string | null {
  if (!VALID_DATE.test(dueDateISO)) return null;
  const dueMonth = dueDateISO.slice(0, 7);
  // A fatura que vence no mês M fecha no mês M ou no anterior: olha em volta.
  for (let delta = -3; delta <= 1; delta++) {
    const competencia = shiftMonth(dueMonth, delta);
    if (closedInvoiceDueDate(shiftMonth(competencia, 1), card.closingDay, card.dueDay).slice(0, 7) === dueMonth) return competencia;
  }
  return null;
}

export interface InvoiceOption { competencia: string; dueDateISO: string; label: string }

const MESES = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];

/**
 * Faturas para escolher, mais nova primeiro: de 12 meses antes da sugerida até
 * 2 depois da mais recente entre a sugerida, a da compra mais nova do arquivo
 * e a fatura aberta hoje. Um arquivo só de parcelas antigas sugere uma fatura
 * velha, e a certa ainda precisa estar na lista.
 */
export function invoiceOptions(
  card: CardForImport,
  around: string,
  rows: readonly ParsedTransaction[] = [],
  todayISO?: string,
): InvoiceOption[] {
  let newest = around;
  for (const tx of rows) {
    const date = dateOf(tx);
    if (!VALID_DATE.test(date)) continue;
    const comp = invoiceCompetenciaForDate(date, card.closingDay);
    if (comp > newest) newest = comp;
  }
  if (todayISO && VALID_DATE.test(todayISO.slice(0, 10))) {
    const current = invoiceCompetenciaForDate(todayISO.slice(0, 10), card.closingDay);
    if (current > newest) newest = current;
  }
  const out: InvoiceOption[] = [];
  for (let delta = monthsBetween(around, newest) + 2; delta >= -12; delta--) {
    const competencia = shiftMonth(around, delta);
    const dueDateISO = closedInvoiceDueDate(shiftMonth(competencia, 1), card.closingDay, card.dueDay);
    const [y, m, d] = dueDateISO.split('-');
    out.push({
      competencia,
      dueDateISO,
      label: `Fatura de ${MESES[Number(m) - 1] ?? m}/${y}, vence ${d}/${m}/${y}`,
    });
  }
  return out;
}

/** Leva a data para dentro da janela da fatura, mantendo o dia quando dá. */
export function dateInsideInvoice(dateISO: string, competencia: string, closingDay: number): string {
  const comp = invoiceCompetenciaForDate(dateISO, closingDay);
  if (comp === competencia) return dateISO;
  const day = Number(dateISO.slice(8, 10));
  const moved = clampedDate(shiftMonth(dateISO.slice(0, 7), monthsBetween(comp, competencia)), day);
  if (invoiceCompetenciaForDate(moved, closingDay) === competencia) return moved;
  // Dia que não existe no mês de destino: primeiro dia da janela.
  return clampedDate(competencia, closingDay);
}

/** Folga entre o fechamento cadastrado e o dia em que o banco fechou de fato. */
const CLOSING_SLACK_DAYS = 5;
const INSTALLMENT_SUFFIX = /\d{1,2}\/\d{1,2}\s*$/;

export function addDays(dateISO: string, days: number): string {
  const d = new Date(`${dateISO}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * O banco nem sempre fecha no dia cadastrado: uma compra à vista de 27/02 pode
 * vir na fatura que, pelo cadastro, começa em 28/02. Ela vai para a borda mais
 * próxima da janela. Só vale para compra à vista: parcela anda de mês em mês, e
 * estorno mantém a regra antiga para reimportar sem duplicar o já gravado.
 */
function nearInvoiceEdge(tx: ParsedTransaction, date: string, competencia: string, closingDay: number): string | null {
  if (!isExpense(tx.type) || INSTALLMENT_SUFFIX.test(tx.description ?? '')) return null;
  const first = clampedDate(competencia, closingDay);
  const last = addDays(clampedDate(shiftMonth(competencia, 1), closingDay), -1);
  if (date < first && date >= addDays(first, -CLOSING_SLACK_DAYS)) return first;
  if (date > last && date <= addDays(last, CLOSING_SLACK_DAYS)) return last;
  return null;
}

export interface CardStatementPrepared {
  rows: ParsedTransaction[];
  /** Pagamentos da fatura que ficaram de fora (já estão na conta). */
  skippedPayments: number;
  /** Linhas com data levada para a fatura escolhida (parcelas antigas e compras na borda). */
  movedToInvoice: number;
}

export function prepareCardStatementRows(
  rows: readonly ParsedTransaction[],
  card: CardForImport,
  competencia: string,
): CardStatementPrepared {
  const out: ParsedTransaction[] = [];
  let skippedPayments = 0;
  let movedToInvoice = 0;
  for (const tx of rows) {
    if (isCardStatementPayment(tx)) { skippedPayments++; continue; }
    const date = dateOf(tx);
    const inside = VALID_DATE.test(date)
      ? nearInvoiceEdge(tx, date, competencia, card.closingDay) ?? dateInsideInvoice(date, competencia, card.closingDay)
      : date;
    if (inside !== date) movedToInvoice++;
    const next: ParsedTransaction = { ...tx, date: inside, cardId: card.id };
    delete next.accountId;
    delete next.paidInvoiceMonth;
    out.push(next);
  }
  return { rows: out, skippedPayments, movedToInvoice };
}
