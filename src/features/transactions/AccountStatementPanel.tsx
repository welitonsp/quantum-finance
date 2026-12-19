// src/features/transactions/AccountStatementPanel.tsx
// Extrato de uma conta: o que entrou e saiu, dia a dia, com o saldo no fim de cada dia.
// Compras no cartão ficam de fora (saem na fatura); o pagamento da fatura aparece aqui
// como saída para o cartão. Só leitura; regra em lib/accountStatement.ts.
import { useMemo, useState } from 'react';
import { ArrowDownRight, ArrowRightLeft, ArrowUpRight, CreditCard, X } from 'lucide-react';
import type { Account, Transaction } from '../../shared/types/transaction';
import { fromCentavos } from '../../shared/schemas/financialSchemas';
import { formatCurrency } from '../../utils/formatters';
import { buildAccountStatement, type AccountMove } from '../../lib/accountStatement';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

const PAGE = 30;
const brl = (cents: number) => formatCurrency(fromCentavos(cents));
const dataBR = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

interface Props {
  account: Account;
  /**
   * Saldo de hoje já confirmado pelo servidor (mesmo valor do cartão da conta).
   * É a âncora do saldo diário; sem ele o extrato não é mostrado.
   */
  todayBalanceCents: number;
  accounts: readonly Account[];
  cards?: ReadonlyArray<{ id: string; name: string }>;
  transactions: readonly Transaction[];
  /** O histórico inteiro já foi carregado? Sem ele os dias mais antigos podem faltar. */
  historyComplete: boolean;
  todayISO: string;
  onClose: () => void;
}

function moveLabel(move: AccountMove, accounts: readonly Account[], cards: ReadonlyArray<{ id: string; name: string }>): string {
  const { tx, kind } = move;
  if (kind === 'fatura') {
    const card = cards.find(c => c.id === tx.cardId)?.name;
    return card ? `Pagamento da fatura ${card}` : 'Pagamento de fatura de cartão';
  }
  if (kind === 'transferencia-entrada') {
    const from = accounts.find(a => a.id === tx.fromAccountId)?.name;
    return from ? `Transferência de ${from}` : 'Transferência recebida';
  }
  if (kind === 'transferencia-saida') {
    const to = accounts.find(a => a.id === tx.toAccountId)?.name;
    return to ? `Transferência para ${to}` : 'Transferência enviada';
  }
  return tx.category ?? 'Diversos';
}

function MoveIcon({ kind }: { kind: AccountMove['kind'] }) {
  if (kind === 'fatura') return <CreditCard className="h-3.5 w-3.5 text-orange-400" aria-hidden="true" />;
  if (kind.startsWith('transferencia')) return <ArrowRightLeft className="h-3.5 w-3.5 text-blue-400" aria-hidden="true" />;
  return kind === 'entrada'
    ? <ArrowUpRight className="h-3.5 w-3.5 text-emerald-400" aria-hidden="true" />
    : <ArrowDownRight className="h-3.5 w-3.5 text-red-400" aria-hidden="true" />;
}

export default function AccountStatementPanel({ account, todayBalanceCents, accounts, cards = [], transactions, historyComplete, todayISO, onClose }: Props) {
  const statement = useMemo(() => buildAccountStatement({
    accountId: account.id,
    todayBalanceCents,
    ...(account.openingBalance !== undefined ? { openingBalanceCents: account.openingBalance } : {}),
    ...(account.openingDate ? { openingDate: account.openingDate } : {}),
    transactions,
    todayISO,
  }), [account.id, todayBalanceCents, account.openingBalance, account.openingDate, transactions, todayISO]);
  const [shown, setShown] = useState(PAGE);
  const days = statement.days.slice(0, shown);
  const mismatch = historyComplete && statement.rebuiltTodayCents !== null && statement.rebuiltTodayCents !== todayBalanceCents;

  return (
    <section aria-label={`Extrato da conta ${account.name}`} className={`${moduleCard} space-y-4 p-4`}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold text-quantum-fg">Extrato da {account.name}</h3>
          <p className="mt-0.5 text-xs text-quantum-fgMuted">
            Saldo hoje <span className="font-mono font-semibold text-quantum-fg">{brl(todayBalanceCents)}</span>
            {account.openingDate && account.openingBalance !== undefined
              ? ` · abertura de ${brl(account.openingBalance)} em ${dataBR(account.openingDate)}`
              : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Fechar extrato"
          className="grid min-h-11 min-w-11 place-items-center rounded-xl text-quantum-fgMuted hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <p className="text-xs text-quantum-fgMuted">Compras no cartão não aparecem aqui: elas saem da conta quando a fatura é paga.</p>

      {!historyComplete && (
        <p role="status" className="rounded-xl border border-quantum-border bg-quantum-bgSecondary p-2.5 text-xs text-quantum-fgMuted">
          Mostrando os lançamentos já carregados. Os dias mais antigos podem faltar até o histórico terminar de carregar.
        </p>
      )}
      {mismatch && statement.rebuiltTodayCents !== null && (
        <p role="status" className="rounded-xl border border-amber-500/25 bg-amber-500/10 p-2.5 text-xs text-quantum-fg">
          A abertura somada aos lançamentos dá {brl(statement.rebuiltTodayCents)}, mas o saldo de hoje é {brl(todayBalanceCents)}. Confira se há lançamento sem conta ou com data errada.
        </p>
      )}

      {statement.days.length === 0 ? (
        <p className="rounded-xl border border-quantum-border bg-quantum-bgSecondary p-4 text-sm text-quantum-fgMuted">
          Nenhum lançamento nesta conta depois da abertura.
        </p>
      ) : (
        <ol aria-label="Dias do extrato" className="space-y-3">
          {days.map(day => (
            <li key={day.date} className="rounded-xl border border-quantum-border">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-quantum-border bg-quantum-bgSecondary px-3 py-2 text-xs">
                <span className="font-semibold text-quantum-fg">
                  {dataBR(day.date)}
                  {day.future && <span className="ml-2 rounded-md border border-quantum-border px-1.5 py-0.5 text-[11px] font-semibold text-quantum-fgMuted">Previsto</span>}
                </span>
                <span className="text-quantum-fgMuted">
                  Saldo no fim do dia <span className={`font-mono font-semibold ${day.endBalanceCents < 0 ? 'text-red-400' : 'text-quantum-fg'}`}>{brl(day.endBalanceCents)}</span>
                </span>
              </div>
              <ul className="divide-y divide-quantum-border">
                {day.moves.map(move => (
                  <li key={move.tx.id} className="flex items-center justify-between gap-3 px-3 py-2 text-xs">
                    <div className="flex min-w-0 items-center gap-2">
                      <MoveIcon kind={move.kind} />
                      <div className="min-w-0">
                        <p className="truncate font-medium text-quantum-fg">{move.tx.description}</p>
                        <p className="truncate text-quantum-fgMuted">{moveLabel(move, accounts, cards)}</p>
                      </div>
                    </div>
                    <span className={`shrink-0 font-mono font-semibold ${move.deltaCents >= 0 ? 'text-emerald-400' : 'text-quantum-fg'}`}>
                      {move.deltaCents >= 0 ? '+' : '−'}{brl(Math.abs(move.deltaCents))}
                    </span>
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      )}

      {statement.days.length > shown && (
        <button
          type="button"
          onClick={() => setShown(n => n + PAGE)}
          className="min-h-11 w-full rounded-xl border border-quantum-border px-3 py-2 text-xs font-semibold text-quantum-fg hover:border-quantum-accent/40"
        >
          Mostrar mais {Math.min(PAGE, statement.days.length - shown)} dias
        </button>
      )}
    </section>
  );
}
