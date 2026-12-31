// Saldos informados dos investimentos (tabela account_reconciliations, um por mês).
// O valor de um investimento muda sem lançamento; por isso o saldo de hoje parte
// do último valor informado e soma só o que entrou e saiu depois dele.
import { getSupabase } from '../../shared/api/supabase/client';
import type { Centavos } from '../../shared/types/money';
import type { Account } from '../../shared/types/transaction';
import { listenLocalChanges, notifyLocalChange } from './useSupabaseTable';

export interface InformedRow { accountId: string; date: string; cents: Centavos }
export interface TodayValue { cents: Centavos; informedOn: string }

const channel = (uid: string) => `account_reconciliations:${uid}`;
export const onInformedValuesChange = (uid: string, reload: () => void) => listenLocalChanges(channel(uid), reload);
export const announceInformedValues = (uid: string) => notifyLocalChange(channel(uid));

const cents = (value: unknown): Centavos => {
  const n = typeof value === 'string' && /^-?\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n)) throw new Error('informed_value_invalid');
  return n as Centavos;
};

/** Mais recentes primeiro. Lança em falha: quem chama não pode supor "nada informado". */
export async function loadInformedValues(strict = false): Promise<InformedRow[]> {
  const { data, error, count } = await getSupabase()
    .from('account_reconciliations')
    .select('account_id, reference_date, statement_cents', strict ? { count: 'exact' } : {})
    .order('reference_date', { ascending: false });
  if (error) throw error;
  if (strict && (!data || count !== data.length)) throw Error('incomplete');
  return ((data ?? []) as Array<Record<string, unknown>>).map(row => ({
    accountId: String(row['account_id']), date: String(row['reference_date']), cents: cents(row['statement_cents']),
  }));
}

export async function removeInformedValue(accountId: string, date: string): Promise<void> {
  const { error } = await getSupabase()
    .from('account_reconciliations').delete().eq('account_id', accountId).eq('reference_date', date);
  if (error) throw error;
}

/** Valor de hoje dos investimentos com saldo informado: informado + movimento posterior. */
export async function investmentValuesToday(
  investments: ReadonlyArray<Pick<Account, 'id' | 'openingDate'>>,
  cashToday: ReadonlyMap<string, Centavos>,
  today: string,
): Promise<Map<string, TodayValue>> {
  const rows = await loadInformedValues();
  const latest = new Map<string, InformedRow>();
  for (const { id, openingDate } of investments) {
    const row = rows.find(r => r.accountId === id && r.date <= today && (!openingDate || r.date > openingDate));
    if (row) latest.set(id, row);
  }
  const cashAt = new Map<string, Map<string, Centavos>>();
  await Promise.all([...new Set([...latest.values()].map(r => r.date))].map(async date => {
    if (date === today) return;
    const { data, error } = await getSupabase().rpc('cash_position', { p_today: date });
    if (error) throw error;
    cashAt.set(date, new Map((data as Array<Record<string, unknown>>)
      .filter(r => typeof r['account_id'] === 'string')
      .map(r => [r['account_id'] as string, cents(r['balance_cents'])])));
  }));
  const result = new Map<string, TodayValue>();
  for (const [id, row] of latest) {
    const now = cashToday.get(id);
    const then = row.date === today ? now : cashAt.get(row.date)?.get(id);
    if (now === undefined || then === undefined) throw new Error('informed_value_incomplete');
    result.set(id, { cents: (row.cents + now - then) as Centavos, informedOn: row.date });
  }
  return result;
}
