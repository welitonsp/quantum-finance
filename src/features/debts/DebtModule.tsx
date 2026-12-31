import { useState, useMemo, useCallback } from 'react';
import { Plus, FileText, CheckCircle2, TrendingDown, AlertCircle, CreditCard } from 'lucide-react';
import { LoadingPage } from '../../shared/components/ui';
import {
  ModuleEmpty,
  ModuleGroupTitle,
  ModuleHeader,
  ModulePage,
  SummaryTile,
  SummaryTiles,
  moduleEmptyButton,
  modulePrimaryButton,
  moduleSecondaryButton,
} from '../../shared/components/ui/ModuleLayout';
import toast from 'react-hot-toast';

import { useDebts, type Debt, type DebtCreateDTO } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import { formatBRL } from '../../shared/types/money';
import type { Centavos } from '../../shared/types/money';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { buildCardDebts, sumCardDebts } from './cardDebts';
import CardDebtsSection, { type CardDebtsStatus } from './CardDebtsSection';
import DebtBalanceModal, { type DebtBalanceUpdate } from './DebtBalanceModal';
import LoanContractModal from './LoanContractModal';
import DebtPaymentModal, { type DebtPaymentInput } from './DebtPaymentModal';
import { registerDebtPayment } from './debtPayments';
import { AddDebtModal } from './AddDebtModal';
import { DebtRow } from './DebtRow';
import { PayoffPlanner } from './PayoffPlanner';
import DebtImportSuggestions from './DebtImportSuggestions';

// ─── Props ────────────────────────────────────────────────────────────────────
interface Props {
  uid: string;
  /** Cartões com métricas (de useCreditCards). Sem eles, a seção de cartões não aparece. */
  cards?: readonly CreditCardWithMetrics[];
  /** Se o saldo dos cartões pode ser mostrado (histórico completo e cartões confirmados). */
  cardsStatus?: CardDebtsStatus;
  /** Lote D: lançamentos para achar pagamentos de dívidas importados. */
  transactions?: readonly Transaction[];
}

// ─── DebtModule ───────────────────────────────────────────────────────────────
export default function DebtModule({ uid, cards, cardsStatus, transactions }: Props) {
  const { debts, loading, addDebt, updateDebt, deleteDebt } = useDebts(uid);
  const [isAddOpen,     setIsAddOpen]     = useState(false);
  const [isContractOpen, setIsContractOpen] = useState(false);
  const closeContract = useCallback(() => setIsContractOpen(false), []);
  const [processingId,  setProcessingId]  = useState<string | null>(null);
  // Excluir apaga a dívida e o histórico de parcelas: sempre pede confirmação.
  const [debtToDelete,  setDebtToDelete]  = useState<Debt | null>(null);
  // Lote B: abater pagamento digitado à mão.
  const [abateId,       setAbateId]       = useState<string | null>(null);
  // Sempre a versão atual da dívida: um pagamento feito em outra aba muda o saldo
  // enquanto o formulário está aberto, e o abate deve partir dele.
  const debtToAbate = useMemo(
    () => (abateId ? debts.find(d => d.id === abateId && d.active && d.remainingCents > 0) ?? null : null),
    [abateId, debts],
  );
  const [balanceId,     setBalanceId]     = useState<string | null>(null);
  const debtToUpdate = useMemo(() => (balanceId ? debts.find(d => d.id === balanceId) ?? null : null), [balanceId, debts]);
  const historyUid = uid || undefined;

  // Only active debts shown by default; totals include all active
  const activeDebts = useMemo(() => debts.filter(d => d.active), [debts]);

  const totalRemainingCents = useMemo<Centavos>(
    () => activeDebts.reduce((sum, d) => (sum + d.remainingCents) as Centavos, 0 as Centavos),
    [activeDebts],
  );

  // Lote A: saldo a vencer dos cartões entra como a primeira dívida (só leitura).
  const cardDebts = useMemo(() => (cards && cardsStatus === 'ready' ? buildCardDebts(cards) : []), [cardsStatus, cards]);
  const cardsTotalCents = useMemo(() => sumCardDebts(cardDebts), [cardDebts]);

  const totalMonthlyPaymentCents = useMemo<Centavos>(() => {
    return activeDebts.reduce((sum, d) => {
      return (sum + debtInstallment(d).totalCents) as Centavos;
    }, 0 as Centavos);
  }, [activeDebts]);

  const payrollMonthlyCents = useMemo<Centavos>(
    () => activeDebts.filter(isPayrollLoanDebt).reduce((sum, d) => (sum + debtInstallment(d).totalCents) as Centavos, 0 as Centavos),
    [activeDebts],
  );

  const handleMarkPaid = useCallback(async (debt: Debt) => {
    const remaining = debt.installments - debt.paidInstallments;
    if (remaining <= 0 || debt.remainingCents <= 0) return;
    setProcessingId(debt.id);
    try {
      const { principalCents } = debtInstallment(debt);
      // Pelo banco: guarda no histórico e a parcela do mês sai de Contas a pagar.
      const result = await registerDebtPayment(uid, {
        debtId: debt.id,
        amountCents: principalCents,
        countsInstallment: true,
        paidOn: todayLocalISO(),
        source: 'manual',
      });
      toast.success(result.active ? 'Pagamento registrado.' : 'Dívida quitada!');
    } catch (err) {
      logSanitizedFirebaseError('debt_update', err);
      toast.error('Erro ao registrar pagamento.');
    } finally {
      setProcessingId(null);
    }
  }, [uid]);

  const handleUpdateBalance = useCallback(async (debt: Debt, update: DebtBalanceUpdate) => {
    await updateDebt(debt.id, update);
    toast.success('Saldo atualizado.');
  }, [updateDebt]);

  const handleAbate = useCallback(async (debt: Debt, payment: DebtPaymentInput) => {
    setProcessingId(debt.id);
    try {
      // Lote C: o banco abate e guarda o histórico na mesma transação.
      const result = await registerDebtPayment(uid, {
        debtId: debt.id,
        amountCents: payment.amountCents,
        countsInstallment: payment.countsInstallment,
        paidOn: payment.paidOn,
        source: 'manual',
      });
      toast.success(result.active ? 'Pagamento abatido.' : 'Dívida quitada!');
    } catch (err) {
      logSanitizedFirebaseError('debt_update', err);
      throw err;
    } finally {
      setProcessingId(null);
    }
  }, [uid]);

  const handleDelete = useCallback(async () => {
    if (!debtToDelete) return;
    const id = debtToDelete.id;
    setProcessingId(id);
    try {
      await deleteDebt(id);
      toast.success('Dívida removida.');
      setDebtToDelete(null);
    } catch (err) {
      logSanitizedFirebaseError('debt_delete', err);
      toast.error('Erro ao remover dívida.');
    } finally {
      setProcessingId(null);
    }
  }, [deleteDebt, debtToDelete]);

  const handleSave = useCallback(async (data: DebtCreateDTO) => {
    await addDebt(data);
  }, [addDebt]);

  if (loading) return <LoadingPage label="Carregando dívidas..." />;

  return (
    <ModulePage>
      <ModuleHeader
        icon={TrendingDown}
        title="Dívidas"
        subtitle="Gerencie e acompanhe todas as suas dívidas"
        actions={(<>
          <button type="button" onClick={() => setIsContractOpen(true)} className={moduleSecondaryButton}>
            <FileText size={16} aria-hidden="true" /> Ler contrato
          </button>
          <button type="button" onClick={() => setIsAddOpen(true)} className={modulePrimaryButton}>
            <Plus size={16} aria-hidden="true" /> Adicionar Dívida
          </button>
        </>)}
      />

      <SummaryTiles testId="dividas-resumo">
        <SummaryTile
          label="Dívida Total Restante"
          value={formatBRL((totalRemainingCents + cardsTotalCents) as Centavos)}
          hint={cardsTotalCents > 0 ? `Inclui ${formatBRL(cardsTotalCents)} dos cartões` : 'Soma de dívidas ativas'}
          mono
        />
        <SummaryTile
          label="Pagamento Mensal Estimado"
          value={formatBRL(totalMonthlyPaymentCents)}
          hint={payrollMonthlyCents > 0 ? `${formatBRL(payrollMonthlyCents)} já vêm descontados do salário` : 'Já com os juros de cada dívida'}
          mono
        />
        <SummaryTile
          label="Dívidas Ativas"
          value={String(activeDebts.length)}
          hint={debts.length > activeDebts.length ? `${debts.length - activeDebts.length} já ${debts.length - activeDebts.length === 1 ? 'quitada' : 'quitadas'}` : 'Nenhuma quitada ainda'}
          tone="blue"
          wideOnMobile
        />
      </SummaryTiles>

      {cards !== undefined && cardsStatus !== undefined && <CardDebtsSection status={cardsStatus} cardDebts={cardDebts} />}

      {historyUid && transactions && activeDebts.length > 0 && (
        <DebtImportSuggestions uid={historyUid} debts={activeDebts} transactions={transactions} />
      )}

      {/* Debt list */}
      {activeDebts.length === 0 ? (
        <ModuleEmpty
          icon={CreditCard}
          message={cardDebts.length > 0 ? 'Nenhum empréstimo ou financiamento cadastrado' : 'Nenhuma dívida ativa'}
          hint="Cadastre uma dívida para acompanhar parcelas e quitação."
          action={(
            <button type="button" onClick={() => setIsAddOpen(true)} className={moduleEmptyButton}>
              <Plus size={14} aria-hidden="true" /> Cadastrar primeira dívida
            </button>
          )}
        />
      ) : (
        <div className="space-y-3">
          <ModuleGroupTitle icon={AlertCircle}>Dívidas Ativas</ModuleGroupTitle>
          <div className="quantum-fill-row">
            {activeDebts.map(debt => (
              <DebtRow
                key={debt.id}
                debt={debt}
                onMarkPaid={handleMarkPaid}
                onAbate={(d: Debt) => setAbateId(d.id)}
                onUpdateBalance={(d: Debt) => setBalanceId(d.id)}
                onDelete={setDebtToDelete}
                isProcessing={processingId === debt.id}
                historyUid={historyUid}
              />
            ))}
          </div>
        </div>
      )}

      {/* Plano de quitação depois das dívidas: primeiro o que se deve, depois a estratégia */}
      {activeDebts.length > 0 && (
        <PayoffPlanner debts={activeDebts} />
      )}

      {/* Paid-off debts */}
      {debts.filter(d => !d.active).length > 0 && (
        <div className="space-y-3">
          <ModuleGroupTitle icon={CheckCircle2} iconClassName="text-green-400">Quitadas</ModuleGroupTitle>
          <div className="quantum-fill-row">
            {debts.filter(d => !d.active).map(debt => (
              <DebtRow
                key={debt.id}
                debt={debt}
                onMarkPaid={handleMarkPaid}
                onDelete={setDebtToDelete}
                isProcessing={processingId === debt.id}
                historyUid={historyUid}
              />
            ))}
          </div>
        </div>
      )}

      {debtToUpdate && (
        <DebtBalanceModal debt={debtToUpdate} onClose={() => setBalanceId(null)} onConfirm={handleUpdateBalance} />
      )}

      {debtToDelete && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Confirmar exclusão da dívida"
          className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4 animate-in fade-in duration-200"
        >
          <div className="bg-quantum-card w-full max-w-sm rounded-3xl p-6 shadow-2xl border border-quantum-border">
            <h2 className="text-lg font-semibold text-quantum-fg">Excluir dívida?</h2>
            <p className="text-xs text-quantum-fgMuted mt-1">A dívida e o registro das parcelas pagas serão apagados. Não dá para desfazer.</p>
            <div className="bg-quantum-bg p-4 rounded-xl my-5 border border-quantum-border">
              <p className="text-sm font-semibold truncate text-quantum-fg">{debtToDelete.name}</p>
              <p className="text-xs font-mono text-red-400 mt-1">{formatBRL(debtToDelete.remainingCents)} restantes</p>
            </div>
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => setDebtToDelete(null)}
                disabled={processingId === debtToDelete.id}
                className="flex-1 bg-quantum-bgSecondary text-quantum-fg font-semibold py-3 rounded-xl transition-colors disabled:opacity-50"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                disabled={processingId === debtToDelete.id}
                className="flex-1 bg-red-600 hover:bg-red-500 text-white font-semibold py-3 rounded-xl transition-colors disabled:opacity-50"
              >
                Excluir
              </button>
            </div>
          </div>
        </div>
      )}

      {isAddOpen && (
        <AddDebtModal onClose={() => setIsAddOpen(false)} onSave={handleSave} />
      )}
      {isContractOpen && (
        <LoanContractModal debts={debts} onClose={closeContract} onUpdate={updateDebt} onCreate={handleSave} />
      )}
      {debtToAbate && (
        <DebtPaymentModal debt={debtToAbate} onClose={() => setAbateId(null)} onConfirm={handleAbate} />
      )}
    </ModulePage>
  );
}
