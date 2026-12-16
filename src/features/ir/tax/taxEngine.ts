/**
 * Motor determinístico do IRPF — puro, sem I/O, sem IA, sem float em dinheiro.
 *
 * Entradas e saídas em centavos inteiros. Alíquotas e coeficientes são aplicados com
 * decimal.js e arredondados ao centavo, meio para cima. As fontes oficiais não definem
 * esse arredondamento: toda fração de centavo vira um aviso na memória de cálculo
 * (docs/tax/RULE-REGISTRY.md, ponto 3).
 *
 * Fora do escopo (o resultado diz isso em vez de calcular errado): anos sem regra
 * registrada, previdência complementar (limite ainda não registrado), tributação mínima
 * de altas rendas, rendimentos recebidos acumuladamente, Carnê-Leão e exterior.
 */

import Decimal from 'decimal.js';
import { formatBRL } from '../../../shared/types/money';
import { rulesFor, type ProgressiveBracket, type ReductionRule, type TaxLegalReference, type TaxRuleSet } from './rules2026';

export type TaxStatus = 'complete' | 'partial' | 'blocked';

export interface TraceStep {
  step: string;
  ruleId: string | null;
  valueCents: number;
  detail: string;
}

interface Ctx {
  trace: TraceStep[];
  warnings: string[];
}

const money = (cents: number) => formatBRL(cents).replace(/^R\$\s?/, '');

function assertCents(name: string, value: number) {
  if (!Number.isSafeInteger(value) || value < 0) throw new RangeError(`${name} precisa ser centavos inteiros ≥ 0`);
}

function assertCount(name: string, value: number) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 99) throw new RangeError(`${name} precisa ser inteiro entre 0 e 99`);
}

/** Arredonda ao centavo (meio para cima) e avisa quando havia fração. */
function roundCents(value: Decimal, label: string, ctx: Ctx): number {
  const rounded = value.toDecimalPlaces(0, Decimal.ROUND_HALF_UP);
  if (!rounded.eq(value)) {
    ctx.warnings.push(`${label}: fração de centavo arredondada (meio para cima), regra de arredondamento não definida pela fonte oficial.`);
  }
  return rounded.toNumber();
}

function bracketFor(brackets: readonly ProgressiveBracket[], baseCents: number): ProgressiveBracket {
  const found = brackets.find(b => b.upToCents === null || baseCents <= b.upToCents);
  if (!found) throw new Error('tabela sem faixa final');
  return found;
}

function progressiveTax(brackets: readonly ProgressiveBracket[], baseCents: number, ruleId: string, ctx: Ctx): number {
  const bracket = bracketFor(brackets, baseCents);
  const tax = new Decimal(baseCents).mul(bracket.rate).minus(bracket.deductionCents);
  const cents = Math.max(0, roundCents(tax, 'Imposto pela tabela', ctx));
  ctx.trace.push({
    step: 'Imposto pela tabela progressiva', ruleId, valueCents: cents,
    detail: `${money(baseCents)} × ${new Decimal(bracket.rate).mul(100).toString().replace('.', ',')}% − ${money(bracket.deductionCents)}`,
  });
  return cents;
}

function reduction(rule: ReductionRule, incomeCents: number, taxCents: number, ruleId: string, ctx: Ctx): number {
  let raw: number;
  let detail: string;
  if (incomeCents <= rule.fullUpToCents) {
    raw = rule.maxCents;
    detail = `rendimento até ${money(rule.fullUpToCents)}: até ${money(rule.maxCents)}`;
  } else if (incomeCents <= rule.partialUpToCents) {
    raw = Math.max(0, roundCents(
      new Decimal(rule.constantCents).minus(new Decimal(rule.coefficient).mul(incomeCents)), 'Redução', ctx,
    ));
    detail = `${money(rule.constantCents)} − ${rule.coefficient.replace('.', ',')} × ${money(incomeCents)}`;
  } else {
    raw = 0;
    detail = `rendimento acima de ${money(rule.partialUpToCents)}: sem redução`;
  }
  const applied = Math.min(raw, taxCents);
  ctx.trace.push({
    step: 'Redução da Lei 15.270/2025', ruleId, valueCents: applied,
    detail: applied < raw ? `${detail}; limitada ao imposto da tabela` : detail,
  });
  return applied;
}

function referencesOf(rules: TaxRuleSet, prefix: string): TaxLegalReference[] {
  return rules.references.filter(r => r.ruleId.startsWith(prefix));
}

// ──────────────────────────────────────────────
// IRRF mensal
// ──────────────────────────────────────────────

export type DeductionMode = 'best' | 'legal' | 'simplified';

export interface MonthlyInput {
  calendarYear: number;
  /** Rendimentos tributáveis do mês, sem o 13º. */
  taxableIncomeCents: number;
  officialPensionCents?: number;
  alimonyCents?: number;
  dependents?: number;
  /** best = o maior entre deduções legais e desconto simplificado (padrão). */
  mode?: DeductionMode;
}

export interface MonthlyResult {
  calendarYear: number;
  ruleVersion: string | null;
  status: TaxStatus;
  deductionUsed: 'legal' | 'simplified' | null;
  deductionsCents: number;
  calculationBaseCents: number;
  tableTaxCents: number;
  reductionCents: number;
  taxCents: number;
  calculationTrace: TraceStep[];
  legalReferences: TaxLegalReference[];
  warnings: string[];
}

export function computeMonthlyWithholding(input: MonthlyInput): MonthlyResult {
  const official = input.officialPensionCents ?? 0;
  const alimony = input.alimonyCents ?? 0;
  const dependents = input.dependents ?? 0;
  assertCents('taxableIncomeCents', input.taxableIncomeCents);
  assertCents('officialPensionCents', official);
  assertCents('alimonyCents', alimony);
  assertCount('dependents', dependents);

  const ctx: Ctx = { trace: [], warnings: [] };
  const rules = rulesFor(input.calendarYear);
  if (!rules) {
    return {
      calendarYear: input.calendarYear, ruleVersion: null, status: 'blocked', deductionUsed: null,
      deductionsCents: 0, calculationBaseCents: 0, tableTaxCents: 0, reductionCents: 0, taxCents: 0,
      calculationTrace: [], legalReferences: [],
      warnings: [`Ano-calendário ${input.calendarYear} sem regra homologada: cálculo não suportado.`],
    };
  }
  const m = rules.monthly;
  const legal = official + alimony + dependents * m.dependentCents;
  const mode = input.mode ?? 'best';
  const useSimplified = mode === 'simplified' || (mode === 'best' && m.simplifiedDiscountCents > legal);
  const deductions = useSimplified ? m.simplifiedDiscountCents : legal;
  ctx.trace.push({
    step: useSimplified ? 'Desconto simplificado mensal' : 'Deduções legais do mês',
    ruleId: useSimplified ? 'irpf.2026.mensal.simplificado' : 'irpf.2026.mensal.dependente',
    valueCents: deductions,
    detail: useSimplified
      ? `${money(m.simplifiedDiscountCents)} (deduções legais: ${money(legal)})`
      : `previdência ${money(official)} + pensão ${money(alimony)} + ${dependents} dependente(s) × ${money(m.dependentCents)}`,
  });
  const base = Math.max(0, input.taxableIncomeCents - deductions);
  ctx.trace.push({ step: 'Base de cálculo', ruleId: null, valueCents: base, detail: `${money(input.taxableIncomeCents)} − ${money(deductions)}` });
  const tableTax = progressiveTax(m.brackets, base, 'irpf.2026.mensal.tabela', ctx);
  const red = reduction(m.reduction, input.taxableIncomeCents, tableTax, 'irpf.2026.mensal.reducao', ctx);
  const tax = tableTax - red;
  ctx.trace.push({ step: 'Imposto do mês', ruleId: null, valueCents: tax, detail: `${money(tableTax)} − ${money(red)}` });

  return {
    calendarYear: input.calendarYear, ruleVersion: rules.version, status: 'complete',
    deductionUsed: useSimplified ? 'simplified' : 'legal', deductionsCents: deductions,
    calculationBaseCents: base, tableTaxCents: tableTax, reductionCents: red, taxCents: tax,
    calculationTrace: ctx.trace, legalReferences: referencesOf(rules, 'irpf.2026.mensal'), warnings: ctx.warnings,
  };
}

// ──────────────────────────────────────────────
// Ajuste anual
// ──────────────────────────────────────────────

export interface AnnualInput {
  calendarYear: number;
  /** Rendimentos tributáveis sujeitos ao ajuste (sem 13º e sem tributação exclusiva). */
  taxableIncomeCents: number;
  /** IRRF compensável: retido sobre os tributáveis, sem o IRRF do 13º. */
  withholdingCents: number;
  /** Carnê-Leão, recolhimento complementar e outros pagamentos compensáveis. */
  prepaymentsCents?: number;
  officialPensionCents?: number;
  privatePensionCents?: number;
  /** Contribui ao regime geral ou próprio (condição da dedução da previdência complementar). Padrão: há previdência oficial informada. */
  contributesToOfficialPension?: boolean;
  healthCents?: number;
  alimonyCents?: number;
  dependents?: number;
  /** Despesas de instrução por pessoa (titular e dependentes), cada uma com o teto legal. */
  educationByPersonCents?: readonly number[];
  /** 13º e o IRRF sobre ele: tributação exclusiva, só informativos aqui. */
  exclusive?: { decimoCents: number; decimoWithholdingCents: number };
}

export interface AnnualOption {
  model: 'complete' | 'simplified';
  deductionsCents: number;
  calculationBaseCents: number;
  tableTaxCents: number;
  reductionCents: number;
  assessedTaxCents: number;
  calculationTrace: TraceStep[];
}

export interface AnnualResult {
  calendarYear: number;
  fiscalYear: number | null;
  ruleVersion: string | null;
  status: TaxStatus;
  taxableIncomeCents: number;
  best: AnnualOption | null;
  complete: AnnualOption | null;
  simplified: AnnualOption | null;
  eligibleWithholdingCents: number;
  eligiblePrepaymentsCents: number;
  projectedRefundCents: number;
  projectedTaxDueCents: number;
  exclusive: { decimoCents: number; decimoWithholdingCents: number };
  legalReferences: TaxLegalReference[];
  missingData: string[];
  warnings: string[];
}

function annualOption(
  rules: TaxRuleSet, model: AnnualOption['model'], income: number, deductions: number, deductionTrace: TraceStep[], warnings: string[],
): AnnualOption {
  const ctx: Ctx = { trace: [...deductionTrace], warnings };
  const base = Math.max(0, income - deductions);
  ctx.trace.push({ step: 'Base de cálculo', ruleId: null, valueCents: base, detail: `${money(income)} − ${money(deductions)}` });
  const tableTax = progressiveTax(rules.annual.brackets, base, 'irpf.2026.anual.tabela', ctx);
  const red = reduction(rules.annual.reduction, income, tableTax, 'irpf.2026.anual.reducao', ctx);
  const assessed = tableTax - red;
  ctx.trace.push({ step: 'Imposto devido', ruleId: null, valueCents: assessed, detail: `${money(tableTax)} − ${money(red)}` });
  return { model, deductionsCents: deductions, calculationBaseCents: base, tableTaxCents: tableTax, reductionCents: red, assessedTaxCents: assessed, calculationTrace: ctx.trace };
}

export function computeAnnualAdjustment(input: AnnualInput): AnnualResult {
  const official = input.officialPensionCents ?? 0;
  const privatePension = input.privatePensionCents ?? 0;
  const health = input.healthCents ?? 0;
  const alimony = input.alimonyCents ?? 0;
  const prepayments = input.prepaymentsCents ?? 0;
  const dependents = input.dependents ?? 0;
  const education = input.educationByPersonCents ?? [];
  const exclusive = input.exclusive ?? { decimoCents: 0, decimoWithholdingCents: 0 };
  assertCents('taxableIncomeCents', input.taxableIncomeCents);
  assertCents('withholdingCents', input.withholdingCents);
  for (const [name, v] of [['prepaymentsCents', prepayments], ['officialPensionCents', official], ['privatePensionCents', privatePension],
    ['healthCents', health], ['alimonyCents', alimony], ['decimoCents', exclusive.decimoCents],
    ['decimoWithholdingCents', exclusive.decimoWithholdingCents]] as const) assertCents(name, v);
  assertCount('dependents', dependents);
  if (education.length > dependents + 1) throw new RangeError('educationByPersonCents tem mais pessoas que titular + dependentes');
  education.forEach((v, i) => assertCents(`educationByPersonCents[${i}]`, v));

  const empty: AnnualResult = {
    calendarYear: input.calendarYear, fiscalYear: null, ruleVersion: null, status: 'blocked',
    taxableIncomeCents: input.taxableIncomeCents, best: null, complete: null, simplified: null,
    eligibleWithholdingCents: input.withholdingCents, eligiblePrepaymentsCents: prepayments,
    projectedRefundCents: 0, projectedTaxDueCents: 0, exclusive, legalReferences: [], missingData: [], warnings: [],
  };
  const rules = rulesFor(input.calendarYear);
  if (!rules) {
    return { ...empty, warnings: [`Ano-calendário ${input.calendarYear} sem regra homologada: ajuste anual não suportado.`] };
  }
  const a = rules.annual;
  const base = { ...empty, fiscalYear: rules.fiscalYear, ruleVersion: rules.version, legalReferences: referencesOf(rules, 'irpf.2026.anual') };
  if (input.taxableIncomeCents > a.highIncomeBlockAboveCents) {
    return { ...base, warnings: [`Rendimentos acima de ${money(a.highIncomeBlockAboveCents)}: a tributação mínima de altas rendas ainda não foi implementada.`] };
  }

  const warnings: string[] = [];
  const missingData: string[] = [];
  let status: TaxStatus = 'complete';
  const ctx: Ctx = { trace: [], warnings };
  let privateDeduction = 0;
  let privateDetail = '';
  if (privatePension > 0) {
    const eligible = input.contributesToOfficialPension ?? official > 0;
    if (eligible) {
      const cap = roundCents(new Decimal(input.taxableIncomeCents).mul(a.privatePensionCapRate), 'Teto da previdência complementar', ctx);
      privateDeduction = Math.min(privatePension, cap);
      privateDetail = ` + previdência complementar ${money(privateDeduction)} (teto 12% = ${money(cap)})`;
      if (privatePension > cap) warnings.push(`Previdência complementar acima do teto de 12%: deduzidos ${money(cap)} de ${money(privatePension)}.`);
    } else {
      status = 'partial';
      missingData.push('Previdência complementar só é dedutível para quem contribui ao regime geral ou próprio: informe a previdência oficial para considerar o valor.');
    }
  }

  const educationCapped = education.reduce((sum, v) => sum + Math.min(v, a.educationCapPerPersonCents), 0);
  const dependentsTotal = dependents * a.dependentCents;
  const legal = official + privateDeduction + health + alimony + dependentsTotal + educationCapped;
  const completeTrace: TraceStep[] = [{
    step: 'Deduções legais', ruleId: 'irpf.2026.anual.deducoes', valueCents: legal,
    detail: `previdência oficial ${money(official)} + saúde ${money(health)} + pensão ${money(alimony)} + ${dependents} dependente(s) × ${money(a.dependentCents)} + instrução ${money(educationCapped)} (teto ${money(a.educationCapPerPersonCents)} por pessoa)${privateDetail}`,
  }];
  const simplifiedRaw = roundCents(new Decimal(input.taxableIncomeCents).mul(a.simplifiedRate), 'Desconto simplificado', ctx);
  const simplifiedDeduction = Math.min(simplifiedRaw, a.simplifiedCapCents);
  const simplifiedTrace: TraceStep[] = [{
    step: 'Desconto simplificado', ruleId: 'irpf.2026.anual.simplificado', valueCents: simplifiedDeduction,
    detail: `20% de ${money(input.taxableIncomeCents)} = ${money(simplifiedRaw)}, teto ${money(a.simplifiedCapCents)}`,
  }];

  const complete = annualOption(rules, 'complete', input.taxableIncomeCents, legal, completeTrace, warnings);
  const simplified = annualOption(rules, 'simplified', input.taxableIncomeCents, simplifiedDeduction, simplifiedTrace, warnings);
  // Empate: a simplificada, que dispensa comprovar deduções.
  const best = complete.assessedTaxCents < simplified.assessedTaxCents ? complete : simplified;
  const credits = input.withholdingCents + prepayments;
  const balance = best.assessedTaxCents - credits;

  if (exclusive.decimoWithholdingCents > 0 || exclusive.decimoCents > 0) {
    warnings.push('13º salário é tributação exclusiva na fonte: não entra na base nem no imposto retido compensável.');
  }

  return {
    ...base, status, best, complete, simplified,
    projectedRefundCents: balance < 0 ? -balance : 0,
    projectedTaxDueCents: balance > 0 ? balance : 0,
    missingData, warnings: [...new Set(warnings)],
  };
}
