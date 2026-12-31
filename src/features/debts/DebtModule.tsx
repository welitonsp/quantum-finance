import { useCallback, useMemo, useState, type ReactNode } from 'react';
import { Plus, FileText, CheckCircle2, TrendingDown, AlertCircle, CreditCard, type LucideIcon } from 'lucide-react';
import { LoadingPage } from '../../shared/components/ui';
import {
  ModuleEmpty,
  ModuleGroupTitle,
  ModuleHeader,
  ModulePage,
  SummaryTile,
  SummaryTiles,
  moduleCard,
  moduleEmptyButton,
  modulePrimaryButton,
  moduleSecondaryButton,
} from '../../shared/components/ui/ModuleLayout';

import { useDebts, type Debt } from '../../hooks/useDebts';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { isPayrollLoanDebt } from '../remuneracao/payrollLoans';
import type { CreditCardWithMetrics, Transaction } from '../../shared/types/transaction';
import { AddDebtModal } from './AddDebtModal';
import { buildCardDebts, sumCardDebts } from './cardDebts';
import CardDebtsSection, { type CardDebtsStatus } from './CardDebtsSection';
import DebtBalanceModal from './DebtBalanceModal';
import DebtImportSuggestions from './DebtImportSuggestions';
import DebtPaymentModal from './DebtPaymentModal';
import { DebtRow } from './DebtRow';
import { summarizeDebts } from './debtSummary';
import { DeleteDebtDialog } from './DeleteDebtDialog';
import LoanContractModal from './LoanContractModal';
import { PayoffPlanner } from './PayoffPlanner';
import { useDebtActions } from './useDebtActions';

interface Props {
  uid: string;
  /** Cartões com métricas (de useCreditCards). Sem eles, a seção de cartões não aparece. */
  cards?: readonly CreditCardWithMetrics[];
  /** Se o saldo dos cartões pode ser mostrado (histórico completo e cartões confirmados). */
  cardsStatus?: CardDebtsStatus;
  /** Lote D: lançamentos para achar pagamentos de dívidas importados. */
  transactions?: readonly Transaction[];
}

/** A janela aberta. As que mexem numa dívida guardam só o id: os dados são sempre os atuais. */
type OpenDialog = { kind: 'add' | 'contract' } | { kind: 'pay' | 'installment' | 'balance' | 'delete'; debtId: string };

export default function DebtModule({ uid, cards, cardsStatus, transactions }: Props) {
  const { debts, loading, error, refresh, addDebt, updateDebt, deleteDebt } = useDebts(uid);
  const { processingId, markPaid, abate, payInstallment, updateBalance, remove } = useDebtActions(uid, { updateDebt, deleteDebt });
  const [dialog, setDialog] = useState<OpenDialog | null>(null);
  const close = useCallback(() => setDialog(null), []);

  const summary = useMemo(() => summarizeDebts(debts), [debts]);
  // Saldo a vencer dos cartões (só leitura): entra no total quando já dá para confiar nele.
  const cardDebts = useMemo(() => (cards && cardsStatus === 'ready' ? buildCardDebts(cards) : []), [cardsStatus, cards]);
  const cardsTotalCents = useMemo(() => sumCardDebts(cardDebts), [cardDebts]);

  if (loading) return <LoadingPage label="Carregando dívidas..." />;

  const { active, settled } = summary;
  const target = dialog && 'debtId' in dialog ? debts.find(d => d.id === dialog.debtId) : undefined;
  // Sem nenhuma leitura boa, zero e "nenhuma dívida" seriam mentira: só o aviso aparece.
  const unread = !!error && debts.length === 0;

  const row = (debt: Debt) => (
    <DebtRow
      key={debt.id}
      debt={debt}
      onMarkPaid={d => { if (isPayrollLoanDebt(d)) void markPaid(d); else setDialog({ kind: 'installment', debtId: d.id }); }}
      {...(debt.active ? {
        onAbate: (d: Debt) => setDialog({ kind: 'pay', debtId: d.id }),
        onUpdateBalance: (d: Debt) => setDialog({ kind: 'balance', debtId: d.id }),
      } : {})}
      onDelete={d => setDialog({ kind: 'delete', debtId: d.id })}
      isProcessing={processingId === debt.id}
      historyUid={uid || undefined}
    />
  );

  return (
    <ModulePage>
      <ModuleHeader
        icon={TrendingDown}
        title="Dívidas"
        subtitle="Gerencie e acompanhe todas as suas dívidas"
        actions={(<>
          <button type="button" onClick={() => setDialog({ kind: 'contract' })} disabled={unread} className={moduleSecondaryButton}>
            <FileText size={16} aria-hidden="true" /> Ler contrato
          </button>
          <button type="button" onClick={() => setDialog({ kind: 'add' })} disabled={unread} className={modulePrimaryButton}>
            <Plus size={16} aria-hidden="true" /> Adicionar Dívida
          </button>
        </>)}
      />

      {error && (
        <div role="alert" className={`${moduleCard} flex flex-wrap items-center justify-between gap-3 p-4 text-sm text-quantum-fg`}>
          <p>{unread
            ? 'Não foi possível carregar suas dívidas. Nada foi apagado.'
            : 'Não foi possível atualizar agora. Os valores abaixo são da última leitura.'}</p>
          <button type="button" onClick={() => { void refresh(); }} className={moduleSecondaryButton}>Tentar de novo</button>
        </div>
      )}

      {!unread && (
        <SummaryTiles testId="dividas-resumo">
          <SummaryTile
            label="Dívida Total Restante"
            value={formatBRL((summary.remainingCents + cardsTotalCents) as Centavos)}
            hint={cardsTotalCents > 0 ? `Inclui ${formatBRL(cardsTotalCents)} dos cartões` : 'Soma de dívidas ativas'}
            mono
          />
          <SummaryTile
            label="Pagamento Mensal Estimado"
            value={formatBRL(summary.monthlyCents)}
            hint={summary.payrollCents > 0 ? `${formatBRL(summary.payrollCents)} já vêm descontados do salário` : 'Já com os juros de cada dívida'}
            mono
          />
          <SummaryTile
            label="Dívidas Ativas"
            value={String(active.length)}
            hint={settled.length > 0 ? `${settled.length} já ${settled.length === 1 ? 'quitada' : 'quitadas'}` : 'Nenhuma quitada ainda'}
            tone="blue"
            wideOnMobile
          />
        </SummaryTiles>
      )}

      {cards !== undefined && cardsStatus !== undefined && <CardDebtsSection status={cardsStatus} cardDebts={cardDebts} />}

      {uid && transactions && active.length > 0 && (
        <DebtImportSuggestions uid={uid} debts={active} transactions={transactions} />
      )}

      {active.length > 0 ? (
        <DebtGroup icon={AlertCircle} title="Dívidas Ativas">{active.map(row)}</DebtGroup>
      ) : !unread && (
        <ModuleEmpty
          icon={CreditCard}
          message={cardDebts.length > 0 ? 'Nenhum empréstimo ou financiamento cadastrado' : 'Nenhuma dívida ativa'}
          hint="Cadastre uma dívida para acompanhar parcelas e quitação."
          action={(
            <button type="button" onClick={() => setDialog({ kind: 'add' })} className={moduleEmptyButton}>
              <Plus size={14} aria-hidden="true" /> Cadastrar primeira dívida
            </button>
          )}
        />
      )}

      {/* Primeiro o que se deve, depois a estratégia. */}
      {active.length > 0 && <PayoffPlanner debts={active} />}

      {settled.length > 0 && (
        <DebtGroup icon={CheckCircle2} iconClassName="text-green-400" title="Quitadas">{settled.map(row)}</DebtGroup>
      )}

      {dialog?.kind === 'add' && <AddDebtModal onClose={close} onSave={async data => { await addDebt(data); }} />}
      {dialog?.kind === 'contract' && (
        <LoanContractModal debts={debts} onClose={close} onUpdate={updateDebt} onCreate={async data => { await addDebt(data); }} />
      )}
      {(dialog?.kind === 'pay' || dialog?.kind === 'installment') && target && target.active && target.remainingCents > 0 && (
        <DebtPaymentModal debt={target} installment={dialog.kind === 'installment'} onClose={close}
          onConfirm={dialog.kind === 'installment' ? payInstallment : abate} />
      )}
      {dialog?.kind === 'balance' && target && <DebtBalanceModal debt={target} onClose={close} onConfirm={updateBalance} />}
      {dialog?.kind === 'delete' && target && (
        <DeleteDebtDialog
          debt={target}
          busy={processingId === target.id}
          onClose={close}
          onConfirm={() => { void remove(target).then(removed => { if (removed) close(); }); }}
        />
      )}
    </ModulePage>
  );
}

function DebtGroup({ icon, iconClassName, title, children }: { icon: LucideIcon; iconClassName?: string; title: string; children: ReactNode }) {
  return (
    <div className="space-y-3">
      <ModuleGroupTitle icon={icon} {...(iconClassName ? { iconClassName } : {})}>{title}</ModuleGroupTitle>
      <div className="quantum-fill-row">{children}</div>
    </div>
  );
}
