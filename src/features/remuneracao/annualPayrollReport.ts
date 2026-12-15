import type { AnnualPayroll } from './parseRhnetAnnual';

type Nature = AnnualPayroll['rubrics'][number]['nature'];
type Filters = { month: number | null; nature: Nature | 'all'; search: string };
const searchable = (value: string) => value.normalize('NFD').replace(/\p{Diacritic}/gu, '').trim().toLowerCase();

export function annualPayrollReport(payroll: AnnualPayroll, filters: Filters) {
  const query = searchable(filters.search);
  let gross = 0n;
  let discounts = 0n;
  const rows = payroll.rubrics.flatMap(({ code, description, nature, months, total }) => {
    if (filters.nature !== 'all' && filters.nature !== nature) return [];
    if (!searchable(`${code} ${description}`).includes(query)) return [];
    const cents = filters.month === null ? total : months[filters.month];
    if (cents === null || cents === undefined) return [];
    if (nature === 'Provento') gross += BigInt(cents);
    else discounts += BigInt(cents);
    return [{ code, description, nature, cents }];
  });
  return { rows, gross, discounts, net: gross - discounts };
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
export function annualPayrollCsv(payroll: AnnualPayroll, filters: Filters) {
  if (!/^20\d{2}$/.test(payroll.year) || (filters.month !== null &&
      (!Number.isInteger(filters.month) || filters.month < 0 || filters.month > 11))) return null;
  const { rows } = annualPayrollReport(payroll, filters);
  if (!rows.length || rows.some(row => !/^\d{6}$/.test(row.code))) return null;
  const period = filters.month === null ? payroll.year : `${payroll.year}-${String(filters.month + 1).padStart(2, '0')}`;
  return ['Período;Código da rubrica;Natureza;Valor na ficha (BRL)', ...rows.map(({ code, nature, cents }) => {
    const { sign, reais, fraction } = moneyParts(BigInt(cents));
    return `${period};${code};${nature};${sign}${reais},${fraction}`;
  })].join('\r\n') + '\r\n';
}
