import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import { Amount, PayTool } from '../remuneracao/PayControls';
import { moneyInput } from '../remuneracao/payInsights';
import { computeAnnualAdjustment, type AnnualInput } from './tax/taxEngine';
import { totalTax } from './annualDisplay';

export function compareExtra(input: AnnualInput, extra: number, withheld: number, pension: number) {
  if (![extra, withheld, pension].every(n => Number.isSafeInteger(n) && n >= 0) ||
    !extra || withheld + pension > extra) return null;
  const next = {
    ...input,
    taxableIncomeCents: input.taxableIncomeCents + extra,
    withholdingCents: input.withholdingCents + withheld,
    officialPensionCents: (input.officialPensionCents ?? 0) + pension,
  };
  if (![next.taxableIncomeCents, next.withholdingCents, next.officialPensionCents].every(Number.isSafeInteger)) return null;
  const before = computeAnnualAdjustment(input);
  const after = computeAnnualAdjustment(next);
  if (before.status !== 'complete' || after.status !== 'complete' || !before.best || !after.best) return null;
  const difference = totalTax(after.best) - totalTax(before.best);
  return {
    difference, takeHome: extra - pension - difference,
    due: after.projectedTaxDueCents, refund: after.projectedRefundCents,
    model: after.best.model, warnings: after.warnings,
  };
}

export default function PayrollImpact({ input }: { input: AnnualInput }) {
  const [extra, setExtra] = useState('');
  const [withheld, setWithheld] = useState('');
  const [pension, setPension] = useState('');
  const amount = moneyInput(extra);
  const tax = moneyInput(withheld);
  const official = moneyInput(pension);
  const result = amount && tax !== null && official !== null ? compareExtra(input, amount, tax, official) : null;
  return <PayTool title="Quanto sobra de um aumento ou extra após o IR?">
    <p>Informe apenas os acréscimos do ano de {input.calendarYear} que ainda não entraram na simulação. Inclua somente valores sujeitos ao ajuste anual. Deixe de fora o 13º, os rendimentos isentos e os tributados exclusivamente na fonte. Se não houver desconto, digite 0.</p>
    <div className="grid gap-3 lg:grid-cols-3">
      <Amount label="Acréscimo tributável no ano (R$)" value={extra} change={setExtra} />
      <Amount label="IR retido adicional (R$)" value={withheld} change={setWithheld} />
      <Amount label="Previdência oficial dedutível adicional (R$)" value={pension} change={setPension} />
    </div>
    {result ? <div className="space-y-1 rounded-xl bg-quantum-accentDim p-3">
      <p>Variação do imposto anual {formatBRL(result.difference)}</p>
      <p className="font-semibold">Ganho após previdência e IR anual {formatBRL(result.takeHome)}</p>
      <p>Saldo estimado do cenário · {result.refund ? 'a receber ' + formatBRL(result.refund) : 'a pagar ' + formatBRL(result.due)} · declaração {result.model === 'complete' ? 'completa' : 'simplificada'}</p>
      <p>A retenção é um adiantamento. Ela afeta o saldo e não é descontada duas vezes do ganho.</p>
      {result.warnings.length > 0 && <details><summary className="cursor-pointer py-2">Avisos do cálculo</summary>{result.warnings.map((w, i) => <p key={i}>{w}</p>)}</details>}
    </div> : extra && withheld && pension && <p>Confira os valores. Se houver pendências ou revisão de altas rendas, faça a conferência na simulação principal.</p>}
    <p>Esta comparação não substitui os valores da simulação.</p>
  </PayTool>;
}
