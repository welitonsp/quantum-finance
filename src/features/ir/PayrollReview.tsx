import { useState } from 'react';
import AnnualEarningsCompositionPanel from '../remuneracao/AnnualEarningsCompositionPanel';
import AnnualTaxSummaryPanel from '../remuneracao/AnnualTaxSummaryPanel';
import { useAnnualReview } from '../remuneracao/useAnnualReview';
import type { AnnualPayroll } from '../remuneracao/parseRhnetAnnual';
import { prefillFromPayrollSummary, type PayrollTaxPrefill } from './tax/fromPayrollSummary';

export default function PayrollReview({ payroll, onApply }: {
  payroll: AnnualPayroll;
  onApply: (prefill: PayrollTaxPrefill) => void;
}) {
  const { composition, summary: taxProps } = useAnnualReview(payroll);
  const [error, setError] = useState(false);
  return (
    <>
      <h2 className="text-lg font-semibold">Confira a ficha de {payroll.year}</h2>
      <p className="text-sm text-quantum-fgMuted">
        Confira os proventos pendentes, a tributação e os descontos. Ao aplicar, você inicia uma nova simulação com os valores da ficha e substitui os dados digitados.
      </p>
      <AnnualEarningsCompositionPanel payroll={payroll} {...composition} />
      <AnnualTaxSummaryPanel payroll={payroll} {...taxProps}
        actionLabel="Aplicar ficha à simulação"
        onOpenInIR={summary => {
          const next = prefillFromPayrollSummary(summary);
          if (next) onApply(next);
          else setError(true);
        }} />
      {error && <p role="alert">Confira o ano e os valores da ficha antes de continuar.</p>}
    </>
  );
}
