import { getSupabase } from '../../shared/api/supabase/client';
import type { RhnetPreview } from './readRhnetPayslip';

type SaveResult =
  | { status: 'saved' | 'already_saved'; revision: number; recordId: string }
  | { status: 'review_revision'; currentId: string; revision: number }
  | { status: 'session' | 'unavailable' };

export async function savePayrollPreview(
  uid: string, label: string, preview: RhnetPreview, expectedRevisionId: string | null,
): Promise<SaveResult> {
  if (!/^20\d\d-(?:0[1-9]|1[0-2])$/.test(preview.reference)) return { status: 'unavailable' };
  try {
    const db = getSupabase();
    const sessionMatches = async () => {
      const { data, error } = await db.auth.getUser();
      return !error && data.user?.id === uid;
    };
    if (!await sessionMatches()) return { status: 'session' };
    const saved = await db.rpc('save_my_monthly_payroll', {
      p_expected_user_id: uid, p_source_label: label.trim(), p_competence: preview.reference + '-01',
      p_gross_cents: preview.gross, p_withheld_cents: preview.discounts, p_net_cents: preview.net,
      p_rubrics: preview.items.map(item => ({
        code: item.code, label: item.description, nature: item.nature === 'Provento' ? 'earning' : 'withholding',
        amount_cents: item.cents,
      })),
      p_confirmed: true, p_expected_revision_id: expectedRevisionId,
    });
    if (saved.error) return { status: saved.error.code === '42501' ? 'session' : 'unavailable' };
    if (!await sessionMatches()) return { status: 'session' };
    if (!Array.isArray(saved.data) || saved.data.length !== 1) return { status: 'unavailable' };
    const row = saved.data[0];
    if (!row || !Number.isSafeInteger(row.revision) || row.revision < 1) return { status: 'unavailable' };
    if (row.result === 'review_revision' && typeof row.record_id === 'string') {
      return { status: 'review_revision', currentId: row.record_id, revision: row.revision };
    }
    if ((row.result === 'saved' || row.result === 'already_saved') && typeof row.record_id === 'string' && row.record_id) {
      return { status: row.result, revision: row.revision, recordId: row.record_id };
    }
    return { status: 'unavailable' };
  } catch {
    return { status: 'unavailable' };
  }
}
