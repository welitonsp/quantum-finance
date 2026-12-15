import { describe, expect, it } from 'vitest';
import { categorizeTransaction, suggestCategoryRules } from './aiCategorize';

const tx = (description: string, category = 'Diversos', extra: Record<string, unknown> = {}) => ({
  description, category, type: 'saida' as const, ...extra,
});

describe('suggestCategoryRules', () => {
  it('agrupa descrições repetidas em Diversos ignorando dígitos e pontuação', () => {
    const result = suggestCategoryRules([
      tx('PAG*IFOOD 123'),
      tx('Pag ifood 987'),
      tx('PAG*IFOOD 555'),
      tx('Mercado Bom Preço'),
    ]);
    expect(result).toEqual([
      { keyword: 'pagifood', example: 'PAG*IFOOD 123', uncategorizedCount: 2 },
    ]);
  });

  it('trata categoria vazia como Diversos', () => {
    const result = suggestCategoryRules([tx('Farmácia Popular', ''), tx('Farmácia Popular', '  ')]);
    expect(result).toHaveLength(1);
    expect(result[0]?.uncategorizedCount).toBe(2);
  });

  it('não sugere abaixo do mínimo de ocorrências', () => {
    expect(suggestCategoryRules([tx('Uber Trip')])).toEqual([]);
    expect(suggestCategoryRules([tx('Uber Trip')], { minOccurrences: 1 })).toHaveLength(1);
  });

  it('sugere a categoria já usada nos lançamentos classificados com a mesma descrição', () => {
    const result = suggestCategoryRules([
      tx('Uber Trip'), tx('Uber Trip'),
      tx('Uber Trip', 'Transporte'), tx('Uber Trip', 'Transporte'), tx('Uber Trip', 'Lazer'),
    ]);
    expect(result[0]).toMatchObject({ keyword: 'uber trip', suggestedCategory: 'Transporte' });
  });

  it('ignora transferências, excluídos e descrições já cobertas por regra', () => {
    const result = suggestCategoryRules([
      tx('PIX ENVIADO', 'Diversos', { type: 'transferencia' }),
      tx('PIX ENVIADO', 'Diversos', { type: 'transferencia' }),
      tx('Aluguel', 'Diversos', { fromAccountId: 'a', toAccountId: 'b' }),
      tx('Aluguel', 'Diversos', { fromAccountId: 'a', toAccountId: 'b' }),
      tx('Netflix', 'Diversos', { isDeleted: true }),
      tx('Netflix', 'Diversos', { isDeleted: true }),
      tx('Spotify Premium'), tx('Spotify Premium'),
    ], { existingKeywords: ['SPOTIFY'] });
    expect(result).toEqual([]);
  });

  it('ordena por quantidade e respeita o limite', () => {
    const list = [
      ...Array.from({ length: 3 }, () => tx('Padaria Central')),
      ...Array.from({ length: 5 }, () => tx('Posto Shell')),
      ...Array.from({ length: 2 }, () => tx('Academia Fit')),
    ];
    const result = suggestCategoryRules(list, { limit: 2 });
    expect(result.map(s => s.keyword)).toEqual(['posto shell', 'padaria central']);
  });

  it('a palavra-chave sugerida casa com o motor de categorização', () => {
    const [suggestion] = suggestCategoryRules([tx('COMPRA CARTAO 12/10 DROGASIL'), tx('COMPRA CARTAO 03/11 DROGASIL')]);
    expect(suggestion).toBeDefined();
    const category = categorizeTransaction('COMPRA CARTAO 25/12 DROGASIL', [], [
      { keywords: [suggestion!.keyword], category: 'Saúde' },
    ]);
    expect(category).toBe('Saúde');
  });

  it('descarta descrições curtas demais depois de normalizar', () => {
    expect(suggestCategoryRules([tx('12 34'), tx('5-6')])).toEqual([]);
  });
});
