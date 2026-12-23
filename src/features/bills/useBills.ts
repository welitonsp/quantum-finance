import { useCallback, useEffect, useRef, useState } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { subscribeSharedChannel } from '../../shared/api/supabase/sharedChannel';
import { notifyLocalChange, reloadWhenVisible, tableChannelName } from '../../hooks/supabase/useSupabaseTable';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { Centavos } from '../../shared/types/money';
import { FinalInstallmentError, mapBill, type Bill } from './bills';

export interface PaymentCandidate { id: string; description: string; date: string }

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

/**
 * Saídas do mesmo valor perto do vencimento que podem ser este pagamento (vieram
 * do extrato). Só sugere: quem decide é a pessoa. Falha de leitura é erro, porque
 * confirmar sem conferir pode duplicar o gasto.
 */
export async function findPaymentCandidates(valueCents: Centavos, dueDate: string): Promise<PaymentCandidate[]> {
  const db = getSupabase();
  const { data, error } = await db.from('transactions')
    .select('id, description, date')
    .eq('type', 'saida').eq('value_cents', valueCents)
    .is('deleted_at', null).is('paid_invoice_month', null)
    .gte('date', shiftDays(dueDate, -20)).lte('date', shiftDays(dueDate, 60))
    .order('date', { ascending: false }).limit(10);
  if (error) {
    logSanitizedFirebaseError('bills_load', error);
    throw new Error('Não foi possível conferir os lançamentos.');
  }
  const rows = (data ?? []) as PaymentCandidate[];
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
