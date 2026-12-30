import type { AnnualPayroll } from './parseRhnetAnnual';
import { proventoLabel, emptyEarningTotals, earningTypeLabels, earningTypeOf, type EarningChoices, type EarningType } from './annualEarningsComposition';

type Nature = AnnualPayroll['rubrics'][number]['nature'];
export type PayrollReportFilters = { month: number | null; nature: Nature | 'all'; search: string; type?: EarningType | 'all' };
type Filters = PayrollReportFilters;
const searchable = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

export function annualPayrollReport(payroll: AnnualPayroll, filters: Filters, choices: EarningChoices = {}) {
  const query = searchable(filters.search);
  const typeFilter = filters.type ?? 'all';
  let gross = 0n;
  let discounts = 0n;
  const byType = emptyEarningTotals();
  const rows = payroll.rubrics.flatMap(({ code, description, nature, months, total }, index) => {
    if (filters.nature !== 'all' && filters.nature !== nature) return [];
    const type = nature === 'Provento' ? earningTypeOf(choices, index) : null;
    if (typeFilter !== 'all' && type !== typeFilter) return [];
    if (!searchable(`${code} ${proventoLabel({ code, description, nature })}`).includes(query)) return [];
    const cents = filters.month === null ? total : months[filters.month];
    if (cents === null || cents === undefined) return [];
    if (type) {
      gross += BigInt(cents);
      byType[type] += BigInt(cents);
    } else discounts += BigInt(cents);
    return [{ code, description, nature, cents, type }];
  });
  return { rows, gross, discounts, net: gross - discounts, byType };
}

const whole = new Intl.NumberFormat('pt-BR');
function moneyParts(cents: bigint) {
  const absolute = cents < 0n ? -cents : cents;
  return { sign: cents < 0n ? '-' : '', reais: absolute / 100n, fraction: String(absolute % 100n).padStart(2, '0') };
}

export function formatPayrollReportMoney(cents: bigint) {
  const { sign, reais, fraction } = moneyParts(cents);
  return `${sign}R$ ${whole.format(reais)},${fraction}`;
}

// CSV de rubricas, não o PDF original. Omite toda descrição livre e dados cadastrais.
export function annualPayrollCsv(payroll: AnnualPayroll, filters: Filters, choices: EarningChoices = {}) {
  if (!/^20\d{2}$/.test(payroll.year) || (filters.month !== null &&
      (!Number.isInteger(filters.month) || filters.month < 0 || filters.month > 11))) return null;
  const { rows } = annualPayrollReport(payroll, filters, choices);
  if (!rows.length || rows.some(row => !/^\d{6,7}$/.test(row.code))) return null;
  const period = filters.month === null ? payroll.year : `${payroll.year}-${String(filters.month + 1).padStart(2, '0')}`;
  return ['Período;Código da rubrica;Natureza;Valor na ficha (BRL);Tipo de provento', ...rows.map(({ code, nature, cents, type }) => {
    const { sign, reais, fraction } = moneyParts(BigInt(cents));
    return `${period};${code};${nature};${sign}${reais},${fraction};${type ? earningTypeLabels[type] : ''}`;
  })].join('\r\n') + '\r\n';
}
