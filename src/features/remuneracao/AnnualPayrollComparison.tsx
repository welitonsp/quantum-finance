import { useId, useState } from 'react';
import type { Centavos } from '../../shared/types/money';
import { compareAnnualPayroll } from './compareAnnualPayroll';
import { annualMonths, type AnnualPayroll } from './parseRhnetAnnual';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

export default function AnnualPayrollComparison({ payroll, format }: {
  payroll: AnnualPayroll;
  format: (cents: Centavos) => string;
}) {
  const firstId = useId();
  const secondId = useId();
  const [first, setFirst] = useState('');
  const [second, setSecond] = useState('');
  const result = first === '' || second === '' ? null : compareAnnualPayroll(payroll, Number(first), Number(second));
  const monthLabel = (ref: string) => ref.split('-').reverse().join('/');
  const signed = (value: Centavos) => value > 0 ? `+${format(value)}` : format(value);
  const options = annualMonths.map((m, i) => <option key={m} value={i}>{m}</option>);

  return <fieldset className={`min-w-0 space-y-3 ${moduleCard} px-4 pb-4 text-sm`}>
    <legend className="px-1 font-semibold">Por que o líquido da ficha mudou?</legend>
    <p className="text-quantum-fgMuted">
      Selecione dois meses da mesma ficha. O cálculo vai do mais antigo ao mais recente e usa valores da folha, não depósitos.
    </p>
    <div className="grid gap-2 sm:grid-cols-2">
      <label htmlFor={firstId} className="flex flex-col gap-1">
        Primeiro mês da comparação
        <select id={firstId} className="rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1"
          value={first} onChange={event => setFirst(event.currentTarget.value)}>
          <option value="">Selecione um mês</option>{options}
        </select>
      </label>
      <label htmlFor={secondId} className="flex flex-col gap-1">
        Segundo mês da comparação
        <select id={secondId} className="rounded border border-quantum-fgMuted/50 bg-transparent px-2 py-1"
          value={second} onChange={event => setSecond(event.currentTarget.value)}>
          <option value="">Selecione um mês</option>{options}
        </select>
      </label>
    </div>
    {result?.status === 'same-month' && <p role="alert">Selecione dois meses diferentes.</p>}
    {result?.status === 'unavailable-month' && <p role="alert">Uma competência não está disponível para comparação.</p>}
    {result?.status === 'inconsistent' && <p role="alert">As rubricas não explicam a variação do líquido até o centavo.</p>}
    {result?.status === 'ready' && <>
      <p role="status" className="font-medium">
        {monthLabel(result.older)} → {monthLabel(result.newer)}: {result.delta === 0
          ? 'líquido sem alteração' : `variação de ${signed(result.delta)} no líquido`}.
      </p>
      {result.impacts.length ? <>
        {result.delta === 0 && <p>Houve mudanças nas rubricas que se compensaram.</p>}
        <ul aria-label="Impacto das rubricas da ficha no líquido" className="divide-y divide-quantum-fgMuted/20">
          {result.impacts.map(item => <li key={`${item.nature}:${item.code}`} className="flex flex-wrap justify-between gap-2 py-1">
            <span>{item.description} ({item.nature.toLowerCase()})</span>
            <span className="tabular-nums">{signed(item.impact)}</span>
          </li>)}
        </ul>
      </> : <p>Nenhuma rubrica mudou de valor.</p>}
    </>}
  </fieldset>;
}
