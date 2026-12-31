import Decimal from 'decimal.js';
import { foldRubric, suggestEarningType } from './annualEarningsComposition';
import { shiftMonth, extractPayrollLoans } from './payrollLoans';
import type { RhnetPreview } from './readRhnetPayslip';

type Item = RhnetPreview['items'][number];
type Sheet = Pick<RhnetPreview, 'reference' | 'items' | 'net'>;
export const monthAfter = (ref: string, step: number) => shiftMonth(ref, step).slice(0, 7);
export const moneyInput = (raw: string) => {
  const value = raw.trim();
  if (!/^(?:\d+|\d{1,3}(?:\.\d{3})+)(?:,\d{1,2})?$/.test(value)) return null;
  const n = new Decimal(value.replace(/\./g, '').replace(',', '.')).times(100).toNumber();
  return Number.isSafeInteger(n) && n <= 1e11 ? n : null;
};

function median(values: number[]) {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid]! : Math.round((sorted[mid - 1]! + sorted[mid]!) / 2);
}

function group(sheet: Sheet) {
  const lines = new Map<string, { item: Item; value: number }>();
  for (const item of sheet.items) {
    const id = [item.nature, item.code, foldRubric(item.description)].join('|');
    lines.set(id, { item, value: (lines.get(id)?.value ?? 0) + item.cents });
  }
  return lines;
}

// Ausência de folha não é zero. Rubricas repetidas na competência são somadas.
function baseline(history: Sheet[]) {
  const months = history.map(group);
  const recentFirst = [...history].sort((a, b) => b.reference.localeCompare(a.reference)).map(group);
  const keys = new Set(months.flatMap(m => [...m.keys()]));
  return [...keys].map(id => {
    const lines = months.flatMap(m => m.has(id) ? [m.get(id)!] : []);
    const values = lines.map(line => line.value);
    const typical = median(values);
    const spread = median(values.map(v => Math.abs(v - typical)));
    const item = lines[0]!.item;
    const category = suggestEarningType(item.description, item.code);
    const exceptional = category === 'decimo' || (item.nature === 'Provento' && (category === 'extra' || category === 'occasional'));
    // Reajuste ou contrato novo: dois meses seguidos com o mesmo valor já são o novo padrão.
    // A mediana de seis meses ainda traria o salário de antes do aumento.
    const [latest, before] = recentFirst.slice(0, 2).map(m => m.get(id)?.value);
    const expected = latest !== undefined && latest === before ? latest : typical;
    return { id, item, typical, expected, spread, exceptional, recurring: !exceptional && values.length * 3 >= history.length * 2 };
  });
}

/**
 * Desconto que só devolve um provento de mesmo nome e valor (o abono fardamento entra e
 * sai na mesma folha). Só vale contra provento: o IRRF do 13º tem o nome e o valor do IRRF do
 * salário e não o anula. O provento fica fora da previsão, e o desconto dele também precisa ficar.
 */
function isOffset(line: { item: Item; expected: number }, all: { item: Item; expected: number; exceptional: boolean }[]) {
  if (line.item.nature !== 'Desconto') return false;
  const name = foldRubric(line.item.description);
  return all.some(other => other.item.nature === 'Provento' && other.exceptional && other.expected === line.expected
    && foldRubric(other.item.description).includes(name));
}

function forecast(history: Sheet[]) {
  if (history.length < 3) return null;
  const lines = baseline(history);
  const regular = lines.filter(line => line.recurring && !isOffset(line, lines));
  const sum = (kind: Item['nature']) => regular.reduce((n, line) => n + (line.item.nature === kind ? line.expected : 0), 0);
  const gross = sum('Provento');
  const discounts = sum('Desconto');
  if (!gross || discounts > gross || !Number.isSafeInteger(gross)) return null;
  return { gross, discounts, net: gross - discounts, regular };
}

export function inspectPay(current: Sheet, prior: Sheet[], window: number) {
  const first = monthAfter(current.reference, -window);
  const history = prior.filter(s => s.reference >= first && s.reference < current.reference);
  const now = group(current);
  const previous = baseline(history);
  const alerts: { label: string; message: string; delta: number }[] = [];
  if (history.length >= 3) {
    for (const line of previous) {
      if (!line.recurring) continue;
      const value = now.get(line.id)?.value;
      const delta = (value ?? 0) - line.typical;
      const sign = line.item.nature === 'Desconto' ? -1 : 1;
      if (value === undefined && line.typical > 0) {
        alerts.push({ label: line.item.description, message: 'Ausente neste mês', delta: sign * delta });
      } else if (Math.abs(delta) >= Math.max(1000, line.typical * 0.1, line.spread * 3)) {
        alerts.push({ label: line.item.description, message: 'Fora do padrão', delta: sign * delta });
      }
    }
    const known = new Set(previous.map(line => line.id));
    for (const [id, line] of now) {
      if (!known.has(id) && line.item.nature === 'Desconto' && line.value > 0)
        alerts.push({ label: line.item.description, message: 'Novo desconto no período', delta: -line.value });
    }
  }
  const past = forecast(history);
  const recent = [current, ...history].filter(s => s.reference > first);
  return {
    count: history.length, sample: recent.length, next: forecast(recent),
    alerts: alerts.sort((a, b) => Math.abs(b.delta) - Math.abs(a.delta)),
    error: past ? current.net - past.net : null,
  };
}

export function salaryScenario(net: number, base: number, percent: number, bonus: number, released: number, costs: number) {
  if (![net, base, bonus, released, costs].every(v => Number.isSafeInteger(v) && v >= 0) ||
    !Number.isFinite(percent) || percent < 0 || percent > 1000) return null;
  const raise = new Decimal(base).times(percent).div(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  const delta = raise + bonus + released - costs;
  return Number.isSafeInteger(net + delta) && net + delta >= 0 ? { raise, delta, net: net + delta } : null;
}

export function installmentPlan(sheet: Sheet) {
  return extractPayrollLoans(sheet.items).map(loan => {
    const ambiguous = loan.ambiguous || sheet.items.filter(i => i.nature === 'Desconto' && i.code === loan.code).length !== 1;
    const remaining = loan.total - loan.paid;
    return { ...loan, ambiguous, remaining, end: monthAfter(sheet.reference, remaining) };
  });
}
