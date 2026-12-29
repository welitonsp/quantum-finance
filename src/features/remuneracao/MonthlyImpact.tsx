import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { computeMonthlyWithholding } from '../ir/tax/taxEngine';
import { rulesFor } from '../ir/tax/rules2026';
import { Amount } from './PayControls';
import { moneyInput } from './payInsights';

/** Compara só o acréscimo regular. Não presume que bruto e base tributável coincidem. */
export default function MonthlyImpact({ year, raise, gross }: { year: number; raise: number; gross: number }) {
  const [income, setIncome] = useState('');
  const [pension, setPension] = useState('');
  const [increase, setIncrease] = useState('');
  const [dependents, setDependents] = useState('');
  if (!rulesFor(year)?.monthly) return <p>Sem tabela mensal de {year} no sistema. Informe as diferenças manualmente.</p>;
  function estimate() {
    const taxable = moneyInput(income);
    const official = moneyInput(pension);
    const extra = moneyInput(increase);
    if (!taxable || taxable > gross || official === null || official > taxable || extra === null || extra > raise || !/^\d{1,2}$/.test(dependents)) return null;
    const base = { calendarYear: year, dependents: Number(dependents) };
    const before = computeMonthlyWithholding({ ...base, taxableIncomeCents: taxable, officialPensionCents: official });
    const after = computeMonthlyWithholding({ ...base, taxableIncomeCents: taxable + raise, officialPensionCents: official + extra });
    if (before.status !== 'complete' || after.status !== 'complete') return null;
    const tax = after.taxCents - before.taxCents;
    return { tax, net: raise - extra - tax };
  }
  const result = estimate();
  return <details className="rounded-lg border border-quantum-border p-3">
    <summary className="cursor-pointer font-medium">Estimar o IR mensal só do reajuste</summary>
    <p className="my-2">Use apenas para reajuste integralmente tributável em {year}, na mesma fonte, sem pensão alimentícia, isenção por idade ou outras deduções. Separe férias, 13º e extras. Confirme a parte dedutível da previdência. Digite 0 quando não houver.</p>
    <div className="grid gap-2 sm:grid-cols-2">
      <Amount label="Tributável mensal antes do reajuste (R$)" value={income} change={setIncome} />
      <Amount label="Dependentes na folha" value={dependents} change={setDependents} />
      <Amount label="Previdência dedutível atual (R$)" value={pension} change={setPension} />
      <Amount label="Aumento da previdência dedutível (R$)" value={increase} change={setIncrease} />
    </div>
    {result ? <p className="mt-2">Variação estimada do IRRF {formatBRL(result.tax)} · ganho mensal após IRRF e previdência <strong>{formatBRL(result.net)}</strong>. Comparação separada, sem alterar os descontos acima.</p>
      : <p className="mt-2">Complete os quatro campos com valores válidos para comparar.</p>}
  </details>;
}
