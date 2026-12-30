import { formatBRL, type Centavos } from '../../shared/types/money';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { explainNetChange, type NetChange } from './explainNetChange';
import { monthLabel } from './payrollDisplay';
import type { RhnetPreview } from './readRhnetPayslip';
import type { SavedMonth } from './savedPayroll';

const signed = (value: Centavos) => value > 0 ? `+${formatBRL(value)}` : formatBRL(value);

function Explanation({ change, record, previous }: { change: NetChange; record: SavedMonth; previous: SavedMonth }) {
  return <>
    <p role="status" className="font-medium">
      {monthLabel(previous.reference)} para {monthLabel(record.reference)}: {change.delta === 0 ? 'o líquido não mudou' : `o líquido ${change.delta > 0 ? 'subiu' : 'caiu'} ${formatBRL(Math.abs(change.delta) as Centavos)}`}.
    </p>
    {change.gap > 1 && <p>Há {change.gap - 1} {change.gap === 2 ? 'mês sem folha salva' : 'meses sem folha salva'} entre as duas. A diferença reúne tudo o que mudou nesse intervalo.</p>}
    {(record.revision > 1 || previous.revision > 1) && <p className="text-quantum-fgMuted">
      Comparação com as versões atuais: {monthLabel(previous.reference)} versão {previous.revision} e {monthLabel(record.reference)} versão {record.revision}.
    </p>}
    {change.groups.length > 0 && <dl aria-label="O que mudou por tipo" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
      {change.groups.map(group => <div key={group.kind}>
        <dt className="text-quantum-fgMuted">{group.label}</dt><dd className="font-semibold tabular-nums">{signed(group.impact)}</dd>
      </div>)}
    </dl>}
    {change.impacts.length > 0 ? <details>
      <summary className="cursor-pointer py-2 text-quantum-fgMuted">Ver as {change.impacts.length} rubricas que mudaram</summary>
      <ul aria-label="Impacto das rubricas no líquido" className="divide-y divide-quantum-border">
        {change.impacts.map(item => <li key={`${item.nature}:${item.code}`} className="flex flex-wrap justify-between gap-2 py-2">
          <span className="min-w-0 break-words">{item.description} ({item.nature.toLowerCase()})</span><span className="tabular-nums">{signed(item.impact)}</span>
        </li>)}
      </ul>
    </details> : <p>Nenhuma rubrica mudou de valor.</p>}
    {change.goneDeductions.length > 0 && <p>
      Deixou de ser descontado: {change.goneDeductions.join(', ')}. Isso não confirma quitação. Se for um empréstimo, confira o contrato.
    </p>}
    {change.groups.some(group => group.kind !== 'deductions') && <p className="text-xs text-quantum-fgMuted">Regular, extra e 13º são reconhecidos pelo nome da rubrica.</p>}
  </>;
}

/** Compara com a folha salva anterior da mesma fonte. A chave do pai muda com a folha. */
export default function SavedPayrollChange({ current, record, previous, sheet }: {
  current: RhnetPreview;
  record: SavedMonth;
  previous: SavedMonth | undefined;
  sheet: RhnetPreview | undefined;
}) {
  const change = sheet && previous && sheet.reference === previous.reference ? explainNetChange(sheet, current) : null;
  return <section aria-label="Por que o líquido mudou" className={`${moduleCard} min-w-0 space-y-3 p-4 text-sm sm:p-5`}>
    <h3 className="text-base font-semibold">Por que o líquido mudou</h3>
    {!previous ? <p className="text-quantum-fgMuted">Não há folha anterior salva desta fonte para comparar.</p> :
      change ? <Explanation change={change} record={record} previous={previous} />
        : <p role="alert">A soma das rubricas não explica o líquido. Não foi possível comparar.</p>}
  </section>;
}
