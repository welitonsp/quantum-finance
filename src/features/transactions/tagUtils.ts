/**
 * Etiquetas (subcategorias livres) de um lançamento.
 *
 * Limites iguais aos do banco e do schema Zod: no máximo 20 etiquetas,
 * cada uma com até 32 caracteres. Etiquetas são guardadas em minúsculas,
 * que é como o cálculo do IR já as compara.
 */
export const MAX_TAGS = 20;
export const MAX_TAG_LENGTH = 32;

/** Etiquetas que o próprio app usa e que a pessoa não deve apagar à mão. */
export const SYSTEM_TAGS: ReadonlySet<string> = new Set(['folha-liquido']);

export function isSystemTag(tag: string): boolean {
  return SYSTEM_TAGS.has(tag.trim().toLowerCase());
}

/** Limpa o texto digitado: tira "#", espaços extras e corta no limite. */
export function normalizeTag(raw: string): string {
  return raw
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^#+/, '')
    .trim()
    .toLowerCase()
    .slice(0, MAX_TAG_LENGTH)
    .trim();
}

export type AddTagResult =
  | { ok: true; tags: string[] }
  | { ok: false; reason: 'empty' | 'duplicate' | 'full'; tags: string[] };

/** Acrescenta uma ou mais etiquetas (separadas por vírgula) sem repetir. */
export function addTags(current: readonly string[], raw: string): AddTagResult {
  const pieces = raw.split(',').map(normalizeTag).filter(Boolean);
  if (pieces.length === 0) return { ok: false, reason: 'empty', tags: [...current] };
  const next = [...current];
  const seen = new Set(next.map(t => t.toLowerCase()));
  let added = 0;
  let full = false;
  for (const tag of pieces) {
    if (seen.has(tag)) continue;
    if (next.length >= MAX_TAGS) { full = true; break; }
    next.push(tag);
    seen.add(tag);
    added += 1;
  }
  if (added > 0) return { ok: true, tags: next };
  return { ok: false, reason: full ? 'full' : 'duplicate', tags: next };
}

export function removeTag(current: readonly string[], tag: string): string[] {
  if (isSystemTag(tag)) return [...current];
  return current.filter(t => t !== tag);
}

/** Etiquetas para mostrar na lista (as do sistema ficam de fora). */
export function visibleTags(tags: readonly string[] | undefined): string[] {
  return (tags ?? []).filter(t => t && !isSystemTag(t));
}
