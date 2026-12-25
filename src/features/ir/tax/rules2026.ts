/**
 * Regras do IRPF para o ano-calendário 2026 (exercício 2027).
 *
 * Fonte única: docs/tax/RULE-REGISTRY.md. Cada valor aqui tem o mesmo ID, dispositivo
 * e fonte registrados lá. Mudança de valor = novo PR com fonte e vetor de teste.
 * Valores em centavos inteiros; alíquotas e coeficientes como texto decimal exato.
 */

import { RULES_2025 } from './rules2025';

export type TaxRuleStatus = 'ACTIVE';

export interface TaxLegalReference {
  ruleId: string;
  norm: string;
  provision: string;
  url: string;
  verifiedOn: string;
}

export interface ProgressiveBracket {
  /** Limite superior da faixa, em centavos; null = sem limite. */
  upToCents: number | null;
  rate: string;
  deductionCents: number;
}

export interface ReductionRule {
  /** Até este rendimento a redução zera o imposto (limitada a maxCents). */
  fullUpToCents: number;
  maxCents: number;
  /** Acima de fullUpToCents e até partialUpToCents: constantCents − coefficient × rendimento. */
  partialUpToCents: number;
  constantCents: number;
  coefficient: string;
}

export interface MonthlyRules {
  brackets: readonly ProgressiveBracket[];
  reduction: ReductionRule;
  simplifiedDiscountCents: number;
  dependentCents: number;
  /** Parcela isenta mensal de aposentadoria, reserva remunerada ou reforma a partir dos 65 anos. */
  retirement65ExemptionCents: number;
}

export interface TaxRuleSet {
  calendarYear: number;
  fiscalYear: number;
  version: string;
  status: TaxRuleStatus;
  /** null = retenção mensal do ano não suportada. */
  monthly: MonthlyRules | null;
  annual: {
    brackets: readonly ProgressiveBracket[];
    /** Redução da Lei 15.270/2025; null antes de 2026. */
    reduction: ReductionRule | null;
    simplifiedRate: string;
    simplifiedCapCents: number;
    dependentCents: number;
    educationCapPerPersonCents: number;
    /** Previdência complementar (PGBL/fundos): teto sobre os rendimentos tributáveis do ajuste. */
    privatePensionCapRate: string;
    /** Parcela isenta de 65 anos por mês de direito, somada no ajuste. */
    retirement65MonthlyExemptionCents: number;
    /** Tributação mínima de altas rendas (Lei 9.250/1995, art. 16-A); null antes de 2026. */
    minimumTax: {
      /** Só acima desta soma de rendimentos. */
      aboveCents: number;
      /** A partir daqui a alíquota é a máxima; entre os dois limites, ela sobe em linha reta desde zero. */
      fullFromCents: number;
      maxRate: string;
    } | null;
  };
  references: readonly TaxLegalReference[];
}

const PLANALTO_15270 = 'https://www.planalto.gov.br/CCivil_03/_Ato2023-2026/2025/Lei/L15270.htm';
const PLANALTO_15191 = 'https://www.planalto.gov.br/ccivil_03/_ato2023-2026/2025/lei/L15191.htm';
const PLANALTO_9250 = 'https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm';
const PLANALTO_7713 = 'https://www.planalto.gov.br/ccivil_03/leis/l7713compilada.htm';
const PLANALTO_RIR2018 = 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/D9580.htm';
const PLANALTO_9532 = 'https://www.planalto.gov.br/ccivil_03/leis/l9532.htm';
const RFB_2026 = 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2026';
const VERIFIED = '2026-12-16';

export const RULES_2026: TaxRuleSet & { monthly: MonthlyRules } = Object.freeze({
  calendarYear: 2026,
  fiscalYear: 2027,
  version: 'irpf-2026.4',
  status: 'ACTIVE',
  monthly: {
    brackets: [
      { upToCents: 242_880, rate: '0', deductionCents: 0 },
      { upToCents: 282_665, rate: '0.075', deductionCents: 18_216 },
      { upToCents: 375_105, rate: '0.15', deductionCents: 39_416 },
      { upToCents: 466_468, rate: '0.225', deductionCents: 67_549 },
      { upToCents: null, rate: '0.275', deductionCents: 90_873 },
    ],
    reduction: {
      fullUpToCents: 500_000, maxCents: 31_289,
      partialUpToCents: 735_000, constantCents: 97_862, coefficient: '0.133145',
    },
    simplifiedDiscountCents: 60_720,
    dependentCents: 18_959,
    retirement65ExemptionCents: 190_398,
  },
  annual: {
    brackets: [
      { upToCents: 2_914_560, rate: '0', deductionCents: 0 },
      { upToCents: 3_391_980, rate: '0.075', deductionCents: 218_592 },
      { upToCents: 4_501_260, rate: '0.15', deductionCents: 472_991 },
      { upToCents: 5_597_616, rate: '0.225', deductionCents: 810_585 },
      { upToCents: null, rate: '0.275', deductionCents: 1_090_466 },
    ],
    reduction: {
      fullUpToCents: 6_000_000, maxCents: 269_415,
      partialUpToCents: 8_820_000, constantCents: 842_973, coefficient: '0.095575',
    },
    simplifiedRate: '0.20',
    simplifiedCapCents: 1_764_000,
    dependentCents: 227_508,
    educationCapPerPersonCents: 356_150,
    privatePensionCapRate: '0.12',
    retirement65MonthlyExemptionCents: 190_398,
    minimumTax: { aboveCents: 60_000_000, fullFromCents: 120_000_000, maxRate: '0.10' },
  },
  references: [
    { ruleId: 'irpf.2026.mensal.tabela', norm: 'Lei 11.482/2007 (red. Lei 15.191/2025)', provision: 'art. 1º, XII', url: PLANALTO_15191, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.mensal.reducao', norm: 'Lei 9.250/1995 (incl. Lei 15.270/2025)', provision: 'art. 3º-A', url: PLANALTO_15270, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.mensal.simplificado', norm: 'Lei 9.250/1995', provision: 'art. 4º, § 2º', url: RFB_2026, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.mensal.dependente', norm: 'Lei 9.250/1995', provision: 'art. 4º, III', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.mensal.isencao65', norm: 'Lei 7.713/1988 (red. Lei 13.149/2015)', provision: 'art. 6º, XV, i (aposentadoria, pensão, reserva remunerada ou reforma; a partir do mês em que completa 65 anos)', url: PLANALTO_7713, verifiedOn: '2026-12-17' },
    { ruleId: 'irpf.2026.anual.isencao65', norm: 'Lei 7.713/1988 (red. Lei 13.149/2015)', provision: 'art. 6º, XV, i (R$ 1.903,98 por mês de direito, somados no ajuste)', url: PLANALTO_7713, verifiedOn: '2026-12-17' },
    { ruleId: 'irpf.2026.anual.isencao65.13', norm: 'Decreto 9.580/2018 (RIR/2018)', provision: 'art. 700, IV, c/c art. 711 (no 13º, tributado à parte, admite-se a parcela isenta de aposentadoria, pensão, reserva remunerada ou reforma a partir do mês dos 65 anos; também IN RFB 1.500/2014, art. 13, § 6º, II)', url: PLANALTO_RIR2018, verifiedOn: '2026-12-17' },
    { ruleId: 'irpf.2026.anual.tabela', norm: 'Lei 11.482/2007', provision: 'art. 1º, parágrafo único', url: RFB_2026, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.minimo', norm: 'Lei 9.250/1995 (incl. Lei 15.270/2025)', provision: 'art. 16-A (tributação mínima de altas rendas)', url: PLANALTO_15270, verifiedOn: '2026-12-25' },
    { ruleId: 'irpf.2026.anual.reducao', norm: 'Lei 9.250/1995 (incl. Lei 15.270/2025)', provision: 'art. 11-A', url: PLANALTO_15270, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.simplificado', norm: 'Lei 9.250/1995 (red. Lei 15.270/2025)', provision: 'art. 10, X', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.dependente', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, c', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.instrucao', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, b', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.deducoes', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, a, d, f (saúde, previdência oficial, pensão alimentícia)', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2026.anual.previdencia_complementar', norm: 'Lei 9.532/1997 (red. Lei 10.887/2004)', provision: 'art. 11, caput e § 5º (12% dos tributáveis do ajuste, dispensa de contribuição para aposentados e pensionistas do RGPS/RPPS)', url: PLANALTO_9532, verifiedOn: '2026-12-21' },
  ],
}) as TaxRuleSet & { monthly: MonthlyRules };

export const DEFAULT_IR_CALENDAR_YEAR = 2026;

const RULES_BY_YEAR: Readonly<Record<number, TaxRuleSet>> = { 2025: RULES_2025, 2026: RULES_2026 };

/**
 * Anos oferecidos na simulação. 2027 aparece para explicar por que ainda não há cálculo:
 * a Receita não publicou a tabela, e repetir a de 2026 seria presumir que nada mudou.
 */
export const IR_CALENDAR_YEARS: readonly number[] = [2027, 2026, 2025];

/** Última conferência da lista de tabelas da Receita, sem a de 2027 (dd/mm/aaaa). */
export const RULES_CHECKED_ON = '25/12/2026';

/** Regra homologada do ano-calendário, ou null quando o ano não é suportado. */
export function rulesFor(calendarYear: number): TaxRuleSet | null {
  return RULES_BY_YEAR[calendarYear] ?? null;
}
