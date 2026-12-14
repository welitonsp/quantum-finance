import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { compareRhnetPayslips } from './compareRhnetPayslips';
import type { RhnetPreview } from './readRhnetPayslip';

const item = (code: string, nature: 'Provento' | 'Desconto', cents: number, description = code) => ({
  code, nature, cents: cents as Centavos, quantity: null, description,
});
const preview = (reference: string, net: number, items: RhnetPreview['items']): RhnetPreview => ({
  reference, net: net as Centavos, items, gross: 0 as Centavos, discounts: 0 as Centavos,
});

describe('comparação local de contracheques já conferidos', () => {
  const older = preview('2030-08', 400000, [item('100001', 'Provento', 500000), item('200001', 'Desconto', 100000)]);
  const newer = preview('2030-09', 370000, [
    item('100001', 'Provento', 500000), item('100002', 'Provento', 20000),
    item('200001', 'Desconto', 120000, 'Desconto A'), item('200001', 'Desconto', 30000, 'Desconto B'),
  ]);

  it('ordena as competências e explica em centavos uma queda do líquido, incluindo rubrica repetida', () => {
    expect(compareRhnetPayslips(newer, older, true)).toMatchObject({
      status: 'ready', older: '2030-08', newer: '2030-09', delta: -30000,
      impacts: [{ code: '200001', description: 'Rubrica 200001', impact: -50000 }, { code: '100002', impact: 20000 }],
    });
  });

  it('não compara a mesma competência nem fontes ou folhas não confirmadas', () => {
    expect(compareRhnetPayslips(older, older, true)).toEqual({ status: 'same-month' });
    expect(compareRhnetPayslips(older, newer, false)).toEqual({ status: 'unconfirmed' });
  });

  it('recusa diferença de um centavo quando os impactos não explicam o líquido', () => {
    expect(compareRhnetPayslips(older, { ...newer, net: 370001 as Centavos }, true)).toEqual({ status: 'inconsistent' });
  });

  it('mostra efeitos que se compensaram mesmo quando o líquido ficou igual', () => {
    const a = preview('2030-08', 1000, [item('10', 'Provento', 1200), item('10', 'Desconto', 200)]);
    const b = preview('2030-09', 1000, [item('10', 'Provento', 1325), item('10', 'Desconto', 325)]);
    expect(compareRhnetPayslips(a, b, true)).toMatchObject({
      status: 'ready', delta: 0, impacts: expect.arrayContaining([
        expect.objectContaining({ nature: 'Provento', impact: 125 }),
        expect.objectContaining({ nature: 'Desconto', impact: -125 }),
      ]),
    });
  });

  it('distingue desconto ausente de uma despesa nova sem inferir quitação', () => {
    const a = preview('2030-08', 1000, [item('10', 'Provento', 1200), item('20', 'Desconto', 200)]);
    const b = preview('2030-09', 1100, [item('10', 'Provento', 1200), item('30', 'Desconto', 100)]);
    expect(compareRhnetPayslips(a, b, true)).toMatchObject({
      status: 'ready', delta: 100, impacts: [{ code: '20', impact: 200 }, { code: '30', impact: -100 }],
    });
  });
});
