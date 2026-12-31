import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { centsFromBigint } from '../../hooks/supabase/useAccountsSupabase';
import { toCentavos, type Centavos } from '../../shared/types/money';
import { normalizeText } from '../debts/debtPaymentMatch';

/** Saída já lançada (extrato importado ou à mão) que pode ser um pagamento. */
export interface PaymentCandidate { id: string; description: string; date: string; valueCents: Centavos }

/** Lançamentos lidos por busca: cabe na conferência de já usados, que leva os ids no endereço. */
const SEARCH_LIMIT = 100;

const checkFailed = (error: unknown) => {
  logSanitizedFirebaseError('bills_load', error);
  return new Error('Não foi possível conferir os lançamentos.');
};

export function shiftDays(iso: string, days: number): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

/** Dos lançamentos informados, os que já pagam uma conta ou abatem uma dívida. */
export async function usedTransactionIds(ids: readonly string[]): Promise<Set<string>> {
  if (ids.length === 0) return new Set();
  const db = getSupabase();
  const used = new Set<string>();
  for (let from = 0; from < ids.length; from += SEARCH_LIMIT) {
    const page = ids.slice(from, from + SEARCH_LIMIT);
    const [recurring, debts] = await Promise.all([
      db.from('recurring_execution_links').select('origin_transaction_id').in('origin_transaction_id', page),
      db.from('debt_payments').select('transaction_id').in('transaction_id', page).is('undone_at', null),
    ]);
    const error = recurring.error ?? debts.error;
    if (error) throw checkFailed(error);
    for (const l of (recurring.data ?? []) as { origin_transaction_id: string }[]) used.add(l.origin_transaction_id);
    for (const l of (debts.data ?? []) as { transaction_id: string }[]) used.add(l.transaction_id);
  }
  return used;
}

/** "499,26" procura o valor exato; "499", qualquer centavo de R$ 499. Outro texto = null. */
export function amountRange(text: string): [number, number] | null {
  const clean = text.replace(/^R\$\s*/i, '').trim();
  if (!/^\d[\d.]*(,\d{1,2})?$/.test(clean)) return null;
  try {
    const cents = toCentavos(clean);
    return cents > 0 ? [cents, clean.includes(',') ? cents : cents + 99] : null;
  } catch {
    return null;
  }
}

/**
 * Saídas entre duas datas que ainda não pagaram nada, as mais recentes primeiro.
 * `text` filtra por nome ou por valor. Compra no cartão fica de fora: quem paga é
 * a fatura. Só lê; quem escolhe é a pessoa.
 */
export async function searchStatement({ from, until, text = '' }: { from: string; until: string; text?: string }): Promise<PaymentCandidate[]> {
  const words = normalizeText(text);
  const range = amountRange(text.trim());
  let query = getSupabase().from('transactions')
    .select('id, description, date, value_cents')
    .eq('type', 'saida').is('deleted_at', null).is('card_id', null).is('paid_invoice_month', null).is('split_group_id', null)
    .gte('date', from).lte('date', until);
  if (range) query = query.gte('value_cents', range[0]).lte('value_cents', range[1]);
  // `ilike` diferencia acento: a letra que pode ter um vira `_`, e o filtro abaixo confere o nome.
  else if (words) query = query.ilike('description', `%${words.replace(/[AEIOUCN ]/g, '_')}%`);
  const { data, error } = await query.order('date', { ascending: false }).limit(SEARCH_LIMIT);
  if (error) throw checkFailed(error);
  const rows = ((data ?? []) as { id: string; description: string; date: string; value_cents: number | string }[])
    .filter(r => range || !words || normalizeText(r.description).includes(words))
    .map((r): PaymentCandidate => ({ id: r.id, description: r.description, date: r.date, valueCents: centsFromBigint(r.value_cents) }));
  const used = await usedTransactionIds(rows.map(r => r.id));
  return rows.filter(r => !used.has(r.id));
}
