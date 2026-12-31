import { getSupabase } from '../../shared/api/supabase/client';
import { mapBill } from '../bills/bills';
import { mapBudgetRow } from '../../hooks/supabase/useBudgetsSupabase';
import { mapGoalRow } from '../../hooks/supabase/useGoalsSupabase';
import { mapShoppingListRow } from '../shopping/hooks/useShoppingListsSupabase';
import { loadMonthIndex } from '../remuneracao/savedPayroll';
import { latestPayrolls } from '../remuneracao/payrollReference';
import { PAYROLL_SAVE_ENABLED } from '../remuneracao/payrollSaveEnabled';
import { loadInformedValues } from '../../hooks/supabase/investmentValues';
import type { Centavos } from '../../shared/types/money';

// Leituras sob demanda, restritas à sessão. Nenhuma assinatura extra no login.
function complete<T>(result: { data: T[] | null; count: number | null; error: unknown }) {
  if (result.error || !Array.isArray(result.data) || result.count !== result.data.length) throw Error('incomplete');
  return result.data;
}
function cents(value: unknown) {
  const n = typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : value;
  if (typeof n !== 'number' || !Number.isSafeInteger(n) || n < 0) throw Error('amount');
  return n as Centavos;
}

export function records(uid: string, signal: AbortSignal) {
  async function read<T>(query: (db: ReturnType<typeof getSupabase>) => Promise<T>) {
    const db = getSupabase();
    async function verify() {
      if (!uid || signal.aborted) throw Error('inactive');
      const { data, error } = await db.auth.getUser();
      if (signal.aborted || error || data.user?.id !== uid) throw Error('session');
    }
    await verify();
    const value = await query(db);
    await verify();
    return value;
  }
  return {
    bills: () => read(async db => {
      const rows = await db.rpc('my_bills', {}, { count: 'exact' }).abortSignal(signal);
      return complete<unknown>(rows).map(mapBill);
    }),
    goals: () => read(async db => complete(await db.from('goals')
      .select('id,name,target_cents,current_cents,deadline,emoji,created_at,updated_at', { count: 'exact' })
      .eq('user_id',uid).abortSignal(signal)).map(mapGoalRow)),
    budgets: () => read(async db => complete(await db.from('budgets')
      .select('id,category,target_cents,month,created_at,carry_over', { count: 'exact' })
      .eq('user_id',uid).abortSignal(signal)).map(mapBudgetRow)),
    lists: () => read(async db => complete(await db.from('shopping_lists')
      .select('id,user_id,name,scheduled_date,estimated_total_cents,actual_total_cents,status,linked_transaction_id,items,created_at,updated_at', { count: 'exact' })
      .eq('user_id',uid).neq('status','done').abortSignal(signal)).map(mapShoppingListRow)),
    notes: (start: string, end: string) => read(async db => complete(await db.from('nfce_notas')
      .select('total_cents', { count: 'exact' }).eq('user_id',uid)
      .gte('emitido_em',start).lte('emitido_em',end).abortSignal(signal)).map(r => cents(r.total_cents))),
    shares: () => read(async db => complete(await db.from('group_expense_shares')
      .select('amount_cents', { count: 'exact' }).eq('user_id',uid).eq('paid',false)
      .abortSignal(signal)).map(r => cents(r.amount_cents))),
    audit: () => read(async db => {
      const result = await db.from('audit_timeline').select('created_at,entity,action')
        .eq('user_id', uid).order('created_at',{ ascending: false }).limit(1).abortSignal(signal);
      if (result.error || !result.data) throw Error('audit');
      return result.data[0] ?? null;
    }),
    investments: () => read(async () => loadInformedValues(true)),
    payroll: async () => PAYROLL_SAVE_ENABLED ? read(async () => latestPayrolls(await loadMonthIndex(uid,signal))) : [],
  };
}
export type Sources = ReturnType<typeof records>;
