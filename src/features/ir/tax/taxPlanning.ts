/**
 * Planejamento tributário do IRPF (TX01 lote 4).
 *
 * Motor puro: cada recomendação é uma comparação entre duas simulações do motor de
 * ajuste anual, com fundamento legal, economia, desembolso, benefício líquido e prazo.
 * Nada é gravado e nenhuma IA calcula. Só valores reais informados pelo usuário entram;
 * o motor nunca sugere declarar valor que não existiu.
 */
import Decimal from 'decimal.js';
import { formatBRL } from '../../../shared/types/money';
import { computeAnnualAdjustment, eligibleForPrivatePension, type AnnualInput, type AnnualResult } from './taxEngine';
import { rulesFor } from './rules2026';

export type PlanStatus = 'ELIGIBLE' | 'NO_BENEFIT' | 'NEEDS_DATA' | 'NOT_SUPPORTED';

export interface PlanReference {
  norm: string;
  provision: string;
  url: string;
}

export interface PlanRecommendation {
  id: string;
  title: string;
  status: PlanStatus;
  /** Imposto a menos no ajuste anual. */
  savingsCents: number;
  /** Dinheiro que sai do bolso para obter a economia (ex.: aporte). */
  outlayCents: number;
  /** Economia menos custos que não voltam. Aporte em previdência não é custo perdido: fica investido. */
  netBenefitCents: number;
  /** Data limite (YYYY-MM-DD) para agir, quando houver. */
  deadline: string | null;
  explanation: string;
  cautions: string[];
  references: PlanReference[];
}

/** Pessoa que pode entrar como dependente (valores do ano inteiro, só reais). */
export interface DependentCandidate {
  label: string;
  taxableIncomeCents: number;
  /** Fora do ajuste, inclusive 13º. Usado somente na triagem. */
  otherIncomeCents?: number;
  withholdingCents: number;
  officialPensionCents?: number;
  healthCents?: number;
  educationCents?: number;
}

export interface PlanningInput {
  base: AnnualInput;
  dependentCandidates?: readonly DependentCandidate[];
}

const PLANALTO_9250 = 'https://www.planalto.gov.br/ccivil_03/leis/l9250compilado.htm';
const PLANALTO_9532 = 'https://www.planalto.gov.br/ccivil_03/leis/l9532.htm';

const REF_MODALITY: PlanReference = { norm: 'Lei 9.250/1995', provision: 'art. 10 (desconto simplificado) e art. 8º (deduções)', url: PLANALTO_9250 };
const REF_DEPENDENT: PlanReference = { norm: 'Lei 9.250/1995', provision: 'art. 35 (quem pode ser dependente) e art. 8º, II, c (dedução)', url: PLANALTO_9250 };
const REF_PGBL: PlanReference = { norm: 'Lei 9.532/1997 (red. Lei 10.887/2004)', provision: 'art. 11, caput e § 5º (teto de 12% e exceção para aposentados e pensionistas)', url: PLANALTO_9532 };

function tax(r: AnnualResult): number {
  if (!r.best) throw new Error('Cenário indisponível para comparação.');
  return r.best.assessedTaxCents;
}

function money(c: number): string {
  return formatBRL(c);
}

function modalityRecommendation(result: AnnualResult): PlanRecommendation | null {
  if (!result.complete || !result.simplified) return null;
  const diff = result.simplified.assessedTaxCents - result.complete.assessedTaxCents;
  const better = diff > 0 ? 'completa' : 'simplificada';
  const savings = Math.abs(diff);
  return {
    id: 'modalidade',
    title: `Usar a declaração ${better}`,
    status: savings > 0 ? 'ELIGIBLE' : 'NO_BENEFIT',
    savingsCents: savings,
    outlayCents: 0,
    netBenefitCents: savings,
    deadline: null,
    explanation: savings > 0
      ? `Com os valores informados, a declaração ${better} gera ${money(savings)} a menos de imposto do que a outra.`
      : 'As duas declarações dão o mesmo imposto; a simplificada dispensa guardar comprovantes de deduções.',
    cautions: ['Só conte deduções que você tem como comprovar (recibos, notas, informes).'],
    references: [REF_MODALITY],
  };
}

function dependentRecommendation(base: AnnualInput, baseResult: AnnualResult, c: DependentCandidate, i: number): PlanRecommendation {
  const education = c.educationCents ?? 0;
  const baseEducation = base.educationByPersonCents ?? [];
  const dependents = base.dependents ?? 0;
  const totals = {
    taxableIncomeCents: base.taxableIncomeCents + c.taxableIncomeCents,
    otherIncomeCents: (base.otherIncomeCents ?? 0) + (c.otherIncomeCents ?? 0),
    withholdingCents: base.withholdingCents + c.withholdingCents,
    officialPensionCents: (base.officialPensionCents ?? 0) + (c.officialPensionCents ?? 0),
    healthCents: (base.healthCents ?? 0) + (c.healthCents ?? 0),
  };
  if (dependents >= 99 || !Object.values(totals).every(Number.isSafeInteger)) {
    return {
      id: `dependente-${i}`, title: 'Comparação de dependente indisponível',
      status: 'NOT_SUPPORTED', savingsCents: 0, outlayCents: 0, netBenefitCents: 0, deadline: null,
      explanation: dependents >= 99
        ? 'O simulador aceita até 99 dependentes. Não é possível incluir mais uma pessoa nesta comparação.'
        : 'A soma dos valores excede a precisão do simulador. Confira os valores informados.',
      cautions: [], references: [],
    };
  }
  // Posições: titular + dependentes já declarados; completa com zero antes de somar a nova pessoa.
  const padded = [...baseEducation, ...Array(Math.max(0, dependents + 1 - baseEducation.length)).fill(0)];
  const joint = computeAnnualAdjustment({
    ...base,
    ...totals,
    dependents: dependents + 1,
    educationByPersonCents: [...padded, education],
  });
  const separate = computeAnnualAdjustment({
    calendarYear: base.calendarYear,
    taxableIncomeCents: c.taxableIncomeCents,
    otherIncomeCents: c.otherIncomeCents ?? 0,
    withholdingCents: c.withholdingCents,
    ...(c.officialPensionCents ? { officialPensionCents: c.officialPensionCents } : {}),
    ...(c.healthCents ? { healthCents: c.healthCents } : {}),
    ...(education ? { educationByPersonCents: [education] } : {}),
  });
  if (baseResult.status !== 'complete' || joint.status !== 'complete' || separate.status !== 'complete' || !joint.best || !separate.best) {
    return {
      id: `dependente-${i}`, title: 'Comparação de dependente indisponível',
      status: 'NOT_SUPPORTED', savingsCents: 0, outlayCents: 0, netBenefitCents: 0, deadline: null,
      explanation: 'Um dos cenários não pôde ser calculado por completo. Confira os rendimentos antes de comparar.',
      cautions: [...new Set([...joint.warnings, ...separate.warnings])], references: [REF_DEPENDENT],
    };
  }
  const separateTotal = tax(baseResult) + tax(separate);
  const jointTotal = tax(joint);
  const diff = separateTotal - jointTotal;
  const include = diff > 0;
  const name = c.label.trim() || `Pessoa ${i + 1}`;
  return {
    id: `dependente-${i}`,
    title: diff === 0 ? `${name}: mesmo imposto nos dois cenários` : include ? `Declarar ${name} como dependente` : `${name}: declarar separado`,
    status: diff === 0 ? 'NO_BENEFIT' : 'ELIGIBLE',
    savingsCents: Math.abs(diff),
    outlayCents: 0,
    netBenefitCents: Math.abs(diff),
    deadline: null,
    explanation: [
      `Juntos (${name} como dependente, com os rendimentos somados aos seus): imposto ${money(jointTotal)}.`,
      `Separados (cada um na própria declaração): ${money(tax(baseResult))} + ${money(tax(separate))} = ${money(separateTotal)}.`,
      diff === 0 ? 'Não há diferença de imposto.' : `${include ? 'Juntos' : 'Separados'} pagam ${money(Math.abs(diff))} a menos no total da família.`,
    ].join(' '),
    cautions: [
      'Quem entra como dependente tem todos os rendimentos e bens declarados pelo titular.',
      'Confira se a pessoa se enquadra como dependente (cônjuge, companheiro, filho e outras hipóteses do art. 35) e se não aparece em outra declaração.',
      'Se houver MEI, separe a parcela tributável da isenta. Informe a isenta em outros rendimentos.',
    ],
    references: [REF_DEPENDENT],
  };
}

function pgblRecommendation(base: AnnualInput, baseResult: AnnualResult): PlanRecommendation | null {
  const rules = rulesFor(base.calendarYear);
  if (!rules) return null;
  const deadline = `${base.calendarYear}-12-31`;
  const eligible = eligibleForPrivatePension(base);
  const common = { id: 'pgbl', deadline, references: [REF_PGBL] };
  if (!eligible) {
    return {
      ...common, title: 'Aporte em PGBL', status: 'NEEDS_DATA', savingsCents: 0, outlayCents: 0, netBenefitCents: 0,
      explanation: 'Em Outras deduções, confirme contribuição ou recebimento de aposentadoria ou pensão do RGPS ou RPPS.',
      cautions: [],
    };
  }
  const cap = new Decimal(baseResult.taxableIncomeCents).mul(rules.annual.privatePensionCapRate).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const current = base.privatePensionCents ?? 0;
  const room = Math.max(0, cap - current);
  if (room === 0) {
    return {
      ...common, title: 'Aporte em PGBL', status: 'NO_BENEFIT', savingsCents: 0, outlayCents: 0, netBenefitCents: 0,
      explanation: `Os aportes informados já chegam ao teto de 12% (${money(cap)}).`, cautions: [],
    };
  }
  const withPgbl = computeAnnualAdjustment({ ...base, privatePensionCents: cap });
  if (!withPgbl.best) return null;
  const savings = Math.max(0, tax(baseResult) - tax(withPgbl));
  return {
    ...common,
    title: `Cenário com até ${money(room)} em PGBL até 31/12`,
    status: savings > 0 ? 'ELIGIBLE' : 'NO_BENEFIT',
    savingsCents: savings,
    outlayCents: room,
    netBenefitCents: savings,
    explanation: savings > 0
      ? `Aportando ${money(room)} (até o teto de 12% = ${money(cap)}), o imposto do ajuste cai ${money(savings)}, no modelo completo.`
      : 'Com os valores informados o aporte não reduz o imposto (por exemplo, quando a simplificada continua melhor ou o imposto já é zero).',
    cautions: [
      'O PGBL adia o imposto: no resgate, o valor todo (aportes e rendimentos) é tributado.',
      'Só faz sentido com dinheiro que pode ficar investido por muitos anos; compare taxas do plano.',
      'Vale para o PGBL; VGBL não é dedutível.',
    ],
  };
}

/** Recomendações ordenadas pelo maior benefício líquido. Ano sem regra → lista vazia. */
export function planTaxes(input: PlanningInput): PlanRecommendation[] {
  const baseResult = computeAnnualAdjustment(input.base);
  if (!baseResult.best) return [];
  const recs: PlanRecommendation[] = [];
  const modality = modalityRecommendation(baseResult);
  if (modality) recs.push(modality);
  input.dependentCandidates?.forEach((c, i) => recs.push(dependentRecommendation(input.base, baseResult, c, i)));
  const pgbl = pgblRecommendation(input.base, baseResult);
  if (pgbl) recs.push(pgbl);
  const rank = (s: PlanStatus) => (s === 'ELIGIBLE' ? 0 : s === 'NEEDS_DATA' ? 1 : 2);
  return recs.sort((x, y) => rank(x.status) - rank(y.status) || y.netBenefitCents - x.netBenefitCents);
}
