import { describe, expect, it } from 'vitest';
import { annualMonths, isRhnetAnnual, parseRhnetAnnual } from './parseRhnetAnnual';
import type { Cell } from './readRhnetPayslip';

const cents = (n: number) => (n / 100).toFixed(2).replace('.', ',');
const cell = (text: string, x: number, y: number, width = text.length * 4) => ({ text, x, y, width });
const columns = [...annualMonths, 'Total'].map((text, i) => cell(text, 250 + i * 40, 600));

function fixture() {
  const recurring = Array<number>(12).fill(500000);
  const extra = [null, 10000, null, 0, ...Array<null>(8).fill(null)];
  const deduction = Array<number>(12).fill(100000);
  const gross = recurring.map((n, i) => n + (extra[i] ?? 0));
  const net = gross.map((n, i) => n - deduction[i]!);
  const result: Cell[] = [
    cell('FICHA FINANCEIRA ANUAL', 320, 740),
    cell('Referência:', 650, 720), cell('2031', 723, 720),
    cell('Nome: Cadastro Fictício', 36, 700),
    cell('Código', 36, 600), cell('Prov/Desc', 80, 600), ...columns,
  ];
  function row(label: string, y: number, values: (number | null)[]) {
    result.push(cell(label, 36, y));
    const total = values.reduce<number>((acc, n) => acc + (n ?? 0), 0);
    for (const [i, n] of [...values, total].entries()) {
      if (n === null) continue;
      const text = cents(n);
      result.push(cell(text, 267 + i * 40 - text.length * 4, y));
    }
  }
  row('900001 Base fictícia', 580, recurring);
  row('900002 Extra fictício', 560, extra);
  result.push(cell('de exemplo', 80, 550));
  row('TOTAL PROVENTOS', 530, gross);
  row('900003 Retenção fictícia', 510, deduction);
  row('TOTAL DESCONTOS', 490, deduction);
  row('TOTAL LÍQUIDO', 470, net);
  result.push(cell('Situação Pagamento', 36, 450), cell('Liberado', 250, 450), cell('Não liberado', 290, 450));
  return result;
}

describe('ficha anual RHNet', () => {
  it('aceita rubrica de diferença com código de sete dígitos', () => {
    const page = fixture().map(c => c.text === '900002 Extra fictício' ? { ...c, text: '9000020 Extra fictício' } : c);
    const p = parseRhnetAnnual([page]);
    expect(p?.rubrics.map(r => r.code)).toEqual(['900001', '9000020', '900003']);
    expect(p?.totals.gross).toBe(6010000);
  });

  it('confere 12 competências e total anual sem deslocar lacunas', () => {
    const page = fixture();
    expect(isRhnetAnnual([page])).toBe(true);
    const p = parseRhnetAnnual([page]);
    expect(p).toMatchObject({
      year: '2031', totals: { gross: 6010000, discounts: 1200000, net: 4810000 },
      rubrics: expect.arrayContaining([{ code: '900002', nature: 'Provento', description: 'Extra fictício de exemplo',
        months: [null, 10000, null, 0, ...Array(8).fill(null)], total: 10000 }]),
    });
    expect(p?.months.slice(0, 3)).toEqual([
      { gross: 500000, discounts: 100000, net: 400000, payment: 'liberado' },
      { gross: 510000, discounts: 100000, net: 410000, payment: 'não liberado' },
      { gross: 500000, discounts: 100000, net: 400000, payment: null },
    ]);
    expect(JSON.stringify(p)).not.toContain('Cadastro Fictício');
  });

  it('recusa diferença de centavo nas rubricas e no líquido anual', () => {
    const p = fixture();
    expect(parseRhnetAnnual([p.map(c => c.y === 560 && c.text === '100,00' ? { ...c, text: '100,01' } : c)])).toBeNull();
    expect(parseRhnetAnnual([p.map(c => c.y === 470 && c.text === '48100,00' ? { ...c, text: '48100,01' } : c)])).toBeNull();
  });

  it('recusa ausência de mês nos totais e cabeçalhos deslocados', () => {
    const p = fixture();
    expect(parseRhnetAnnual([p.filter(c => !(c.y === 490 && c.x > 315 && c.x < 330))])).toBeNull();
    expect(parseRhnetAnnual([p.map(c => c.y === 600 && c.text === 'Mar' ? { ...c, x: c.x + 25 } : c)])).toBeNull();
  });

  it('não aceita coluna duplicada, texto monetário ambíguo ou segunda página', () => {
    const p = fixture();
    const duplicate = p.find(c => c.y === 560 && c.text === '100,00')!;
    expect(parseRhnetAnnual([[...p, duplicate]])).toBeNull();
    expect(parseRhnetAnnual([p.map(c => c === duplicate ? { ...c, text: '100.00' } : c)])).toBeNull();
    expect(parseRhnetAnnual([p, p])).toBeNull();
  });
});
