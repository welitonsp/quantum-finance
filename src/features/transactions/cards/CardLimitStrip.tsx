// src/features/transactions/cards/CardLimitStrip.tsx
// Limite e datas (lote B): quanto do limite está tomado (com as parcelas
// futuras), quando a fatura fecha e vence, e o melhor dia de compra.
import { CalendarClock, Gauge, ShoppingBag } from 'lucide-react';
import { cardLimitAndDates, type LimitLevel } from '../../../lib/cardInsights';
import type { CreditCardWithMetrics } from '../../../shared/types/transaction';
import { fromCentavos } from '../../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../../utils/formatters';

const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const diaMes = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;

const LEVEL: Record<LimitLevel, { bar: string; text: string; label: string }> = {
  baixo: { bar: 'bg-emerald-500', text: 'text-emerald-400', label: 'Uso baixo' },
  medio: { bar: 'bg-amber-500', text: 'text-amber-400', label: 'Uso médio' },
  alto: { bar: 'bg-rose-500', text: 'text-rose-400', label: 'Uso alto' },
};

function inDays(days: number): string {
  if (days <= 0) return 'hoje';
  if (days === 1) return 'amanhã';
  return `em ${days} dias`;
}

const tile = 'rounded-xl border border-quantum-border bg-quantum-card p-3 space-y-1.5';

export default function CardLimitStrip({ card, todayISO }: { card: CreditCardWithMetrics; todayISO: string }) {
  const finite = (n: unknown) => (typeof n === 'number' && Number.isFinite(n) ? n : 0);
  const info = cardLimitAndDates({
    limitCents: finite(card.metrics.limitCents),
    openTotalCents: finite(card.metrics.openTotalCents),
    closingDay: card.closingDay,
    dueDay: card.dueDay,
    closedDueDateISO: card.metrics.closedDueDateISO ?? null,
  }, todayISO);
  const lvl = LEVEL[info.level];

  return (
    <div role="group" aria-label="Limite e datas do cartão" className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      <div className={tile}>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fg">
          <Gauge className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" /> Limite usado
        </p>
        {info.limitCents > 0 ? (
          <>
            <p className="flex items-baseline justify-between gap-2">
              <span className={`font-mono text-sm font-semibold ${lvl.text}`}>{info.usedPct}%</span>
              <span className={`text-[11px] font-semibold ${lvl.text}`}>{lvl.label}</span>
            </p>
            <div
              className="h-2 w-full rounded-full bg-quantum-bg"
              role="progressbar"
              aria-label="Limite usado"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={Math.min(100, info.usedPct)}
            >
              <div className={`h-2 rounded-full ${lvl.bar}`} style={{ width: `${Math.min(100, Math.max(info.usedPct, info.usedCents > 0 ? 2 : 0))}%` }} />
            </div>
            <p className="text-[11px] text-quantum-fgMuted">
              {brl(info.usedCents)} de {brl(info.limitCents)}, com as parcelas futuras. Livre: {brl(info.availableCents)}.
            </p>
          </>
        ) : (
          <p className="text-[11px] text-quantum-fgMuted">Cadastre o limite do cartão para ver o uso.</p>
        )}
      </div>

      <div className={tile}>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fg">
          <CalendarClock className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" /> Próximas datas
        </p>
        <p className="text-xs text-quantum-fg">
          Fecha <strong>{inDays(info.daysToClosing)}</strong> <span className="text-quantum-fgMuted">({diaMes(info.closingDateISO)})</span>
        </p>
        <p className="text-xs text-quantum-fg">
          Vence <strong>{inDays(info.daysToDue)}</strong> <span className="text-quantum-fgMuted">({dataBR(info.dueDateISO)})</span>
        </p>
      </div>

      <div className={tile}>
        <p className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fg">
          <ShoppingBag className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" /> Melhor dia de compra
        </p>
        <p className="font-mono text-sm font-semibold text-quantum-fg">Dia {info.bestDay}</p>
        <p className="text-[11px] text-quantum-fgMuted">
          Comprando a partir de {diaMes(info.closingDateISO)}, a compra só vence em {dataBR(info.bestDayDueISO)}.
        </p>
      </div>
    </div>
  );
}
