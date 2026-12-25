import { formatBRL } from '../../../shared/types/money';
import { getTransactionAbsCentavos, isExpense } from '../../../utils/transactionUtils';
import type { ParsedTransaction } from './importTypes';

/** Linhas parecidas com o histórico, sem identificador para confirmar: não são importadas. */
export function StatementOverlaps({ rows }: { rows: readonly ParsedTransaction[] }) {
  return (
    <section aria-label="Possíveis duplicatas para revisão" className="mb-4 space-y-2 rounded-2xl border border-quantum-border bg-quantum-bg/60 p-3">
      <p className="text-xs font-semibold text-quantum-gold">
        {rows.length} {rows.length === 1 ? 'linha para revisar' : 'linhas para revisar'}
      </p>
      <p className="text-xs text-quantum-fgMuted">
        Há lançamentos parecidos no histórico desta conta, mas falta um identificador para confirmar.
        Estas linhas não serão importadas. Se alguma for uma operação diferente, registre-a manualmente após conferir.
      </p>
      <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-quantum-fg">
        {rows.slice(0, 50).map(tx => (
          <li key={tx.id} className="break-words">
            {String(tx.date).slice(0, 10).split('-').reverse().join('/')} · {tx.description} · {isExpense(tx.type) ? 'Saída' : 'Entrada'} de {formatBRL(getTransactionAbsCentavos(tx))}
          </li>
        ))}
      </ul>
      {rows.length > 50 && (
        <p className="text-xs text-quantum-fgMuted">Mostrando 50 linhas. Use extratos de períodos menores para conferir as demais.</p>
      )}
    </section>
  );
}
