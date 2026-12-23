import { useEffect, useMemo, useState } from 'react';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { RecurringTask } from '../../shared/types/transaction';
import { PAYROLL_SAVE_ENABLED } from './payrollSaveEnabled';
import { hasPayrollPref, readPayrollPref } from './payrollPayDay';
import { hasSalaryRecurring, latestPayrolls, nextPayrollPayment, type PayrollPayment, type PayrollReference } from './payrollReference';
import type { SavedMonth } from './savedPayroll';

export type PayrollReferenceState =
  | { status: 'off' | 'loading' | 'error' | 'empty' }
  | { status: 'ready'; payrolls: PayrollReference[]; index: SavedMonth[] };

const OFF: PayrollReferenceState = { status: 'off' };
const LOADING: PayrollReferenceState = { status: 'loading' };

/**
 * Última folha salva, só leitura. `enabled` desligado (privacidade, sem dia de
 * pagamento) não consulta nada e não guarda o que já tinha sido lido.
 */
export function usePayrollReference(uid: string, enabled = true): PayrollReferenceState {
  const active = PAYROLL_SAVE_ENABLED && enabled && uid !== '';
  const [loaded, setLoaded] = useState<{ uid: string; state: PayrollReferenceState } | null>(null);
  useEffect(() => {
    if (!active) { setLoaded(null); return undefined; }
    const controller = new AbortController();
    const { signal } = controller;
    const finish = (state: PayrollReferenceState) => { if (!signal.aborted) setLoaded({ uid, state }); };
    void import('./savedPayroll').then(({ loadMonthIndex }) => loadMonthIndex(uid, signal)).then(
      index => finish(index.length ? { status: 'ready', payrolls: latestPayrolls(index), index } : { status: 'empty' }),
      () => finish({ status: 'error' }),
    );
    return () => controller.abort();
  }, [uid, active]);
  if (!active) return OFF;
  return loaded?.uid === uid ? loaded.state : LOADING;
}

/**
 * Próximo pagamento de cada fonte, para a agenda. Exige o dia de pagamento lembrado
 * neste aparelho e some quando o salário já está em Despesas e receitas fixas.
 */
export function usePayrollPayments(uid: string, tasks: readonly RecurringTask[], enabled: boolean): PayrollPayment[] {
  const state = usePayrollReference(uid, enabled && hasPayrollPref() && !hasSalaryRecurring(tasks));
  const today = todayLocalISO(new Date());
  return useMemo(() => (state.status === 'ready'
    ? state.payrolls.flatMap(payroll => nextPayrollPayment(today, payroll, readPayrollPref(uid, payroll.label).day) ?? [])
    : []), [state, uid, today]);
}
