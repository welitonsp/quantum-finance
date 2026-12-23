import { useMemo } from 'react';
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, CreditCard } from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import { formatBRL } from '../../shared/types/money';
import { getTransactionAbsCentavos, isIncome, isTransfer } from '../../utils/transactionUtils';

interface Props {
  transactions: readonly Transaction[];
  /** YYYY-MM-DD: parcelas e agendamentos futuros ficam fora. */
  today: string;
  onOpen: (tx: Transaction) => void;
  onSeeAll: () => void;
}

const LIMIT = 4;

function dayLabel(date: string, today: string): string {
  if (date === today) return 'Hoje';
  const [y, m, d] = today.split('-').map(Number) as [number, number, number];
  const yesterday = new Date(y, m - 1, d - 1);
  if (date === `${yesterday.getFullYear()}-${String(yesterday.getMonth() + 1).padStart(2, '0')}-${String(yesterday.getDate()).padStart(2, '0')}`) return 'Ontem';
  return `${date.slice(8, 10)}/${date.slice(5, 7)}`;
}

/** Os últimos lançamentos já ocorridos; tocar abre a edição. */
export function RecentTransactionsCard({ transactions, today, onOpen, onSeeAll }: Props) {
  const recent = useMemo(() => transactions
    .filter(tx => tx.isDeleted !== true && !tx.deletedAt && !!tx.date && tx.date.slice(0, 10) <= today)
    .sort((a, b) => b.date!.localeCompare(a.date!))
    .slice(0, LIMIT), [transactions, today]);

  if (recent.length === 0) return null;
  return (
    <section aria-label="Últimas movimentações" className="h-full min-w-0 rounded-xl border border-quantum-border bg-quantum-card px-4 pb-1 pt-4 sm:px-5">
      <div className="flex items-center justify-between gap-3">
        <h2 className="text-sm font-semibold text-quantum-fg">Últimas movimentações</h2>
        <button type="button" onClick={onSeeAll} className="-my-3 min-h-11 shrink-0 rounded text-[13px] font-medium text-quantum-accent hover:underline focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
          Ver todas
        </button>
      </div>
      <ul className="mt-3 divide-y divide-quantum-border">
        {recent.map(tx => {
          const income = isIncome(tx.type);
          const transfer = isTransfer(tx.type);
          const Icon = transfer ? ArrowRightLeft : tx.cardId ? CreditCard : income ? ArrowUpRight : ArrowDownRight;
          return (
            <li key={tx.id}>
              <button type="button" onClick={() => onOpen(tx)}
                className="flex min-h-[60px] w-full items-center gap-3 rounded text-left hover:bg-quantum-cardHover focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent">
                <span aria-hidden="true" className={`grid h-9 w-9 flex-none place-items-center rounded-[10px] bg-quantum-bgSecondary ${income ? 'text-quantum-accent' : 'text-quantum-fgMuted'}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-medium text-quantum-fg">{tx.description || 'Sem descrição'}</span>
                  <span className="block truncate text-xs text-quantum-fgMuted">{dayLabel(tx.date!.slice(0, 10), today)} · {transfer ? 'Transferência' : tx.category || 'Outros'}</span>
                </span>
                <span className={`shrink-0 text-sm font-semibold tabular-nums ${income ? 'text-quantum-accent' : 'text-quantum-fg'}`}>
                  {transfer ? '' : income ? '+' : '−'}{formatBRL(getTransactionAbsCentavos(tx))}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
