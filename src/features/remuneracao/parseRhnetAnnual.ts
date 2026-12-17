import { parseImportedMoneyToCentavos } from '../../shared/lib/importMoneyParser';
import type { Centavos } from '../../shared/types/money';
import type { Cell } from './readRhnetPayslip';

export const annualMonths = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'] as const;
const headers = [...annualMonths.map(m => m.toUpperCase()), 'TOTAL'];
const fold = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase().trim();
const money = /^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/;
const privateText = /\b(?:CPF|PIS|PASEP|MATR[IÍ]CULA|NOME SERVIDOR|IDENTIDADE|NASCIMENTO)\b/i;
const totalLabels = ['TOTAL PROVENTOS', 'TOTAL DESCONTOS', 'TOTAL LIQUIDO'];
type AnnualRubric = {
  code: string;
  description: string;
  nature: 'Provento' | 'Desconto';
  months: (Centavos | null)[];
  total: Centavos;
};
type AnnualTotals = { gross: Centavos; discounts: Centavos; net: Centavos };
type MonthTotals = AnnualTotals & { payment: 'liberado' | 'não liberado' | null };
export type AnnualPayroll = {
  year: string;
  rubrics: AnnualRubric[];
  months: MonthTotals[];
  totals: AnnualTotals;
};

function grouped(cells: Cell[]) {
  const rows: Cell[][] = [];
  for (const cell of [...cells].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const last = rows[rows.length - 1];
    if (last && Math.abs(last[0]!.y - cell.y) <= 2) last.push(cell);
    else rows.push([cell]);
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x));
}

const right = (c: Cell) => c.x + (c.width ?? 0);
const sum = (values: (Centavos | null)[]) => values.reduce<bigint>((acc, value) => acc + BigInt(value ?? 0), 0n);
export const isRhnetAnnual = (pages: Cell[][]) => pages.some(page => grouped(page).some(row =>
  /(?:^|\s)FICHA FINANCEIRA ANUAL(?:\s|$)/.test(fold(row.map(c => c.text).join(' '))),
));

export function parseRhnetAnnual(pages: Cell[][]): AnnualPayroll | null {
  if (pages.length !== 1 || !isRhnetAnnual(pages)) return null;
  const rows = grouped(pages[0]!);
  const headerIndexes = rows.flatMap((row, i) => {
    const found = row.filter(c => headers.includes(fold(c.text)));
    return found.length === headers.length && found.every((c, j) => fold(c.text) === headers[j]) &&
      row.some(c => /(?:^|\s)CODIGO(?:\s|$)/.test(fold(c.text))) ? [i] : [];
  });
  if (headerIndexes.length !== 1) return null;
  const hi = headerIndexes[0]!;
  const head = rows[hi]!.filter(c => headers.includes(fold(c.text)));
  const years = new Set<string>();
  for (const row of rows.slice(0, hi)) for (const [i, cell] of row.entries()) {
    const r = /^REFERENCIA\s*:?\s*(20\d{2})?$/.exec(fold(cell.text));
    if (!r) continue;
    const yr = r[1] ?? row[i + 1]?.text;
    if (yr && /^20\d{2}$/.test(yr)) years.add(yr);
  }
  if (years.size !== 1) return null;

  // As cifras são alinhadas à direita; os cabeçalhos validam a ordem das 13 colunas.
  const numberTokens = (c: Cell) => {
    const tokens = c.text.split(/\s+/);
    return tokens.every(t => money.test(t)) ? tokens : null;
  };
  const isAmount = (c: Cell) => numberTokens(c) !== null;
  const labelOf = (row: Cell[]) => fold(row.filter(c => c.x < head[0]!.x - 15 && !isAmount(c)).map(c => c.text).join(' '));
  const totalsAt = totalLabels.map(label => rows.flatMap((row, i) => i > hi && labelOf(row) === label ? [i] : []));
  if (!totalsAt.every(x => x.length === 1)) return null;
  const [gi, di, ni] = totalsAt.map(x => x[0]!) as [number, number, number];
  if (!(hi < gi && gi < di && di + 1 === ni)) return null;
  // O pdf.js pode reunir duas cifras adjacentes em um item. Os 13
  // totais do bruto permitem ancorar sua borda direita no cabeçalho.
  const known: (number | null)[] = Array(13).fill(null);
  let count = 0;
  for (const c of rows[gi]!.filter(isAmount)) {
    count += numberTokens(c)!.length;
    if (count > 13) return null;
    known[count - 1] = right(c);
  }
  if (count !== 13) return null;
  const offsets = known.flatMap((edge, i) => edge === null ? [] : [edge - head[i]!.x]).sort((a, b) => a - b);
  if (offsets.length < 7) return null;
  const offset = offsets[Math.floor(offsets.length / 2)]!;
  const edges = known.map((edge, i) => edge ?? head[i]!.x + offset);
  if (edges.some((x, i) => !Number.isFinite(x) || (i > 0 && x - edges[i - 1]! < 12))) return null;
  const tolerance = Math.min(9, Math.min(...edges.slice(1).map((x, i) => x - edges[i]!)) / 3);
  if (edges.some((x, i) => x - right(head[i]!) < -10 || x - right(head[i]!) > 22)) return null;
  const labelLimit = Math.min(head[0]!.x, edges[0]!) - 15;
  function values(row: Cell[]) {
    const amounts: (Centavos | null)[] = Array(13).fill(null);
    for (const c of row) {
      const tokens = numberTokens(c);
      if (!tokens && c.x < labelLimit) continue;
      if (!tokens || !Number.isFinite(right(c))) return null;
      const last = edges.findIndex(edge => Math.abs(edge - right(c)) <= tolerance);
      const first = last - tokens.length + 1;
      if (first < 0 || (tokens.length > 1 &&
        (c.x >= edges[first]! || (first > 0 && c.x <= edges[first - 1]! + 1)))) return null;
      for (const [i, token] of tokens.entries()) {
        if (amounts[first + i] !== null) return null;
        try { amounts[first + i] = parseImportedMoneyToCentavos(token); } catch { return null; }
      }
    }
    return amounts;
  }
  const totals = [gi, di, ni].map(i => values(rows[i]!));
  const gt = totals[0], dt = totals[1], nt = totals[2];
  if (!gt || !dt || !nt || [...gt, ...dt, ...nt].some(n => n === null)) return null;

  const rubrics: AnnualRubric[] = [];
  for (const [start, end, nature] of [[hi + 1, gi, 'Provento'], [gi + 1, di, 'Desconto']] as const) {
    let previous: AnnualRubric | null = null;
    let lastY = 0;
    for (const row of rows.slice(start, end)) {
      if (!row.length) continue;
      const { y, x } = row[0]!;
      const label = row.filter(c => c.x < labelLimit && !isAmount(c)).map(c => c.text).join(' ').trim();
      const code = /^(\d{6,7})\s+(.+)$/.exec(label);
      const amounts = values(row);
      if (!amounts || privateText.test(label)) return null;
      if (!code) {
        if (!previous || !label || x >= labelLimit || lastY - y > 16 ||
          amounts.some(n => n !== null) || previous.description.length + label.length >= 200) return null;
        previous.description += ' ' + label;
        lastY = y;
        continue;
      }
      const total = amounts[12];
      if ((total === null || total === undefined) || sum(amounts.slice(0, 12)) !== BigInt(total) || code[2]!.length >= 200) return null;
      previous = { code: code[1]!, description: code[2]!, nature, months: amounts.slice(0, 12), total };
      lastY = y;
      rubrics.push(previous);
    }
  }
  if (!rubrics.length) return null;
  const groupedSums = {
    Provento: Array<bigint>(13).fill(0n),
    Desconto: Array<bigint>(13).fill(0n),
  };
  for (const r of rubrics) for (const [i, amount] of [...r.months, r.total].entries()) {
    groupedSums[r.nature][i] = groupedSums[r.nature][i]! + BigInt(amount ?? 0);
  }
  if (!(gt.every((n, i) => n !== null && n >= 0 && BigInt(n) === groupedSums.Provento[i]) &&
    dt.every((n, i) => n !== null && n >= 0 && BigInt(n) === groupedSums.Desconto[i] &&
      BigInt(gt[i]!) - BigInt(n) === BigInt(nt[i]!)) &&
    [gt, dt, nt].every(row => sum(row.slice(0, 12)) === BigInt(row[12]!)))) return null;
  const asTotal = (i: number) => ({ gross: gt[i]!, discounts: dt[i]!, net: nt[i]! });

  // Só publica situação explícita e geometricamente inequívoca; não é prova de crédito.
  const statuses: MonthTotals['payment'][] = Array(12).fill(null);
  const paymentRows = rows.slice(ni + 1).filter(row => labelOf(row) === 'SITUACAO PAGAMENTO');
  if (paymentRows.length === 1) {
    const candidates = paymentRows[0]!.filter(c => c.x >= labelLimit);
    const seen = new Set<number>();
    for (const c of candidates) {
      const value = fold(c.text);
      if (value !== 'LIBERADO' && value !== 'NAO LIBERADO') continue;
      const i = head.slice(0, 12).findIndex(h => Math.abs(h.x - c.x) <= tolerance);
      if (i >= 0) {
        statuses[i] = seen.has(i) ? null : (value === 'LIBERADO' ? 'liberado' : 'não liberado');
        seen.add(i);
      }
    }
  }
  return {
    year: [...years][0]!, totals: asTotal(12), rubrics,
    months: annualMonths.map((_, i) => ({ ...asTotal(i), payment: statuses[i] ?? null })),
  };
}
