import { expect, it } from 'vitest';
import { buyingPower } from './buyingPower';
import { flowBands } from './PayFlow';
import { rubricHint } from './RubricGuide';

it('compara salário e IPCA por divisão dos fatores, incluindo deflação', () => {
  expect(buyingPower(1000000, 1050000, '6,20')).toEqual({ target: 1062000, difference: -12000, nominal: '5.00', real: '-1.13' });
  expect(buyingPower(10000, 9900, '-1')?.real).toBe('0.00');
  expect(buyingPower(10000, 9900, '-100')).toBeNull();
  expect(buyingPower(10000, 9900, '')).toBeNull();
});
it('só desenha fluxos que fecham com o bruto', () => {
  const slices = [75, 25].map(cents => ({ cents, label: 'teste', color: 'green' }));
  expect(flowBands(slices, 100).map(s => s.size)).toEqual([135, 45]);
  expect(flowBands(slices, 90)).toEqual([]);
});
it('não presume tratamento de AC4, proteção militar ou rubricas desconhecidas', () => {
  expect(rubricHint({ nature: 'Provento', description: 'AC4' }).basis).toBeNull();
  expect(rubricHint({ nature: 'Desconto', description: 'SPSM' }).basis).toBeNull();
  expect(rubricHint({ nature: 'Desconto', description: 'XYZ' }).basis).toBeNull();
  expect(rubricHint({ nature: 'Desconto', description: 'IRRF' }).basis?.norm).toContain('9.250');
});
