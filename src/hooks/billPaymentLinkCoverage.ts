import type { BillsRead, CommitmentsIssue } from './useSpendingPower';
import type { Bill } from '../features/bills/bills';
import type { Transaction } from '../shared/types/transaction';
import { usedTransactionIds } from '../features/statementMatch/statementSearch';
import { isExpense, isCardPixBridge, isInvestmentMovement } from '../utils/transactionUtils';

const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase();

function candidateIds(read: BillsRead, open: readonly Bill[]): string[] {
  if (!read.transactions || open.length === 0) return [];
  const openAmounts = new Set(open.map(b => b.amountCents as number));
  const byAmount = new Map<number, Transaction[]>();
  for (const tx of read.transactions) {
    if (tx.isDeleted || tx.deletedAt || tx.cardId || tx.paidInvoiceMonth !== undefined
      || !isExpense(tx.type) || isCardPixBridge(tx) || isInvestmentMovement(tx)
      || !tx.date || tx.date.slice(0, 10) > read.today || !Number.isSafeInteger(tx.value_cents)) continue;
    const amount = Math.abs(tx.value_cents!);
    if (!openAmounts.has(amount)) continue;
    const matches = byAmount.get(amount) ?? [];
    matches.push(tx); byAmount.set(amount, matches);
  }
  const day = (iso: string) => Date.parse(iso.slice(0, 10) + 'T00:00:00Z') / 86_400_000;
  const ids = new Set<string>();
  for (const b of open) {
    for (const tx of byAmount.get(b.amountCents) ?? []) {
      if (b.accountId && tx.accountId && b.accountId !== tx.accountId) continue;
      const distance = day(tx.date) - day(b.dueDate);
      if (distance < -20 || distance > 10 || !Number.isFinite(distance)) continue;
      const name = normalize(b.description);
      if (Math.abs(distance) <= 3 || (name.length >= 5 && normalize(tx.description).includes(name))) ids.add(tx.id);
    }
  }
  return [...ids];
}

// A coincidência é só sinal de dúvida. A consulta lê vínculos históricos,
// inclusive aqueles fora da janela de my_bills, e não grava nada.
export async function getBillPaymentIssue(read: BillsRead): Promise<CommitmentsIssue | undefined> {
  const ids = candidateIds(read, read.bills.filter(b =>
    b.kind !== 'cartao' && b.status !== 'paga' && b.status !== 'a_conferir'
    && b.dueDate.slice(0, 7) <= read.today.slice(0, 7)));
  if (!ids.length) return undefined;
  const used = await usedTransactionIds(ids);
  return ids.some(id => !used.has(id)) ? 'review' : undefined;
}
