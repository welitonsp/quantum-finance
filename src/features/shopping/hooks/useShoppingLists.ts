import { type UseShoppingListsReturn } from './shoppingListItems';
import { useShoppingListsSupabase } from './useShoppingListsSupabase';

export { ListConflictError } from './shoppingListItems';
export type { AddItemPayload, CheckItemPayload, NewListInput, UseShoppingListsReturn } from './shoppingListItems';

export const useShoppingLists: (uid: string) => UseShoppingListsReturn =
  useShoppingListsSupabase;
