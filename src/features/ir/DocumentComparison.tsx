import { useState } from 'react';
import { formatBRL } from '../../shared/types/money';
import type { PayrollTaxPrefill } from './tax/fromPayrollSummary';
import type { parseIncomeFiles } from './tax/goIncome';
import { reconcileIncome, reviewForConsultant, type DocumentReview } from './tax/reconcileIncome';

export default function DocumentComparison({ row, payroll, onReview }: {
  onReview?: ((review: DocumentReview | null) => void) | undefined;
  row: ReturnType<typeof parseIncomeFiles>[number]; payroll: PayrollTaxPrefill | undefined;
}) {
  const [confirmed, setConfirmed] = useState(false);
  if (!payroll || payroll.input.calendarYear !== row.year) {
    return <p>Para comparar, abra a ficha de {row.year} em Remuneração e escolha Preparar Imposto de Renda.</p>;
  }
  const result = reconcileIncome(row, payroll, confirmed);
  return <div className="space-y-2 rounded-lg border border-quantum-border p-3">
    <label className="flex min-h-11 items-center gap-2">
      <input type="checkbox" checked={confirmed} onChange={event => {
        const checked = event.target.checked;
        setConfirmed(checked);
        const comparison = reconcileIncome(row, payroll, checked);
        onReview?.(comparison ? reviewForConsultant(row.year, comparison) : null);
      }} />
      Conferi que a ficha e o informe são do mesmo titular e da mesma fonte pagadora.
    </label>
    {result && <>
      <p role="status" className="font-medium">
        {result.pending.length || result.months.length || result.unavailable || result.differences ? 'Conferência parcial' : 'Comparação dos valores'} · Divergências · {result.differences} · Sem comparação · {result.unavailable}
      </p>
      {result.months.length > 0 && <p>Meses a conferir · {result.months.map(m => String(m).padStart(2, '0')).join(', ')}</p>}
      {result.pending.map(message => <p key={message}>{message}</p>)}
      <p>Valores da ficha original. A diferença é o informe menos a ficha. Ela não representa imposto a pagar ou a restituir.</p>
      {payroll.exemptBreakdown && payroll.exemptBreakdown.ac4 > 0 && <p>
        A ficha inclui {formatBRL(payroll.exemptBreakdown.ac4)} de AC4 nas diárias e ajudas de custo.
        O item 4.3 do informe reúne várias verbas e não identifica a AC4 isoladamente.
      </p>}
      <ul className="divide-y divide-quantum-border">
        {result.items.map(item => <li key={item.label} className="space-y-1 py-2">
          <strong>{item.label}</strong>
          <p>Informe {item.document === null ? 'sem valor' : formatBRL(item.document)} · Ficha {item.monthly === undefined ? 'sem identificação' : formatBRL(item.monthly)}</p>
          <p>{item.difference === null ? 'Sem comparação' : item.difference === 0 ? 'Valores iguais' : 'Diferença de ' + formatBRL(item.difference)}</p>
          {item.difference !== 0 && <p className="text-quantum-fgMuted">{item.action}</p>}
        </li>)}
      </ul>
      <p>IPASGO inclui apenas rubricas classificadas como saúde com IPASGO no nome. Confira o 13º líquido à parte, pois a ficha traz o bruto.</p>
    </>}
  </div>;
}
