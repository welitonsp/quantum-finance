import { DATA_BACKEND } from '../../../shared/config/backend';
import { callQuantumAiSupabase } from '../../ai-chat/quantumAiSupabase';
import { PRODUCT_CATEGORIES, type ProductCategory } from './productIdentity';

export const PRODUCT_AI_ENABLED = DATA_BACKEND === 'supabase' && import.meta.env.VITE_ENABLE_PRODUCT_AI === 'true';
export const PRODUCT_AI_MAX_BATCH = 20;

export interface ProductAiRow { id: string; description: string }
export interface ProductAiSuggestion { id: string; family: string; category: ProductCategory }

const ALLOWED_DESCRIPTION = /^[\p{L}\p{M}\d .,/()%+'-]+$/u;
const SENSITIVE = /\b(?:cpf|cnpj|chave\s+de\s+acesso|nota\s+fiscal|sefaz|xml|qr\s*code|email|telefone|system|assistant|user|prompt|ignore\s+(?:as|todas|previous))\b|https?:|www\.|@|\d{8,}/i;
const FAMILY = /^[\p{L}\p{M}][\p{L}\p{M} -]{1,59}$/u;

/** Minimize antes de qualquer envio; a Edge Function revalida o contrato. */
export function safeProductAiDescription(value: string): string | null {
  if (value.length > 120 || /[\r\n\t]/.test(value)) return null;
  const description = value.trim().replace(/ {2,}/g, ' ');
  if (description.length < 2 || !ALLOWED_DESCRIPTION.test(description) || SENSITIVE.test(description)) return null;
  if (/\d{8,}/.test(description.replace(/[\s./()-]/g, ''))) return null;
  return description;
}

export function buildProductAiRows(descriptions: readonly string[], previouslySent: readonly string[] = []): ProductAiRow[] {
  const blocked = new Set(previouslySent.map(name => name.toLowerCase()));
  const seen = new Set<string>();
  const rows: ProductAiRow[] = [];
  for (const input of descriptions) {
    const description = safeProductAiDescription(input);
    if (!description) continue;
    const normalized = description.toLowerCase();
    if (seen.has(normalized) || blocked.has(normalized)) continue;
    seen.add(normalized);
    rows.push({ id: 'p_' + rows.length, description });
    if (rows.length === PRODUCT_AI_MAX_BATCH) break;
  }
  return rows;
}

export function validateProductAiSuggestions(value: unknown, rows: readonly ProductAiRow[]): ProductAiSuggestion[] {
  if (!Array.isArray(value)) return [];
  const allowedIds = new Set(rows.map(row => row.id));
  const mapped = new Map<string, ProductAiSuggestion>();
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const entry of value) {
    if (!entry || typeof entry !== 'object' || Array.isArray(entry)) continue;
    const item = entry as Record<string, unknown>;
    if (typeof item.id !== 'string' || !allowedIds.has(item.id)) continue;
    if (seen.has(item.id)) duplicates.add(item.id);
    seen.add(item.id);
    if (Object.keys(item).length !== 3 || typeof item.family !== 'string' ||
      !FAMILY.test(item.family.trim()) || SENSITIVE.test(item.family) ||
      typeof item.category !== 'string' || item.category === 'Não classificado' ||
      !PRODUCT_CATEGORIES.includes(item.category as ProductCategory)) continue;
    mapped.set(item.id, { id: item.id, family: item.family.trim(), category: item.category as ProductCategory });
  }
  return rows.flatMap(row => {
    const suggestion = mapped.get(row.id);
    return suggestion && !duplicates.has(row.id) ? [suggestion] : [];
  });
}

/** Só chamada após clique do usuário; a função exige consentimento, JWT e quota. */
export async function requestProductAiSuggestions(rows: readonly ProductAiRow[]): Promise<ProductAiSuggestion[]> {
  if (!PRODUCT_AI_ENABLED) throw new Error('Classificação IA indisponível neste ambiente.');
  if (!rows.length || rows.length > PRODUCT_AI_MAX_BATCH || rows.some(row => safeProductAiDescription(row.description) !== row.description)) {
    throw new Error('Lote de produtos inválido.');
  }
  const value = await callQuantumAiSupabase('classifyProductsBatch', { products: rows }, 55);
  return validateProductAiSuggestions(value, rows);
}
