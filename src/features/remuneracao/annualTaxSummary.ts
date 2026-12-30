import type { AnnualPayroll } from './parseRhnetAnnual';
import { annualEarningsComposition, decimoNames as decimo, earningTypeOf, isAc4, type EarningChoices } from './annualEarningsComposition';
import { formatPayrollReportMoney } from './annualPayrollReport';

export const taxDeductionTypes = [
  'withheld', 'withheldDecimo', 'officialPension', 'privatePension', 'health', 'alimony', 'other', 'pending',
] as const;
export type TaxDeductionType = (typeof taxDeductionTypes)[number];
export type TaxDeductionChoices = Readonly<Partial<Record<number, TaxDeductionType>>>;
export type TaxClassification = Readonly<{ choices: TaxDeductionChoices; suggested: ReadonlySet<number> }>;
export const emptyTaxClassification: TaxClassification = { choices: {}, suggested: new Set() };

export const taxDeductionLabels: Readonly<Record<TaxDeductionType, string>> = {
  withheld: 'Imposto retido (exceto 13º)',
  withheldDecimo: 'Imposto retido sobre o 13º',
  officialPension: 'Previdência oficial',
  privatePension: 'Previdência complementar',
  health: 'Plano ou assistência de saúde',
  alimony: 'Pensão alimentícia',
  other: 'Outros descontos',
  pending: 'Descontos a revisar',
};

export const incomeTaxTypes = ['taxable', 'exempt', 'pending'] as const;
export type IncomeTaxType = (typeof incomeTaxTypes)[number];
export type IncomeTaxChoices = Readonly<Partial<Record<number, IncomeTaxType>>>;
export type IncomeTaxClassification = Readonly<{ choices: IncomeTaxChoices; suggested: ReadonlySet<number> }>;
export const emptyIncomeTaxClassification: IncomeTaxClassification = { choices: {}, suggested: new Set() };

export const incomeTaxLabels: Readonly<Record<IncomeTaxType, string>> = {
  taxable: 'Rendimentos tributáveis (sem o 13º)',
  exempt: 'Rendimentos isentos ou não tributáveis',
  pending: 'Rendimentos a revisar',
};

export const incomeTaxTypeOf = (choices: IncomeTaxChoices, index: number): IncomeTaxType => {
  const choice = choices[index];
  return choice && incomeTaxTypes.includes(choice) ? choice : 'pending';
};

export const taxDeductionTypeOf = (choices: TaxDeductionChoices, index: number): TaxDeductionType => {
  const choice = choices[index];
  return choice && taxDeductionTypes.includes(choice) ? choice : 'pending';
};

const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().replace(/\s+/g, ' ').trim();
const withheld = /\bIRRF\b|\bI\.? ?R\.? ?R\.? ?F\b|\bIR\b|\bI\.R\.|IMPOSTO (?:DE )?RENDA/;
const alimony = /PENSAO ALIMENT|ALIMENTOS/;
const privatePension = /FUNPRESP|PREVCOM|PREV(?:IDENCIA)?\.? ?COMPLEMENTAR|PREVIDENCIA PRIVADA/;
const employerShare = /\b(?:PATROCINADOR(?:A|ES|AS)?|PATRONAL|PATRONAIS|EMPREGADOR(?:A|ES|AS)?)\b/;
const health = /IPASGO|PLANO DE SAUDE|ASSIST(?:ENCIA)? (?:MEDICA|A SAUDE|SAUDE)|\bSAUDE\b|ODONTO|UNIMED/;
const officialPension = /GOIASPREV|\bSPSM\b|PROTECAO SOCIAL|PREVIDENCIA|CONTRIB(?:UICAO)?\.? PREV|\bRPPS\b|\bINSS\b|\bPREV\b|PREVIDENCIARI/;
const association = /ASSOCIA|SINDICA/;
const other = /EMPRESTIMO|CONSIG|CARTAO|MENSALIDADE|ASSOCIA|SEGURO|SINDICA|FALTA|ADIANTAMENTO/;

const exemptIncome = /DIARIA|AJUDA DE CUSTO|INDENIZ|AUX(?:ILIO)?\.? ?-?(?:ALIMENTACAO|TRANSPORTE|FUNERAL|FARDAMENTO)|FARDAMENTO|SALARIO[ -]FAMILIA|ABONO PECUNIARIO/;
const taxableIncome = /VENCIMENTO|SUBSIDIO|\bSOLDO\b|\bSALARIO\b|ANUENIO|QUINQUENIO|TRIENIO|GRATIFICA|ADICIONAL|HORAS? EXTRA|SERVICO EXTRA|FERIAS|ABONO (?:DE )?PERMANENCIA/;

// Sugestão conservadora pelo nome do provento: só diárias, indenizações e auxílios que a
// Receita costuma tratar como isentos, e verbas de remuneração comuns como tributáveis.
export function suggestIncomeTaxType(description: string): Exclude<IncomeTaxType, 'pending'> | null {
  const name = fold(description);
  // 13º fica sem sugestão: ele é separado em "Composição dos proventos" (tributação exclusiva).
  // O nome "serviço extraordinário" não resolve a tributação da AC4 fora do perfil de Goiás.
  if (decimo.test(name) || isAc4(name)) return null;
  if (exemptIncome.test(name)) return 'exempt';
  if (taxableIncome.test(name)) return 'taxable';
  return null;
}

export function suggestIncomeTaxClassification(
  payroll: AnnualPayroll, earnings: EarningChoices, current: IncomeTaxClassification,
): IncomeTaxClassification {
  const choices: Partial<Record<number, IncomeTaxType>> = { ...current.choices };
  const suggested = new Set(current.suggested);
  payroll.rubrics.forEach((row, index) => {
    if (row.nature !== 'Provento' || earningTypeOf(earnings, index) === 'decimo') return;
    if (incomeTaxTypeOf(choices, index) !== 'pending') return;
    const type = suggestIncomeTaxType(row.description);
    if (!type) return;
    choices[index] = type;
    suggested.add(index);
  });
  return { choices, suggested };
}

// Sugestão conservadora pelo nome da rubrica de desconto; a pessoa confere antes de usar.
export function suggestTaxDeductionType(description: string): Exclude<TaxDeductionType, 'pending'> | null {
  const name = fold(description);
  // Uma reversão pode reduzir o desconto original. A pessoa precisa conferir o sentido do lançamento.
  if (/\b(?:ESTORNOS?|ESTORNAD[OA]S?|DEVOLUCAO|DEVOLUCOES|DEVOLVID[OA]S?|CANCELAMENTOS?|CANCELAD[OA]S?|REEMBOLSOS?|REEMBOLSAD[OA]S?)\b/.test(name)) return null;
  if (withheld.test(name)) return decimo.test(name) ? 'withheldDecimo' : 'withheld';
  // A descrição genérica de previdência não torna um prêmio VGBL dedutível.
  if (/VGBL|\bV\.? ?G\.? ?B\.? ?L\b|VIDA GERADOR DE BENEFICIOS? LIVRES?/.test(name)) return null;
  // A rubrica pode misturar a parcela da pessoa com a do patrocinador.
  if (employerShare.test(name) && (privatePension.test(name) || officialPension.test(name) ||
    /\bSPSM(?:-?[A-Z]{2})?\b|PROTECAO SOCIAL/.test(name))) return null;
  if (alimony.test(name)) return 'alimony';
  if (privatePension.test(name)) return 'privatePension';
  // Associação ou sindicato com "saúde" no nome: pode ser plano de saúde ou só mensalidade; a pessoa decide.
  if (association.test(name)) return health.test(name) ? null : 'other';
  if (health.test(name)) return 'health';
  if (officialPension.test(name)) return 'officialPension';
  if (other.test(name)) return 'other';
  return null;
}

export function suggestTaxClassification(payroll: AnnualPayroll, current: TaxClassification): TaxClassification {
  const choices: Partial<Record<number, TaxDeductionType>> = { ...current.choices };
  const suggested = new Set(current.suggested);
  payroll.rubrics.forEach((row, index) => {
    if (row.nature !== 'Desconto' || taxDeductionTypeOf(choices, index) !== 'pending') return;
    const type = suggestTaxDeductionType(row.description);
    if (!type) return;
    choices[index] = type;
    suggested.add(index);
  });
  return { choices, suggested };
}

/** Totais sem identificadores, somente para competências consecutivas desde janeiro. */
function forecastHistory(payroll: AnnualPayroll, earnings: EarningChoices, deductions: TaxDeductionChoices, income: IncomeTaxChoices) {
  if (payroll.months.length !== 12) return {};
  const history = [];
  for (const [i, month] of payroll.months.entries()) {
    if (month.payment === 'não liberado' || (!month.gross && !month.discounts)) {
      if (month.gross || month.discounts) return {};
      continue;
    }
    if (i !== history.length) return {};
    let gross = 0, discounts = 0, taxableIncomeCents = 0, regularCents = 0, withholdingCents = 0, officialPensionCents = 0;
    for (const [index, row] of payroll.rubrics.entries()) {
      const value = row.months[i] ?? 0;
      if (!Number.isSafeInteger(value) || value < 0) return {};
      if (!value) continue;
      if (row.nature === 'Desconto') {
        discounts += value;
        const type = taxDeductionTypeOf(deductions, index);
        if (type === 'pending') return {};
        if (type === 'withheld') withholdingCents += value;
        if (type === 'officialPension') officialPensionCents += value;
      } else {
        gross += value;
        const kind = earningTypeOf(earnings, index);
        if (kind === 'decimo') continue;
        const type = incomeTaxTypeOf(income, index);
        if (kind === 'pending' || type === 'pending') return {};
        if (type === 'taxable') {
          taxableIncomeCents += value;
          if (kind === 'regular') regularCents += value;
        }
      }
    }
    if (gross !== month.gross || discounts !== month.discounts) return {};
    history.push({ month: i + 1, taxableIncomeCents, regularCents, withholdingCents, officialPensionCents });
  }
  if (!history.length || history.length === 12) return {};
  for (const row of payroll.rubrics) {
    if (row.months.length !== 12 || row.months.some((v, i) => i >= history.length && v) ||
        row.months.reduce<bigint>((sum, v) => sum + BigInt(v ?? 0), 0n) !== BigInt(row.total)) return {};
  }
  return { forecastHistory: history };
}

export function annualTaxSummary(
  payroll: AnnualPayroll, earnings: EarningChoices, deductions: TaxDeductionChoices, incomeChoices: IncomeTaxChoices = {},
) {
  const composition = annualEarningsComposition(payroll, null, earnings);
  if (!composition) return null;
  const income = Object.fromEntries(incomeTaxTypes.map(type => [type, 0n])) as Record<IncomeTaxType, bigint>;
  const incomeRows = composition.rows.flatMap(row => {
    if (row.type === 'decimo') return [];
    const type = incomeTaxTypeOf(incomeChoices, row.index);
    income[type] += BigInt(row.value);
    return [{ index: row.index, code: row.code, description: row.description, value: row.value, type }];
  });
  const totals = Object.fromEntries(taxDeductionTypes.map(type => [type, 0n])) as Record<TaxDeductionType, bigint>;
  const rows = payroll.rubrics.flatMap((row, index) => {
    if (row.nature !== 'Desconto') return [];
    const type = taxDeductionTypeOf(deductions, index);
    totals[type] += BigInt(row.total);
    return [{ index, code: row.code, description: row.description, value: row.total, type }];
  });
  const discounts = Object.values(totals).reduce((sum, value) => sum + value, 0n);
  if (discounts !== BigInt(payroll.totals.discounts)) return null;
  const decimoTotal = composition.totals.decimo;
  if (income.taxable + income.exempt + income.pending !== composition.gross - decimoTotal) return null;
  return {
    ...forecastHistory(payroll, earnings, deductions, incomeChoices),
    year: payroll.year,
    monthsToCheck: payroll.months.flatMap((month, i) =>
      month.payment === 'não liberado' || (!month.gross && !month.discounts) ? [i + 1] : []),
    earnings: { withoutDecimo: composition.gross - decimoTotal, decimo: decimoTotal, unclassified: composition.totals.pending },
    income,
    incomeRows,
    pendingIncome: incomeRows.filter(row => row.type === 'pending' && row.value !== 0).length,
    deductions: totals,
    rows,
    pendingDeductions: rows.filter(row => row.type === 'pending' && row.value !== 0).length,
  };
}

export type AnnualTaxSummary = NonNullable<ReturnType<typeof annualTaxSummary>> & {
  savedCoverage?: { months: number; sources: number };
};

const plain = (cents: bigint) => formatPayrollReportMoney(cents).replace(/^(-?)R\$ /, '$1').replace(/\./g, '');

// Só rótulos fixos e totais: nenhuma descrição de rubrica, nome ou documento.
// Estornos podem deixar uma categoria negativa. Não converter para zero
// nem enviar ao simulador, que aceita somente valores anuais não negativos.
export function canSimulatePayroll(summary: AnnualTaxSummary) {
  return [summary.earnings.decimo, ...Object.values(summary.income), ...Object.values(summary.deductions)]
    .every(n => n >= 0n && n <= BigInt(Number.MAX_SAFE_INTEGER));
}

export function annualTaxSummaryCsv(summary: AnnualTaxSummary) {
  if (!/^20\d{2}$/.test(summary.year)) return null;
  const lines: [string, bigint][] = [
    ['Rendimentos sem o 13º', summary.earnings.withoutDecimo],
    ...incomeTaxTypes.map(type => [incomeTaxLabels[type], summary.income[type]] as [string, bigint]),
    ['13º salário', summary.earnings.decimo],
    ...taxDeductionTypes.map(type => [taxDeductionLabels[type], summary.deductions[type]] as [string, bigint]),
  ];
  return ['Ano-calendário;Item;Valor na ficha (BRL)', ...lines.map(([label, value]) => `${summary.year};${label};${plain(value)}`)]
    .join('\r\n') + '\r\n';
}
