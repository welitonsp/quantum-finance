/**
 * Extrato anual do financiamento habitacional da Caixa ("Extrato do Imposto de Renda").
 *
 * O texto do PDF não vem na ordem da página, então cada valor é achado pela linha do
 * rótulo, e não pela sequência. Nada daqui é gravado nem enviado.
 */
import type { Cell } from '../../remuneracao/readRhnetPayslip';

export interface HousingLoanYear {
  year: number;
  exercise: number;
  /** Total pago no ano, com juros e encargos: é o que entra em Bens e Direitos. */
  paidCents: number;
  principalCents: number;
  interestCents: number;
  /** Seguros, taxas, fundo garantidor, mora, multa e diferenças. */
  otherCents: number;
  balanceCents: number;
  overdueCents: number;
  /** As partes somam o total pago. */
  consistent: boolean;
}

function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('housing_loan_layout');
}

const plain = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
const ROW_TOLERANCE = 4;

function parse(cells: Cell[]) {
  const items = cells.map(cell => ({ ...cell, text: plain(cell.text) }));
  check(items.some(c => c.text === 'extrato do imposto de renda'));
  check(items.some(c => c.text.includes('caixa economica federal')));
  /** Primeiro texto à direita do rótulo, na mesma linha. O rótulo só pode aparecer uma vez. */
  const right = (label: string) => {
    const labels = items.filter(c => c.text === label);
    const [found] = labels;
    check(found && labels.length === 1);
    const value = items
      .filter(c => c !== found && c.x > found.x && Math.abs(c.y - found.y) <= ROW_TOLERANCE)
      .sort((a, b) => a.x - b.x)[0];
    check(value);
    return value.text;
  };
  const cents = (label: string) => {
    const raw = right(label);
    check(/^-?(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/.test(raw));
    const value = Number(raw.replace(/[.,]/g, ''));
    check(Number.isSafeInteger(value) && Math.abs(value) <= 999_999_999_999);
    return value;
  };
  const year = Number(right('ano base'));
  const exercise = Number(right('exercicio'));
  check(year >= 2000 && year <= 2100 && exercise === year + 1);
  const paidCents = cents('total pago no exercicio (mutuario)');
  const principalCents = cents('amortizacao');
  const interestCents = cents('juros / correcao monetaria');
  const otherCents = ['seguros', 'taxas + fcvs', 'mora', 'multa', 'diferenca teorico / pago', 'total fghab']
    .reduce((sum, label) => sum + cents(label), 0);
  const balanceCents = cents(`saldo devedor em 31/12/${year}`);
  check(paidCents >= 0 && balanceCents >= 0);
  const data: HousingLoanYear = {
    year, exercise, paidCents, principalCents, interestCents, otherCents, balanceCents,
    overdueCents: cents(`encargos em atraso em 31/12/${year}`),
    consistent: principalCents + interestCents + otherCents === paidCents,
  };
  return { contract: right('numero do contrato'), holder: right('cpf'), data };
}

/** Um arquivo por ano, todos do mesmo contrato e titular. A identidade não sai daqui. */
export function parseHousingLoanFiles(files: Cell[][]): HousingLoanYear[] {
  check(files.length > 0);
  const rows = files.map(parse);
  check(rows.every(row => row.contract === rows[0]?.contract && row.holder === rows[0]?.holder));
  check(new Set(rows.map(row => row.data.year)).size === rows.length);
  return rows.map(row => row.data).sort((a, b) => b.year - a.year);
}
