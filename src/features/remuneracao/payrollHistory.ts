import { getSupabase } from '../../shared/api/supabase/client';
import type { Centavos } from '../../shared/types/money';

export type SavedPayrollRow = {
  id: string; competence: string; revision: number; label: string;
  gross: Centavos; withheld: Centavos; net: Centavos;
};

export async function listSavedPayroll(uid: string, signal: AbortSignal): Promise<SavedPayrollRow[]> {
  if (signal.aborted) throw new Error('payroll_history_unavailable');
  const db = getSupabase();
  const sessionMatches = async () => {
    const { data, error } = await db.auth.getUser();
    return !signal.aborted && !error && data.user?.id === uid;
  };
  if (!await sessionMatches()) throw new Error('payroll_history_unavailable');
  const { data, error } = await db.from('payroll_monthly_records')
    .select('id,competence,revision,gross_cents,withheld_cents,net_cents,source:payroll_sources(label)')
    .eq('user_id', uid).order('competence', { ascending: false }).order('created_at', { ascending: false })
    .order('id', { ascending: false }).limit(12).abortSignal(signal);
  if (error || !Array.isArray(data) || !await sessionMatches()) throw new Error('payroll_history_unavailable');
  return data.map(row => {
    const source: unknown = row.source;
    const label = source && !Array.isArray(source) && typeof source === 'object' && 'label' in source ? source.label : null;
    const { id, competence, revision, gross_cents: gross, withheld_cents: withheld, net_cents: net } = row;
    if (typeof id !== 'string' || typeof competence !== 'string' || !/^20\d\d-(?:0[1-9]|1[0-2])-01$/.test(competence) ||
      !Number.isSafeInteger(revision) || revision < 1 || typeof label !== 'string' ||
      ![gross, withheld, net].every(value => Number.isSafeInteger(value) && value >= 0) || gross - withheld !== net) {
      throw new Error('payroll_history_unavailable');
    }
    return { id, competence, revision, label, gross, withheld, net };
  });
}

/** Nomes de fonte pagadora já usados pelo titular, do mais novo ao mais antigo (até 20). */
export async function listPayrollSources(uid: string, signal: AbortSignal): Promise<string[]> {
  if (signal.aborted) throw new Error('payroll_sources_unavailable');
  const db = getSupabase();
  const { data: session, error: sessionError } = await db.auth.getUser();
  if (signal.aborted || sessionError || session.user?.id !== uid) throw new Error('payroll_sources_unavailable');
  const { data, error } = await db.from('payroll_sources').select('label')
    .eq('user_id', uid).order('created_at', { ascending: false }).limit(20).abortSignal(signal);
  if (error || !Array.isArray(data)) throw new Error('payroll_sources_unavailable');
  return data.flatMap(row => typeof row.label === 'string' && row.label.trim() ? [row.label.trim()] : []);
}
