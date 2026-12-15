import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { compareAnnualPayroll } from './compareAnnualPayroll';
import type { AnnualPayroll } from './parseRhnetAnnual';

const cents = (n: number) => n as Centavos;
const months = (a: number, b: number) => [a, b].map((n, i) => ({
  gross: cents(i === 0 ? 500000 : 530000), discounts: cents(i === 0 ? 100000 : 130000), net: cents(n), payment: null,
}));
const rubric = (code: string, nature: 'Desconto' | 'Provento', first: number | null, second: number) => ({
  code, description: `Rubrica fictícia ${code}`, nature,
  months: [first === null ? null : cents(first), cents(second)], total: cents((first ?? 0) + second),
});
const example: AnnualPayroll = {
  year: '2031', months: months(400000, 400000),
  totals: { gross: cents(1030000), discounts: cents(230000), net: cents(800000) },
  rubrics: [rubric('900001', 'Provento', 500000, 500000),
    rubric('900002', 'Provento', null, 30000), rubric('900001', 'Desconto', 100000, 130000)],
};

describe('análise da ficha anual', () => {
  it('explica mudanças compensadas e não mistura desconto com provento do mesmo código', () => {
    expect(compareAnnualPayroll(example, 0, 1)).toEqual({
      status: 'ready', older: '2031-01', newer: '2031-02', delta: 0,
      impacts: [
        { code: '900001', description: 'Rubrica fictícia 900001', nature: 'Desconto', impact: -30000 },
        { code: '900002', description: 'Rubrica fictícia 900002', nature: 'Provento', impact: 30000 },
      ],
    });
  });

  it('ordena cronologicamente e agrupa códigos repetidos sem perder centavos', () => {
    const p = { ...example, months: months(400000, 400001),
      rubrics: [...example.rubrics, rubric('900002', 'Provento', 0, 1)] };
    expect(compareAnnualPayroll(p, 1, 0)).toMatchObject({
      status: 'ready', older: '2031-01', newer: '2031-02', delta: 1,
      impacts: [{ code: '900002', impact: 30001 }, { code: '900001', impact: -30000 }],
    });
  });

  it('bloqueia mesmo mês ou mês ausente antes de mostrar uma explicação', () => {
    expect(compareAnnualPayroll(example, 1, 1)).toEqual({ status: 'same-month' });
    expect(compareAnnualPayroll(example, 0, 2)).toEqual({ status: 'unavailable-month' });
    expect(compareAnnualPayroll(example, 0, NaN)).toEqual({ status: 'unavailable-month' });
  });

  it('não usa a explicação se a soma divergir por um centavo', () => {
    expect(compareAnnualPayroll({ ...example, months: months(400000, 399999) }, 0, 1))
      .toEqual({ status: 'inconsistent' });
  });
});
