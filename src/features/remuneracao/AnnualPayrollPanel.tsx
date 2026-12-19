import { useId, useState } from 'react';
import { fromCentavos, type Centavos } from '../../shared/types/money';
import AnnualEarningsCompositionPanel from './AnnualEarningsCompositionPanel';
import AnnualPayrollComparison from './AnnualPayrollComparison';
import type { EarningClassification } from './annualEarningsComposition';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

const percent = new Intl.NumberFormat('pt-BR', { style: 'percent', maximumFractionDigits: 1 });
const plainNumber = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Células da tabela sem o símbolo da moeda, para caber 12 meses; o cabeçalho informa "valores em R$". */
const plain = (cents: Centavos) => plainNumber.format(fromCentavos(cents));

type Filter = 'all' | 'Provento' | 'Desconto';
type Rubric = AnnualPayroll['rubrics'][number];
const rubricKey = (r: Rubric, index: number) => `${r.nature}:${r.code}:${index}`;
const isEmpty = (r: Rubric) => r.months.every(v => v === null || v === undefined);

function Change({ value, previous }: { value: Centavos | null | undefined; previous: Centavos | null | undefined }) {
  const now = value ?? 0;
  const before = previous ?? 0;
  if (now === before) return null;
  const up = now > before;
  return <>
    <span aria-hidden="true" className={`ml-1.5 inline-block h-1.5 w-1.5 rounded-full align-middle ${up ? 'bg-quantum-accent' : 'bg-quantum-red'}`} />
    <span className="sr-only">{up ? ' (subiu)' : ' (caiu)'}</span>
  </>;
}

/** Ficha financeira anual como tabela de rubricas por mês, com filtros, busca e destaque de mês e rubrica. */
export default function AnnualPayrollPanel({ payroll, format, classification, onClassificationChange }: {
  payroll: AnnualPayroll;
  format: (cents: Centavos) => string;
  classification: EarningClassification;
  onClassificationChange: (next: EarningClassification) => void;
}) {
  return <>
    <AnnualOverview payroll={payroll} format={format} />
    <AnnualPayrollComparison payroll={payroll} format={format} />
    <AnnualEarningsCompositionPanel payroll={payroll} classification={classification} onClassificationChange={onClassificationChange} />
  </>;
}

export function AnnualOverview({ payroll, format, present }: {
  payroll: AnnualPayroll;
  format: (cents: Centavos) => string;
  present?: ReadonlySet<number>;
}) {
  const hasMonth = (i: number) => !present || present.has(i);
  const titleId = useId();
  const searchId = useId();
  const [filter, setFilter] = useState<Filter>('all');
  const [query, setQuery] = useState('');
  const [showChanges, setShowChanges] = useState(false);
  const [hideEmpty, setHideEmpty] = useState(true);
  const [month, setMonth] = useState<number | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const { gross, discounts, net } = payroll.totals;
  const needle = query.trim().toLocaleLowerCase('pt-BR');

  const rubrics = payroll.rubrics.map((r, index) => ({ r, key: rubricKey(r, index) }));
  const visible = (nature: Rubric['nature']) => rubrics.filter(({ r }) => r.nature === nature &&
    (!hideEmpty || !isEmpty(r)) &&
    (!needle || r.description.toLocaleLowerCase('pt-BR').includes(needle) || r.code.includes(needle)));
  const picked = rubrics.find(({ key }) => key === selected)?.r ?? null;
  const cellTone = (index: number) => month === index ? 'bg-quantum-goldDim' : '';

  const header = <thead>
    <tr className="text-xs text-quantum-fgMuted">
      <th scope="col" className="sticky left-0 top-0 z-30 min-w-[132px] bg-quantum-card px-3 py-2 text-left font-normal sm:min-w-[200px]">Rubrica</th>
      {annualMonths.map((label, i) => <th key={label} scope="col"
        className={`sticky top-0 z-20 bg-quantum-card p-0 text-right font-normal ${month === i ? 'text-quantum-fg shadow-[inset_0_-2px_0_rgb(var(--q-accent-rgb))]' : ''}`}>
        <button type="button" aria-pressed={month === i} onClick={() => { setSelected(null); setMonth(month === i ? null : i); }}
          className="min-h-11 w-full px-3 text-right hover:text-quantum-fg">{label}</button>
      </th>)}
      <th scope="col" className="sticky top-0 z-20 border-l border-quantum-border bg-quantum-card px-3 py-2 text-right font-normal">Total</th>
    </tr>
  </thead>;

  const rubricRows = (nature: Rubric['nature']) => visible(nature).map(({ r, key }) => {
    const on = selected === key;
    const rowTone = on ? 'bg-quantum-goldDim' : 'bg-quantum-card';
    return <tr key={key} className="border-t border-quantum-border">
      <th scope="row" className={`sticky left-0 z-10 p-0 text-left font-normal ${rowTone}`}>
        <button type="button" aria-pressed={on} onClick={() => { setMonth(null); setSelected(on ? null : key); }}
          className="min-h-11 w-full px-3 py-2 text-left hover:text-quantum-accent">
          <span className="block text-xs tabular-nums text-quantum-fgMuted">{r.code}</span>
          <span className="block whitespace-normal">{r.description}</span>
        </button>
      </th>
      {r.months.map((v, i) => <td key={annualMonths[i]}
        className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${on ? 'bg-quantum-goldDim' : cellTone(i)} ${v === null || v === undefined ? 'text-quantum-fgMuted' : ''}`}>
        {v === null || v === undefined ? <><span aria-hidden="true">—</span><span className="sr-only">Sem valor na ficha</span></> : plain(v)}
        {showChanges && i > 0 && hasMonth(i) && hasMonth(i - 1) && <Change value={v} previous={r.months[i - 1]} />}
      </td>)}
      <td className={`whitespace-nowrap border-l border-quantum-border px-3 py-2 text-right font-semibold tabular-nums ${on ? 'bg-quantum-goldDim' : ''}`}>{plain(r.total)}</td>
    </tr>;
  });

  const summaryRow = (label: string, values: Centavos[], total: Centavos, tone = '') =>
    <tr className={`border-t border-quantum-border font-semibold ${tone}`}>
      <th scope="row" className="sticky left-0 z-10 bg-quantum-card px-3 py-2 text-left">{label}</th>
      {values.map((v, i) => <td key={annualMonths[i]} className={`whitespace-nowrap px-3 py-2 text-right tabular-nums ${cellTone(i)}`}>{hasMonth(i) ? plain(v) : <span aria-label="Sem registro">—</span>}</td>)}
      <td className="whitespace-nowrap border-l border-quantum-border px-3 py-2 text-right tabular-nums">{plain(total)}</td>
    </tr>;

  const groupRow = (label: string) => <tr className="border-t border-quantum-border bg-quantum-bgSecondary">
    <th scope="rowgroup" className="sticky left-0 z-10 bg-quantum-bgSecondary px-3 py-2 text-left font-semibold">{label}</th>
    <td colSpan={13} />
  </tr>;

  const filterButton = (value: Filter, label: string) => <button type="button" aria-pressed={filter === value}
    onClick={() => { setFilter(value); setSelected(null); }}
    className={`min-h-10 rounded-[10px] border px-3 text-sm ${filter === value ? 'border-quantum-fg bg-quantum-fg text-quantum-bg' : 'border-quantum-border bg-quantum-card'}`}>{label}</button>;

  const max = picked ? Math.max(1, ...picked.months.map(v => Math.abs(v ?? 0))) : 1;
  const hasNegative = picked ? picked.months.some(v => (v ?? 0) < 0) : false;

  return <section aria-labelledby={titleId} className="space-y-4">
    <div className="space-y-1">
      <h3 id={titleId} className="text-lg font-semibold">Visão anual · {payroll.year}</h3>
      {present ? <p role="status" className="text-sm text-quantum-fgMuted">
        {present.size} de 12 meses salvos. {present.size < 12 && 'Totais parciais. Meses sem registro aparecem com traço.'}
      </p> : <>
        <p role="status" className="text-sm">12 competências e total anual conferidos até o centavo.</p>
        <p className="text-sm text-quantum-fgMuted">Estes são valores da ficha, não depósitos confirmados. A prévia não salva dados nem altera o saldo.</p>
      </>}
    </div>
    <dl className="grid grid-cols-2 gap-3 text-sm lg:grid-cols-4 [&>div]:min-w-0 [&>div]:rounded-xl [&>div]:border [&>div]:border-quantum-border [&>div]:bg-quantum-card [&>div]:p-4 [&_dt]:text-quantum-fgMuted [&_dd]:mt-1 [&_dd]:break-words [&_dd]:text-lg lg:[&_dd]:text-2xl [&_dd]:font-semibold [&_dd]:tabular-nums">
      <div><dt>Líquido na ficha</dt><dd className="text-quantum-accent">{format(net)}</dd></div>
      <div><dt>Bruto na ficha</dt><dd>{format(gross)}</dd></div>
      <div><dt>Descontos em folha</dt><dd className="text-quantum-red">{format(discounts)}</dd></div>
      <div><dt>Percentual descontado</dt><dd>{gross > 0 ? percent.format(discounts / gross) : 'Não se aplica'}</dd></div>
    </dl>

    <div className={`overflow-hidden ${moduleCard}`}>
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-quantum-border px-4 py-3">
        <div role="group" aria-label="Filtrar rubricas" className="flex flex-wrap gap-2">
          {filterButton('all', 'Tudo')}{filterButton('Provento', 'Vencimentos')}{filterButton('Desconto', 'Descontos')}
        </div>
        <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-sm text-quantum-fgMuted">
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={showChanges} onChange={e => setShowChanges(e.currentTarget.checked)} className="h-4 w-4" />Marcar o que mudou</label>
          <label className="flex min-h-10 items-center gap-2"><input type="checkbox" checked={hideEmpty} onChange={e => setHideEmpty(e.currentTarget.checked)} className="h-4 w-4" />Ocultar rubricas vazias</label>
          <label htmlFor={searchId} className="sr-only">Buscar rubrica</label>
          <input id={searchId} type="search" value={query} onChange={e => { setQuery(e.currentTarget.value); setSelected(null); }} placeholder="Buscar rubrica"
            className="min-h-10 w-full rounded-[10px] border border-quantum-border bg-quantum-card px-3 text-base text-quantum-fg sm:w-56" />
        </div>
      </div>
      {/* eslint-disable-next-line jsx-a11y/no-noninteractive-tabindex -- A tabela tem rolagem própria e precisa receber foco para rolar pelo teclado. */}
      <div role="region" aria-label="Tabela anual de rubricas" tabIndex={0} className="relative max-h-[70vh] overflow-auto focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-quantum-accent">
        <table aria-label={`Ficha ${payroll.year} por rubrica e mês, valores em R$`} className="w-full border-separate border-spacing-0 text-sm lg:text-[14px]">
          {header}
          <tbody>
            {filter !== 'Desconto' && <>{groupRow('Vencimentos')}{rubricRows('Provento')}
              {summaryRow('Total de vencimentos', payroll.months.map(m => m.gross), gross)}</>}
            {filter !== 'Provento' && <>{groupRow('Descontos')}{rubricRows('Desconto')}
              {summaryRow('Total de descontos', payroll.months.map(m => m.discounts), discounts)}</>}
            {filter === 'all' && summaryRow('Líquido', payroll.months.map(m => m.net), net, 'text-quantum-accent')}
          </tbody>
        </table>
      </div>
      <div aria-live="polite" className="space-y-3 border-t border-quantum-border px-4 py-4 text-sm">
        {picked ? <>
          <p className="font-semibold">{picked.description} <span className="font-normal text-quantum-fgMuted">· {picked.code} · total {format(picked.total)}</span></p>
          <div aria-hidden="true" className={`flex gap-0.5 sm:gap-1 ${hasNegative ? 'h-24' : 'h-16'}`}>
            {picked.months.map((v, i) => {
              const cents = v ?? 0;
              const dim = month === null || month === i ? '' : 'opacity-35';
              const tone = picked.nature === 'Desconto' ? 'bg-quantum-red' : 'bg-quantum-accent';
              const size = `${(Math.abs(cents) / max) * 100}%`;
              return <span key={annualMonths[i]} className={`flex flex-1 flex-col ${dim}`}>
                <span className="flex flex-1 items-end">{cents > 0 && <span className={`block w-full rounded-t ${tone}`} style={{ height: size }} />}</span>
                {hasNegative && <span className="flex flex-1 items-start border-t border-quantum-border">{cents < 0 &&
                  <span className="block w-full rounded-b bg-quantum-gold" style={{ height: size }} />}</span>}
              </span>;
            })}
          </div>
          {hasNegative && <p className="text-xs text-quantum-fgMuted">Barras abaixo da linha são valores negativos na ficha, como estornos.</p>}
          <div aria-hidden="true" className="flex gap-0 text-[9px] sm:gap-1 sm:text-[11px] text-quantum-fgMuted">{annualMonths.map(m => <span key={m} className="min-w-0 flex-1 text-center">{m}</span>)}</div>
          <button type="button" onClick={() => { setSelected(null); setMonth(null); }} className="min-h-10 rounded-[10px] border border-quantum-border px-3">Limpar destaque</button>
        </> : month !== null ? <>
          <p className="font-semibold">{annualMonths[month]}/{payroll.year}</p>
          {!hasMonth(month) ? <p>Sem folha salva para este mês.</p> : <>
            <p className="tabular-nums">Bruto {format(payroll.months[month]!.gross)} · Descontos <span className="text-quantum-red">{format(payroll.months[month]!.discounts)}</span> · Líquido <span className="text-quantum-accent">{format(payroll.months[month]!.net)}</span></p>
            {!present && <p className="text-quantum-fgMuted">Situação na ficha: {payroll.months[month]!.payment ?? 'não identificada'}.</p>}
          </>}
          <button type="button" onClick={() => setMonth(null)} className="min-h-10 rounded-[10px] border border-quantum-border px-3">Limpar destaque</button>
        </> : <p className="text-quantum-fgMuted">Toque num mês para destacar a coluna ou numa rubrica para ver a evolução no ano.</p>}
      </div>
    </div>
  </section>;
}
