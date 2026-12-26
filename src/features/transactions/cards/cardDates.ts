export const COMPETENCIA_MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** Formata competência 'YYYY-MM' para rótulo curto pt-BR (ex.: 'abr/2025'). */
export function formatCompetencia(competencia: string): string {
  const [year, month] = competencia.split('-').map(Number);
  const idx = (month ?? 1) - 1;
  return `${COMPETENCIA_MESES[idx] ?? '???'}/${year ?? ''}`;
}

/** "2026-12-15" → "15/12" (sem Date, sem fuso). */
export function formatDataFatura(iso: string): string {
  return `${formatDiaMes(iso)}/${iso.slice(0, 4)}`;
}

export function formatDiaMes(iso: string): string {
  return `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
}
