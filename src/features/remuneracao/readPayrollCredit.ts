import { getSupabase } from '../../shared/api/supabase/client';
import { todayLocalISO } from '../../shared/lib/txDate';
import type { Centavos } from '../../shared/types/money';
import { isCivilDay } from './previewPayrollCredit';

type CreditQuery = { uid: string; accountId: string; date: string };
type CreditRow = {
  id: string; uid: string; accountId: string; date: string; type: 'entrada'; source: 'ofx';
  value_cents: Centavos; description: string;
};

const MAX_ROWS = 500;

export async function readPayrollCredit(
  { uid, accountId, date }: CreditQuery,
  signal: AbortSignal,
) {
  if (!uid.trim() || !accountId.trim() || !isCivilDay(date) || date > todayLocalISO() || signal.aborted) {
    return { status: 'unavailable' } as const;
  }
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15_000);
  const cancel = () => controller.abort();
  signal.addEventListener('abort', cancel, { once: true });
  try {
    const db = getSupabase();
    const belongsToSession = async () => {
      if (controller.signal.aborted) return false;
      const { data, error } = await db.auth.getUser();
      return !error && data.user?.id === uid && !controller.signal.aborted;
    };
    if (!await belongsToSession()) return { status: 'unavailable' } as const;
    const rows: CreditRow[] = [];
    let lastId = '';
    while (rows.length <= MAX_ROWS) {
      // Busca só créditos do dia escolhido. Nenhum valor ou dado do PDF entra na consulta.
      const query = db.from('transactions').select('id,user_id,account_id,date,type,source,value_cents,description')
        .eq('user_id', uid).eq('account_id', accountId).eq('date', date)
        .eq('type', 'entrada').eq('source', 'ofx')
        .is('deleted_at', null).is('card_id', null).is('from_account_id', null).is('to_account_id', null)
        .order('id', { ascending: true });
      const page = await (lastId ? query.gt('id', lastId) : query)
        .limit(Math.min(100, MAX_ROWS + 1 - rows.length)).abortSignal(controller.signal);
      if (page.error || !Array.isArray(page.data) || controller.signal.aborted) return { status: 'unavailable' } as const;
      // Uma página curta pode ser o limite do servidor. Só página vazia encerra a leitura.
      if (!page.data.length) return await belongsToSession()
        ? { status: 'complete', rows } as const
        : { status: 'unavailable' } as const;
      for (const raw of page.data) {
        const cents = typeof raw?.value_cents === 'string' && /^\d+$/.test(raw.value_cents)
          ? Number(raw.value_cents) : raw?.value_cents;
        if (typeof raw?.id !== 'string' || !raw.id || raw.id <= lastId || raw.user_id !== uid ||
            raw.account_id !== accountId || raw.date !== date || raw.type !== 'entrada' || raw.source !== 'ofx' ||
            !Number.isSafeInteger(cents) || cents <= 0) return { status: 'unavailable' } as const;
        lastId = raw.id;
        rows.push({ id: raw.id, uid, accountId, date, type: 'entrada', source: 'ofx', value_cents: cents as Centavos,
          description: typeof raw.description === 'string' ? raw.description : '' });
      }
    }
    return { status: 'unavailable' } as const;
  } catch {
    return { status: 'unavailable' } as const;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', cancel);
  }
}
