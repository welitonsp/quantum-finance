// Batch AI categorization via GeminiService (Cloud Functions — API key never exposed)
import { GeminiService } from '../features/ai-chat/GeminiService';
import type { Transaction } from '../shared/types/transaction';
import { CATEGORY_KEYWORDS } from '../shared/data/categoryKeywords';
import type { UserCategoryRule } from '../hooks/useCategoryRules';
import { categoryFromUserRules, fitsType, normalizeCategoryText } from './userCategoryRules';
import type { CategoryTypeLookup } from './categoryDirection';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';

export { normalizeCategoryText };

// ─── Deterministic categorization (no external AI) ───────────────────────────

/** Categoria pelo dicionário de palavras-chave, para um texto já normalizado. */
function categoryFromKeywords(normalized: string): string | undefined {
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some(kw => normalized.includes(kw.toLowerCase()))) return category;
  }
  return undefined;
}

function topCategory(catMap: Map<string, number>): string {
  let top = '';
  let max = 0;
  for (const [cat, count] of catMap) {
    if (count > max) { max = count; top = cat; }
  }
  return top;
}

/**
 * Returns the most likely category for a description based on transaction history
 * and keyword fallback. Returns undefined when no match is found.
 * Never mutates caller data — only call when tx.category is absent.
 */
export function categorizeTransaction(
  description: string,
  history: Transaction[],
  userRules: UserCategoryRule[] = [],
  /** Tipo do lançamento: a sugestão só usa categoria do mesmo lado (receita ou despesa). */
  type?: string,
  /** Tipo das categorias da pessoa; sem ele, valem só os tipos das categorias padrão. */
  lookup?: CategoryTypeLookup,
): string | undefined {
  if (!description?.trim()) return undefined;
  const normalized = normalizeCategoryText(description);
  if (!normalized) return undefined;

  // FIX P0.1: Regras do usuário > histórico > dicionário
  const byRule = categoryFromUserRules(description, type, userRules, lookup);
  if (byRule) return byRule;

  // Build frequency map in one pass — O(n)
  const freq = new Map<string, Map<string, number>>();
  for (const tx of history) {
    if (!tx.description || !tx.category || !fitsType(tx.category, type, lookup)) continue;
    const key = normalizeCategoryText(tx.description);
    if (!key) continue;
    let catMap = freq.get(key);
    if (!catMap) { catMap = new Map(); freq.set(key, catMap); }
    catMap.set(tx.category, (catMap.get(tx.category) ?? 0) + 1);
  }

  // 1. Exact match
  const exact = freq.get(normalized);
  if (exact) return topCategory(exact);

  // 2. Partial match (substring in either direction)
  for (const [key, catMap] of freq) {
    if (normalized.includes(key) || key.includes(normalized)) {
      return topCategory(catMap);
    }
  }

  // 3. Keyword fallback
  const byKeyword = categoryFromKeywords(normalized);
  return byKeyword && fitsType(byKeyword, type, lookup) ? byKeyword : undefined;
}

/**
 * Sends an array of UNIQUE descriptions to the AI in a single batch request.
 * Returns a map { description → category }.
 *
 * RULE: exactly 1 Cloud Function call per file import.
 */
export async function batchCategorizeDescriptions(
  descriptions: string[],
  /** Categorias criadas pela pessoa; a IA pode sugerir uma delas. */
  userCategories: readonly string[] = [],
): Promise<Record<string, string>> {
  const unique = [...new Set(descriptions.filter(d => d?.trim()))];
  if (!unique.length) return {};

  const descriptionByOpaqueId = new Map<string, string>();
  const pseudoTxs = unique.map((desc, index) => {
    const id = `tx_${index}`;
    descriptionByOpaqueId.set(id, desc);
    return { id, description: desc };
  });

  try {
    const results = await GeminiService.categorizeTransactionsBatch(pseudoTxs, userCategories);
    const map: Record<string, string> = {};
    results.forEach(r => {
      const description = descriptionByOpaqueId.get(r.id);
      if (description && r.category) map[description] = r.category;
    });
    return map;
  } catch (err) {
    logSanitizedFirebaseError('ai_category', err);
    return {};
  }
}

/**
 * Enriches a transaction array with the categories from a pre-computed map.
 * Only overwrites category if the map has an entry for that description.
 */
export function applyAICategories<T extends { description: string; category?: string }>(
  transactions: T[],
  categoryMap: Record<string, string>
): T[] {
  return transactions.map(tx => {
    const aiCategory = categoryMap[tx.description];
    return aiCategory ? { ...tx, category: aiCategory } : tx;
  });
}

// ─── Sugestões de regras para o que cai em Diversos ─────────────────────────

/** Categoria genérica: lançamentos aqui são candidatos a uma regra. */
export const FALLBACK_CATEGORY = 'Diversos';

export interface CategoryRuleSuggestion {
  /** Palavra-chave pronta para gravar (já na forma normalizada que a regra compara). */
  keyword: string;
  /** Exemplo de descrição original, para o usuário reconhecer o lançamento. */
  example: string;
  /** Quantos lançamentos com essa descrição estão em Diversos ou sem categoria. */
  uncategorizedCount: number;
  /** Mais usada nos lançamentos já classificados com essa descrição; sem histórico, a do dicionário. */
  suggestedCategory?: string;
}

type SuggestionInput = Pick<Transaction, 'description' | 'category' | 'type'> &
  Partial<Pick<Transaction, 'isDeleted' | 'fromAccountId' | 'toAccountId'>>;

interface Options {
  /** Palavras-chave das regras já gravadas. */
  existingKeywords?: readonly string[];
  /** Mínimo de lançamentos em Diversos para sugerir (padrão 2). */
  minOccurrences?: number;
  /** Máximo de sugestões (padrão 8). */
  limit?: number;
}

const MIN_KEYWORD_LENGTH = 3;

/**
 * Palavras que bancos usam para descrever o meio de pagamento, não o gasto.
 * Uma descrição feita só delas (ex.: "PIX ENVIADO", "COMPRA CARTAO DEBITO")
 * casaria com lançamentos de qualquer categoria, então não vira sugestão.
 */
const GENERIC_BANK_WORDS = new Set([
  'pix', 'enviado', 'enviada', 'recebido', 'recebida', 'envio', 'recebimento',
  'ted', 'doc', 'tef', 'transferencia', 'transf', 'trf',
  'pagamento', 'pagto', 'pgto', 'pag', 'pagt',
  'compra', 'compras', 'cartao', 'debito', 'credito', 'deb', 'cred',
  'saque', 'deposito', 'boleto', 'titulo', 'estorno', 'automatico', 'aut',
  'conta', 'cc', 'online', 'qrcode', 'qr', 'code',
  'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'para', 'p', 'com', 'e',
]);

/** Parte da descrição que sobra depois de tirar as palavras genéricas de banco. */
export function specificPart(description: string): string {
  return description
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z\s]/g, ' ')
    .split(/\s+/)
    .filter(word => word && !GENERIC_BANK_WORDS.has(word))
    .join('');
}

function isUncategorized(category: string | undefined): boolean {
  const value = (category ?? '').trim();
  return value === '' || value === FALLBACK_CATEGORY;
}

/**
 * Agrupa por descrição normalizada os lançamentos que caem em Diversos e
 * sugere uma regra para os que se repetem. Puro: não grava nada e não
 * reclassifica lançamentos existentes.
 *
 * Ficam de fora: transferências (não são gasto nem receita), lançamentos
 * excluídos, descrições que uma regra existente já cobre e descrições
 * genéricas de banco (ex.: "PIX ENVIADO"), que não dizem onde foi o gasto.
 */
export function suggestCategoryRules(
  transactions: readonly SuggestionInput[],
  { existingKeywords = [], minOccurrences = 2, limit = 8 }: Options = {},
): CategoryRuleSuggestion[] {
  const keywords = existingKeywords
    .map(k => k.trim().toLowerCase())
    .filter(Boolean);

  const groups = new Map<string, {
    example: string;
    uncategorized: number;
    categories: Map<string, number>;
  }>();

  for (const tx of transactions) {
    if (tx.isDeleted) continue;
    if (tx.type === 'transferencia' || tx.fromAccountId || tx.toAccountId) continue;
    if (!tx.description?.trim()) continue;

    const key = normalizeCategoryText(tx.description);
    if (key.length < MIN_KEYWORD_LENGTH) continue;
    if (specificPart(tx.description).length < MIN_KEYWORD_LENGTH) continue;
    if (keywords.some(kw => key.includes(kw))) continue;

    let group = groups.get(key);
    if (!group) {
      group = { example: tx.description.trim(), uncategorized: 0, categories: new Map() };
      groups.set(key, group);
    }
    if (isUncategorized(tx.category)) {
      group.uncategorized += 1;
    } else {
      const category = tx.category.trim();
      group.categories.set(category, (group.categories.get(category) ?? 0) + 1);
    }
  }

  const suggestions: CategoryRuleSuggestion[] = [];
  for (const [keyword, group] of groups) {
    if (group.uncategorized < minOccurrences) continue;
    let suggestedCategory: string | undefined;
    let best = 0;
    for (const [category, count] of group.categories) {
      if (count > best || (count === best && suggestedCategory !== undefined && category < suggestedCategory)) {
        best = count;
        suggestedCategory = category;
      }
    }
    suggestedCategory ??= categoryFromKeywords(keyword);
    suggestions.push({
      keyword,
      example: group.example,
      uncategorizedCount: group.uncategorized,
      ...(suggestedCategory ? { suggestedCategory } : {}),
    });
  }

  suggestions.sort((a, b) =>
    b.uncategorizedCount - a.uncategorizedCount || a.keyword.localeCompare(b.keyword));
  return suggestions.slice(0, Math.max(0, limit));
}
