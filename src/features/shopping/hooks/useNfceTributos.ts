// Impostos das compras (tabela public.nfce_tributos, só no Supabase).
// Guarda, por nota fiscal, os impostos que a PRÓPRIA NFC-e informa
// (aproximados da Lei 12.741/2012, IBS e CBS) e soma por mês. Nada é estimado.
// No build Firebase (legado) o recurso fica desligado: lista vazia, sem gravação.
import { useCallback, useMemo } from 'react';
import Decimal from 'decimal.js';
import { getSupabase } from '../../../shared/api/supabase/client';
import { logSanitizedFirebaseError } from '../../../shared/lib/firebaseErrorHandling';
import { DATA_BACKEND } from '../../../shared/config/backend';
import type { Centavos } from '../../../shared/types/money';
import { centsFromBigint } from '../../../hooks/supabase/useAccountsSupabase';
import { useSupabaseTable } from '../../../hooks/supabase/useSupabaseTable';
import { nfceRecordingDate } from '../lib/nfceDate';
import { temTributos, type NfceParseResult } from '../lib/nfceParser';

export interface NfceTributosRegistro {
  id: string;
  chaveAcesso: string;
  emitente: string;
  /** YYYY-MM-DD */
  emitidoEm: string;
  totalCents: Centavos;
  aproximadoCents: Centavos | null;
  ibsCents: Centavos | null;
  cbsCents: Centavos | null;
}

export interface NfceTributosRow {
  id: string;
  chave_acesso: string | null;
  emitente: string | null;
  emitido_em: string | null;
  total_cents: number | string | null;
  aproximado_cents: number | string | null;
  ibs_cents: number | string | null;
  cbs_cents: number | string | null;
}

export interface ResumoMensalTributos {
  /** YYYY-MM */
  mes: string;
  notas: number;
  comprasCents: Centavos;
  aproximadoCents: Centavos;
  ibsCents: Centavos;
  cbsCents: Centavos;
  /** % dos tributos aproximados sobre as compras COM esse dado (1 casa), ou null. */
  percentualAproximado: string | null;
}

export type SalvarTributosResultado = 'salvo' | 'ja_registrada' | 'sem_tributos' | 'indisponivel';

export interface UseNfceTributosReturn {
  refresh?: () => Promise<void>;
  registros: NfceTributosRegistro[];
  resumoMensal: ResumoMensalTributos[];
  loading: boolean;
  salvar: (parsed: NfceParseResult, confirmedAt?: Date) => Promise<SalvarTributosResultado>;
}

const NFCE_TRIBUTOS_LIMIT = 1000;

function optionalCents(value: number | string | null): Centavos | null {
  return value === null ? null : centsFromBigint(value);
}

export function mapNfceTributosRow(row: NfceTributosRow): NfceTributosRegistro {
  return {
    id: row.id,
    chaveAcesso: row.chave_acesso ?? '',
    emitente: row.emitente ?? '',
    emitidoEm: row.emitido_em ?? '',
    totalCents: centsFromBigint(row.total_cents),
    aproximadoCents: optionalCents(row.aproximado_cents),
    ibsCents: optionalCents(row.ibs_cents),
    cbsCents: optionalCents(row.cbs_cents),
  };
}

/** Soma por mês (mais recente primeiro). Puro, inteiros em centavos. */
export function resumirPorMes(registros: NfceTributosRegistro[]): ResumoMensalTributos[] {
  const porMes = new Map<string, {
    notas: number; compras: number; aprox: number; ibs: number; cbs: number; baseAprox: number;
  }>();
  for (const r of registros) {
    if (!/^\d{4}-\d{2}/.test(r.emitidoEm)) continue;
    const mes = r.emitidoEm.slice(0, 7);
    const acc = porMes.get(mes) ?? { notas: 0, compras: 0, aprox: 0, ibs: 0, cbs: 0, baseAprox: 0 };
    acc.notas += 1;
    acc.compras += r.totalCents;
    if (r.aproximadoCents !== null) {
      acc.aprox += r.aproximadoCents;
      acc.baseAprox += r.totalCents;
    }
    acc.ibs += r.ibsCents ?? 0;
    acc.cbs += r.cbsCents ?? 0;
    porMes.set(mes, acc);
  }
  return Array.from(porMes.entries())
    .sort(([a], [b]) => (a < b ? 1 : a > b ? -1 : 0))
    .map(([mes, acc]) => ({
      mes,
      notas: acc.notas,
      comprasCents: acc.compras as Centavos,
      aproximadoCents: acc.aprox as Centavos,
      ibsCents: acc.ibs as Centavos,
      cbsCents: acc.cbs as Centavos,
      percentualAproximado: acc.baseAprox > 0
        ? new Decimal(acc.aprox).dividedBy(acc.baseAprox).times(100).toDecimalPlaces(1).toString().replace('.', ',')
        : null,
    }));
}

/** Data da nota (YYYY-MM-DD) ou hoje, quando a fonte não traz a emissão. */
export function dataDaNota(parsed: NfceParseResult, hoje: Date = new Date()): string {
  return nfceRecordingDate(parsed.emitidoEm, hoje);
}

const TRIBUTOS_OPTIONS = {
  table: 'nfce_tributos',
  columns: 'id, chave_acesso, emitente, emitido_em, total_cents, aproximado_cents, ibs_cents, cbs_cents',
  orderBy: 'emitido_em',
  ascending: false,
  limit: NFCE_TRIBUTOS_LIMIT,
  map: mapNfceTributosRow,
  loadOp: 'nfce_tributos_load',
} as const;

function useNfceTributosSupabase(uid: string): UseNfceTributosReturn {
  const { items: registros, loading, refresh } =
    useSupabaseTable<NfceTributosRow, NfceTributosRegistro>(uid, TRIBUTOS_OPTIONS);

  const salvar = useCallback(async (parsed: NfceParseResult, confirmedAt?: Date): Promise<SalvarTributosResultado> => {
    if (!uid) return 'indisponivel';
    if (!temTributos(parsed.tributos) || parsed.totalNotaCents <= 0) return 'sem_tributos';
    const { error } = await getSupabase().from('nfce_tributos').insert({
      chave_acesso: parsed.chaveAcesso,
      emitente: parsed.emitenteNome.trim().slice(0, 80),
      emitido_em: dataDaNota(parsed, confirmedAt),
      total_cents: parsed.totalNotaCents,
      aproximado_cents: parsed.tributos.aproximadoCents,
      ibs_cents: parsed.tributos.ibsCents,
      cbs_cents: parsed.tributos.cbsCents,
    });
    if (error) {
      // 23505 = a mesma nota já foi registrada (chave única por usuário).
      if ((error as { code?: string }).code === '23505') return 'ja_registrada';
      logSanitizedFirebaseError('nfce_tributos_save', error);
      throw new Error('Não foi possível registrar os impostos da nota.');
    }
    await refresh();
    return 'salvo';
  }, [uid, refresh]);

  const resumoMensal = useMemo(() => resumirPorMes(registros), [registros]);
  return { registros, resumoMensal, loading, salvar, refresh };
}

function useNfceTributosDesligado(): UseNfceTributosReturn {
  const salvar = useCallback(async (): Promise<SalvarTributosResultado> => 'indisponivel', []);
  return { registros: [], resumoMensal: [], loading: false, salvar };
}

export const useNfceTributos: (uid: string) => UseNfceTributosReturn =
  DATA_BACKEND === 'supabase' ? useNfceTributosSupabase : useNfceTributosDesligado;
