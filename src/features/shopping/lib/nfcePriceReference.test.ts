import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import { indexPriorNfcePrices, nfcePriceKey } from './nfcePriceReference';

const observation: PriceObservation = {
  id: 'conhecido', uid: 'ficticio', productName: 'Café 500 g', store: 'Mercado Fictício',
  observedAt: '2026-11-20', createdAt: '2026-11-20T12:00:00Z',
  unitPriceCents: 1900 as Centavos, quantity: '1', unit: 'un', schemaVersion: 1,
};

describe('referência anterior de preço da NFC-e', () => {
  it('seleciona o preço mais recente entre as referências comparáveis carregadas', () => {
    const matched = { ...observation, id: 'comparavel', observedAt: '2026-11-28', unitPriceCents: 1950 as Centavos };
    const observations: PriceObservation[] = [
      observation, matched, { ...observation, id: 'dia-igual', observedAt: '2026-11-30' },
      { ...observation, id: 'dia-futuro', observedAt: '2026-12-01' },
      { ...observation, id: 'data-inválida', observedAt: '2026-11-31' },
      { ...observation, id: 'loja-diferente', store: 'Outra Loja', observedAt: '2026-11-29' },
      { ...observation, id: 'unidade-diferente', unit: 'kg', observedAt: '2026-11-29' },
      { ...observation, id: 'pacote-diferente', productName: 'Café 250 g', observedAt: '2026-11-29' },
      { ...observation, id: 'valor-zero', observedAt: '2026-11-29', unitPriceCents: 0 as Centavos },
    ];
    expect(indexPriorNfcePrices(observations, 'Mercado Ficticio', '2026-11-30')
      .get(nfcePriceKey(' CAFE 500 g ', 'un'))?.id).toBe('comparavel');
  });

  it('não retorna referência quando falta a data de emissão ou o histórico disponível', () => {
    expect(indexPriorNfcePrices([observation], observation.store, null).size).toBe(0);
    expect(indexPriorNfcePrices(undefined, observation.store, '2026-11-30').size).toBe(0);
  });
});
