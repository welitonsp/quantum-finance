// Filtros salvos de Movimentações, por conta e só neste aparelho. O que tem texto
// digitado, valor ou nome de pessoa nunca é gravado: vale enquanto o app está aberto.
import { useState } from 'react';
import { z } from 'zod';
import type { FilterSnapshot } from './hooks/useTransactionFilters';

export const MAX_SAVED_FILTERS = 5;

export interface SavedFilter { id: string; filters: FilterSnapshot }

const day = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const nothing = z.literal('');
/** `strict` e os campos vazios barram qualquer texto, valor ou pessoa no que é gravado e lido. */
const storedSchema = z.object({
  id: z.string().min(1).max(60),
  filters: z.object({
    search: nothing, valueMin: nothing, valueMax: nothing, filterPerson: nothing,
    filterType: z.enum(['all', 'entrada', 'saida', 'transferencia']),
    filterCat: z.string().max(80),
    dateFrom: day,
    dateTo: day,
    filterOrigin: z.enum(['', 'manual', 'csv', 'ofx', 'pdf']),
    filterReconciliationStatus: z.enum(['all', 'reconciled', 'unreconciled']),
    filterRisk: z.enum(['all', 'elevated', 'anomalous']),
    filterWhere: z.union([nothing, z.string().regex(/^(account|card):[\w-]{1,60}$/)]),
    filterPayWay: z.enum(['', 'carteira_digital', 'virtual', 'cartao_senha', 'sem_simbolo']),
  }).strict(),
}).strict();

const storageKey = (uid: string) => `qf:movimentacoes:filtros:${uid}`;

/** O filtro pode ficar gravado no aparelho? */
export const canKeepFilter = (filters: FilterSnapshot): boolean =>
  storedSchema.shape.filters.safeParse(filters).success;

export function readSavedFilters(uid: string): SavedFilter[] {
  if (!uid) return [];
  try {
    const list: unknown = JSON.parse(window.localStorage.getItem(storageKey(uid)) ?? '[]');
    if (!Array.isArray(list)) return [];
    return list.flatMap(item => {
      const parsed = storedSchema.safeParse(item);
      return parsed.success ? [parsed.data] : [];
    }).slice(-MAX_SAVED_FILTERS);
  } catch {
    return [];
  }
}

function writeSavedFilters(uid: string, items: readonly SavedFilter[]): void {
  if (!uid) return;
  try {
    const kept = items.filter(item => canKeepFilter(item.filters));
    if (kept.length > 0) window.localStorage.setItem(storageKey(uid), JSON.stringify(kept));
    else window.localStorage.removeItem(storageKey(uid));
  } catch {
    // sem armazenamento: a lista vale só enquanto o app está aberto
  }
}

/** Lista da conta atual. Trocar de conta mostra a dela, nunca a da anterior. */
export function useSavedFilters(uid: string) {
  const [state, setState] = useState(() => ({ uid, items: readSavedFilters(uid) }));
  const current = state.uid === uid ? state : { uid, items: readSavedFilters(uid) };
  if (current !== state) setState(current);

  const replace = (items: SavedFilter[]) => {
    setState({ uid, items });
    writeSavedFilters(uid, items);
  };
  return {
    saved: current.items,
    save: (filters: FilterSnapshot) =>
      replace([...current.items, { id: crypto.randomUUID(), filters }].slice(-MAX_SAVED_FILTERS)),
    remove: (id: string) => replace(current.items.filter(item => item.id !== id)),
  };
}
