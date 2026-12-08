import { useId, useState } from 'react';
import { parseManualBRL } from '../home/model/manualCashConfirmation';
import { formatCurrency } from '../../utils/formatters';

interface Props {
  accountName: string;
  date: string;
  calculatedCents: number;
}

export default function StatementBalanceCompare({ accountName, date, calculatedCents }: Props) {
  const id = useId();
  const [open, setOpen] = useState(false);
  const [statement, setStatement] = useState('');
  const [statementDate, setStatementDate] = useState('');
  const [result, setResult] = useState<{ amount: number; difference: number } | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [year, month, day] = date.split('-');
  const dateLabel = `${day}/${month}/${year}`;
  const amountLabel = (cents: number) => formatCurrency(cents / 100);
  const control = 'w-full rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2 text-sm text-quantum-fg';
  const button = 'min-h-11 rounded-lg border border-quantum-border px-3 py-1.5 text-xs font-semibold text-quantum-fg';

  return (
    <div className="mt-3">
      <button type="button" className={button} aria-expanded={open}
        aria-label={open ? `Fechar comparação de ${accountName}` : `Comparar extrato de ${accountName}`}
        onClick={() => {
          setOpen(!open);
          setStatement('');
          setStatementDate('');
          setResult(null);
          setError(null);
        }}>
        {open ? 'Fechar comparação' : 'Comparar com extrato'}
      </button>
      {open && (
        <form className="mt-3 space-y-2" aria-label={`Comparação de saldo de ${accountName}`} noValidate
          onSubmit={event => {
            event.preventDefault();
            setResult(null);
            const amount = parseManualBRL(statement);
            if (date !== new Date().toLocaleDateString('sv-SE')) {
              setError('A referência mudou. Atualize a página antes de comparar.');
            } else if (statementDate !== date) {
              setError(`Use o extrato de ${dateLabel}, a mesma data do saldo calculado.`);
            } else if (amount === null || !Number.isSafeInteger(amount - calculatedCents)) {
              setError('Informe um saldo válido em reais, por exemplo 2.500,00.');
            } else {
              setError(null);
              setResult({ amount, difference: amount - calculatedCents });
            }
          }}>
          <p className="text-xs text-quantum-fgMuted">Use o saldo do extrato em {dateLabel}, sem limite de crédito. Esta comparação não salva valores nem ajusta lançamentos.</p>
          <label className="block text-xs text-quantum-fg" htmlFor={`${id}-date`}>Data do extrato</label>
          <input className={control} id={`${id}-date`} type="date" value={statementDate}
            onChange={e => { setStatementDate(e.target.value); setResult(null); setError(null); }} />
          <label className="block text-xs text-quantum-fg" htmlFor={`${id}-amount`}>Saldo do extrato (R$)</label>
          <input className={control} id={`${id}-amount`} inputMode="decimal" placeholder="0,00" value={statement}
            onChange={e => { setStatement(e.target.value); setResult(null); setError(null); }} />
          <button type="submit" className={button}>Comparar saldos</button>
          {error && <p role="alert" className="text-xs text-quantum-fg">{error}</p>}
          {result && (
            <div role="status" className="text-xs tabular-nums text-quantum-fg">
              <p>Extrato: {amountLabel(result.amount)} · Calculado: {amountLabel(calculatedCents)}</p>
              <p className="font-semibold">
                {result.difference === 0 ? 'Sem diferença nos valores informados.' : `Diferença a conferir (extrato menos calculado): ${amountLabel(result.difference)}`}
              </p>
            </div>
          )}
        </form>
      )}
    </div>
  );
}
