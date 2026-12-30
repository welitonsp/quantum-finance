import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { readHidden } from '../recurring/hiddenBills';
import { DebtBar, debtBasis, DebtLegend, monthName } from './DebtBreakdown';
import { OverdueBillsNotice } from './OverdueBillsNotice';
import { useBills } from './useBills';
import { useMonthlyDebts, type DebtSources } from './useMonthlyDebts';

interface Props {
  uid: string;
  sources?: DebtSources;
  onOpen: () => void;
  onOpenMonths: () => void;
}

/** Tela Hoje: contas atrasadas e quanto a pessoa já deve no mês. */
export function HomeBills({ uid, sources, onOpen, onOpenMonths }: Props) {
  const { bills, loading, failed } = useBills(uid);
  const [hidden] = useState(readHidden);
  const { status, debts } = useMonthlyDebts(bills, loading, failed, sources, hidden);
  const month = debts?.months.find(m => m.month === debts.focusMonth);
  const current = debts?.months[0];
  const starting = month && month.month !== current?.month;

  return (
    <>
      <OverdueBillsNotice bills={bills} onOpen={onOpen} />
      {status === 'unavailable' && (
        <p role="status" className="rounded-xl border border-quantum-border bg-quantum-card p-4 text-sm text-quantum-fgMuted">
          Não foi possível somar quanto você deve no mês, porque parte dos dados não carregou.
        </p>
      )}
      {month && month.totalCents > 0 && (
        <section aria-label={`Quanto você deve em ${monthName(month.month)}`} data-testid="divida-do-mes"
          className="min-w-0 rounded-xl border border-quantum-border bg-quantum-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-quantum-fg">
              {starting ? `Você começa ${monthName(month.month)} devendo` : `Quanto você deve em ${monthName(month.month)}`}
            </h2>
            <button type="button" onClick={onOpenMonths} className="-my-3 min-h-11 shrink-0 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
              Ver mês a mês
            </button>
          </div>
          <p className="mt-2 text-[28px] font-semibold leading-8 tabular-nums text-quantum-fg [overflow-wrap:anywhere]">{formatBRL(month.totalCents)}</p>
          {debtBasis(month) && <p className="mt-1 text-[13px] text-quantum-fgMuted">{debtBasis(month)}</p>}
          {starting && current && current.openCents > 0 && (
            <p className="mt-1 text-[13px] text-quantum-fgMuted">Fora desta soma, ainda faltam {formatBRL(current.openCents)} de {monthName(current.month)}.</p>
          )}
          <div className="mt-4 space-y-4">
            <DebtBar month={month} />
            <DebtLegend month={month} />
          </div>
        </section>
      )}
    </>
  );
}
