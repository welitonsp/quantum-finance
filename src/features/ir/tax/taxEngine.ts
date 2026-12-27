/**
 * Motor determinístico do IRPF — puro, sem I/O, sem IA, sem float em dinheiro.
 *
 * Entradas e saídas em centavos inteiros. Alíquotas e coeficientes são aplicados com
 * decimal.js e arredondados ao centavo, meio para cima. As fontes oficiais não definem
 * esse arredondamento: toda fração de centavo vira um aviso na memória de cálculo
 * (docs/tax/RULE-REGISTRY.md, ponto 3).
 *
 * Fora do escopo (o resultado diz isso em vez de calcular errado): anos sem regra
 * registrada, redutor da empresa pagadora de dividendos (art. 16-B), rendimentos
 * recebidos acumuladamente, Carnê-Leão e exterior.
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
  /**
   * Parte de taxableIncomeCents que é provento de aposentadoria, pensão, reserva remunerada
   * ou reforma de quem já completou 65 anos (Lei 7.713/1988, art. 6º, XV). Só essa parte
   * recebe a parcela isenta; salário da ativa não. Padrão: 0.
   */
  retirement65IncomeCents?: number;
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
  const retirement65 = input.retirement65IncomeCents ?? 0;
  assertCents('taxableIncomeCents', input.taxableIncomeCents);
  assertCents('officialPensionCents', official);
  assertCents('alimonyCents', alimony);
  assertCount('dependents', dependents);
  assertCents('retirement65IncomeCents', retirement65);
  if (retirement65 > input.taxableIncomeCents) throw new RangeError('retirement65IncomeCents não pode passar de taxableIncomeCents');

  const ctx: Ctx = { trace: [], warnings: [] };
  const rules = rulesFor(input.calendarYear);
  if (!rules?.monthly) {
    return {
      calendarYear: input.calendarYear, ruleVersion: null, status: 'blocked', deductionUsed: null,
      deductionsCents: 0, calculationBaseCents: 0, tableTaxCents: 0, reductionCents: 0, taxCents: 0,
      calculationTrace: [], legalReferences: [],
      warnings: [`Ano-calendário ${input.calendarYear} sem regra mensal homologada: cálculo não suportado.`],
    };
  }
  const m = rules.monthly;
  const exempt65 = Math.min(retirement65, m.retirement65ExemptionCents);
  const taxableIncome = input.taxableIncomeCents - exempt65;
  if (exempt65 > 0) {
    ctx.trace.push({
      step: 'Parcela isenta (65 anos ou mais)', ruleId: 'irpf.2026.mensal.isencao65', valueCents: exempt65,
      detail: `menor entre proventos elegíveis ${money(retirement65)} e ${money(m.retirement65ExemptionCents)}`,
    });
  }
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
  const base = Math.max(0, taxableIncome - deductions);
  ctx.trace.push({ step: 'Base de cálculo', ruleId: null, valueCents: base, detail: `${money(taxableIncome)} − ${money(deductions)}` });
  const tableTax = progressiveTax(m.brackets, base, 'irpf.2026.mensal.tabela', ctx);
  const red = reduction(m.reduction, taxableIncome, tableTax, 'irpf.2026.mensal.reducao', ctx);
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
  /** Somente para a triagem de altas rendas. Não entram na base progressiva. */
  otherIncomeCents?: number;
  unclassifiedIncomeCents?: number;
  calendarYear: number;
  /** Rendimentos tributáveis sujeitos ao ajuste (sem 13º e sem tributação exclusiva). */
  taxableIncomeCents: number;
  /** IRRF compensável: retido sobre os tributáveis, sem o IRRF do 13º. */
  withholdingCents: number;
  /** Carnê-Leão, recolhimento complementar e outros pagamentos compensáveis. */
  prepaymentsCents?: number;
  officialPensionCents?: number;
  privatePensionCents?: number;
  /** O titular confirmou contribuição ao RGPS ou RPPS, observado o mínimo exigido. O valor da rubrica não confirma a elegibilidade. */
  contributesToOfficialPension?: boolean;
  /** Aposentadoria ou pensão concedida pelo RGPS/RPPS. Não inferir de idade ou reserva militar. */
  receivesOfficialRetirementOrPension?: boolean;
  healthCents?: number;
  alimonyCents?: number;
  dependents?: number;
  /** Despesas de instrução por pessoa (titular e dependentes), cada uma com o teto legal. */
  educationByPersonCents?: readonly number[];
  /** 13º e o IRRF sobre ele: tributação exclusiva, só informativos aqui. */
  exclusive?: { decimoCents: number; decimoWithholdingCents: number };
  /**
   * Proventos de aposentadoria, pensão, reserva remunerada ou reforma recebidos a partir do
   * mês dos 65 anos (sem o 13º) e quantos meses do ano tiveram esse direito. A parcela isenta é
   * o menor entre os proventos e meses × R$ 1.903,98 (Lei 7.713/1988, art. 6º, XV, i).
   * `decimoCents`: parte do 13º que vem desses proventos; tem parcela isenta própria de até
   * R$ 1.903,98 (RIR/2018, art. 700, IV, c/c art. 711), só informativa: o 13º é exclusivo na fonte.
   */
  retirement65?: { incomeCents: number; months: number; decimoCents?: number };
  /**
   * Conferência da pessoa para a tributação mínima (Lei 9.250/1995, art. 16-A). Sem ela, rendimentos
   * acima do limite bloqueiam o cálculo: o app não sabe sozinho o que a lei deixa fora da base.
   */
  highIncome?: {
    /** Parte de otherIncomeCents que o § 1º deixa fora (poupança, LCI/LCA, herança, ganho de capital…). */
    excludedIncomeCents: number;
    /** IR pago só na fonte ou em definitivo sobre os outros rendimentos da base (§ 3º, II a IV), sem o do 13º. */
    definitiveTaxCents: number;
    /** Retenção de 10% sobre dividendos (art. 6º-A), antecipação do imposto mínimo (§ 5º). */
    dividendWithholdingCents: number;
  };
}

export interface MinimumTax {
  baseCents: number;
  /** Alíquota em %, exata, como texto decimal. */
  ratePercent: string;
  /** Alíquota × base, antes dos abatimentos. */
  grossCents: number;
  /** O que falta além do imposto do ajuste e do pago em definitivo; nunca negativo. */
  additionalCents: number;
  /** additional − retenção de 10% sobre dividendos: entra no saldo; negativo abate. */
  balanceCents: number;
}

export interface AnnualOption {
  model: 'complete' | 'simplified';
  deductionsCents: number;
  calculationBaseCents: number;
  tableTaxCents: number;
  reductionCents: number;
  assessedTaxCents: number;
  /** null quando os rendimentos não passam do limite de altas rendas. */
  minimumTax: MinimumTax | null;
  calculationTrace: TraceStep[];
}

export function eligibleForPrivatePension(input: AnnualInput): boolean {
  return input.receivesOfficialRetirementOrPension === true ||
    input.contributesToOfficialPension === true;
}

export interface AnnualResult {
  calendarYear: number;
  fiscalYear: number | null;
  ruleVersion: string | null;
  status: TaxStatus;
  /** Tributáveis do ajuste, já sem a parcela isenta de 65 anos (igual à entrada quando não há retirement65). */
  taxableIncomeCents: number;
  best: AnnualOption | null;
  complete: AnnualOption | null;
  simplified: AnnualOption | null;
  eligibleWithholdingCents: number;
  eligiblePrepaymentsCents: number;
  /** Valores declarados para conferência. A presença não implica crédito no saldo. */
  highIncomeReview?: NonNullable<AnnualInput['highIncome']>;
  projectedRefundCents: number;
  projectedTaxDueCents: number;
  exclusive: { decimoCents: number; decimoWithholdingCents: number };
  /**
   * Parcela isenta de 65 anos: a do ajuste (fora dos tributáveis) e a do 13º (informativa).
   * A soma é o que vai em "Rendimentos isentos" da declaração.
   */
  retirement65Exempt: { annualCents: number; decimoCents: number; totalCents: number };
  legalReferences: TaxLegalReference[];
  missingData: string[];
  warnings: string[];
}

const annualRuleId = (rules: TaxRuleSet, rule: string) => `irpf.${rules.calendarYear}.anual.${rule}`;

function annualOption(
  rules: TaxRuleSet, model: AnnualOption['model'], income: number, deductions: number, deductionTrace: TraceStep[], warnings: string[],
): AnnualOption {
  const ctx: Ctx = { trace: [...deductionTrace], warnings };
  const base = Math.max(0, income - deductions);
  const id = (rule: string) => annualRuleId(rules, rule);
  ctx.trace.push({ step: 'Base de cálculo', ruleId: null, valueCents: base, detail: `${money(income)} − ${money(deductions)}` });
  const tableTax = progressiveTax(rules.annual.brackets, base, id('tabela'), ctx);
  const red = rules.annual.reduction ? reduction(rules.annual.reduction, income, tableTax, id('reducao'), ctx) : 0;
  const assessed = tableTax - red;
  ctx.trace.push({ step: 'Imposto devido', ruleId: null, valueCents: assessed, detail: rules.annual.reduction ? `${money(tableTax)} − ${money(red)}` : 'igual ao imposto da tabela' });
  return { model, deductionsCents: deductions, calculationBaseCents: base, tableTaxCents: tableTax, reductionCents: red, assessedTaxCents: assessed, minimumTax: null, calculationTrace: ctx.trace };
}

/** Art. 16-A, §§ 2º a 6º, sobre uma das modalidades. `definitiveCents` inclui o IRRF do 13º. */
function withMinimumTax(
  rules: TaxRuleSet, option: AnnualOption, baseCents: number, definitiveCents: number, dividendCents: number, warnings: string[],
): AnnualOption {
  const rule = rules.annual.minimumTax!;
  const ctx: Ctx = { trace: [...option.calculationTrace], warnings };
  const ruleId = annualRuleId(rules, 'minimo');
  // Base ÷ 60.000 − 10, em %, é a mesma reta escrita pelos limites da lei.
  const share = Decimal.min(1, Decimal.max(0, new Decimal(baseCents).minus(rule.aboveCents).div(rule.fullFromCents - rule.aboveCents)));
  const percent = share.mul(rule.maxRate).mul(100);
  const gross = roundCents(
    // Multiplica antes de dividir: a alíquota pode ser dízima.
    share.eq(1) ? new Decimal(baseCents).mul(rule.maxRate)
      : new Decimal(baseCents).mul(Decimal.max(0, baseCents - rule.aboveCents)).mul(rule.maxRate).div(rule.fullFromCents - rule.aboveCents),
    'Imposto mínimo', ctx,
  );
  const additional = Math.max(0, gross - option.assessedTaxCents - definitiveCents);
  const balance = additional - dividendCents;
  // Se a taxa exibida perder precisão, mostre a fração usada no cálculo.
  const rate = percent.eq(percent.toDecimalPlaces(4))
    ? percent.toString().replace('.', ',') + '%'
    : new Decimal(rule.maxRate).mul(100).toString().replace('.', ',') + '% × ('
      + money(baseCents) + ' − ' + money(rule.aboveCents) + ') ÷ ' + money(rule.fullFromCents - rule.aboveCents);
  ctx.trace.push(
    { step: 'Base da tributação mínima', ruleId, valueCents: baseCents, detail: 'todos os rendimentos do ano, menos os que a lei deixa fora' },
    { step: 'Imposto mínimo', ruleId, valueCents: gross, detail: `${money(baseCents)} × ${rate}` },
    { step: 'Complemento do imposto mínimo', ruleId, valueCents: additional,
      detail: `${money(gross)} − ajuste ${money(option.assessedTaxCents)} − pago em definitivo ${money(definitiveCents)}, nunca abaixo de zero` },
  );
  return { ...option, calculationTrace: ctx.trace,
    minimumTax: { baseCents, ratePercent: percent.toString(), grossCents: gross, additionalCents: additional, balanceCents: balance } };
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
  const retirement65 = input.retirement65 ?? { incomeCents: 0, months: 0 };
  assertCents('taxableIncomeCents', input.taxableIncomeCents);
  assertCents('withholdingCents', input.withholdingCents);
  for (const [name, v] of [['prepaymentsCents', prepayments], ['officialPensionCents', official], ['privatePensionCents', privatePension],
    ['healthCents', health], ['alimonyCents', alimony], ['decimoCents', exclusive.decimoCents],
    ['decimoWithholdingCents', exclusive.decimoWithholdingCents]] as const) assertCents(name, v);
  assertCount('dependents', dependents);
  if (education.length > dependents + 1) throw new RangeError('educationByPersonCents tem mais pessoas que titular + dependentes');
  education.forEach((v, i) => assertCents(`educationByPersonCents[${i}]`, v));
  assertCents('retirement65.incomeCents', retirement65.incomeCents);
  if (!Number.isSafeInteger(retirement65.months) || retirement65.months < 0 || retirement65.months > 12) throw new RangeError('retirement65.months precisa ser inteiro entre 0 e 12');
  if (retirement65.incomeCents > input.taxableIncomeCents) throw new RangeError('retirement65.incomeCents não pode passar de taxableIncomeCents');
  const decimo65 = retirement65.decimoCents ?? 0;
  assertCents('retirement65.decimoCents', decimo65);
  if (decimo65 > exclusive.decimoCents) throw new RangeError('retirement65.decimoCents não pode passar de exclusive.decimoCents');

  const empty: AnnualResult = {
    calendarYear: input.calendarYear, fiscalYear: null, ruleVersion: null, status: 'blocked',
    taxableIncomeCents: input.taxableIncomeCents, best: null, complete: null, simplified: null,
    eligibleWithholdingCents: input.withholdingCents, eligiblePrepaymentsCents: prepayments,
    projectedRefundCents: 0, projectedTaxDueCents: 0, exclusive,
    retirement65Exempt: { annualCents: 0, decimoCents: 0, totalCents: 0 }, legalReferences: [], missingData: [], warnings: [],
  };
  const rules = rulesFor(input.calendarYear);
  if (!rules) {
    return { ...empty, warnings: [`Ano-calendário ${input.calendarYear} sem regra homologada: ajuste anual não suportado.`] };
  }
  const a = rules.annual;
  const base = { ...empty, fiscalYear: rules.fiscalYear, ruleVersion: rules.version, legalReferences: referencesOf(rules, `irpf.${rules.calendarYear}.anual`) };
  const exempt65 = Math.min(retirement65.incomeCents, retirement65.months * a.retirement65MonthlyExemptionCents);
  const taxableIncome = input.taxableIncomeCents - exempt65;
  // 13º: uma parcela de até R$ 1.903,98, só para quem já tinha o direito no ano (meses ≥ 1).
  const exempt65Decimo = retirement65.months > 0 ? Math.min(decimo65, a.retirement65MonthlyExemptionCents) : 0;
  const retirement65Exempt = { annualCents: exempt65, decimoCents: exempt65Decimo, totalCents: exempt65 + exempt65Decimo };
  // Altas rendas usam o valor bruto de propósito: a tributação mínima da
  // Lei 15.270/2025 olha os rendimentos totais, isentos inclusive.
  const other = input.otherIncomeCents ?? 0;
  const pending = input.unclassifiedIncomeCents ?? 0;
  assertCents('otherIncomeCents', other);
  assertCents('unclassifiedIncomeCents', pending);
  const highIncome = input.highIncome;
  if (highIncome) {
    assertCents('highIncome.excludedIncomeCents', highIncome.excludedIncomeCents);
    assertCents('highIncome.definitiveTaxCents', highIncome.definitiveTaxCents);
    assertCents('highIncome.dividendWithholdingCents', highIncome.dividendWithholdingCents);
    if (highIncome.excludedIncomeCents > other) throw new RangeError('highIncome.excludedIncomeCents não pode passar de otherIncomeCents');
  }
  const gross = BigInt(input.taxableIncomeCents) + BigInt(exclusive.decimoCents) + BigInt(other) + BigInt(pending);
  const minimumRule = a.minimumTax;
  const highIncomeYear = minimumRule !== null && gross > BigInt(minimumRule.aboveCents);
  if (highIncomeYear && (!highIncome || gross > BigInt(Number.MAX_SAFE_INTEGER))) {
    return { ...base, warnings: [`Rendimentos acima de ${money(minimumRule.aboveCents)}: pode haver tributação mínima de altas rendas (art. 16-A da Lei 9.250/1995). Confira o que a lei deixa fora da conta para calcular. O bloqueio não indica imposto adicional devido.`] };
  }

  const warnings: string[] = [];
  const missingData: string[] = [];
  let status: TaxStatus = 'complete';
  const ctx: Ctx = { trace: [], warnings };
  let privateDeduction = 0;
  let privateDetail = '';
  if (privatePension > 0) {
    const eligible = eligibleForPrivatePension(input);
    if (eligible) {
      const cap = roundCents(new Decimal(taxableIncome).mul(a.privatePensionCapRate), 'Teto da previdência complementar', ctx);
      privateDeduction = Math.min(privatePension, cap);
      privateDetail = ` + previdência complementar ${money(privateDeduction)} (teto 12% = ${money(cap)})`;
      if (privatePension > cap) warnings.push(`Previdência complementar acima do teto de 12%: deduzidos ${money(cap)} de ${money(privatePension)}.`);
    } else {
      status = 'partial';
      missingData.push('Confirme contribuição que atende ao mínimo ou recebimento de aposentadoria ou pensão do RGPS ou RPPS para considerar o PGBL/FAPI.');
    }
  }

  const educationCapped = education.reduce((sum, v) => sum + Math.min(v, a.educationCapPerPersonCents), 0);
  const dependentsTotal = dependents * a.dependentCents;
  const legal = official + privateDeduction + health + alimony + dependentsTotal + educationCapped;
  const exemptTrace: TraceStep[] = exempt65 > 0 ? [{
    step: 'Parcela isenta (65 anos ou mais)', ruleId: annualRuleId(rules, 'isencao65'), valueCents: exempt65,
    detail: `menor entre proventos elegíveis ${money(retirement65.incomeCents)} e ${retirement65.months} × ${money(a.retirement65MonthlyExemptionCents)}; fica fora dos tributáveis`,
  }] : [];
  const completeTrace: TraceStep[] = [...exemptTrace, {
    step: 'Deduções legais', ruleId: annualRuleId(rules, 'deducoes'), valueCents: legal,
    detail: `previdência oficial ${money(official)} + saúde ${money(health)} + pensão ${money(alimony)} + ${dependents} dependente(s) × ${money(a.dependentCents)} + instrução ${money(educationCapped)} (teto ${money(a.educationCapPerPersonCents)} por pessoa)${privateDetail}`,
  }];
  const simplifiedRaw = roundCents(new Decimal(taxableIncome).mul(a.simplifiedRate), 'Desconto simplificado', ctx);
  const simplifiedDeduction = Math.min(simplifiedRaw, a.simplifiedCapCents);
  const simplifiedTrace: TraceStep[] = [...exemptTrace, {
    step: 'Desconto simplificado', ruleId: annualRuleId(rules, 'simplificado'), valueCents: simplifiedDeduction,
    detail: `20% de ${money(taxableIncome)} = ${money(simplifiedRaw)}, teto ${money(a.simplifiedCapCents)}`,
  }];

  let complete = annualOption(rules, 'complete', taxableIncome, legal, completeTrace, warnings);
  let simplified = annualOption(rules, 'simplified', taxableIncome, simplifiedDeduction, simplifiedTrace, warnings);
  const minimumBase = highIncome ? Number(gross) - highIncome.excludedIncomeCents : 0;
  if (highIncomeYear && highIncome && minimumRule && minimumBase > minimumRule.aboveCents) {
    const definitive = exclusive.decimoWithholdingCents + highIncome.definitiveTaxCents;
    complete = withMinimumTax(rules, complete, minimumBase, definitive, highIncome.dividendWithholdingCents, warnings);
    simplified = withMinimumTax(rules, simplified, minimumBase, definitive, highIncome.dividendWithholdingCents, warnings);
    status = 'partial';
    missingData.push('Tributação mínima de altas rendas: estimativa parcial. Confira os créditos e o redutor no programa da Receita.');
    if (pending > 0) missingData.push('Há proventos da ficha a classificar somados à base da tributação mínima.');
    warnings.push('O redutor de lucros e dividendos (art. 16-B da Lei 9.250/1995) não é calculado: ele depende dos balanços da empresa e pode diminuir o imposto mínimo.');
  } else if (highIncome && highIncome.dividendWithholdingCents > 0) {
    status = 'partial';
    missingData.push('Retenção de 10% sobre dividendos informada sem imposto mínimo: confira a restituição no programa da Receita. Ela não entrou no saldo.');
  }
  // Empate: a simplificada, que dispensa comprovar deduções.
  const total = (option: AnnualOption) => option.assessedTaxCents + (option.minimumTax?.additionalCents ?? 0);
  const best = total(complete) < total(simplified) ? complete : simplified;
  if (best.minimumTax && best.minimumTax.balanceCents < 0) {
    warnings.push('A retenção de 10% sobre dividendos passa do complemento devido. A sobra foi abatida do saldo estimado conforme o art. 16-A, §§ 5º e 6º. Confira o resultado no programa da Receita.');
  }
  const credits = input.withholdingCents + prepayments;
  const balance = best.assessedTaxCents + (best.minimumTax?.balanceCents ?? 0) - credits;

  if (exclusive.decimoWithholdingCents > 0 || exclusive.decimoCents > 0) {
    warnings.push('13º salário é tributação exclusiva na fonte: não entra na base nem no imposto retido compensável.');
  }

  if (exempt65Decimo > 0) {
    warnings.push(`13º: parcela isenta de 65 anos de ${money(exempt65Decimo)} (RIR/2018, art. 700, IV, c/c art. 711). Ela não muda o ajuste; na declaração, entra em rendimentos isentos junto com a parcela anual, total ${money(retirement65Exempt.totalCents)}.`);
  }
  if (decimo65 > 0 && retirement65.months === 0) {
    warnings.push('13º de aposentadoria informado sem meses de direito aos 65 anos: nenhuma parcela isenta aplicada a ele.');
  }

  return {
    ...base, status, best, complete, simplified, taxableIncomeCents: taxableIncome, retirement65Exempt,
    ...(highIncome ? { highIncomeReview: {
      excludedIncomeCents: highIncome.excludedIncomeCents,
      definitiveTaxCents: highIncome.definitiveTaxCents,
      dividendWithholdingCents: highIncome.dividendWithholdingCents,
    } } : {}),
    projectedRefundCents: balance < 0 ? -balance : 0,
    projectedTaxDueCents: balance > 0 ? balance : 0,
    missingData, warnings: [...new Set(warnings)],
  };
}
