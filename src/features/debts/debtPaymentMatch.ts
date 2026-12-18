// Dívidas · lote D — acha, nos lançamentos importados, pagamentos de dívidas.
//
// Ex.: "PARCELA EMPRESTIMO BANCO X" de R$ 512,30 no extrato, e uma dívida
// "Empréstimo Banco X" com parcela de R$ 512,30 → sugere abater com um toque.
// Só sugere: nada é abatido sem a confirmação da pessoa.
//
// Ficam de fora o pagamento de fatura e tudo o que foi lançado no cartão:
// esses já entram no saldo do cartão em Dívidas, que cai sozinho quando a
// fatura é paga. Contar de novo aqui abateria duas vezes.
//
// Motor puro, sem I/O. Centavos inteiros.
import Decimal from 'decimal.js';
import { calcMonthlyPaymentCents, type Debt } from '../../hooks/useDebts';
import type { Transaction } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { getTransactionAbsCentavos, isExpenseTx, isInvoicePayment } from '../../utils/transactionUtils';

export interface DebtPaymentCandidate {
  transactionId: string;
  description: string;
  dateISO: string;
  amountCents: Centavos;
  /** Dívida mais provável. */
  debtId: string;
  /** Outras dívidas com o mesmo grau de acerto (a pessoa escolhe). */
  alternativeDebtIds: string[];
  source: 'extrato';
}

export interface FindDebtPaymentsInput {
  debts: readonly Debt[];
  transactions: readonly Transaction[];
  /** Lançamentos que já abateram uma dívida (não desfeitos). */
  linkedTransactionIds: ReadonlySet<string>;
  /** Lançamentos que a pessoa mandou ignorar. */
  dismissedTransactionIds: ReadonlySet<string>;
  todayISO: string;
  /** Quantos dias para trás olhar (padrão 90). */
  windowDays?: number;
}

const DEBT_WORDS = /\b(EMPREST\w*|FINANC\w*|CONSIG\w*|PARCELA|PARC|PREST\w*|CDC|CREDITO PESSOAL|ACORDO|RENEGOC\w*)\b/;

// Palavras comuns demais para dizer de qual dívida se trata.
const STOPWORDS: ReadonlySet<string> = new Set([
  'PARCELA', 'PARCELAS', 'EMPRESTIMO', 'EMPRESTIMOS', 'FINANCIAMENTO', 'CONSIGNADO', 'CREDITO',
  'PESSOAL', 'DIVIDA', 'DIVIDAS', 'PAGAMENTO', 'PAGTO', 'PGTO', 'BANCO', 'CONTA', 'CARTAO',
  'PARA', 'COM', 'DEBITO', 'TRANSF', 'TRANSFERENCIA', 'MENSAL', 'RUBRICA', 'OUTRO', 'OUTROS',
]);

export function normalizeText(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/[^A-Z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
}

/** Palavras que identificam a dívida (nome e credor), sem as genéricas. */
export function debtKeywords(debt: Pick<Debt, 'name' | 'creditor'>): string[] {
  const words = normalizeText(`${debt.name} ${debt.creditor}`)
    // tira o marcador "(rubrica 123456)" do contracheque
    .replace(/\bRUBRICA \d+\b/g, ' ')
    .split(' ')
    .filter(w => w.length >= 4 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
  return Array.from(new Set(words));
}

/** Parcela esperada hoje, pelo saldo, juros e parcelas que faltam. */
export function expectedInstallmentCents(debt: Pick<Debt, 'remainingCents' | 'interestRate' | 'installments' | 'paidInstallments'>): Centavos | null {
  const left = debt.installments - debt.paidInstallments;
  if (left <= 0 || debt.remainingCents <= 0) return null;
  return calcMonthlyPaymentCents(debt.remainingCents, debt.interestRate, left);
}

function amountClose(amount: number, expected: number): boolean {
  return Math.abs(amount - expected) <= Math.max(100, Math.round(expected * 0.05));
}

function addDaysISO(iso: string, days: number): string {
  const d = new Date(`${iso}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Pontos de acerto entre um lançamento e uma dívida (0 = nada a ver). */
export function scoreMatch(description: string, amountCents: number, debt: Debt): number {
  const desc = normalizeText(description);
  const keywords = debtKeywords(debt);
  const nameHit = keywords.length > 0 && keywords.some(k => new RegExp(`\\b${k}\\b`).test(desc));
  const wordHit = DEBT_WORDS.test(desc);
  const expected = expectedInstallmentCents(debt);
  const amountHit = expected !== null && amountClose(amountCents, expected);
  const score = (nameHit ? 2 : 0) + (wordHit ? 1 : 0) + (amountHit ? 2 : 0);
  // Um sinal só (só o valor, só o nome) não basta.
  return score >= 3 ? score : 0;
}

export function findDebtPaymentCandidates(input: FindDebtPaymentsInput): DebtPaymentCandidate[] {
  const { todayISO } = input;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(todayISO)) return [];
  const fromISO = addDaysISO(todayISO, -(input.windowDays ?? 90));
  const openDebts = input.debts.filter(d => d.active && d.remainingCents > 0);
  if (openDebts.length === 0) return [];

  // Lançamento dividido depois de abatido: as partes novas pertencem ao mesmo
  // pagamento, que já abateu a dívida inteiro.
  const linkedSplitGroups = new Set<string>();
  for (const tx of input.transactions) {
    if (tx.id && tx.splitGroupId && input.linkedTransactionIds.has(tx.id)) linkedSplitGroups.add(tx.splitGroupId);
  }

  const out: DebtPaymentCandidate[] = [];
  for (const tx of input.transactions) {
    if (!tx.id || tx.isDeleted) continue;
    if (input.linkedTransactionIds.has(tx.id) || input.dismissedTransactionIds.has(tx.id)) continue;
    if (tx.splitGroupId && linkedSplitGroups.has(tx.splitGroupId)) continue;
    if (!isExpenseTx(tx) || isInvoicePayment(tx) || tx.cardId || tx.installmentGroupId) continue;
    const dateISO = (tx.date ?? '').slice(0, 10);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(dateISO) || dateISO < fromISO || dateISO > todayISO) continue;
    const amountCents = getTransactionAbsCentavos(tx);
    if (amountCents <= 0) continue;

    let best = 0;
    let ids: string[] = [];
    for (const debt of openDebts) {
      if (debt.startDate && dateISO < debt.startDate) continue;
      const s = scoreMatch(tx.description ?? '', amountCents, debt);
      if (s === 0) continue;
      if (s > best) { best = s; ids = [debt.id]; } else if (s === best) ids.push(debt.id);
    }
    const [debtId, ...alternativeDebtIds] = ids;
    if (debtId === undefined) continue;
    out.push({
      transactionId: tx.id,
      description: tx.description ?? '',
      dateISO,
      amountCents,
      debtId,
      alternativeDebtIds,
      source: 'extrato',
    });
  }
  return out.sort((a, b) => (a.dateISO < b.dateISO ? 1 : a.dateISO > b.dateISO ? -1 : 0));
}

/**
 * Quanto de uma parcela paga sai do saldo devedor. A parcela traz os juros do
 * mês, que não diminuem a dívida: abater a parcela inteira quitaria antes da hora.
 * Juros do mês = saldo × taxa; o resto amortiza (nunca além do saldo).
 * Sem taxa cadastrada, o valor pago inteiro abate.
 */
export function importAmortizationCents(
  amountCents: number,
  debt: Pick<Debt, 'remainingCents' | 'interestRate'>,
): Centavos {
  const remaining = debt.remainingCents;
  if (!(remaining > 0) || !(amountCents > 0)) return 0 as Centavos;
  let principal = amountCents;
  if (debt.interestRate > 0 && debt.interestRate < 1) {
    const interest = new Decimal(remaining).mul(debt.interestRate).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    principal = amountCents - interest;
  }
  return Math.min(Math.max(principal, 1), remaining) as Centavos;
}

/**
 * O abate de um pagamento importado: quanto sai do saldo e se conta uma parcela.
 * Conta parcela só o pagamento que cobre a parcela esperada (com a mesma folga
 * usada para reconhecer o valor); a última parcela só conta se quitar o saldo.
 * Pagamento menor entra como parcial, sem contar parcela; com juros, só à mão.
 */
export function importPaymentPlan(
  amountCents: number,
  debt: Pick<Debt, 'remainingCents' | 'interestRate' | 'installments' | 'paidInstallments'>,
): { abatedCents: Centavos; countsInstallment: boolean; needsManual: boolean } {
  const abatedCents = importAmortizationCents(amountCents, debt);
  const isLast = debt.installments - debt.paidInstallments <= 1;
  const expected = expectedInstallmentCents(debt);
  const countsInstallment = isLast
    ? abatedCents >= debt.remainingCents
    : expected === null || amountCents >= expected - Math.max(100, Math.round(expected * 0.05));
  // Parcial numa dívida com juros: não dá para saber quanto dos juros do mês
  // já foi pago por outra parte. Fica para a pessoa abater à mão.
  const needsManual = !countsInstallment && debt.interestRate > 0;
  return { abatedCents, countsInstallment, needsManual };
}
