/**
 * P15 · R7b — por que o líquido mudou entre duas folhas da mesma fonte.
 * Puro: sem I/O. Centavos inteiros. Os tipos de provento são reconhecidos pelo nome.
 */
import { addCentavos, type Centavos } from '../../shared/types/money';
import { foldRubric, suggestEarningType } from './annualEarningsComposition';
import { comparePayrollSnapshots } from './compareRhnetPayslips';
import type { RhnetPreview } from './readRhnetPayslip';

const GROUPS = [
  ['regular', 'Remuneração fixa'], ['benefit', 'Benefícios recorrentes'],
  ['extra', 'Rendimentos variáveis'], ['occasional', 'Pagamentos eventuais'], ['decimo', '13º salário'],
  ['other', 'Outros proventos'], ['deductions', 'Descontos'],
] as const;
type GroupKind = (typeof GROUPS)[number][0];
type Ready = Extract<ReturnType<typeof comparePayrollSnapshots>, { status: 'ready' }>;

export type NetChange = {
  delta: Centavos;
  impacts: Ready['impacts'];
  /** Soma por tipo, na ordem fixa, só os que mudaram. A soma dos grupos é o `delta`. */
  groups: { kind: GroupKind; label: string; impact: Centavos }[];
  /** Descontos da folha anterior que não aparecem na nova. */
  goneDeductions: string[];
  /** Mesmo nome com outro código. Não implica que os contratos sejam os mesmos. */
  similarDeductions: string[];
  /** Distância em meses entre as competências (1 = meses seguidos). */
  gap: number;
};

const monthNumber = (reference: string) => Number(reference.slice(0, 4)) * 12 + Number(reference.slice(5, 7));

export function explainNetChange(older: RhnetPreview, newer: RhnetPreview): NetChange | null {
  const result = comparePayrollSnapshots(older, newer);
  if (result.status !== 'ready' || result.older !== older.reference) return null;
  const kindOf = (item: Ready['impacts'][number]): GroupKind =>
    item.nature === 'Desconto' ? 'deductions' : suggestEarningType(item.description, item.code) ?? 'other';
  const groups = GROUPS.flatMap(([kind, label]) => {
    const impact = addCentavos(...result.impacts.filter(item => kindOf(item) === kind).map(item => item.impact));
    return impact === 0 ? [] : [{ kind, label, impact }];
  });
  const deductions = newer.items.filter(item => item.nature === 'Desconto');
  const kept = new Set(deductions.map(item => item.code));
  const descriptions = new Set(deductions.map(item => foldRubric(item.description)));
  const gone = new Set<string>();
  const similar = new Set<string>();
  for (const item of older.items) {
    if (item.nature !== 'Desconto' || kept.has(item.code)) continue;
    if (descriptions.has(foldRubric(item.description))) similar.add(item.description);
    else gone.add(item.description);
  }
  return {
    delta: result.delta, impacts: result.impacts, groups,
    goneDeductions: [...gone], similarDeductions: [...similar],
    gap: monthNumber(newer.reference) - monthNumber(older.reference),
  };
}
