import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    rules: [] as CategoryRule[], loading: false,
    addRule: async () => undefined, removeRule: async () => undefined,
  },
}));
vi.mock('./supabase/useCategoryRulesSupabase', () => ({ useCategoryRuleStoreSupabase: () => store }));

import { useCategoryRules, type CategoryRule } from './useCategoryRules';

describe('useCategoryRules', () => {
  it('sem regras, a lista para o categorizador fica vazia', () => {
    store.rules = [];
    const { result } = renderHook(() => useCategoryRules('u1'));
    expect(result.current.asUserRules).toEqual([]);
  });

  it('asUserRules expõe { keywords: [keyword], category }', () => {
    store.rules = [{ id: 'r1', keyword: 'uber', category: 'Transporte' }];
    const { result } = renderHook(() => useCategoryRules('u1'));
    expect(result.current.rules).toHaveLength(1);
    expect(result.current.asUserRules).toEqual([{ keywords: ['uber'], category: 'Transporte' }]);
  });
});
