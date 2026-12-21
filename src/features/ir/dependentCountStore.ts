import { getSupabase } from '../../shared/api/supabase/client';

const table = 'ir_dependent_counts';

export async function readDependentCount(uid: string, year: number): Promise<number | null> {
  const { data, error } = await getSupabase().from(table).select('dependent_count')
    .eq('user_id', uid).eq('calendar_year', year).maybeSingle();
  if (error) throw error;
  if (!data) return null;
  const n: unknown = data.dependent_count;
  if (typeof n !== 'number' || !Number.isInteger(n) || n < 0 || n > 99) throw new Error('Quantidade inválida');
  return n;
}

// Só atualiza o valor que o titular viu. Outro aparelho pode ter salvo antes.
export async function saveDependentCount(uid: string, year: number, previous: number | null, count: number) {
  const rows = getSupabase().from(table);
  const write = previous === null
    ? rows.insert({ user_id: uid, calendar_year: year, dependent_count: count })
    : rows.update({ dependent_count: count }).eq('user_id', uid).eq('calendar_year', year)
      .eq('dependent_count', previous);
  const { data, error } = await write.select('dependent_count').maybeSingle();
  if (error?.code === '23505') return false;
  if (error) throw error;
  return data?.dependent_count === count;
}
