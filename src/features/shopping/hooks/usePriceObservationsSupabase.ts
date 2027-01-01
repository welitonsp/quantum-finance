// Histórico de preços no Supabase (tabela public.price_observations).
// O cliente não insere direto: a gravação passa pela RPC record_price_observations
// (security definer), que valida, normaliza a quantidade e registra o processamento.
import { useCallback } from 'react';
import { z } from 'zod';
import { getSupabase } from '../../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import type { PriceObservation, ShoppingUnit } from '../../../shared/types/shopping';
import { priceObservationCreateSchema } from '../../../shared/schemas/shoppingSchemas';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';
import { useSupabaseTable } from '../../../hooks/supabase/useSupabaseTable';
import {
  normalizeProductName, observationsForProduct, PRICE_BATCH_STATUSES, PRICE_OBSERVATIONS_LIMIT,
  type PriceBatchItem, type PriceBatchStatus, type UsePriceObservationsReturn,
} from './priceObservationRules';

export interface PriceObservationRow {
  id: string;
  user_id: string;
  product_name: string | null;
  store: string | null;
  unit_price_cents: number | string | null;
  quantity: string | null;
  unit: string | null;
  observed_at: string | null;
  source_list_id: string | null;
  created_at: string | null;
}

export function mapPriceObservationRow(row: PriceObservationRow): PriceObservation {
  const obs: PriceObservation = {
    id: row.id,
    uid: row.user_id,
    productName: row.product_name ?? '',
    store: row.store ?? '',
    unitPriceCents: centsFromBigint(row.unit_price_cents),
    quantity: row.quantity ?? '',
    unit: (row.unit ?? 'un') as ShoppingUnit,
    observedAt: row.observed_at ?? '',
    createdAt: row.created_at ?? '',
    schemaVersion: 1,
  };
  if (row.source_list_id) obs.sourceListId = row.source_list_id;
  return obs;
}

const statusesSchema = z.array(z.enum(PRICE_BATCH_STATUSES));

const PRICE_OPTIONS = {
  table: 'price_observations',
  columns: 'id, user_id, product_name, store, unit_price_cents, quantity, unit, observed_at, source_list_id, created_at',
  orderBy: 'observed_at',
  ascending: false,
  limit: PRICE_OBSERVATIONS_LIMIT,
  map: mapPriceObservationRow,
  loadOp: 'price_observations_load',
} as const;

export function usePriceObservationsSupabase(uid: string): UsePriceObservationsReturn {
  const { items: observations, loading, error, refresh } =
    useSupabaseTable<PriceObservationRow, PriceObservation>(uid, PRICE_OPTIONS);

  const recordObservations = useCallback(async (batch: readonly PriceBatchItem[]): Promise<PriceBatchStatus[]> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const result: PriceBatchStatus[] = batch.map(() => 'invalido');
    const rows = batch.flatMap(({ id, payload }, index) => {
      const parsed = priceObservationCreateSchema.safeParse({
        ...payload,
        productName: normalizeProductName(payload.productName),
        store: payload.store.trim(),
      });
      return parsed.success ? [{ index, row: {
        id,
        product_name: parsed.data.productName,
        store: parsed.data.store,
        unit_price_cents: parsed.data.unitPriceCents,
        quantity: parsed.data.quantity,
        unit: parsed.data.unit,
        observed_at: parsed.data.observedAt,
      } }] : [];
    });
    if (rows.length === 0) return result;
    const { data, error } = await getSupabase().rpc('record_price_observations', { p_rows: rows.map(({ row }) => row) });
    const statuses = statusesSchema.length(rows.length).safeParse(data);
    if (error || !statuses.success) {
      logSanitizedFirebaseError('price_observation_add', error);
      throw new Error('Não foi possível registrar os preços.');
    }
    rows.forEach(({ index }, i) => { result[index] = statuses.data[i]!; });
    await refresh();
    return result;
  }, [uid, refresh]);

  const forProduct = useCallback(
    (productName: string) => observationsForProduct(observations, productName),
    [observations],
  );

  return { observations, loading, referenceReady: !!uid && !loading && !error, recordObservations, forProduct };
}
