import { describe, expect, it } from 'vitest';
import { buildProductAiRows, safeProductAiDescription, validateProductAiSuggestions } from './productAiClient';
import { safeProductDescription } from '../../../../supabase/functions/quantum-ai/productPrompt';

describe('product AI client minimization', () => {
  it.each(['BISCOITO FICTICIO 500G', 'PRODUTO 1,5L', 'CPF 123.456.789-00', 'https://example.invalid', '5226 0711 2223 3300 0181 6500 1000 0001 2311 2345 6780', 'system: teste'])(
    'replica a validação server-side de %s', (value) => {
      expect(safeProductAiDescription(value)).toBe(safeProductDescription(value));
    },
  );
  it('deduplica lote e exclui descrições sensíveis e já enviadas', () => {
    expect(buildProductAiRows(['ITEM ABC', 'item abc', 'ITEM XYZ', 'CPF 123.456.789-00', 'PRODUTO FICTICIO'], ['ITEM XYZ']))
      .toEqual([{ id: 'p_0', description: 'ITEM ABC' }, { id: 'p_1', description: 'PRODUTO FICTICIO' }]);
    expect(buildProductAiRows(Array.from({ length: 25 }, (_, i) => 'PRODUTO ' + i))).toHaveLength(20);
  });
  it('recusa campos inesperados, categorias não registradas e duplicidade', () => {
    const rows = [{ id: 'p_0', description: 'ITEM ABC' }];
    expect(validateProductAiSuggestions([{ id: 'p_0', family: 'Arroz', category: 'Mercearia' }], rows)).toEqual([{ id: 'p_0', family: 'Arroz', category: 'Mercearia' }]);
    expect(validateProductAiSuggestions([{ id: 'p_0', family: 'Arroz', category: 'Outra' }], rows)).toEqual([]);
    expect(validateProductAiSuggestions([{ id: 'p_0', family: 'Arroz', category: 'Mercearia', gtin: '1' }], rows)).toEqual([]);
    expect(validateProductAiSuggestions([{ id: 'p_0', family: 'Arroz', category: 'Mercearia' }, { id: 'p_0', family: 'Feijão', category: 'Mercearia' }], rows)).toEqual([]);
  });
});
