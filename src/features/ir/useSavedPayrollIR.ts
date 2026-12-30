import { useEffect, useState } from 'react';
import { emptyEarningClassification, earningTypeOf } from '../remuneracao/annualEarningsComposition';
import {
  annualTaxSummary, emptyIncomeTaxClassification, emptyTaxClassification, incomeTaxLabels, taxDeductionLabels,
} from '../remuneracao/annualTaxSummary';
import { analyzeGoPayroll } from '../remuneracao/goPayroll';
import { PAYROLL_SAVE_ENABLED } from '../remuneracao/payrollSaveEnabled';
import { loadMonthIndex, loadSavedMonths, savedYear } from '../remuneracao/savedPayroll';
import { prefillFromPayrollSummary } from './tax/fromPayrollSummary';
import { rememberTaxSimulation } from './tax/taxChat';

async function readPayroll(uid: string, year: number, source: string | undefined, signal: AbortSignal) {
  const index = await loadMonthIndex(uid, signal);
  signal.throwIfAborted();
  const records = index.filter(month => month.reference.startsWith(year + '-'));
  const sources = new Map(records.map(month => [month.source, month.label]));
  if (!records.length) return { kind: 'empty' } as const;
  if (!source && sources.size > 1) return { kind: 'choose', sources } as const;

  const selected = records.filter(month => !source || month.source === source);
  const first = selected[0];
  if (!first) throw new Error('missing_payroll_source');
  const { payroll, present } = savedYear(await loadSavedMonths(uid, selected, signal));
  const { earnings, tax, income } = analyzeGoPayroll(payroll, {
    income: emptyIncomeTaxClassification, tax: emptyTaxClassification, earnings: emptyEarningClassification,
  });
  const summary = annualTaxSummary(payroll, earnings.choices, tax.choices, income.choices);
  const prefill = summary && prefillFromPayrollSummary({
    ...summary, savedCoverage: { months: present.size, sources: sources.size },
  });
  if (!summary || !prefill || prefill.input.calendarYear !== year) throw new Error('invalid_payroll_summary');

  // A origem fica só na tela. O consultor recebe os totais da simulação.
  const lines = payroll.rubrics.map((row, i) => {
    const category = row.nature === 'Desconto' ? taxDeductionLabels[tax.choices[i] ?? 'pending']
      : earningTypeOf(earnings.choices, i) === 'decimo' ? '13º salário'
      : incomeTaxLabels[income.choices[i] ?? 'pending'];
    return { description: row.description, category, amount: row.total };
  });
  const months = [...present].sort((a, b) => a - b);
  return { kind: 'ready', prefill, label: first.label, months, lines } as const;
}

type Result = Awaited<ReturnType<typeof readPayroll>> | { kind: 'error' | 'loading' };
export type SavedPayrollIR = Extract<Result, { kind: 'ready' }>;

// Uma leitura por simulação. A edição só começa depois da leitura ou da
// escolha manual, de modo que uma resposta atrasada nunca substitui o formulário.
export function useSavedPayrollIR(uid: string, year: number, revision: number, explicit: boolean) {
  const scope = JSON.stringify([uid, year, revision]);
  const [choice, setChoice] = useState<{ scope: string; attempt: number; source: string | null | undefined }>();
  const source = choice?.scope === scope ? choice.source : undefined;
  const request = JSON.stringify([scope, choice?.scope === scope ? choice.attempt : 0]);
  const enabled = Boolean(uid) && PAYROLL_SAVE_ENABLED && !explicit && source !== null;
  const [response, setResponse] = useState<{ request: string; result: Result }>();

  useEffect(() => {
    if (!enabled || source === null) return;
    rememberTaxSimulation(uid, null);
    const controller = new AbortController();
    const finish = (result: Result) => {
      if (!controller.signal.aborted) setResponse({ request, result });
    };
    void readPayroll(uid, year, source, controller.signal).then(finish, () => finish({ kind: 'error' }));
    return () => controller.abort();
  }, [enabled, request, uid, year, source]);

  const result: Result = !enabled ? { kind: 'empty' }
    : response?.request === request ? response.result : { kind: 'loading' };
  function select(next?: string | null) {
    setChoice(previous => ({ scope, attempt: (previous?.attempt ?? 0) + 1, source: next }));
  }
  return { result, select, noRecords: enabled && result.kind === 'empty' };
}
