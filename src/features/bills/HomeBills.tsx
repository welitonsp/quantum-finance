import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { readHidden } from '../recurring/hiddenBills';
import { DebtBar, monthName, OpenDebtSplit } from './DebtBreakdown';
import { OverdueBillsNotice } from './OverdueBillsNotice';
import { useBills, type UseBills } from './useBills';
import { useMonthlyDebts, type DebtSources } from './useMonthlyDebts';
import { BillSuggestions } from './BillSuggestions';
import type { Account } from '../../shared/types/transaction';

interface Props {
  uid: string;
  sources?: DebtSources;
  billsState?: UseBills;
  accounts: Account[];
  onOpen: () => void;
  onOpenMonths: () => void;
  onOpenDebts: () => void;
}

/** Tela Hoje: contas atrasadas e quanto falta pagar no mês, com o certo separado da previsão. */
export function HomeBills({ uid, sources, billsState, accounts, onOpen, onOpenMonths, onOpenDebts }: Props) {
  const ownRead = useBills(billsState ? '' : uid);
  const { bills, loading, failed, refresh } = billsState ?? ownRead;
  const [hidden, setHidden] = useState(readHidden);
  const { status, debts } = useMonthlyDebts(bills, loading, failed, sources, hidden);
  const month = debts?.months.find(m => m.month === debts.focusMonth);
  const current = debts?.months[0];
  const starting = month && month.month !== current?.month;

  return (
    <>
      {!loading && !failed && <OverdueBillsNotice bills={bills} onOpen={onOpen} />}
      {sources && (
        <BillSuggestions uid={uid} sources={sources} accounts={accounts} hidden={hidden} onHidden={setHidden}
          onChanged={refresh} onOpenDebts={onOpenDebts} />
      )}
      {status === 'unavailable' && (
        <p role="status" className="rounded-xl border border-quantum-border bg-quantum-card p-4 text-sm text-quantum-fgMuted">
          Não foi possível somar quanto você deve no mês, porque parte dos dados não carregou.
        </p>
      )}
      {month && month.totalCents > 0 && (
        <section aria-label={`Quanto falta pagar em ${monthName(month.month)}`} data-testid="divida-do-mes"
          className="min-w-0 rounded-xl border border-quantum-border bg-quantum-card p-4 sm:p-5">
          <div className="flex items-center justify-between gap-3">
            <h2 className="text-sm font-semibold text-quantum-fg">
              {month.openCents > 0 ? `Falta pagar em ${monthName(month.month)}` : `Tudo pago em ${monthName(month.month)}`}
            </h2>
            <button type="button" onClick={onOpenMonths} className="-my-3 min-h-11 shrink-0 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
              Ver mês a mês
            </button>
          </div>
          <p className="mt-2 text-[28px] font-semibold leading-8 tabular-nums text-quantum-fg [overflow-wrap:anywhere]">{formatBRL(month.openCents > 0 ? month.openCents : month.totalCents)}</p>
          {month.openCents > 0 && month.paidCents > 0 && (
            <p className="mt-1 text-[13px] text-quantum-fgMuted">Do total de {formatBRL(month.totalCents)}, você já pagou {formatBRL(month.paidCents)}.</p>
          )}
          {starting && current && current.openCents > 0 && (
            <p className="mt-1 text-[13px] text-quantum-fgMuted">
              Fora desta soma: {formatBRL(current.openCents)} de {monthName(current.month)}{current.openGroupCents.prevista === current.openCents ? ', previstos pelo extrato' : ', ainda sem pagamento'}.
            </p>
          )}
          {month.openCents > 0 && (
            <div className="mt-4 space-y-4">
              <DebtBar month={month} groups={month.openGroupCents} />
              <OpenDebtSplit month={month} />
            </div>
          )}
        </section>
      )}
    </>
  );
}
