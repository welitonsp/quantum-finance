/** Contrato inventado, só para testes, no desenho da «Planilha de Evolução do Contrato». */
import Decimal from 'decimal.js';
import type { PdfCell } from './loanContract';

const brl = (cents: number) => new Decimal(cents).div(100).toFixed(2).replace('.', ',').replace(/\B(?=(\d{3})+(?!\d))/g, '.');

export function fakeContract({ postponed = 0, system = 'PRICE', balance, payment = 'Desconto em Folha de', asOf = '2029-12-20' }: {
  postponed?: number; system?: string; balance?: string; payment?: string; asOf?: string;
} = {}): PdfCell[][] {
  const [year = '', asOfMonth = '', asOfDay = ''] = asOf.split('-');
  /** Dia 5 do mês a `delta` meses da posição da dívida. */
  const dueIn = (delta: number) => {
    const index = Number(year) * 12 + Number(asOfMonth) - 1 + delta;
    return `05/${String(index % 12 + 1).padStart(2, '0')}/${Math.floor(index / 12)}`;
  };
  const INSTALLMENT = 10000; const PAID = 8; const TOTAL = 12;
  const rows = Array.from({ length: TOTAL }, (_, i) => {
    const principal = new Decimal(INSTALLMENT).div(new Decimal('1.02').pow(TOTAL - i)).round().toNumber();
    return { principal, interest: INSTALLMENT - principal, status: i < PAID ? 'Paga' : 'A' };
  });
  if (postponed) rows.splice(postponed - 1, 0, { ...rows[postponed - 1]!, status: 'Prorrogada' });
  const capital = rows.filter(r => r.status === 'A').reduce((s, r) => s + r.principal, 0);
  const cell = (x: number, y: number, text: string): PdfCell => ({ x, y, text });
  const first = [
    cell(117, 788, 'Planilha de Evolução do Contrato'),
    cell(46, 680, 'Data da contratação'), cell(46, 667, dueIn(-9)),
    cell(175, 606, 'Valor Total do Empréstimo'), cell(175, 597, '(Valor financiado)'), cell(175, 583, 'R$ 1.060,00'),
    cell(434, 606, 'Valor da Parcela'), cell(434, 583, 'R$ 100,00'),
    cell(175, 527, 'Forma de pagamento'), cell(175, 514, payment),
    cell(434, 527, 'Sistema de amortização'), cell(434, 514, system),
    cell(46, 486, 'Taxa de juros Mensal'), cell(46, 477, '(nominal)'), cell(46, 463, '2,00% a.m.'),
    cell(46, 274, `Posição da dívida em ${asOfDay}/${asOfMonth}/${year}`),
    cell(46, 257, 'Saldo devedor:'), cell(506, 257, balance ?? `R$ ${brl(capital + 300)}`),
  ];
  const table = [cell(393, 764, 'Amortização'), cell(453, 772, 'Juros'), cell(440, 764, 'contratuais'), cell(490, 764, 'atraso/mora/multa/')];
  rows.forEach((row, i) => {
    const y = 737 - i * 27.5;
    // A primeira em aberto vence no mês seguinte ao da posição.
    const due = dueIn(1 + i - PAID - (postponed ? 1 : 0));
    table.push(
      cell(46, y, String(i + 1)), cell(82, y, 'Parcela'), cell(139, y, row.status), cell(176, y, due),
      cell(239, y, 'R$ 100,00'), cell(290, y, row.status === 'Paga' ? due : '-'), cell(342, y, 'R$ 0,00'),
      cell(393, y, 'R$'), cell(393, y - 9, brl(row.principal)),
      cell(440, y, `R$ ${brl(row.interest)}`), cell(521, y, 'R$ 0,00'),
    );
    if (row.status === 'A') table.push(cell(139, y - 9, 'Vencer'));
  });
  return [first, table];
}
