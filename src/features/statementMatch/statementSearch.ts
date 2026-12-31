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

/** Esperas entre as conferências de `areSaved`: cerca de 10 segundos ao todo. */
const SAVED_RETRY_MS = [300, 700, 1_500, 3_000, 5_000];

/**
 * Os lançamentos estão no banco com esta data e este valor? A edição na tela vai
 * para uma fila e pode falhar ou voltar atrás; quem abate dívida espera por aqui.
 */
export async function areSaved(payments: readonly Pick<PaymentCandidate, 'id' | 'date' | 'valueCents'>[]): Promise<boolean> {
  let waiting = [...payments];
  for (let attempt = 0; ; attempt += 1) {
    const saved = new Set<string>();
    for (let from = 0; from < waiting.length; from += SEARCH_LIMIT) {
      const page = waiting.slice(from, from + SEARCH_LIMIT);
      const { data, error } = await getSupabase().from('transactions').select('id, date, value_cents')
        .in('id', page.map(p => p.id)).eq('type', 'saida').is('deleted_at', null);
      if (error) throw checkFailed(error);
      const rows = new Map(((data ?? []) as { id: string; date: string; value_cents: number | string }[]).map(r => [r.id, r]));
      for (const p of page) {
        const row = rows.get(p.id);
        if (row && row.date === p.date && centsFromBigint(row.value_cents) === p.valueCents) saved.add(p.id);
      }
    }
    waiting = waiting.filter(p => !saved.has(p.id));
    const wait = SAVED_RETRY_MS[attempt];
    if (waiting.length === 0) return true;
    if (wait === undefined) return false;
    await new Promise(resolve => { setTimeout(resolve, wait); });
  }
}

/**
 * Saídas entre duas datas que ainda não pagaram nada, as mais recentes primeiro.
 * `text` filtra por nome ou por valor. Compra no cartão fica de fora: quem paga é
 * a fatura. `minCents` deixa só as de valor igual ou maior. Só lê; quem escolhe é a pessoa.
 */
export async function searchStatement({ from, until, text = '', minCents }: { from: string; until: string; text?: string; minCents?: number }): Promise<PaymentCandidate[]> {
  const words = normalizeText(text);
  const range = amountRange(text.trim());
  let query = getSupabase().from('transactions')
    .select('id, description, date, value_cents')
    .eq('type', 'saida').is('deleted_at', null).is('card_id', null).is('paid_invoice_month', null).is('split_group_id', null)
    .gte('date', from).lte('date', until);
  if (minCents !== undefined) query = query.gte('value_cents', minCents);
  if (range) query = query.gte('value_cents', range[0]).lte('value_cents', range[1]);
  // `ilike` diferencia acento: a letra que pode ter um vira `_`, o espaço
  // vira `%` («PIX - JOÃO»), e o filtro abaixo confere o nome.
  else if (words) query = query.ilike('description', `%${words.replace(/[AEIOUCN]/g, '_').replace(/ /g, '%')}%`);
  const { data, error } = await query.order('date', { ascending: false }).limit(SEARCH_LIMIT);
  if (error) throw checkFailed(error);
  const rows = ((data ?? []) as { id: string; description: string; date: string; value_cents: number | string }[])
    .filter(r => range || !words || normalizeText(r.description).includes(words))
    .map((r): PaymentCandidate => ({ id: r.id, description: r.description, date: r.date, valueCents: centsFromBigint(r.value_cents) }));
  const used = await usedTransactionIds(rows.map(r => r.id));
  return rows.filter(r => !used.has(r.id));
}
