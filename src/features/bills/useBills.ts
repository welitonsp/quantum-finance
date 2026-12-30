import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { subscribeSharedChannel } from '../../shared/api/supabase/sharedChannel';
import { notifyLocalChange, reloadWhenVisible, tableChannelName } from '../../hooks/supabase/useSupabaseTable';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { centsFromBigint } from '../../hooks/supabase/useAccountsSupabase';
import { installmentTolerance } from '../../hooks/useDebts';
import { debtKeywords, normalizeText } from '../debts/debtPaymentMatch';
import type { Centavos } from '../../shared/types/money';
import { FinalInstallmentError, mapBill, type Bill } from './bills';

export interface PaymentCandidate { id: string; description: string; date: string; valueCents: Centavos }

export interface PayInput {
  valueCents: Centavos;
  paidOn: string;
  accountId: string | null;
  /** Lançamento que já existe (extrato importado): liga em vez de criar outro. */
  transactionId?: string | undefined;
}

export interface UseBills {
  bills: Bill[];
  loading: boolean;
  /** A leitura falhou: a lista pode estar incompleta. */
  failed: boolean;
  refresh: () => Promise<void>;
  pay: (bill: Bill, input: PayInput) => Promise<void>;
  undo: (bill: Bill) => Promise<void>;
}

/** Contas e faturas com a situação já calculada pelo banco (RPC my_bills). */
export function useBills(uid: string): UseBills {
  const [state, setState] = useState<{ uid: string; bills: Bill[]; failed: boolean } | null>(null);
  const latest = useRef(0);

  const refresh = useCallback(async (): Promise<void> => {
    const request = ++latest.current;
    let bills: Bill[] | null = null;
    try {
      const { data, error } = await getSupabase().rpc('my_bills');
      if (error) throw error;
      if (!Array.isArray(data)) throw new Error('bill_shape_invalid');
      bills = data.map(mapBill);
    } catch (err) {
      if (request === latest.current) logSanitizedFirebaseError('bills_load', err);
    }
    if (request !== latest.current) return;
    setState(prev => bills
      ? { uid, bills, failed: false }
      : { uid, bills: prev?.uid === uid ? prev.bills : [], failed: true });
  }, [uid]);

  useEffect(() => {
    if (!uid) return;
    void refresh();
    const filter = `user_id=eq.${uid}`;
    const leave = subscribeSharedChannel(
      `bills:${uid}`,
      [{ table: 'recurring_tasks', filter }, { table: 'transactions', filter }, { table: 'credit_cards', filter }, { table: 'debts', filter }],
      () => { void refresh(); },
      () => { void refresh(); },
    );
    const stopVisible = reloadWhenVisible(() => { void refresh(); });
    return () => { latest.current += 1; stopVisible(); leave(); };
  }, [uid, refresh]);

  const afterChange = useCallback(async (bill: Bill) => {
    notifyLocalChange(tableChannelName(bill.kind === 'divida' ? 'debts' : 'recurring_tasks', uid));
    await refresh();
  }, [uid, refresh]);

  const pay = useCallback(async (bill: Bill, input: PayInput) => {
    const payment = {
      p_month: bill.month,
      p_value_cents: input.valueCents,
      p_paid_on: input.paidOn,
      p_account_id: input.transactionId ? null : input.accountId,
      p_transaction_id: input.transactionId ?? null,
    };
    // Parcela de dívida também abate o saldo em Dívidas, na mesma transação do banco.
    const { error } = bill.kind === 'divida'
      ? await getSupabase().rpc('pay_debt_bill', { p_debt_id: bill.refId, ...payment })
      : await getSupabase().rpc('pay_bill', { p_task_id: bill.refId, ...payment });
    if (error) {
      logSanitizedFirebaseError('bill_pay', error);
      if ((error as { details?: string | null }).details === 'final_installment_short') throw new FinalInstallmentError();
      throw new Error('Não foi possível registrar o pagamento.');
    }
    await afterChange(bill);
  }, [afterChange]);

  const undo = useCallback(async (bill: Bill) => {
    const { error } = bill.kind === 'divida'
      ? await getSupabase().rpc('undo_debt_bill', { p_debt_id: bill.refId, p_month: bill.month })
      : await getSupabase().rpc('undo_bill_payment', { p_task_id: bill.refId, p_month: bill.month });
    if (error) {
      logSanitizedFirebaseError('bill_undo', error);
      throw new Error('Não foi possível desfazer o pagamento.');
    }
    await afterChange(bill);
  }, [afterChange]);

  const current = state?.uid === uid ? state : null;
  return { bills: current?.bills ?? [], loading: !!uid && !current, failed: current?.failed ?? false, refresh, pay, undo };
}

function shiftDays(iso: string, days: number): string {
  const [y = 0, m = 1, d = 1] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + days)).toISOString().slice(0, 10);
}

type CandidateRow = { id: string; description: string; date: string; value_cents: number | string };

/** Pix com o nome da dívida, de qualquer valor. Só para dívida de valor combinado. */
async function findByDebtName(debtId: string, from: string, until: string): Promise<CandidateRow[]> {
  const db = getSupabase();
  const debt = await db.from('debts').select('name, creditor, remaining_cents, fixed_payment_cents').eq('id', debtId).maybeSingle();
  const row = debt.data as { name: string; creditor: string; remaining_cents: number | string; fixed_payment_cents: number | string | null } | null;
  const words = row?.fixed_payment_cents ? debtKeywords(row) : [];
  if (!debt.error && words.length === 0) return [];
  const found = debt.error ? debt : await db.from('transactions')
    .select('id, description, date, value_cents')
    .eq('type', 'saida').is('deleted_at', null).is('card_id', null).is('paid_invoice_month', null)
    .lte('value_cents', centsFromBigint(row!.remaining_cents))
    .gte('date', from).lte('date', until)
    // `ilike` diferencia acento: a letra que pode ter um vira `_`, e o filtro abaixo confere o nome.
    .or(words.map(w => `description.ilike.*${w.replace(/[AEIOUCN]/g, '_')}*`).join(','))
    .order('date', { ascending: false }).limit(200);
  if (found.error) {
    logSanitizedFirebaseError('bills_load', found.error);
    throw new Error('Não foi possível conferir os lançamentos.');
  }
  return ((found.data ?? []) as CandidateRow[])
    .filter(r => words.some(w => normalizeText(r.description).includes(w)));
}

/**
 * Saídas do mesmo valor perto do vencimento que podem ser este pagamento (vieram
 * do extrato). Só sugere: quem decide é a pessoa. Falha de leitura é erro, porque
 * confirmar sem conferir pode duplicar o gasto.
 *
 * `similar` (parcela de dívida): aceita também valor até 5% diferente, feito de
 * 20 dias antes a 10 dias depois do vencimento. É o caso de quem manda um valor
 * redondo para a conta onde o banco debita a parcela. Na dívida de valor
 * combinado, entra também o Pix de qualquer valor com o nome dela.
 */
export async function findPaymentCandidates(valueCents: Centavos, dueDate: string, debtId?: string): Promise<PaymentCandidate[]> {
  const db = getSupabase();
  const similar = debtId !== undefined;
  const slack = similar ? installmentTolerance(valueCents) : 0;
  const { data, error } = await db.from('transactions')
    .select('id, description, date, value_cents')
    .eq('type', 'saida').gte('value_cents', valueCents - slack).lte('value_cents', valueCents + slack)
    .is('deleted_at', null).is('paid_invoice_month', null)
    .gte('date', shiftDays(dueDate, -20)).lte('date', shiftDays(dueDate, 60))
    .order('date', { ascending: false }).limit(similar ? 50 : 10);
  if (error) {
    logSanitizedFirebaseError('bills_load', error);
    throw new Error('Não foi possível conferir os lançamentos.');
  }
  const similarUntil = shiftDays(dueDate, 10);
  const named = debtId ? await findByDebtName(debtId, shiftDays(dueDate, -20), similarUntil) : [];
  const seen = new Set(named.map(r => r.id));
  const rows = ([...named, ...((data ?? []) as CandidateRow[]).filter(r => !seen.has(r.id))])
    .map((r): PaymentCandidate => ({ id: r.id, description: r.description, date: r.date, valueCents: centsFromBigint(r.value_cents) }))
    .filter(r => r.valueCents === valueCents || r.date <= similarUntil)
    // sort estável: entre valores igualmente próximos, vale o mais recente
    .sort((a, b) => Math.abs(a.valueCents - valueCents) - Math.abs(b.valueCents - valueCents));
  if (rows.length === 0) return [];
  const ids = rows.map(r => r.id);
  const [recurring, debts] = await Promise.all([
    db.from('recurring_execution_links').select('origin_transaction_id').in('origin_transaction_id', ids),
    db.from('debt_payments').select('transaction_id').in('transaction_id', ids).is('undone_at', null),
  ]);
  const linkError = recurring.error ?? debts.error;
  if (linkError) {
    logSanitizedFirebaseError('bills_load', linkError);
    throw new Error('Não foi possível conferir os lançamentos.');
  }
  const used = new Set([
    ...(recurring.data ?? []).map(l => (l as { origin_transaction_id: string }).origin_transaction_id),
    ...(debts.data ?? []).map(l => (l as { transaction_id: string }).transaction_id),
  ]);
  return rows.filter(r => !used.has(r.id)).slice(0, 3);
}
