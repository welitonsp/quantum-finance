import { AlertTriangle, CheckCircle2, CreditCard, MinusCircle } from 'lucide-react';
import type { CreditCardWithMetrics } from '../../../shared/types/transaction';
import { formatBRL } from '../../../shared/types/money';
import type { AutoInvoiceLink, detectInvoicePayments, ImportInvoiceTarget } from './invoicePaymentMatch';
import type { ParsedTransaction } from './importTypes';

interface Props {
  suggestions: ReturnType<typeof detectInvoicePayments>;
  rows: readonly ParsedTransaction[];
  cards: readonly CreditCardWithMetrics[];
  targetsByDate: ReadonlyMap<string, readonly ImportInvoiceTarget[]>;
  /** Fatura que será ligada a cada lançamento ("" ou ausente = sem vínculo). */
  links: Readonly<Record<string, string>>;
  /** Vínculos que o Quantum achou sozinho. */
  auto?: Readonly<Record<string, AutoInvoiceLink>>;
  /** Escolhas feitas pela pessoa nesta tela (valem sobre as automáticas). */
  touched?: Readonly<Record<string, string>>;
  onLinkChange: (txId: string, targetKey: string) => void;
}

const dateBR = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const shortDateBR = (iso: string) => dateBR(iso).slice(0, 5);

function invoiceName(target: ImportInvoiceTarget): string {
  return `fatura do ${target.cardName} que fecha em ${shortDateBR(target.closingDateISO)}`
    + (target.dueDateISO ? ` e vence em ${shortDateBR(target.dueDateISO)}` : '');
}

function LinkStatus({ target, paidCents, automatic }: { target: ImportInvoiceTarget | undefined; paidCents: number; automatic: boolean }) {
  if (!target) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-quantum-fgMuted">
        <MinusCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>Sem vínculo: entra como um gasto comum da conta.</span>
      </p>
    );
  }
  const diff = target.netCents - paidCents;
  if (diff === 0) {
    return (
      <p className="flex items-start gap-1.5 text-xs text-emerald-400">
        <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span>
          {automatic ? 'Reconhecido pelo valor: a ' : 'A '}
          {invoiceName(target)} fica paga.
        </span>
      </p>
    );
  }
  return (
    <p className="flex items-start gap-1.5 text-xs text-amber-400">
      <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
      <span>
        Vai abater a {invoiceName(target)}, que está em {formatBRL(target.netCents)}.{' '}
        {diff > 0
          ? `Ficam ${formatBRL(diff)} em aberto nela.`
          : `O pagamento passa ${formatBRL(-diff)} do valor que o Quantum tem dela.`}
      </span>
    </p>
  );
}

/** Pagamentos de fatura achados no extrato: o Quantum liga quando tem certeza, e a pessoa pode trocar. */
export function InvoicePaymentLinks({ suggestions, rows, cards, targetsByDate, links, auto = {}, touched = {}, onLinkChange }: Props) {
  const linkedCount = suggestions.filter(s => links[s.txId]).length;
  return (
    <section
      aria-labelledby="fatura-paga-titulo"
      className="mb-4 space-y-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 p-3"
    >
      <div className="flex items-start gap-2">
        <CreditCard className="mt-0.5 h-4 w-4 shrink-0 text-quantum-accent" aria-hidden="true" />
        <div className="min-w-0">
          <h3 id="fatura-paga-titulo" className="text-sm font-semibold text-quantum-fg">
            {suggestions.length === 1 ? 'Pagamento de fatura no extrato' : `Pagamentos de fatura no extrato (${suggestions.length})`}
          </h3>
          <p className="text-xs text-quantum-fgMuted">
            {linkedCount > 0
              ? 'Ligado à fatura, o pagamento dá baixa no cartão e deixa de contar como gasto, porque as compras já contam. O saldo da conta não muda.'
              : 'Escolha a fatura paga para dar baixa no cartão. Sem vínculo, o pagamento conta como gasto da conta.'}
          </p>
        </div>
      </div>
      <ul className="divide-y divide-quantum-border rounded-xl border border-quantum-border bg-quantum-bg">
        {suggestions.map(sug => {
          const tx = rows.find(p => p.id === sug.txId);
          if (!tx) return null;
          const selectId = `invoice-link-${sug.txId}`;
          const targets = targetsByDate.get(String(tx.date).slice(0, 10)) ?? [];
          const selectedKey = links[sug.txId] ?? '';
          const target = targets.find(t => t.key === selectedKey);
          const automatic = Boolean(auto[sug.txId]) && !(sug.txId in touched);
          const cardSuggestion = !target ? cards.find(card => card.id === sug.cardId)?.name : undefined;
          const paidCents = Math.abs(tx.value_cents ?? 0);
          return (
            <li key={sug.txId} className="space-y-2 px-3 py-2.5" data-testid="invoice-payment-row">
              <div className="flex items-start justify-between gap-3">
                <label htmlFor={selectId} className="min-w-0 break-words text-sm text-quantum-fg">
                  {tx.description} · {dateBR(String(tx.date))}
                  {cardSuggestion ? <span className="text-quantum-fgMuted"> · cartão provável: {cardSuggestion}</span> : null}
                </label>
                <span className="shrink-0 font-mono text-sm font-semibold text-quantum-fg">{formatBRL(paidCents)}</span>
              </div>
              <LinkStatus target={target} paidCents={paidCents} automatic={automatic} />
              <select
                id={selectId}
                value={selectedKey}
                onChange={e => onLinkChange(sug.txId, e.target.value)}
                className="min-h-11 w-full rounded-xl border border-quantum-border bg-quantum-bg px-3 py-2 text-sm text-quantum-fg"
              >
                <option value="">Não ligar a uma fatura</option>
                {targets.map(option => (
                  <option key={option.key} value={option.key}>
                    {option.cardName} · fechamento {dateBR(option.closingDateISO)}
                    {option.dueDateISO ? ` · venc. ${dateBR(option.dueDateISO)}` : ''} · {formatBRL(option.netCents)}
                  </option>
                ))}
              </select>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
