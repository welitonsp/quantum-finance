import type { Account, CreditCardWithMetrics } from '../../../shared/types/transaction';
import type { CardInvoiceSummary } from '../../../shared/lib/itauCardInvoice';
import { NEW_IMPORT_ACCOUNT } from '../../../shared/lib/ofxStatementBalance';
import { formatBRL } from '../../../shared/types/money';
import { getTransactionAbsCentavos } from '../../../utils/transactionUtils';
import { cardTarget, type invoiceOptions } from './cardStatementImport';
import { CardInvoiceCheck } from './CardInvoiceCheck';
import type { ParsedTransaction } from './importTypes';

interface Props {
  targetAccount: string;
  bankAccounts: readonly Account[];
  cards: readonly CreditCardWithMetrics[];
  /** O extrato traz saldo: dá para criar a conta corrente a partir dele. */
  canCreateAccount: boolean;
  cardSummary: CardInvoiceSummary | null;
  targetCard: CreditCardWithMetrics | undefined;
  cardInvoice: string;
  cardInvoiceOptions: ReturnType<typeof invoiceOptions>;
  errorMessage: string;
  /** Itens do arquivo que a pessoa já excluiu: pedem a escolha antes de seguir. */
  deletedBefore: readonly ParsedTransaction[];
  loadingAccounts: boolean;
  onTargetChange: (target: string) => void;
  onCardInvoiceChange: (competencia: string) => void;
  onReview: (deletedChoice?: 'leave' | 'restore') => void;
}

/** Onde lançar o arquivo: conta, cartão e fatura, e o que fazer com itens já excluídos. */
export function AccountSelectionPanel({
  targetAccount, bankAccounts, cards, canCreateAccount, cardSummary, targetCard, cardInvoice, cardInvoiceOptions,
  errorMessage, deletedBefore, loadingAccounts, onTargetChange, onCardInvoiceChange, onReview,
}: Props) {
  return (
    <div className="p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
        <label htmlFor="import-target-account" className="block text-xs font-semibold text-quantum-fgMuted">
          Onde lançar
        </label>
        <select
          id="import-target-account"
          value={targetAccount}
          onChange={e => onTargetChange(e.target.value)}
          className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
        >
          <option value="">Sem conta</option>
          <optgroup label="Contas">
            {bankAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
            {canCreateAccount && <option value={NEW_IMPORT_ACCOUNT}>Criar conta corrente nova</option>}
          </optgroup>
          {cards.length > 0 && (
            <optgroup label="Cartões (fatura)">
              {cards.map(c => <option key={c.id} value={cardTarget(c.id)}>{c.name}</option>)}
            </optgroup>
          )}
        </select>
      {cardSummary && <CardInvoiceCheck summary={cardSummary} />}
      {targetCard && (
        <>
          <label htmlFor="import-card-invoice" className="block text-xs font-semibold text-quantum-fgMuted">
            De qual fatura é o arquivo
          </label>
          <select
            id="import-card-invoice"
            value={cardInvoice}
            onChange={e => onCardInvoiceChange(e.target.value)}
            className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
          >
            {cardInvoiceOptions.map(o => <option key={o.competencia} value={o.competencia}>{o.label}</option>)}
          </select>
          <p className="text-xs text-quantum-fgMuted">
            As compras entram no cartão, nesta fatura. Parcelas de compras antigas entram nesta fatura com o mesmo dia da compra. O pagamento da fatura fica de fora, porque já está no extrato da conta.
          </p>
        </>
      )}
      <p className="text-xs text-quantum-fgMuted">
        A conferência procura repetições só {targetCard ? 'no cartão escolhido' : 'na conta escolhida'}.
      </p>
      {errorMessage && (
        <p role="alert" className="text-xs text-quantum-red">{errorMessage}</p>
      )}
      {deletedBefore.length > 0 ? (
        <section aria-label="Lançamentos que você já excluiu" className="space-y-2 rounded-xl border border-quantum-border p-3">
          <p role="status" className="text-sm font-semibold text-quantum-fg">
            {deletedBefore.length === 1
              ? 'Você já excluiu 1 lançamento deste arquivo.'
              : `Você já excluiu ${deletedBefore.length} lançamentos deste arquivo.`}
          </p>
          <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-quantum-fgMuted">
            {deletedBefore.slice(0, 50).map(tx => (
              <li key={tx.id} className="break-words">
                {String(tx.date).slice(0, 10).split('-').reverse().join('/')} · {tx.description} · {formatBRL(getTransactionAbsCentavos(tx))}
              </li>
            ))}
          </ul>
          {deletedBefore.length > 50 && (
            <p className="text-xs text-quantum-fgMuted">Mostrando os 50 primeiros.</p>
          )}
          <div className="flex flex-wrap gap-2">
            <button type="button" className="btn-quantum-primary" onClick={() => onReview('leave')}>
              Deixar de fora
            </button>
            <button type="button" className="btn-quantum-secondary" onClick={() => onReview('restore')}>
              Importar de novo
            </button>
          </div>
        </section>
      ) : (
      <button type="button" className="btn-quantum-primary" disabled={loadingAccounts} onClick={() => onReview()}>
        Conferir extrato
      </button>
      )}
    </div>
  );
}
