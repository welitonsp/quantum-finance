/**
 * Regras do ajuste anual do IRPF para o ano-calendário 2025 (exercício 2026).
 *
 * Fonte única: docs/tax/RULE-REGISTRY.md. Diferenças em relação a 2026:
 * - a tabela anual soma quatro meses da tabela antiga (jan–abr) e oito da nova (mai–dez);
 * - não existe a redução da Lei 15.270/2025 nem a tributação mínima de altas rendas,
 *   que só produzem efeitos a partir de 01/01/2026 (art. 8º);
 * - o desconto simplificado tem teto de R$ 16.754,34.
 * A retenção mensal de 2025 teve duas tabelas e não é usada pelo app: fica sem suporte.
 */
import type { TaxRuleSet } from './rules2026';

const PLANALTO_9250 = 'https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm';
const PLANALTO_7713 = 'https://www.planalto.gov.br/ccivil_03/leis/l7713compilada.htm';
const PLANALTO_RIR2018 = 'https://www.planalto.gov.br/ccivil_03/_ato2015-2018/2018/decreto/D9580.htm';
const PLANALTO_9532 = 'https://www.planalto.gov.br/ccivil_03/leis/l9532.htm';
const RFB_2025 = 'https://www.gov.br/receitafederal/pt-br/assuntos/meu-imposto-de-renda/tabelas/2025';
const VERIFIED = '2026-12-23';

export const RULES_2025: TaxRuleSet = Object.freeze({
  calendarYear: 2025,
  fiscalYear: 2026,
  version: 'irpf-2025.1',
  status: 'ACTIVE',
  monthly: null,
  annual: {
    brackets: [
      { upToCents: 2_846_720, rate: '0', deductionCents: 0 },
      { upToCents: 3_391_980, rate: '0.075', deductionCents: 213_504 },
      { upToCents: 4_501_260, rate: '0.15', deductionCents: 467_903 },
      { upToCents: 5_597_616, rate: '0.225', deductionCents: 805_497 },
      { upToCents: null, rate: '0.275', deductionCents: 1_085_378 },
    ],
    reduction: null,
    simplifiedRate: '0.20',
    simplifiedCapCents: 1_675_434,
    dependentCents: 227_508,
    educationCapPerPersonCents: 356_150,
    privatePensionCapRate: '0.12',
    retirement65MonthlyExemptionCents: 190_398,
    highIncomeBlockAboveCents: null,
  },
  references: [
    { ruleId: 'irpf.2025.anual.tabela', norm: 'Lei 11.482/2007 (red. Leis 14.848/2024 e 15.191/2025)', provision: 'art. 1º, parágrafo único (soma das tabelas mensais de 2025)', url: RFB_2025, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.simplificado', norm: 'Lei 9.250/1995', provision: 'art. 10, IX', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.dependente', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, c', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.instrucao', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, b', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.deducoes', norm: 'Lei 9.250/1995', provision: 'art. 8º, II, a, d, f (saúde, previdência oficial, pensão alimentícia)', url: PLANALTO_9250, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.previdencia_complementar', norm: 'Lei 9.532/1997 (red. Lei 10.887/2004)', provision: 'art. 11, caput e § 5º', url: PLANALTO_9532, verifiedOn: '2026-12-21' },
    { ruleId: 'irpf.2025.anual.isencao65', norm: 'Lei 7.713/1988 (red. Lei 13.149/2015)', provision: 'art. 6º, XV, i (R$ 1.903,98 por mês de direito, somados no ajuste)', url: PLANALTO_7713, verifiedOn: VERIFIED },
    { ruleId: 'irpf.2025.anual.isencao65.13', norm: 'Decreto 9.580/2018 (RIR/2018)', provision: 'art. 700, IV, c/c art. 711', url: PLANALTO_RIR2018, verifiedOn: '2026-12-17' },
  ],
}) as TaxRuleSet;
