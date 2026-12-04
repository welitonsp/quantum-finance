/**
 * Data de lançamento → Date no fuso do aparelho.
 *
 * `new Date('2026-12-01')` é meia-noite **UTC**; no Brasil (UTC-3) isso ainda
 * é 30/11 às 21h, então `getMonth()`/`getDate()` jogavam o lançamento do dia
 * 1º no mês anterior (e o de todo dia no dia anterior). Para texto só com data
 * (YYYY-MM-DD), monta a data local ao meio-dia, longe da virada de dia. Data
 * com hora (ISO completo, ex.: createdAt) segue o caminho normal.
 */
const DATE_ONLY = /^(\d{4})-(\d{2})-(\d{2})$/;

export function parseTxDate(value: string | null | undefined): Date {
  const m = DATE_ONLY.exec(value ?? '');
  if (m) return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0, 0);
  return new Date(value ?? '');
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * Hoje (YYYY-MM-DD) no fuso do aparelho.
 *
 * `new Date().toISOString().slice(0, 10)` dá a data em **UTC**: no Brasil,
 * depois das 21h já é o dia seguinte. Um gasto lançado à noite ficava com a
 * data de amanhã e não entrava no saldo de hoje.
 */
export function todayLocalISO(now: Date = new Date()): string {
  return `${now.getFullYear()}-${pad2(now.getMonth() + 1)}-${pad2(now.getDate())}`;
}
