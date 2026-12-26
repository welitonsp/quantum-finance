import { useMemo } from 'react';
import { useCategoryRuleStoreSupabase } from './supabase/useCategoryRulesSupabase';

export interface CategoryRule {
  id: string;
  keyword: string;
  category: string;
}

export interface UserCategoryRule {
  keywords: string[];
  category: string;
}

/** Camada de armazenamento das regras. */
export interface CategoryRuleStore {
  rules: CategoryRule[];
  loading: boolean;
  /** Grava a regra; a palavra-chave já chega normalizada (trim + minúsculas). */
  addRule: (keyword: string, category: string) => Promise<void>;
  removeRule: (ruleId: string) => Promise<void>;
}

interface UseCategoryRulesReturn extends CategoryRuleStore {
  /** Formato compatível com autoCategorize/categorizeTransaction */
  asUserRules: UserCategoryRule[];
}

const useCategoryRuleStore: (uid: string) => CategoryRuleStore =
  useCategoryRuleStoreSupabase;

/**
 * Regras de categorização automática do usuário.
 * Leitura principal instanciada em App.tsx; a tela de configurações usa o
 * mesmo hook para gravar/apagar.
 */
export function useCategoryRules(uid: string): UseCategoryRulesReturn {
  const store = useCategoryRuleStore(uid);

  // Converte para formato consumido por autoCategorize / categorizeTransaction
  const asUserRules = useMemo<UserCategoryRule[]>(
    () => store.rules.map(r => ({ keywords: [r.keyword], category: r.category })),
    [store.rules],
  );

  return { ...store, asUserRules };
}
