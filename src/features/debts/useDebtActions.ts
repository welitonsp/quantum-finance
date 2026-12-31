import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import type { Debt, UseDebtsReturn } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { DebtBalanceUpdate } from './DebtBalanceModal';
import type { DebtPaymentInput } from './DebtPaymentModal';
import { DebtPaymentError, registerDebtPayment } from './debtPayments';
import { isDebtPaid } from './debtSummary';

/** DebtPaymentError já foi registrado por quem chamou o banco; aqui só o que escapou disso. */
function logUnexpected(err: unknown): void {
  if (!(err instanceof DebtPaymentError)) logSanitizedFirebaseError('debt_update', err);
}

/** O que a tela Dívidas grava, com o aviso de cada resultado. Pagamento é só pela função do banco. */
export function useDebtActions(uid: string, { updateDebt, deleteDebt }: Pick<UseDebtsReturn, 'updateDebt' | 'deleteDebt'>) {
  const [processingId, setProcessingId] = useState<string | null>(null);

  const register = useCallback(async (debt: Debt, payment: DebtPaymentInput, doneMessage: string) => {
    setProcessingId(debt.id);
    try {
      const result = await registerDebtPayment(uid, { source: 'manual', ...payment, debtId: debt.id });
      toast.success(result.active ? doneMessage : 'Dívida quitada!');
    } catch (err) {
      logUnexpected(err);
      throw err;
    } finally {
      setProcessingId(null);
    }
  }, [uid]);

  /** Consignado: um toque, porque a parcela sai no contracheque e nunca aparece no extrato. */
  const markPaid = useCallback(async (debt: Debt) => {
    if (isDebtPaid(debt)) return;
    const { principalCents } = debtInstallment(debt);
    try {
      await register(debt, { amountCents: principalCents, countsInstallment: true, paidOn: todayLocalISO() }, 'Pagamento registrado.');
    } catch (err) {
      toast.error(err instanceof DebtPaymentError ? err.message : 'Erro ao registrar pagamento.');
    }
  }, [register]);

  /** Escolhido no extrato ou digitado: o erro volta para a janela mostrar. */
  const abate = useCallback(
    (debt: Debt, payment: DebtPaymentInput) => register(debt, payment, 'Pagamento abatido.'),
    [register],
  );
  const payInstallment = useCallback(
    (debt: Debt, payment: DebtPaymentInput) => register(debt, payment, 'Pagamento registrado.'),
    [register],
  );

  const updateBalance = useCallback(async (debt: Debt, update: DebtBalanceUpdate) => {
    await updateDebt(debt.id, update);
    toast.success('Saldo atualizado.');
  }, [updateDebt]);

  /** Verdadeiro quando apagou; a confirmação só fecha nesse caso. */
  const remove = useCallback(async (debt: Debt): Promise<boolean> => {
    setProcessingId(debt.id);
    try {
      await deleteDebt(debt.id);
      toast.success('Dívida removida.');
      return true;
    } catch (err) {
      logSanitizedFirebaseError('debt_delete', err);
      toast.error('Erro ao remover dívida.');
      return false;
    } finally {
      setProcessingId(null);
    }
  }, [deleteDebt]);

  return { processingId, markPaid, abate, payInstallment, updateBalance, remove };
}
