/**
 * IR-007b — isenção por moléstia grave, guiada e restrita (Lei 7.713/1988, art. 6º, XIV e XXI;
 * Lei 9.250/1995, art. 30). Conferido no Planalto em 17/12/2026.
 *
 * - Só proventos de aposentadoria, reforma (XIV) ou pensão (XXI). Remuneração da ativa não entra.
 * - Exige laudo pericial de serviço médico oficial (Lei 9.250, art. 30) e, para doença controlável,
 *   laudo dentro da validade.
 * - Nunca marca tudo: só os proventos que a pessoa escolhe, um a um. Não há chave global.
 * Puro: sem I/O.
 */

import type { IncomeTaxClassification } from './annualTaxSummary';

export type IncomeKind = 'retirement' | 'reform' | 'pension' | 'active';
export type IllnessAnswers = { kind: IncomeKind | null; officialReport: boolean | null; reportValid: boolean | null };

export type IllnessEligibility =
  | { eligible: true; basis: string }
  | { eligible: false; reason: string }
  | { eligible: null; next: string };

export function seriousIllnessEligibility(a: IllnessAnswers): IllnessEligibility {
  if (a.kind === null) return { eligible: null, next: 'Os proventos são de aposentadoria, reforma, pensão ou da ativa?' };
  if (a.kind === 'active') {
    return { eligible: false, reason: 'Remuneração da ativa não tem essa isenção: a lei só alcança proventos de aposentadoria, reforma (art. 6º, XIV) ou pensão (art. 6º, XXI).' };
  }
  if (a.officialReport === null) return { eligible: null, next: 'Há laudo pericial de serviço médico oficial (União, estado, DF ou município)?' };
  if (!a.officialReport) {
    return { eligible: false, reason: 'Sem laudo pericial de serviço médico oficial, a isenção não é reconhecida (Lei 9.250/1995, art. 30). Laudo particular não basta.' };
  }
  if (a.reportValid === null) return { eligible: null, next: 'O laudo estava válido no período? (para doença passível de controle, o laudo tem prazo)' };
  if (!a.reportValid) {
    return { eligible: false, reason: 'Fora da validade do laudo, os proventos voltam a ser tributáveis (Lei 9.250/1995, art. 30, § 1º).' };
  }
  const basis = a.kind === 'pension'
    ? 'Lei 7.713/1988, art. 6º, XXI, e Lei 9.250/1995, art. 30'
    : 'Lei 7.713/1988, art. 6º, XIV, e Lei 9.250/1995, art. 30';
  return { eligible: true, basis };
}

/** Marca como isentos só os proventos escolhidos. Sem elegibilidade, devolve a classificação intacta. */
export function applySeriousIllness(
  current: IncomeTaxClassification, eligibility: IllnessEligibility, chosen: readonly number[],
): IncomeTaxClassification {
  if (eligibility.eligible !== true || chosen.length === 0) return current;
  const choices = { ...current.choices };
  const suggested = new Set(current.suggested);
  for (const index of chosen) {
    if (!Number.isSafeInteger(index) || index < 0) continue;
    choices[index] = 'exempt';
    suggested.delete(index);
  }
  return { choices, suggested };
}
