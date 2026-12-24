// Bens da pessoa (casa, carro). Entram só no patrimônio líquido: nunca em saldo,
// reserva, projeção ou "Posso gastar". Só existem no Supabase.
import type { Centavos } from '../shared/types/money';
import { DATA_BACKEND } from '../shared/config/backend';
import { useAssetsSupabase } from './supabase/useAssetsSupabase';

export type AssetKind = 'imovel' | 'veiculo' | 'outro';

export interface Asset {
  id: string;
  name: string;
  kind: AssetKind;
  /** Quanto vale hoje, sem descontar financiamento: a dívida já é descontada à parte. */
  valueCents: Centavos;
  /** Dia em que o valor foi informado (YYYY-MM-DD). */
  valuedOn: string;
}

export type AssetInput = Omit<Asset, 'id'>;

export interface UseAssetsReturn {
  assets: Asset[];
  /** Só com 'ready' a lista está confirmada e o patrimônio pode ser somado. */
  status: 'loading' | 'ready' | 'unavailable';
  addAsset: (data: AssetInput) => Promise<void>;
  updateAsset: (id: string, data: AssetInput) => Promise<void>;
  removeAsset: (id: string) => Promise<void>;
}

/** Soma dos bens em centavos inteiros. */
export function sumAssetsCents(assets: readonly Pick<Asset, 'valueCents'>[]): Centavos {
  return assets.reduce((sum, asset) => sum + Math.max(0, asset.valueCents), 0) as Centavos;
}

const unsupported = () => Promise.reject(new Error('Bens não estão disponíveis nesta versão.'));
const NO_ASSETS: UseAssetsReturn = {
  assets: [], status: 'ready', addAsset: unsupported, updateAsset: unsupported, removeAsset: unsupported,
};

export const useAssets: (uid: string) => UseAssetsReturn =
  DATA_BACKEND === 'supabase' ? useAssetsSupabase : () => NO_ASSETS;
