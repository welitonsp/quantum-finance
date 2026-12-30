import { formatBRL, type Centavos } from '../../shared/types/money';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';
import { explainNetChange, type NetChange } from './explainNetChange';
import { monthLabel } from './payrollDisplay';
import type { RhnetPreview } from './readRhnetPayslip';
import type { SavedMonth } from './savedPayroll';

const signed = (value: Centavos) => value > 0 ? `+${formatBRL(value)}` : formatBRL(value);

function Explanation({ change, record, previous }: { change: NetChange; record: SavedMonth; previous: SavedMonth }) {
  const peak = Math.max(1, ...change.groups.map(group => Math.abs(group.impact)));
  return <>
    <p role="status" className="sr-only">
      {monthLabel(previous.reference)} para {monthLabel(record.reference)}: {change.delta === 0 ? 'o líquido não mudou' : `o líquido ${change.delta > 0 ? 'subiu' : 'caiu'} ${formatBRL(Math.abs(change.delta) as Centavos)}`}.
    </p>
    <div aria-hidden="true" className="flex flex-wrap items-baseline justify-between gap-x-3">
      <strong className={'text-2xl font-semibold tabular-nums tracking-tight ' + (change.delta < 0 ? 'text-quantum-red' : 'text-quantum-accent')}>
        {change.delta === 0 ? 'Sem variação' : signed(change.delta)}
      </strong>
      <span className="text-xs text-quantum-fgMuted">{monthLabel(previous.reference)} → {monthLabel(record.reference)}</span>
    </div>
    {change.gap > 1 && <p>Há {change.gap - 1} {change.gap === 2 ? 'mês sem folha salva' : 'meses sem folha salva'} entre as duas. A diferença reúne tudo o que mudou nesse intervalo.</p>}
    {(record.revision > 1 || previous.revision > 1) && <p className="text-quantum-fgMuted">
      Comparação com as versões atuais: {monthLabel(previous.reference)} versão {previous.revision} e {monthLabel(record.reference)} versão {record.revision}.
    </p>}
    {change.groups.length > 0 && <dl aria-label="O que mudou por tipo" className="space-y-2">
      {change.groups.map(group => <div key={group.kind} className="flex flex-wrap items-center gap-x-2">
        <dt className="mr-auto">{group.kind === 'deductions'
          ? group.impact > 0 ? 'Menos descontos' : 'Mais descontos'
          : group.label}</dt>
        <dd className="font-semibold tabular-nums">{signed(group.impact)}</dd>
        <dd aria-hidden="true" className="mt-1 h-1 w-full overflow-hidden rounded-full bg-quantum-border">
          <span className={'block h-full rounded-full ' + (group.impact > 0 ? 'bg-quantum-accent' : 'bg-quantum-red')}
            style={{ width: Math.abs(group.impact) / peak * 100 + '%' }} />
        </dd>
      </div>)}
    </dl>}
    {change.impacts.length > 0 ? <details>
      <summary className="cursor-pointer min-h-11 py-3 font-medium text-quantum-accent">{change.impacts.length === 1 ? 'Ver rubrica alterada' : `Ver ${change.impacts.length} rubricas alteradas`}</summary>
      {change.similarDeductions.length > 0 && <p>Desconto com outro código e o mesmo nome: {change.similarDeductions.join(', ')}. Confira as duas linhas.</p>}
      <ul aria-label="Impacto das rubricas no líquido" className="divide-y divide-quantum-border">
        {change.impacts.map(item => <li key={`${item.nature}:${item.code}`} className="flex flex-wrap justify-between gap-2 py-2">
          <span className="min-w-0 break-words">{item.description} · {item.code} ({item.nature.toLowerCase()})</span><span className="tabular-nums">{signed(item.impact)}</span>
        </li>)}
      </ul>
      {change.groups.some(group => group.kind !== 'deductions') && <p className="text-xs text-quantum-fgMuted">Regular, extra e 13º são reconhecidos pelo nome da rubrica.</p>}
    </details> : <p>Nenhuma rubrica mudou de valor.</p>}
    {change.goneDeductions.length > 0 && <p>
      Desconto ausente nesta folha: {change.goneDeductions.join(', ')}. Isso não confirma quitação. Se for um empréstimo, confira o contrato.
    </p>}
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
