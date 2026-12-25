// Leituras da conferência dos números (Governança). Só lê: nada é gravado.
import { getSupabase } from '../../api/supabase/client';
import { logSanitizedFirebaseError } from '../../lib/firebaseErrorHandling';
import { todayLocalISO } from '../../lib/txDate';
import { buildIntegritySeal, sealMatches, type SealResult } from '../../../lib/integritySeal';
import { centsFromBigint, mapAccountRow, parseCashPosition, type AccountRow } from '../../../hooks/supabase/useAccountsSupabase';
import { fetchDashboardTotals, monthRange } from '../../../hooks/supabase/useDashboardTotalsSupabase';
import { transactionRepo } from '../transactionRepo';

async function readOnce(uid: string): Promise<SealResult> {
  const supabase = getSupabase();
  const todayISO = todayLocalISO();
  const [year, month] = todayISO.split('-').map(Number) as [number, number];
  const [accounts, cards, position, totals, statements, transactions] = await Promise.all([
    supabase.from('accounts').select('id, name, type, balance_cents, opening_date, created_at, updated_at').order('created_at'),
    supabase.from('credit_cards').select('id, closing_day'),
    supabase.rpc('cash_position', { p_today: todayISO }),
    fetchDashboardTotals(month, year),
    supabase.from('account_reconciliations').select('account_id, reference_date, statement_cents')
      .order('reference_date', { ascending: false }).limit(1000),
    transactionRepo.getTransactions(uid),
  ]);
  const failed = accounts.error ?? cards.error ?? position.error ?? statements.error;
  if (failed) throw failed;
  const { byAccount, unassignedCents } = parseCashPosition(position.data);
  return buildIntegritySeal({
    todayISO,
    accounts: (accounts.data as unknown as AccountRow[]).map(mapAccountRow),
    cards: (cards.data as Array<{ id: string; closing_day: number }>).map(c => ({ id: c.id, closingDay: c.closing_day })),
    transactions,
    balances: byAccount,
    unassignedCents,
    month: { ...monthRange(month, year), incomeCents: totals.incomeCents, expenseCents: totals.expenseCents },
    statements: (statements.data as Array<{ account_id: string; reference_date: string; statement_cents: number | string }>)
      .map(s => ({ accountId: s.account_id, date: s.reference_date, statementCents: centsFromBigint(s.statement_cents) })),
  });
}

/**
 * Lê os números e os lançamentos e refaz a conta. Uma gravação no meio da
 * leitura daria diferença falsa: se algo não bate, lê tudo mais uma vez.
 */
export async function checkIntegrity(uid: string): Promise<SealResult> {
  try {
    const first = await readOnce(uid);
    return first.numbers.every(sealMatches) ? first : await readOnce(uid);
  } catch (error) {
    logSanitizedFirebaseError('firestore_query', error);
    throw new Error('Não foi possível conferir agora. Tente de novo em instantes.');
  }
}
