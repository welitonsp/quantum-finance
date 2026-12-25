import { type UseShoppingListsReturn } from './shoppingListItems';
import { useShoppingListsSupabase } from './useShoppingListsSupabase';

export type { AddItemPayload, CheckItemPayload, UseShoppingListsReturn } from './shoppingListItems';

export const useShoppingLists: (uid: string) => UseShoppingListsReturn =
  useShoppingListsSupabase;
