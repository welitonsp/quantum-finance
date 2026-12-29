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
      earnings: earnings.choices,
      classification: tax,
      onClassificationChange: setTax,
      income,
      onIncomeChange: setIncome,
    },
  };
}
