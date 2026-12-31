/** Demonstrativo inventado, só para testes, no desenho do «Demonstrativo de Evolução - Habitação». */
import type { PdfCell } from './loanContract';

/** 100 parcelas, 40 pagas, saldo de 60.000,00 a 6% ao ano: 1.000,00 + 300,00 + 20,00 de seguro. */
export function fakeHousing({ asOf = '2029-12-20', system = 'SAC', nextTotal = '1.320,00', overdue = false }: {
  asOf?: string; system?: string; nextTotal?: string; overdue?: boolean;
} = {}): PdfCell[][] {
  const [year = '', month = '', dayOf = ''] = asOf.split('-');
  const date = (delta: number, day = '01') => {
    const index = Number(year) * 12 + Number(month) - 1 + delta;
    return `${day}/${String(index % 12 + 1).padStart(2, '0')}/${Math.floor(index / 12)}`;
  };
  const cells: PdfCell[] = [];
  const line = (y: number, ...items: [number, string][]) => { for (const [x, text] of items) cells.push({ x, y, text }); };
  line(800, [208, 'Demonstrativo de Evolução - Habitação']);
  line(780, [177, 'DATA GERAÇÃO:'], [250, `${dayOf}/${month}/${year}`]);
  line(766, [303, 'Saldo Devedor Teórico em'], [397, date(0).replace('/20', '/')]);
  line(756, [303, 'Valor'], [397, 'R$ 60.000,00']);
  line(700, [25, 'Prazo do Financiamento'], [172, '100 meses']);
  line(690, [25, 'Prazo Remanescente'], [172, '60 meses']);
  line(680, [25, 'Taxa de Juros Contratual Nominal'], [172, '6,0%']);
  line(660, [25, 'Sistema de Amortização'], [172, system]);
  for (let i = 0; i < 12; i++) {
    line(600 - i * 12, [25, date(-i)], [71, date(-i)], [114, String(40 - i)], [133, '310'], [161, '1.305,00'], [203, '20,00'], [247, '0,00'],
      [456, '1.325,00'], [498, '1.325,00'], [546, '0,00']);
  }
  const open = (y: number, due: string, number: number, total: string) =>
    line(y, [33, due], [90, String(number)], [130, '1.0'], [174, '1.300,00'], [226, '20,00'], [277, '0,00'], [498, '0,00'], [542, total]);
  if (overdue) open(420, date(0, '02'), 41, '1.320,00');
  open(400, date(1), overdue ? 42 : 41, nextTotal);
  return [cells];
}
