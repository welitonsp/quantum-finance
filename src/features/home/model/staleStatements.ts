// Extratos atrasados: para cada conta e cartão que já teve lançamento, a data do
// último e quantos dias faz. Os apps que sincronizam sozinhos (Copilot, Monarch,
// Mobills) mostram "atualizado há N dias"; aqui, sem Open Finance, o aviso
// lembra de importar o extrato.
import type { Transaction } from '../../../shared/types/transaction';

/** Dias sem lançamento novo a partir dos quais a fonte conta como atrasada. */
export const STALE_AFTER_DAYS = 7;

export interface StatementSource {
  kind: 'account' | 'card';
  id: string;
  name: string;
}

export interface StaleStatement extends StatementSource {
  /** Data (AAAA-MM-DD) do último lançamento até hoje. */
  lastDate: string;
  /** Dias inteiros entre o último lançamento e hoje. */
  days: number;
}

function isLive(tx: Transaction): boolean {
  return tx.isDeleted !== true && (tx.deletedAt === undefined || tx.deletedAt === null);
}

export function daysBetweenISO(fromISO: string, toISO: string): number {
  const a = Date.parse(`${fromISO}T12:00:00Z`);
  const b = Date.parse(`${toISO}T12:00:00Z`);
  return Number.isFinite(a) && Number.isFinite(b) ? Math.round((b - a) / 86_400_000) : 0;
}

/**
 * Contas e cartões cujo último lançamento (até hoje) tem mais de
 * `thresholdDays` dias, do mais atrasado para o menos. No cartão vale a última
 * compra: o pagamento da fatura sai do extrato da conta. Lançamentos futuros
 * (agendados, parcelas) não contam como "em dia". Fonte sem lançamento nenhum
 * fica de fora: ainda não há extrato para cobrar.
 */
export function staleStatements(
  transactions: readonly Transaction[],
  sources: readonly StatementSource[],
  todayISO: string,
  thresholdDays = STALE_AFTER_DAYS,
): StaleStatement[] {
  const last = new Map<string, string>();
  const keyOf = (kind: StatementSource['kind'], id: string) => `${kind}:${id}`;

  for (const tx of transactions) {
    if (!isLive(tx)) continue;
    const date = (tx.date ?? '').slice(0, 10);
    if (date.length !== 10 || date > todayISO) continue;
    const keys: string[] = [];
    if (tx.cardId) {
      if (tx.paidInvoiceMonth === undefined) keys.push(keyOf('card', tx.cardId));
    }
    if (tx.accountId) keys.push(keyOf('account', tx.accountId));
    if (tx.fromAccountId) keys.push(keyOf('account', tx.fromAccountId));
    if (tx.toAccountId) keys.push(keyOf('account', tx.toAccountId));
    for (const key of keys) {
      const prev = last.get(key);
      if (!prev || date > prev) last.set(key, date);
    }
  }

  const out: StaleStatement[] = [];
  for (const source of sources) {
    const lastDate = last.get(keyOf(source.kind, source.id));
    if (!lastDate) continue;
    const days = daysBetweenISO(lastDate, todayISO);
    if (days > thresholdDays) out.push({ ...source, lastDate, days });
  }
  return out.sort((a, b) => b.days - a.days || a.name.localeCompare(b.name, 'pt-BR'));
}
