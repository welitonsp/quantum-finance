import { formatBRL } from '../../shared/types/money';
import type { SavedPayrollIR } from './useSavedPayrollIR';

const months = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

export default function PayrollOrigin({ data }: { data: SavedPayrollIR }) {
  const missing = months.filter((_, index) => !data.months.includes(index));
  return <details className="min-w-0 break-words">
    <summary className="cursor-pointer py-2.5 font-semibold text-quantum-accent">
      Contracheques · {data.months.length} de 12 meses · {data.label} · Ver origem dos valores
    </summary>
    {missing.length > 0 && <p className="mb-2 text-quantum-fg">
      Meses sem contracheque nesta base anual · {missing.join(', ')}.
      Confira os meses já encerrados. Um mês ausente não indica renda zero.
    </p>}
    <p>Modelo de Goiás · {data.months.map(i => months[i]).join(', ')}. Confira as sugestões com o informe anual.
      Alterações nos campos valem só nesta simulação.</p>
    <p className="mt-1 text-quantum-fgMuted">Itens a revisar ficam de fora. Confira o plano de saúde por beneficiário e desconte reembolsos.</p>
    <ul className="mt-2 divide-y divide-quantum-border">
      {data.lines.map((line, i) => <li key={i} className="flex flex-wrap items-center justify-between gap-2 py-2">
        <span className="min-w-0">{line.description}<span className="block text-xs text-quantum-fgMuted">{line.category}</span></span>
        <span className="tabular-nums">{formatBRL(line.amount)}</span>
      </li>)}
    </ul>
  </details>;
}
