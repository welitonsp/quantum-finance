import { describe, expect, it } from 'vitest';
import { assessProductMatch, classifyProduct, normalizeProductDescription, readProductPackage,
  summarizeProductFamilies, validGtin } from './productIdentity';

const identity = (description: string) => classifyProduct({ description });

describe('Quantum Product Intelligence', () => {
  it('preserva descrição fiscal e agrupa C/D como família, sem afirmar o mesmo SKU', () => {
    const c = identity('ARROZ TIPO 1 C 5KG');
    const d = identity('Arroz tp1 D 5 kg');
    expect(c.originalDescription).toBe('ARROZ TIPO 1 C 5KG');
    expect(c).toMatchObject({ family: 'Arroz', category: 'Mercearia', riceType: '1', package: { baseQuantity: 5000, unit: 'g' } });
    expect(d.familyKey).toBe(c.familyKey);
    expect(assessProductMatch(c, d)).toMatchObject({ kind: 'family_only', requiresReview: true });
  });

  it.each([
    ['ARROZ TIPO 1 1KG', 'ARROZ TIPO 1 5KG'],
    ['ARROZ TIPO 1 5KG', 'ARROZ TIPO 2 5KG'],
    ['ARROZ INTEGRAL 5KG', 'ARROZ PARBOILIZADO 5KG'],
    ['ARROZ BRANCO 1KG', 'ARROZ INTEGRAL 1KG'],
  ])('não considera variantes conflitantes equivalentes: %s / %s', (left, right) => {
    expect(assessProductMatch(identity(left), identity(right)).kind).toBe('variant_conflict');
  });

  it.each([
    ['FARINHA DE ARROZ', 'Farinha de arroz', 'Mercearia'],
    ['BISCOITO DE ARROZ 100G', 'Biscoito', 'Mercearia'],
    ['MOLHO TOMATE 300G', 'Molho de tomate', 'Mercearia'],
    ['LEITE DE COCO 200ML', 'Leite de coco', 'Mercearia'],
    ['LEITE CONDENSADO 395G', 'Leite condensado', 'Frios e laticínios'],
    ['SHAMPOO LEITE 300ML', 'Shampoo', 'Higiene e beleza'],
    ['PAPEL HIGIÊNICO PCT', 'Papel higiênico', 'Higiene e beleza'],
    ['DETERGENTE 500ML', 'Detergente', 'Limpeza'],
    ['ÁGUA MINERAL 1,5L', 'Água mineral', 'Bebidas'],
  ])('respeita famílias e compostos: %s', (name, family, category) => {
    expect(identity(name)).toMatchObject({ family, category, source: 'rule' });
  });

  it.each(['ARROZAL', 'ZK 7143', 'PRODUTO SEM DESCRIÇÃO', ''])('não inventa a categoria de %s', (description) => {
    expect(identity(description)).toMatchObject({ family: null, category: 'Não classificado', source: 'review' });
  });

  it('mantém sufixos e números relevantes na normalização', () => {
    expect(normalizeProductDescription(' ÁRROZ TP1   D 5KGS ')).toBe('arroz tipo 1 d 5 kg');
  });

  it.each([
    ['ARROZ 1KG', { baseQuantity: 1000, unit: 'g' }],
    ['ARROZ 1000g', { baseQuantity: 1000, unit: 'g' }],
    ['ÁGUA 1,5 L', { baseQuantity: 1500, unit: 'mL' }],
    ['LEITE 500MLS', null],
    ['LEITE 6X1L', null],
    ['LEITE 6×1L', null],
    ['SABÃO C/ 5 UN 1KG', null],
    ['KIT 1KG 500G', null],
    ['TOMATE KG', null],
    ['ARROZ 0 KG', null],
  ])('só infere conteúdo de embalagem inequívoco: %s', (description, expected) => {
    expect(readProductPackage(description)).toEqual(expected);
  });

  it('valida GTIN e nunca inventa códigos', () => {
    expect(validGtin('7891234567895')).toBe('07891234567895');
    expect(validGtin('07891234567895')).toBe('07891234567895');
    expect(validGtin('7891234567890')).toBeNull();
    expect(validGtin('SEM GTIN')).toBeNull();
    expect(validGtin('00000000')).toBeNull();
  });

  it('considera GTIN forte mas preserva conflito de embalagem', () => {
    const left = classifyProduct({ description: 'ARROZ 5 KG', gtin: '7891234567895' });
    const right = classifyProduct({ description: 'ARROZ TP1 5KG', gtin: '07891234567895' });
    const conflict = classifyProduct({ description: 'ARROZ 1KG', gtin: '7891234567895' });
    expect(assessProductMatch(left, right).kind).toBe('same_gtin');
    expect(assessProductMatch(left, conflict).kind).toBe('variant_conflict');
  });

  it('só compara código de emitente dentro do mesmo CNPJ', () => {
    const a = classifyProduct({ description: 'ARROZ 1KG', issuerCnpj: '11.222.333/0001-81', fiscalCode: '001' });
    const b = classifyProduct({ description: 'ARROZ 1KG', issuerCnpj: '11222333000181', fiscalCode: '001' });
    const c = classifyProduct({ description: 'ARROZ 1KG', issuerCnpj: '11444555000181', fiscalCode: '001' });
    expect(assessProductMatch(a, b).kind).toBe('same_merchant_code');
    expect(assessProductMatch(a, c).kind).toBe('family_only');
  });

  it('agrupa o catálogo por família sem unir desconhecidos ou alterar observações', () => {
    const input = Object.freeze([
      { productName: 'ARROZ TIPO 1 C 5KG' }, { productName: 'ARROZ TIPO 1 D 5KG' },
      { productName: 'ARROZ TIPO 1 C 5KG' }, { productName: 'ARROZ INTEGRAL 1KG' },
      { productName: 'ZK 123' }, { productName: 'ZK 456' },
    ]);
    const groups = summarizeProductFamilies(input);
    expect(groups[0]).toMatchObject({ family: 'Arroz', category: 'Mercearia', observationCount: 4, needsReview: false });
    expect(groups[0]?.descriptions).toHaveLength(3);
    expect(groups.filter(group => group.needsReview)).toHaveLength(2);
    expect(input[0]?.productName).toBe('ARROZ TIPO 1 C 5KG');
  });
});
