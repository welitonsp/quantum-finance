import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { subscribeSharedChannel } from '../../shared/api/supabase/sharedChannel';
import { listenLocalChanges, notifyLocalChange, reloadWhenVisible, tableChannelName } from '../../hooks/supabase/useSupabaseTable';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { centsFromBigint } from '../../hooks/supabase/useAccountsSupabase';
import { installmentTolerance } from '../../lib/debtMath';
import { debtKeywords, normalizeText } from '../debts/debtPaymentMatch';
import type { Centavos } from '../../shared/types/money';
import { shiftDays, usedTransactionIds, type PaymentCandidate } from '../statementMatch/statementSearch';
import { todayLocalISO } from '../../shared/lib/txDate';
import { FinalInstallmentError, mapBill, type Bill } from './bills';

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
  const [state, setState] = useState<{ uid: string; bills: Bill[]; failed: boolean; loading: boolean } | null>(null);
  const latest = useRef(0);
  const activeUid = useRef(uid);
  activeUid.current = uid;
  const notifying = useRef(false);

  const refresh = useCallback(async (): Promise<void> => {
    if (!uid || activeUid.current !== uid) return;
    const request = ++latest.current;
    // A última lista pode continuar visível, mas não confirma uma estimativa nova.
    setState(prev => ({ uid, bills: prev?.uid === uid ? prev.bills : [], failed: false, loading: true }));
    let bills: Bill[] | null = null;
    try {
      const { data, error, count } = await getSupabase().rpc('my_bills', {}, { count: 'exact' });
      if (error) throw error;
      if (!Array.isArray(data) || count !== data.length) throw new Error('bill_coverage_incomplete');
      const mapped = data.map(mapBill);
      if (new Set(mapped.map(bill => `${bill.kind}:${bill.key}`)).size !== mapped.length) throw new Error('bill_duplicate');
      bills = mapped;
    } catch (err) {
      if (request === latest.current) logSanitizedFirebaseError('bills_load', err);
    }
    if (request !== latest.current || activeUid.current !== uid) return;
    setState(prev => bills
      ? { uid, bills, failed: false, loading: false }
      : { uid, bills: prev?.uid === uid ? prev.bills : [], failed: true, loading: false });
  }, [uid]);

  useEffect(() => {
    if (!uid) { setState(null); return; }
    activeUid.current = uid;
    void refresh();
    const filter = `user_id=eq.${uid}`;
    const leave = subscribeSharedChannel(
      `bills:${uid}`,
      [{ table: 'recurring_tasks', filter }, { table: 'transactions', filter }, { table: 'credit_cards', filter }, { table: 'debts', filter }],
      () => { void refresh(); },
      () => { void refresh(); },
    );
    let date = todayLocalISO();
    const refreshNow = () => { date = todayLocalISO(); void refresh(); };
    const stopVisible = reloadWhenVisible(refreshNow);
    const checkDate = () => { if (todayLocalISO() !== date) refreshNow(); };
    // O dia civil pode virar com a aba aberta ou com o computador suspenso.
    const timer = window.setInterval(checkDate, 60_000);
    window.addEventListener('focus', checkDate);
    const stopLocal = ['recurring_tasks', 'debts', 'credit_cards', 'transactions'].map(table =>
      listenLocalChanges(tableChannelName(table, uid), () => { if (!notifying.current) refreshNow(); }));
    return () => {
      latest.current += 1;
      if (activeUid.current === uid) activeUid.current = '';
      stopVisible(); leave(); stopLocal.forEach(stop => stop());
      window.clearInterval(timer);
      window.removeEventListener('focus', checkDate);
    };
  }, [uid, refresh]);

  const afterChange = useCallback(async (bill: Bill) => {
    if (activeUid.current !== uid) return;
    notifying.current = true;
    try { notifyLocalChange(tableChannelName(bill.kind === 'divida' ? 'debts' : 'recurring_tasks', uid)); }
    finally { notifying.current = false; }
    await refresh();
  }, [uid, refresh]);

  const pay = useCallback(async (bill: Bill, input: PayInput) => {
    if (!uid || activeUid.current !== uid) throw new Error('Sessão alterada. Confira novamente a conta.');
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
  }, [afterChange, uid]);

  const undo = useCallback(async (bill: Bill) => {
    if (!uid || activeUid.current !== uid) throw new Error('Sessão alterada. Confira novamente a conta.');
    const { error } = bill.kind === 'divida'
      ? await getSupabase().rpc('undo_debt_bill', { p_debt_id: bill.refId, p_month: bill.month })
      : await getSupabase().rpc('undo_bill_payment', { p_task_id: bill.refId, p_month: bill.month });
    if (error) {
      logSanitizedFirebaseError('bill_undo', error);
      throw new Error('Não foi possível desfazer o pagamento.');
    }
    await afterChange(bill);
  }, [afterChange, uid]);

  const current = state?.uid === uid ? state : null;
  return useMemo(() => ({ bills: current?.bills ?? [], loading: !!uid && (!current || current.loading),
    failed: current?.failed ?? false, refresh, pay, undo }), [current, uid, refresh, pay, undo]);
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
  const used = await usedTransactionIds(rows.map(r => r.id));
  return rows.filter(r => !used.has(r.id)).slice(0, 3);
}
