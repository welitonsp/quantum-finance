// Conferência da fatura lida: a soma das linhas bate com o total impresso pelo banco?
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import type { CardInvoiceSummary } from '../../../shared/lib/itauCardInvoice';
import { formatBRL } from '../../../shared/types/money';
import type { Centavos } from '../../../shared/types/money';

const brl = (cents: number) => formatBRL(cents as Centavos);
const br = (iso: string) => iso.split('-').reverse().join('/');

export function CardInvoiceCheck({ summary }: { summary: CardInvoiceSummary }) {
  const ok = summary.matchesTotal;
  const Icon = ok ? CheckCircle2 : AlertTriangle;
  const due = summary.dueDateISO ? ` com vencimento em ${br(summary.dueDateISO)}` : '';
  const count = `${summary.rowCount} ${summary.rowCount === 1 ? 'lançamento' : 'lançamentos'}`;
  return (
    <div
      role="status"
      className={`flex items-start gap-2.5 rounded-xl border px-3 py-2.5 text-xs ${ok
        ? 'border-quantum-accent/20 bg-quantum-accent/10'
        : 'border-gold/30 bg-gold/10'}`}
    >
      <Icon aria-hidden="true" className={`mt-0.5 h-4 w-4 shrink-0 ${ok ? 'text-[var(--q-badge-success-fg)]' : 'text-gold'}`} />
      <div className="space-y-1 text-quantum-fg">
        <p className="font-semibold">Fatura Itaú{due}</p>
        {ok ? (
          <p>{count} somam <strong className="font-mono">{brl(summary.sumCents)}</strong>, igual ao total da fatura.</p>
        ) : (
          <p>
            {count} somam <strong className="font-mono">{brl(summary.sumCents)}</strong>
            {summary.checkedAgainstCents !== null
              ? <>, mas a fatura diz <strong className="font-mono">{brl(summary.checkedAgainstCents)}</strong>. Confira as linhas antes de importar.</>
              : '. Não achei o total na fatura para conferir.'}
          </p>
        )}
        {summary.futureInstallmentsSkipped > 0 && (
          <p className="text-quantum-fgMuted">
            {summary.futureInstallmentsSkipped === 1
              ? '1 parcela de fatura futura ficou de fora; ela entra quando chegar a fatura dela.'
              : `${summary.futureInstallmentsSkipped} parcelas de faturas futuras ficaram de fora; elas entram quando chegar a fatura de cada uma.`}
          </p>
        )}
      </div>
    </div>
  );
}
