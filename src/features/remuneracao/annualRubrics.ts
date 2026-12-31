import { proventoLabel } from './annualEarningsComposition';
import type { AnnualPayroll } from './parseRhnetAnnual';

type Rubric = AnnualPayroll['rubrics'][number];
type Row = { key: string; r: Rubric };

/** Filtra apenas a visualização. O índice original distingue códigos repetidos. */
export function groupAnnualRubrics(rows: AnnualPayroll['rubrics'], query: string, hideEmpty: boolean) {
  const needle = query.trim().toLocaleLowerCase('pt-BR');
  const groups: Record<Rubric['nature'], Row[]> = { Provento: [], Desconto: [] };
  rows.forEach((r, index) => {
    if (hideEmpty && r.months.every(value => value === null || value === undefined)) return;
    if (needle && !r.code.includes(needle) && !proventoLabel(r).toLocaleLowerCase('pt-BR').includes(needle)) return;
    groups[r.nature].push({ r, key: `${r.nature}:${r.code}:${index}` });
  });
  return groups;
}
