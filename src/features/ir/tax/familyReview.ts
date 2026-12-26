import { parseTxDate, todayLocalISO } from '../../../shared/lib/txDate';
import { isInvestmentMovement } from '../../../utils/transactionUtils';
import type { Transaction } from '../../../shared/types/transaction';

export type ExpenseKind = 'health' | 'education';
export const normalizeExpenseSearch = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
const health = /\b(ipasgo|unimed|saude|odont\w*|dentista|hospital|clinica|medic[oa]s?|psicolog\w*|fisioterap\w*|laboratorio|exames?)\b/;
const education = /\b(educacao|escola|colegio|creche|faculdade|universidade|mensalidade escolar|ensino)\b/;
const returned = /\b(reembolsos?|estornos?|devolu(?:cao|coes)|cancelamentos?)\b/;

function scan(transactions: readonly Transaction[], uid: string, year: number, manual: ReadonlyMap<string, ExpenseKind>) {
  const cutoff = todayLocalISO();
  const seen = new Set<string>();
  const counts = new Map<string, number>();
  const receiptCounts = new Map<string, number>();
  const rows = [];
  for (const t of transactions) {
    if (!uid || (t.uid && t.uid !== uid) || t.isDeleted || (t.deletedAt !== undefined && t.deletedAt !== null) || t.paidInvoiceMonth ||
      !t.id || seen.has(t.id) || !t.date.startsWith(year + '-') || !/^\d{4}-\d{2}-\d{2}$/.test(t.date) ||
      t.date > cutoff || todayLocalISO(parseTxDate(t.date)) !== t.date ||
      t.fromAccountId || t.toAccountId || t.cardId || t.splitGroupId || t.isRecurring || isInvestmentMovement(t) ||
      t.type === 'transferencia') continue;
    const label = normalizeExpenseSearch(t.description);
    const text = label + ' ' + normalizeExpenseSearch(t.category);
    const medical = health.test(text);
    const school = education.test(text);
    const credit = t.type === 'entrada' || t.type === 'receita';
    if (credit && !returned.test(text)) continue;
    seen.add(t.id);
    const candidate = medical || school;
    const kind: ExpenseKind | null = !candidate ? (!credit && !returned.test(text) ? manual.get(t.id) ?? null : null)
      : medical === school ? null : medical ? 'health' : 'education';
    const cents = t.value_cents;
    const amount = cents !== undefined && Number.isSafeInteger(cents) && cents > 0 ? cents : null;
    const fingerprint = JSON.stringify([t.date, label, amount, t.type === 'entrada' || t.type === 'receita']);
    counts.set(fingerprint, (counts.get(fingerprint) ?? 0) + 1);
    const receipt = t.receiptPath?.startsWith(uid + '/') && /^[a-z0-9_-]+\.(?:jpe?g|png|webp|pdf)$/i.test(t.receiptPath.slice(uid.length + 1))
      ? t.receiptPath : undefined;
    const reversal = credit || returned.test(text);
    if (receipt && !reversal) receiptCounts.set(receipt, (receiptCounts.get(receipt) ?? 0) + 1);
    rows.push({ id: t.id, date: t.date, label: t.description, kind, amount, fingerprint, credit, candidate, reversal, receipt });
  }
  return rows.map(row => ({ ...row, duplicate: (counts.get(row.fingerprint) ?? 0) > 1,
    sharedReceipt: row.receipt !== undefined && (receiptCounts.get(row.receipt) ?? 0) > 1 }))
    .sort((a, b) => b.date.localeCompare(a.date));
}

export function familyReview(transactions: readonly Transaction[], uid: string, year: number, manual = new Map<string, ExpenseKind>()) {
  return scan(transactions, uid, year, manual).filter(row => row.candidate || row.kind || row.reversal);
}

export function searchPayments(transactions: readonly Transaction[], uid: string, year: number, query: string) {
  const lookup = normalizeExpenseSearch(query);
  if (lookup.length < 2) return [];
  return scan(transactions, uid, year, new Map()).filter(row =>
    !row.candidate && !row.reversal && !row.duplicate && row.amount !== null &&
    [normalizeExpenseSearch(row.label), row.date, row.date.split('-').reverse().join('/'),
      (row.amount / 100).toFixed(2).replace('.', ',')].some(text => text.includes(lookup))).slice(0, 10);
}
