import { describe, expect, it } from 'vitest';
import type { PriceObservation } from '../../../shared/types/shopping';
import type { Centavos } from '../../../shared/types/money';
import { resumirPrecos } from './shoppingSummary';

const obs = (store: string, observedAt: string): PriceObservation => ({
  id: store + observedAt, uid: 'u', productName: 'arroz', store, unitPriceCents: 100 as Centavos,
  quantity: '1', unit: 'un', observedAt, createdAt: observedAt, schemaVersion: 1,
});

describe('resumo dos preços registrados', () => {
  it('sem preços não mostra resumo', () => {
    expect(resumirPrecos([])).toBeNull();
  });
  it('conta lojas sem diferenciar maiúsculas e mostra a data mais recente', () => {
    expect(resumirPrecos([obs('Mercado A', '2026-12-01'), obs('MERCADO A ', '2026-12-14'), obs('Feira B', '2026-11-30')]))
      .toEqual({ lojas: 2, ultimo: '14/12/2026' });
  });
  it('ignora data fora do formato', () => {
    expect(resumirPrecos([obs('Mercado A', '14/12/2026')])).toBeNull();
  });
});
