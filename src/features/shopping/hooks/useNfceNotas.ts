// Notas fiscais guardadas (tabela public.nfce_notas, só no Supabase).
// Guardar uma nota não cria lançamento nem preço: é só o registro do documento.
import { useCallback, useMemo } from 'react';
import { getSupabase } from '../../../shared/api/supabase/client';
import { DATA_BACKEND } from '../../../shared/config/backend';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import { useSupabaseTable } from '../../../hooks/supabase/useSupabaseTable';
import { buildNota, type NfceNotaInsert, type NfceOrigem } from '../lib/nfceNote';
import type { NfceParseResult } from '../lib/nfceParser';

export type NfceNota = NfceNotaInsert & { id: string };
export type GuardarNotaResultado = 'guardada' | 'ja_guardada' | 'indisponivel';

export interface UseNfceNotasReturn {
  notas: NfceNota[];
  /** Chaves já guardadas, para avisar antes de confirmar. */
  chaves: ReadonlySet<string>;
  /** Há mais notas no banco do que as carregadas. */
  noLimite: boolean;
  guardar: (parsed: NfceParseResult, origem: NfceOrigem, confirmedAt?: Date) => Promise<GuardarNotaResultado>;
  excluir: (id: string) => Promise<void>;
}

export const NFCE_NOTAS_LIMIT = 500;

const NOTAS_OPTIONS = {
  table: 'nfce_notas',
  columns: 'id, chave_acesso, emitente, emitente_cnpj, emitido_em, origem, produtos_cents, desconto_cents, acrescimo_cents, total_cents, aproximado_cents, ibs_cents, cbs_cents, itens',
  orderBy: 'emitido_em',
  ascending: false,
  limit: NFCE_NOTAS_LIMIT,
  map: (row: NfceNota): NfceNota => row,
  loadOp: 'nfce_notas_load',
} as const;

function useNfceNotasSupabase(uid: string): UseNfceNotasReturn {
  const { items: notas, refresh } = useSupabaseTable<NfceNota, NfceNota>(uid, NOTAS_OPTIONS);

  const guardar = useCallback(async (parsed: NfceParseResult, origem: NfceOrigem, confirmedAt?: Date): Promise<GuardarNotaResultado> => {
    if (!uid) return 'indisponivel';
    const { error } = await getSupabase().from('nfce_notas').insert(buildNota(parsed, origem, confirmedAt));
    if (error) {
      if ((error as { code?: string }).code === '23505') return 'ja_guardada';
      logSanitizedFirebaseError('nfce_notas_save', error);
      throw new Error('Não foi possível guardar a nota.');
    }
    await refresh();
    return 'guardada';
  }, [uid, refresh]);

  const excluir = useCallback(async (id: string): Promise<void> => {
    const { error } = await getSupabase().from('nfce_notas').delete().eq('id', id);
    if (error) {
      logSanitizedFirebaseError('nfce_notas_delete', error);
      throw new Error('Não foi possível excluir a nota.');
    }
    await refresh();
  }, [refresh]);

  const chaves = useMemo(() => new Set(notas.map(n => n.chave_acesso)), [notas]);
  return { notas, chaves, noLimite: notas.length >= NFCE_NOTAS_LIMIT, guardar, excluir };
}

const VAZIO: UseNfceNotasReturn = {
  notas: [], chaves: new Set(), noLimite: false,
  guardar: async () => 'indisponivel',
  excluir: async () => undefined,
};

export const useNfceNotas: (uid: string) => UseNfceNotasReturn =
  DATA_BACKEND === 'supabase' ? useNfceNotasSupabase : () => VAZIO;
