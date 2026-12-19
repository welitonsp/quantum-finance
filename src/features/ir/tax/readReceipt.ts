import { getSupabase } from '../../../shared/api/supabase/client';
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES } from '../../../shared/services/supabase/receiptStorage';
import { readRhnetCells } from '../../remuneracao/readRhnetPayslip';
import { checkReceipt, type PaymentRow } from './receiptCheck';

export async function readReceipt(row: PaymentRow, uid: string, signal: AbortSignal) {
  const path = row.receipt;
  if (!uid || !path?.startsWith(uid + '/') || !/^[a-z0-9_-]+\.pdf$/i.test(path.slice(uid.length + 1))) throw new Error('invalid_receipt');
  const db = getSupabase();
  async function checkSession() {
    signal.throwIfAborted();
    const { data, error } = await db.auth.getSession();
    if (error || data.session?.user.id !== uid) throw new Error('invalid_session');
    signal.throwIfAborted();
  }
  await checkSession();
  const { data, error } = await db.storage.from(RECEIPT_BUCKET).download(path, undefined, { signal });
  if (error || !data || data.size > RECEIPT_MAX_BYTES) throw new Error('unavailable_receipt');
  signal.throwIfAborted();
  const pages = await readRhnetCells(new File([data], 'recibo.pdf', { type: 'application/pdf' }));
  await checkSession();
  return checkReceipt(pages.flat().map(cell => cell.text).join(' '), row);
}
