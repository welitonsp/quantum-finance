// Regras puras dos itens de uma lista de compras, iguais no Firebase e no Supabase.
import Decimal from 'decimal.js';
import type { ShoppingList, ShoppingListItem, ShoppingUnit } from '../../../shared/types/shopping';
import type { Centavos } from '../../../shared/types/money';
import type { z } from 'zod';
import type { shoppingListItemCheckSchema } from '../../../shared/schemas/shoppingSchemas';

export type NewItemFields = Omit<ShoppingListItem, 'id' | 'createdAt' | 'checkedAt' | 'actualUnitPriceCents' | 'actualTotalCents'>;

export interface AddItemPayload {
  productName: string;
  quantity: string;
  unit: ShoppingUnit;
  estimatedUnitPriceCents: Centavos;
  estimatedTotalCents: Centavos;
  store?: string;
  checked?: boolean;
  notes?: string;
}

export interface CheckItemPayload {
  checked: boolean;
  actualUnitPriceCents?: Centavos;
  actualTotalCents?: Centavos;
  store?: string;
}

export interface NewListInput {
  /** Nasce no aparelho e vale para todas as tentativas da mesma lista. */
  id: string;
  name: string;
  scheduledDate?: string | undefined;
  items: AddItemPayload[];
}

/** A lista mudou em outro aparelho de um jeito que só a pessoa decide. A mensagem vai para a tela. */
export class ListConflictError extends Error {
  override name = 'ListConflictError';
}

export interface UseShoppingListsReturn {
  lists: ShoppingList[];
  loading: boolean;
  /** Grava a lista com todos os itens de uma vez. Repetir com o mesmo `id` não cria outra. */
  createList: (input: NewListInput) => Promise<string>;
  deleteList: (listId: string) => Promise<void>;
  checkItem: (listId: string, itemId: string, payload: CheckItemPayload) => Promise<void>;
  removeItem: (listId: string, itemId: string) => Promise<void>;
  finishList: (listId: string) => Promise<void>;
  linkTransaction: (listId: string, transactionId: string) => Promise<void>;
}

export function buildItem(payload: NewItemFields): ShoppingListItem {
  return {
    ...payload,
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
}

export function computeEstimatedTotal(items: ShoppingListItem[]): Centavos {
  return items.reduce((acc, item) => {
    const val = new Decimal(acc).plus(item.estimatedTotalCents);
    return val.toNumber() as Centavos;
  }, 0 as Centavos);
}

export function computeActualTotal(items: ShoppingListItem[]): Centavos {
  return items.reduce((acc, item) => {
    if (!item.checked || item.actualTotalCents === undefined) return acc;
    return new Decimal(acc).plus(item.actualTotalCents).toNumber() as Centavos;
  }, 0 as Centavos);
}

type ParsedCheck = z.infer<typeof shoppingListItemCheckSchema>;

export interface DerivedList {
  items: ShoppingListItem[];
  estimatedTotalCents: Centavos;
  /** Null quando nenhum item marcado tem preço informado: é "não sei", não zero. */
  actualTotalCents: Centavos | null;
  status: ShoppingList['status'];
}

/** Totais e situação da lista saem sempre dos itens; nada é aproveitado do estado anterior. */
export function deriveList(items: ShoppingListItem[]): DerivedList {
  const marked = items.filter((it) => it.checked);
  return {
    items,
    estimatedTotalCents: computeEstimatedTotal(items),
    actualTotalCents: marked.some((it) => it.actualTotalCents !== undefined) ? computeActualTotal(items) : null,
    status: marked.length === 0 ? 'open' : marked.length === items.length ? 'done' : 'in_progress',
  };
}

export interface KnownPriceComparison {
  /** Estimado menos pago, só dos itens com preço informado (positivo = pagou menos). */
  differenceCents: number;
  priced: number;
  marked: number;
}

/** Compara estimado e pago apenas nos itens marcados que têm preço; null sem nenhum. */
export function compareKnownPrices(items: readonly ShoppingListItem[]): KnownPriceComparison | null {
  const marked = items.filter((it) => it.checked);
  const priced = marked.filter((it) => it.actualTotalCents !== undefined);
  if (priced.length === 0) return null;
  return {
    differenceCents: priced.reduce((acc, it) => acc + it.estimatedTotalCents - it.actualTotalCents!, 0),
    priced: priced.length,
    marked: marked.length,
  };
}

/**
 * Marca/desmarca um item e devolve a lista com totais e situação refeitos.
 * O pedido é «marcar o arroz», não «inverter o arroz»: pode ser refeito sobre uma lista
 * que mudou. Preço já informado em outro aparelho nunca é trocado nem apagado em silêncio.
 */
export function applyCheck(current: Pick<ShoppingList, 'items'>, itemId: string, parsed: ParsedCheck): DerivedList {
  const target = current.items.find((it) => it.id === itemId);
  if (!target) throw new ListConflictError('Este item já foi removido da lista.');
  if (parsed.checked && target.checked) {
    if (parsed.actualTotalCents === undefined || parsed.actualTotalCents === target.actualTotalCents) return deriveList(current.items);
    if (target.actualTotalCents !== undefined) {
      throw new ListConflictError('Este item já foi marcado com outro preço. Confira antes de mudar.');
    }
  }
  return deriveList(current.items.map((it) => {
    if (it.id !== itemId) return it;
    const { checkedAt: _c, actualUnitPriceCents: _u, actualTotalCents: _t, ...rest } = it;
    const base: ShoppingListItem = { ...rest, checked: parsed.checked };
    if (!parsed.checked) return base;
    const updated: ShoppingListItem = { ...base, checkedAt: new Date().toISOString() };
    if (parsed.actualUnitPriceCents !== undefined) updated.actualUnitPriceCents = parsed.actualUnitPriceCents as Centavos;
    if (parsed.actualTotalCents !== undefined) updated.actualTotalCents = parsed.actualTotalCents as Centavos;
    if (parsed.store !== undefined) updated.store = parsed.store;
    return updated;
  }));
}

/** Tira um item. `seenChecked` é como ele estava na tela de quem pediu. */
export function applyRemove(current: Pick<ShoppingList, 'items'>, itemId: string, seenChecked: boolean): DerivedList {
  if (!seenChecked && current.items.some((it) => it.id === itemId && it.checked)) {
    throw new ListConflictError('Este item acabou de ser marcado como comprado. Confira antes de remover.');
  }
  return deriveList(current.items.filter((it) => it.id !== itemId));
}
