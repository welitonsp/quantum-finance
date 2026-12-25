import { describe, expect, it } from 'vitest';
import {
  CATEGORY_GROUPS, DEFAULT_CATEGORY_CATALOG, categoryGroupLookup, displayColorOf, displayIconOf,
  groupOfCategory, isCategoryGroupKey, sectionsByGroup, sumByGroup,
} from './categoryCatalog';
import { ALLOWED_CATEGORIES } from '../schemas/financialSchemas';
import { normalizeCategoryName } from '../schemas/categorySchemas';

describe('catálogo de categorias', () => {
  it('toda categoria padrão aponta para um grupo que existe', () => {
    for (const category of DEFAULT_CATEGORY_CATALOG) expect(isCategoryGroupKey(category.group)).toBe(true);
  });

  it('não repete nome (nem pela forma normalizada)', () => {
    const names = DEFAULT_CATEGORY_CATALOG.map(c => normalizeCategoryName(c.name));
    expect(new Set(names).size).toBe(names.length);
  });

  it('mantém todas as categorias que a IA e a importação já usam', () => {
    const names = new Set(DEFAULT_CATEGORY_CATALOG.map(c => c.name));
    for (const name of ALLOWED_CATEGORIES) expect(names.has(name)).toBe(true);
  });

  it('cores dos grupos são hex de 6 dígitos e só Pagamento de cartão fica fora do gasto', () => {
    for (const group of CATEGORY_GROUPS) expect(group.color).toMatch(/^#[0-9a-f]{6}$/);
    expect(CATEGORY_GROUPS.filter(g => g.outOfSpending).map(g => g.key)).toEqual(['cartao']);
  });

  it('grupo: o escolhido pela pessoa vence o do catálogo; nome desconhecido cai em Outros', () => {
    expect(groupOfCategory({ name: 'Farmácia' }).key).toBe('saude');
    expect(groupOfCategory({ name: 'Farmácia', groupKey: 'compras' }).key).toBe('compras');
    expect(groupOfCategory({ name: 'Coisa nova' }).key).toBe('outros');
    expect(groupOfCategory({ name: 'Coisa nova', groupKey: 'inexistente' }).key).toBe('outros');
  });

  it('lookup acha o grupo da categoria criada pelo nome gravado no lançamento', () => {
    const lookup = categoryGroupLookup([{ name: 'Água e esgoto', groupKey: 'casa' }]);
    expect(lookup('ÁGUA E ESGOTO').key).toBe('casa');
    expect(lookup('Combustível').key).toBe('transporte');
  });

  it('separa por grupo na ordem do catálogo, mantendo a ordem dentro do grupo', () => {
    const sections = sectionsByGroup([
      { name: 'Outros' }, { name: 'Farmácia' }, { name: 'Moradia' }, { name: 'Dentista' },
    ]);
    expect(sections.map(s => s.group.key)).toEqual(['casa', 'saude', 'outros']);
    expect(sections[1]!.items.map(i => i.name)).toEqual(['Farmácia', 'Dentista']);
  });

  it('categoria criada sem cor nem ícone usa os do grupo', () => {
    const own = { name: 'Academia do bairro', groupKey: 'saude', color: '#64748b', icon: '•' };
    expect(displayColorOf(own)).toBe(CATEGORY_GROUPS.find(g => g.key === 'saude')!.color);
    expect(displayIconOf(own)).toBe('❤️');
    expect(displayColorOf({ ...own, color: '#123456' })).toBe('#123456');
  });

  it('soma por grupo em centavos e deixa fora o pagamento de cartão', () => {
    const lookup = categoryGroupLookup([]);
    const totals = sumByGroup([
      { name: 'Farmácia', value: 10.1 },
      { name: 'Dentista', value: 20.2 },
      { name: 'Alimentação', value: 5 },
      { name: 'Pagamento de Fatura', value: 999 },
    ], lookup);
    expect(totals.map(t => [t.groupKey, t.value])).toEqual([['saude', 30.3], ['alimentacao', 5]]);
  });
});
