import type { AnnualPayroll } from './parseRhnetAnnual';
import {
  decimoNames, foldRubric, isAc4, suggestEarningType, type EarningClassification,
} from './annualEarningsComposition';
import {
  suggestIncomeTaxType, suggestTaxDeductionType, type AnnualTaxSummary,
  type IncomeTaxClassification, type TaxClassification,
} from './annualTaxSummary';

const reversal = /\b(?:ESTORN\w*|DEVOL\w*|CANCEL\w*|REEMBOLS\w*|RESTITU\w*|RESSARC\w*)\b/;
const benefit = /\b(?:AUX(?:ILIO)?\.?\s*-?\s*(?:ALIMENTACAO|TRANSPORTE|FARDAMENTO)|FARDAMENTO|SALARIO[ -]FAMILIA)\b/;
const allowance = /\b(?:DIARIAS?|AJUDAS? DE CUSTO)\b/;

/** A pessoa escolhe o modelo de Goiás. Nunca substitui uma escolha, inclusive "a revisar". */
export function analyzeGoPayroll(payroll: AnnualPayroll, current: {
  earnings: EarningClassification;
  income: IncomeTaxClassification;
  tax: TaxClassification;
}) {
  const earnings = { choices: { ...current.earnings.choices }, suggested: new Set(current.earnings.suggested) };
  const income = { choices: { ...current.income.choices }, suggested: new Set(current.income.suggested) };
  const tax = { choices: { ...current.tax.choices }, suggested: new Set(current.tax.suggested) };
  payroll.rubrics.forEach((row, index) => {
    const name = foldRubric(row.description);
    if (row.total < 0 || row.months.some(value => (value ?? 0) < 0) || reversal.test(name)) return;
    if (row.nature === 'Desconto') {
      if (tax.choices[index] !== undefined) return;
      const type = suggestTaxDeductionType(name);
      // Não deduzir novamente previdência ou pensão do 13º no ajuste anual.
      if (!type || (decimoNames.test(name) && type !== 'withheldDecimo')) return;
      tax.choices[index] = type;
      tax.suggested.add(index);
      return;
    }
    const ac4 = isAc4(name);
    if (ac4 && (decimoNames.test(name) || /\b(?:SUBSIDIO|SALARIO|VENCIMENTOS?|IRRF|PREVIDENCIA|SPSM)\b/.test(name))) return;
    // Benefícios fora do salário-base ficam separados da parte regular projetada.
    const kind = suggestEarningType(name) ?? (benefit.test(name) || allowance.test(name) ? 'extra' : null);
    if (kind && earnings.choices[index] === undefined) {
      earnings.choices[index] = kind;
      earnings.suggested.add(index);
    }
    if (decimoNames.test(name) || earnings.choices[index] === 'decimo' || income.choices[index] !== undefined) return;
    const type = ac4 || allowance.test(name) ? 'exempt' : suggestIncomeTaxType(name);
    if (!type) return;
    income.choices[index] = type;
    income.suggested.add(index);
  });
  return { earnings, income, tax };
}

/** O item 4.3 é agregado. A AC4 é uma parcela dele, nunca um valor adicional. */
export function splitExempt(summary: AnnualTaxSummary) {
  let ac4 = 0n, allowances = 0n, other = 0n;
  for (const row of summary.incomeRows) {
    if (row.type !== 'exempt') continue;
    const name = foldRubric(row.description);
    if (row.value < 0 || reversal.test(name)) return null;
    const value = BigInt(row.value);
    if (isAc4(name)) ac4 += value;
    if (isAc4(name) || allowance.test(name)) allowances += value;
    else other += value;
  }
  if (allowances + other !== summary.income.exempt || summary.income.exempt > BigInt(Number.MAX_SAFE_INTEGER)) return null;
  return { ac4: Number(ac4), allowances: Number(allowances), other: Number(other) };
}
