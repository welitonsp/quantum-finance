import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { Amount, field } from './PayControls';
import { buyingPower } from './buyingPower';
import { annualMonths } from './parseRhnetAnnual';
import type { annualEarningsByMonth } from './annualEarningsComposition';

type Months = ReturnType<typeof annualEarningsByMonth>;

export default function BuyingPowerPanel({ rows, year }: { rows: Months; year: string }) {
  const options = rows.filter(r => r.totals && r.totals.pending === 0n && r.totals.regular > 0n);
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  if (options.length < 2) return <p>Classifique os proventos de pelo menos dois meses com renda regular para comparar.</p>;
  const first = options.find(r => String(r.month) === from) ?? options[0]!;
  const last = options.find(r => String(r.month) === to) ?? options[options.length - 1]!;
  const select = (label: string, value: number, change: (v: string) => void) =>
    <label>{label}<select className={field} value={value} onChange={e => change(e.currentTarget.value)}>
      {options.map(r => <option value={r.month} key={r.month}>{annualMonths[r.month]} · {formatBRL(Number(r.totals!.regular))}</option>)}
    </select></label>;
  return <>
    <p>Compare o bruto regular de {year}, sem extras ou 13º. Confira as classificações e evite meses com pagamento parcial.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      {select('Mês inicial', first.month, setFrom)}
      {select('Mês final', last.month, setTo)}
    </div>
    {first.month >= last.month ? <p>Escolha um mês final posterior ao inicial.</p> :
      <Inflation key={first.month + '-' + last.month} start={Number(first.totals!.regular)} end={Number(last.totals!.regular)}
        range={annualMonths[first.month + 1] + ' a ' + annualMonths[last.month] + ' de ' + year} />}
  </>;
}

function Inflation({ start, end, range }: { start: number; end: number; range: string }) {
  const [ipca, setIpca] = useState('');
  const comparison = buyingPower(start, end, ipca);
  return <>
    <p>Consulte o IPCA de {range} na <a className="underline" target="_blank" rel="noopener noreferrer"
      href="https://www.ibge.gov.br/explica/inflacao.php">calculadora do IBGE</a>. Use o mês seguinte ao salário inicial.</p>
    <div className="max-w-80"><Amount label="IPCA acumulado informado (%)" value={ipca} change={setIpca} /></div>
    {comparison ? <div className="rounded-xl bg-quantum-accentDim p-3">
      <p>Variação nominal {comparison.nominal.replace('.', ',')}% · <strong>Variação real {comparison.real.replace('.', ',')}%</strong></p>
      <p>Para manter o poder de compra {formatBRL(comparison.target)} · diferença {formatBRL(comparison.difference)}</p>
    </div> : ipca && <p>Confira o percentual. Exemplo de formato 6,20.</p>}
  </>;
}
