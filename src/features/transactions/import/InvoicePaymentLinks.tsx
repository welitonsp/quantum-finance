import type { CreditCardWithMetrics } from '../../../shared/types/transaction';
import { formatBRL } from '../../../shared/types/money';
import type { detectInvoicePayments, ImportInvoiceTarget } from './invoicePaymentMatch';
import type { ParsedTransaction } from './importTypes';

interface Props {
  suggestions: ReturnType<typeof detectInvoicePayments>;
  rows: readonly ParsedTransaction[];
  cards: readonly CreditCardWithMetrics[];
  targetsByDate: ReadonlyMap<string, readonly ImportInvoiceTarget[]>;
  /** Fatura escolhida por lançamento; sem escolha, fica sem vínculo. */
  links: Readonly<Record<string, string>>;
  onLinkChange: (txId: string, targetKey: string) => void;
}

/** Pagamentos de fatura achados no extrato: a pessoa confirma qual fatura foi paga. */
export function InvoicePaymentLinks({ suggestions, rows, cards, targetsByDate, links, onLinkChange }: Props) {
  return (
    <div className="mb-4 p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
      <p className="text-xs font-semibold text-quantum-fgMuted">
        Pagamento de fatura ({suggestions.length})
      </p>
      <p className="text-xs text-quantum-fgMuted">
        Confira no emissor qual fatura foi paga. Sem confirmação, o lançamento fica sem vínculo com cartão.
      </p>
      {suggestions.map(sug => {
        const tx = rows.find(p => p.id === sug.txId);
        if (!tx) return null;
        const selectId = `invoice-link-${sug.txId}`;
        const targets = targetsByDate.get(String(tx.date).slice(0, 10)) ?? [];
        const cardSuggestion = cards.find(card => card.id === sug.cardId)?.name;
        return (
          <div key={sug.txId} className="flex flex-col gap-1.5">
            <label htmlFor={selectId} className="flex-1 text-sm text-quantum-fg truncate">
              {tx.description} · {String(tx.date).split('-').reverse().join('/')} · {formatBRL(tx.value_cents ?? 0)}
              {cardSuggestion ? ` · cartão sugerido: ${cardSuggestion}` : ''}
            </label>
            <select
              id={selectId}
              value={links[sug.txId] ?? ''}
              onChange={e => onLinkChange(sug.txId, e.target.value)}
              className="bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg"
            >
              <option value="">Sem vínculo com fatura</option>
              {targets.map(target => (
                <option key={target.key} value={target.key}>
                  {target.cardName} · fechamento {target.closingDateISO.split('-').reverse().join('/')}
                  {target.dueDateISO ? ` · venc. ${target.dueDateISO.split('-').reverse().join('/')}` : ''}
                </option>
              ))}
            </select>
          </div>
        );
      })}
    </div>
  );
}
