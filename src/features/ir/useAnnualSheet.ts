import { useState } from 'react';
import { useRhnetReader } from '../remuneracao/useRhnetReader';
import type { AnnualPayroll } from '../remuneracao/parseRhnetAnnual';

type ImportState =
  | { type: 'loading' }
  | { type: 'error'; message: string }
  | { type: 'review'; payroll: AnnualPayroll };

export function useAnnualSheet() {
  const { state, readFile, clear } = useRhnetReader();
  const [year, setYear] = useState<number | null>(null);

  function importSheet(file: File, selectedYear: number) {
    setYear(selectedYear);
    void readFile(file);
  }

  function review(): ImportState | null {
    if (state.type === 'idle' || year === null) return null;
    if (state.type === 'loading') return state;
    if (state.type === 'error') {
      return { type: 'error', message: 'Não foi possível ler a ficha. Use o PDF anual original do RHNet, com até 2 MB.' };
    }
    const doc = state.document;
    if (doc.kind !== 'annual') {
      return { type: 'error', message: 'Este é um contracheque mensal. Selecione a ficha financeira anual do RHNet.' };
    }
    if (Number(doc.preview.year) !== year) {
      return { type: 'error', message: `A ficha é de ${doc.preview.year}. Selecione esse ano na simulação ou escolha a ficha de ${year}.` };
    }
    return { type: 'review', payroll: doc.preview };
  }

  return { sheet: review(), importSheet, clear };
}
