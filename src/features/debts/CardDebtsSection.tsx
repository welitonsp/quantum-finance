import { CreditCard } from 'lucide-react';
import { ModuleSection } from '../../shared/components/ui/ModuleLayout';
import { formatBRL } from '../../shared/types/money';
import { competenciaLabel, dayMonthLabel, type CardDebt } from './cardDebts';

export type CardDebtsStatus = 'ready' | 'loading' | 'partial' | 'filtered' | 'unavailable';

const STATUS_TEXT: Record<Exclude<CardDebtsStatus, 'ready'>, string> = {
  loading: 'Carregando lançamentos para calcular o saldo dos cartões.',
  partial: 'Carregando o restante dos lançamentos para calcular o saldo dos cartões.',
  filtered: 'Remova o filtro de busca em Movimentação para ver o saldo dos cartões.',
  unavailable: 'Não foi possível calcular o saldo dos cartões agora.',
};

/**
 * Dívidas · lote A: saldo a vencer de cada cartão (fatura fechada + atual +
 * parcelas já lançadas). Só leitura: o saldo vem dos lançamentos do cartão e
 * cai quando a fatura é paga.
 */
export default function CardDebtsSection({ status, cardDebts }: {
  status: CardDebtsStatus;
  cardDebts: readonly CardDebt[];
}) {
  if (status === 'ready' && cardDebts.length === 0) return null;
  return (
    <ModuleSection
      title="Cartões a vencer"
      icon={CreditCard}
      description="Fatura a pagar mais as compras parceladas que ainda vão cair. Diminui quando você paga a fatura."
      testId="dividas-cartoes"
    >
      {status !== 'ready' ? (
        <p role="status" className="text-sm text-quantum-fgMuted">{STATUS_TEXT[status]}</p>
      ) : (
        <ul className="space-y-3">
          {cardDebts.map(card => (
            <li key={card.cardId} className="rounded-xl border border-quantum-border p-3 space-y-2">
              <div className="flex items-center justify-between gap-3">
                <span className="font-semibold text-quantum-fg truncate">{card.name}</span>
                <span className="font-mono font-semibold text-quantum-fg">{formatBRL(card.totalCents)}</span>
              </div>
              <dl className="grid grid-cols-1 sm:grid-cols-3 gap-1 text-xs text-quantum-fgMuted">
                {card.closedCents > 0 && (
                  <div className="flex justify-between sm:block">
                    <dt>Fatura fechada{card.closedDueDateISO ? `, vence ${dayMonthLabel(card.closedDueDateISO)}` : ''}</dt>
                    <dd className="font-mono text-quantum-fg">{formatBRL(card.closedCents)}</dd>
                  </div>
                )}
                {card.currentCents > 0 && (
                  <div className="flex justify-between sm:block">
                    <dt>Fatura atual</dt>
                    <dd className="font-mono text-quantum-fg">{formatBRL(card.currentCents)}</dd>
                  </div>
                )}
                {card.futureCents > 0 && (
                  <div className="flex justify-between sm:block">
                    <dt>
                      Parcelas futuras ({card.futureMonths} {card.futureMonths === 1 ? 'fatura' : 'faturas'}
                      {card.lastCompetencia ? `, até ${competenciaLabel(card.lastCompetencia)}` : ''})
                    </dt>
                    <dd className="font-mono text-quantum-fg">{formatBRL(card.futureCents)}</dd>
                  </div>
                )}
              </dl>
            </li>
          ))}
        </ul>
      )}
    </ModuleSection>
  );
}
