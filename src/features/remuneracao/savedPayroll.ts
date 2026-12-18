import { getSupabase } from '../../shared/api/supabase/client';
import { addCentavos, type Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import type { RhnetPreview } from './readRhnetPayslip';

export type SavedMonth = {
  id: string; source: string; label: string; reference: string; revision: number;
  gross: Centavos; discounts: Centavos; net: Centavos;
};

type RecordRow = {
  id: string; source_id: string; source: unknown; competence: string; revision: number;
  gross_cents: number; withheld_cents: number; net_cents: number;
};
type Entry = { record_id: string; line_no: number; code: string; label: string; nature: string; amount_cents: number };

function check(valid: unknown): asserts valid {
  if (!valid) throw new Error('invalid_payroll_history');
}
function cents(value: number) {
  check(Number.isSafeInteger(value) && value >= 0);
  return value as Centavos;
}

// Uma revisão substitui a anterior apenas na mesma fonte e competência.
export function latestMonths(rows: RecordRow[]): SavedMonth[] {
  const latest = new Map<string, SavedMonth>();
  for (const row of rows) {
    const { id, source_id: source, competence, revision } = row;
    const origin = row.source;
    check(typeof id === 'string' && id && typeof source === 'string' && source &&
      typeof competence === 'string' && /^20\d{2}-(0[1-9]|1[0-2])-01$/.test(competence) &&
      Number.isSafeInteger(revision) && revision > 0);
    check(origin && typeof origin === 'object' && 'label' in origin && typeof origin.label === 'string' && origin.label.trim());
    const gross = cents(row.gross_cents), discounts = cents(row.withheld_cents), net = cents(row.net_cents);
    check(gross - discounts === net);
    const key = source + ':' + competence;
    const previous = latest.get(key);
    check(previous?.revision !== revision);
    if (!previous || previous.revision < revision) {
      latest.set(key, { id, source, label: origin.label, reference: competence.slice(0, 7), revision, gross, discounts, net });
    }
  }
  return Array.from(latest.values()).sort((a, b) => b.reference.localeCompare(a.reference) || a.label.localeCompare(b.label, 'pt-BR'));
}

// A lista de 12 lançamentos recentes não constitui a ficha anual. Busque só
// o índice primeiro e depois as rubricas das versões selecionadas (até 12 IDs).
async function readPages<T>(uid: string, signal: AbortSignal,
  query: (db: ReturnType<typeof getSupabase>, start: number, end: number) =>
    PromiseLike<{ data: T[] | null; count: number | null; error: unknown }>) {
  const db = getSupabase();
  async function validateSession() {
    check(!signal.aborted);
    const { data, error } = await db.auth.getUser();
    check(!signal.aborted && !error && data.user?.id === uid);
  }
  await validateSession();
  const rows: T[] = [];
  let size: number | undefined;
  do {
    const { data, count, error } = await query(db, rows.length, rows.length + 499);
    check(!signal.aborted && !error && Array.isArray(data) && count !== null && Number.isSafeInteger(count));
    size ??= count;
    check(count === size && rows.length + data.length <= size && (data.length || !size));
    rows.push(...data);
  } while (rows.length < size);
  await validateSession();
  return rows;
}

export async function loadMonthIndex(uid: string, signal: AbortSignal) {
  const rows = await readPages<RecordRow>(uid, signal, (db, start, end) => db.from('payroll_monthly_records')
    .select('id,source_id,competence,revision,gross_cents,withheld_cents,net_cents,source:payroll_sources(label)', { count: 'exact' })
    .eq('user_id', uid).order('id').range(start, end).abortSignal(signal));
  return latestMonths(rows);
}

export function restoreMonths(records: SavedMonth[], entries: Entry[]): RhnetPreview[] {
  const groups = new Map<string, RhnetPreview['items']>();
  for (const row of records) groups.set(row.id, []);
  for (const entry of entries) {
    const items = groups.get(entry.record_id);
    check(items && entry.line_no === items.length + 1 &&
      typeof entry.code === 'string' && entry.code.trim() && typeof entry.label === 'string' && entry.label.trim() &&
      (entry.nature === 'earning' || entry.nature === 'withholding'));
    items.push({ code: entry.code, description: entry.label, quantity: null, cents: cents(entry.amount_cents),
      nature: entry.nature === 'earning' ? 'Provento' : 'Desconto' });
  }
  return records.map(({ id, reference, gross, discounts, net }) => {
    const items = groups.get(id)!;
    const sum = (kind: string) => addCentavos(...items.filter(i => i.nature === kind).map(i => i.cents));
    check(items.length && sum('Provento') === gross && sum('Desconto') === discounts && gross - discounts === net);
    return { reference, gross, discounts, net, items };
  });
}

export async function loadSavedMonths(uid: string, records: SavedMonth[], signal: AbortSignal) {
  check(records.length > 0 && records.length <= 12 && records.every(r => r.source === records[0]?.source));
  const ids = records.map(r => r.id);
  const rows = await readPages<Entry>(uid, signal, (db, start, end) => db.from('payroll_rubric_entries')
    .select('record_id,line_no,code,label,nature,amount_cents', { count: 'exact' })
    .eq('user_id', uid).in('record_id', ids).order('record_id').order('line_no').range(start, end).abortSignal(signal));
  return restoreMonths(records, rows);
}

export function savedYear(sheets: RhnetPreview[]) {
  const year = sheets[0]?.reference.slice(0, 4);
  check(year);
  const zero = cents(0);
  const months: AnnualPayroll['months'] = Array.from({ length: 12 }, () =>
    ({ gross: zero, discounts: zero, net: zero, payment: null }));
  const present = new Set<number>();
  const lines = new Map<string, AnnualPayroll['rubrics'][number]>();
  for (const sheet of sheets) {
    const { reference, gross, discounts, net } = sheet;
    const i = Number(reference.slice(5)) - 1;
    check(reference.startsWith(year + '-') && Number.isInteger(i) && i >= 0 && i < 12 && !present.has(i));
    present.add(i);
    months[i] = { gross, discounts, net, payment: null };
    for (const { code, description, nature, cents: amount } of sheet.items) {
      const key = JSON.stringify([nature, code, description]);
      let line = lines.get(key);
      if (!line) {
        line = { code, description, nature, months: Array<Centavos | null>(12).fill(null), total: zero };
        lines.set(key, line);
      }
      line.months[i] = addCentavos(line.months[i] ?? 0, amount);
      line.total = addCentavos(line.total, amount);
    }
  }
  const sum = (field: 'gross' | 'discounts' | 'net') => addCentavos(...sheets.map(m => m[field]));
  const totals = { gross: sum('gross'), discounts: sum('discounts'), net: sum('net') };
  return { payroll: { year, months, totals, rubrics: Array.from(lines.values()) }, present };
}
