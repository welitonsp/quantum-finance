import { useState } from 'react';
import AnnualEarningsCompositionPanel from '../remuneracao/AnnualEarningsCompositionPanel';
import AnnualTaxSummaryPanel from '../remuneracao/AnnualTaxSummaryPanel';
import { emptyEarningClassification } from '../remuneracao/annualEarningsComposition';
import { emptyIncomeTaxClassification, emptyTaxClassification } from '../remuneracao/annualTaxSummary';
import type { AnnualPayroll } from '../remuneracao/parseRhnetAnnual';
import { prefillFromPayrollSummary, type PayrollTaxPrefill } from './tax/fromPayrollSummary';

export default function PayrollReview({ payroll, onApply }: {
  payroll: AnnualPayroll;
  onApply: (prefill: PayrollTaxPrefill) => void;
}) {
  const [earnings, setEarnings] = useState(emptyEarningClassification);
  const [tax, setTax] = useState(emptyTaxClassification);
  const [income, setIncome] = useState(emptyIncomeTaxClassification);
  const [error, setError] = useState(false);
  return (
    <>
      <h2 className="text-lg font-semibold">Confira a ficha de {payroll.year}</h2>
      <p className="text-sm text-quantum-fgMuted">
        Separe o 13º e confira os rendimentos e descontos. Ao aplicar, você inicia uma nova simulação com os valores da ficha e substitui os dados digitados.
      </p>
      <AnnualEarningsCompositionPanel payroll={payroll} classification={earnings} onClassificationChange={setEarnings} />
      <AnnualTaxSummaryPanel payroll={payroll} earnings={earnings.choices}
        classification={tax} onClassificationChange={setTax} income={income} onIncomeChange={setIncome}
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
