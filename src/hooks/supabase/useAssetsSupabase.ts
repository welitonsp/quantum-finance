// Bens no Supabase (tabela public.assets). Histórico por trigger no banco.
import { useCallback } from 'react';
import { getSupabase } from '../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import type { Asset, AssetInput, AssetKind, UseAssetsReturn } from '../useAssets';
import { centsFromBigint } from './useAccountsSupabase';
import { useSupabaseTable } from './useSupabaseTable';

export interface AssetRow {
  id: string;
  name: string | null;
  kind: string | null;
  value_cents: number | string | null;
  valued_on: string | null;
}

const KINDS: readonly string[] = ['imovel', 'veiculo', 'outro'] satisfies AssetKind[];

export function mapAssetRow(row: AssetRow): Asset {
  return {
    id: row.id,
    name: row.name ?? '',
    kind: row.kind && KINDS.includes(row.kind) ? row.kind as AssetKind : 'outro',
    valueCents: centsFromBigint(row.value_cents),
    valuedOn: row.valued_on ?? '',
  };
}

const toColumns = (data: AssetInput) => ({
  name: data.name, kind: data.kind, value_cents: data.valueCents, valued_on: data.valuedOn,
});

const ASSET_OPTIONS = {
  table: 'assets',
  columns: 'id, name, kind, value_cents, valued_on',
  orderBy: 'created_at',
  verifyFullCount: true,
  map: mapAssetRow,
  loadOp: 'assets_load',
} as const;

export function useAssetsSupabase(uid: string): UseAssetsReturn {
  const { items, error, readyForEstimates, refreshEverywhere } = useSupabaseTable<AssetRow, Asset>(uid, ASSET_OPTIONS);

  const addAsset = useCallback(async (data: AssetInput): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { error } = await getSupabase().from('assets').insert(toColumns(data));
    if (error) {
      logSanitizedFirebaseError('asset_create', error);
      throw new Error('Não foi possível salvar o bem.');
    }
    await refreshEverywhere();
  }, [uid, refreshEverywhere]);

  const updateAsset = useCallback(async (id: string, data: AssetInput): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { error } = await getSupabase().from('assets').update(toColumns(data)).eq('id', id);
    if (error) {
      logSanitizedFirebaseError('asset_update', error);
      throw new Error('Não foi possível salvar o bem.');
    }
    await refreshEverywhere();
  }, [uid, refreshEverywhere]);

  const removeAsset = useCallback(async (id: string): Promise<void> => {
    if (!uid) throw new Error('Usuário não autenticado.');
    const { error } = await getSupabase().from('assets').delete().eq('id', id);
    if (error) {
      logSanitizedFirebaseError('asset_delete', error);
      throw new Error('Não foi possível excluir o bem.');
    }
    await refreshEverywhere();
  }, [uid, refreshEverywhere]);

  const status = error ? 'unavailable' : readyForEstimates ? 'ready' : 'loading';
  return { assets: items, status, addAsset, updateAsset, removeAsset };
}
