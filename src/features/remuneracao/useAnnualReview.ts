import { analyzeGoPayroll } from './goPayroll';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { useState } from 'react';
import { emptyEarningClassification } from './annualEarningsComposition';
import { emptyIncomeTaxClassification, emptyTaxClassification } from './annualTaxSummary';

/** Uma instância por ficha. Relatório e IR usam as mesmas escolhas de proventos. */
export function useAnnualReview() {
  const [earnings, setEarnings] = useState(emptyEarningClassification);
  const [tax, setTax] = useState(emptyTaxClassification);
  const [income, setIncome] = useState(emptyIncomeTaxClassification);

  return {
    composition: { classification: earnings, onClassificationChange: setEarnings },
    summary: {
      onAnalyzeGo(payroll: AnnualPayroll) {
        const next = analyzeGoPayroll(payroll, { earnings, income, tax });
        setEarnings(next.earnings);
        setIncome(next.income);
        setTax(next.tax);
      },
      earnings: earnings.choices,
      classification: tax,
      onClassificationChange: setTax,
      income,
      onIncomeChange: setIncome,
    },
  };
}
