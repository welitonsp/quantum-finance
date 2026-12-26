import { describe, expect, it } from 'vitest';
import {
  categoriesForDirections, categoryFitsType, categoryTypeLookup, directionOf, fitsDirection,
} from './categoryDirection';
import { categoryFromUserRules, fitsType } from './userCategoryRules';
import { categorizeTransaction } from './aiCategorize';
import type { CategoryType } from '../shared/schemas/categorySchemas';

const cat = (name: string, type: CategoryType, isActive = true) => ({ name, type, isActive });

const CATEGORIES = [
  cat('Energia', 'saida'),
  cat('PAGAMENTO CARTÃO C6 BANK', 'saida'),
  cat('Diária', 'entrada'),
  cat('Salário', 'entrada'),
  cat('13º Salário', 'entrada'),
  cat('Diversos', 'ambos'),
  cat('Antiga', 'saida', false),
];

describe('trava de categoria por tipo', () => {
  it('saída e transferência contam como saída; entrada e receita como entrada', () => {
    expect(directionOf('saida')).toBe('saida');
    expect(directionOf('despesa')).toBe('saida');
    expect(directionOf('transferencia')).toBe('saida');
    expect(directionOf('entrada')).toBe('entrada');
    expect(directionOf('receita')).toBe('entrada');
  });

  it('ambos e nome sem tipo conhecido valem para os dois lados', () => {
    expect(fitsDirection('ambos', 'entrada')).toBe(true);
    expect(fitsDirection(undefined, 'saida')).toBe(true);
    expect(fitsDirection('saida', 'entrada')).toBe(false);
    expect(fitsDirection('entrada', 'saida')).toBe(false);
  });

  it('uma saída (energia, Pix enviado) nunca aceita Salário nem 13º Salário', () => {
    const lookup = categoryTypeLookup(CATEGORIES);
    expect(categoryFitsType('Salário', 'saida', lookup)).toBe(false);
    expect(categoryFitsType('13º Salário', 'saida', lookup)).toBe(false);
    expect(categoryFitsType('Energia', 'saida', lookup)).toBe(true);
    // Sem a lista da pessoa, as padrão já seguem a regra.
    expect(categoryFitsType('Salário', 'saida')).toBe(false);
    expect(categoryFitsType('13º Salário', 'saida')).toBe(false);
  });

  it('uma entrada nunca aceita categoria de despesa', () => {
    const lookup = categoryTypeLookup(CATEGORIES);
    expect(categoryFitsType('PAGAMENTO CARTÃO C6 BANK', 'entrada', lookup)).toBe(false);
    expect(categoryFitsType('Pagamento de Fatura', 'entrada', lookup)).toBe(false);
    expect(categoryFitsType('Alimentação', 'entrada')).toBe(false);
    expect(categoryFitsType('Diversos', 'entrada', lookup)).toBe(true);
  });

  it('compara o nome sem acento nem caixa', () => {
    const lookup = categoryTypeLookup(CATEGORIES);
    expect(lookup('energia')).toBe('saida');
    expect(lookup('DIARIA')).toBe('entrada');
    expect(lookup('Nunca vista')).toBeUndefined();
  });

  it('lista só as ativas do lado pedido; seleção mista fica com as de ambos', () => {
    const names = (dirs: Array<'entrada' | 'saida'>) => categoriesForDirections(CATEGORIES, dirs).map(c => c.name);
    expect(names(['saida'])).toEqual(['Energia', 'PAGAMENTO CARTÃO C6 BANK', 'Diversos']);
    expect(names(['entrada'])).toEqual(['Diária', 'Salário', '13º Salário', 'Diversos']);
    expect(names(['entrada', 'saida'])).toEqual(['Diversos']);
  });
});

describe('classificação automática respeita o tipo', () => {
  const lookup = categoryTypeLookup(CATEGORIES);
  const rules = [{ keywords: ['pix transf weliton'], category: 'PAGAMENTO CARTÃO C6 BANK' }];

  it('regra de categoria de despesa não vale para uma entrada', () => {
    expect(categoryFromUserRules('PIX TRANSF WELITON23 08', 'entrada', rules, lookup)).toBeUndefined();
    expect(categoryFromUserRules('PIX TRANSF WELITON23 08', 'saida', rules, lookup)).toBe('PAGAMENTO CARTÃO C6 BANK');
  });

  it('o histórico não empresta categoria do outro lado', () => {
    const history = [{ id: 'h1', description: 'PIX TRANSF WELITON', type: 'saida', category: 'PAGAMENTO CARTÃO C6 BANK', date: '2026-08-01' }];
    expect(categorizeTransaction('PIX TRANSF WELITON', history as never, [], 'entrada', lookup)).toBeUndefined();
    expect(categorizeTransaction('PIX TRANSF WELITON', history as never, [], 'saida', lookup)).toBe('PAGAMENTO CARTÃO C6 BANK');
  });

  it('fitsType sem lista usa os tipos padrão', () => {
    expect(fitsType('Pagamento de Fatura', 'entrada')).toBe(false);
    expect(fitsType('Salário', 'saida')).toBe(false);
    expect(fitsType('Qualquer nome', 'entrada')).toBe(true);
    expect(fitsType('Salário', undefined)).toBe(true);
  });
});
