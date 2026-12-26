import { getSupabase } from '../../../shared/api/supabase/client';
import { RECEIPT_BUCKET, RECEIPT_MAX_BYTES } from '../../../shared/services/supabase/receiptStorage';
import { readRhnetCells } from '../../remuneracao/readRhnetPayslip';
import { checkReceipt, paymentStatusIssue, type PaymentRow } from './receiptCheck';

export async function readReceipt(row: PaymentRow, uid: string, signal: AbortSignal) {
  const path = row.receipt;
  if (!uid || !path?.startsWith(uid + '/') || !/^[a-z0-9_-]+\.(?:pdf|png|jpe?g|webp)$/i.test(path.slice(uid.length + 1))) throw new Error('invalid_receipt');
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
  const pdf = /\.pdf$/i.test(path);
  const pages = pdf ? await readRhnetCells(new File([data], 'recibo.pdf', { type: 'application/pdf' })) : [];
  const content = pages.map(page => page.map(cell => cell.text).join(' '));
  const direct = checkReceipt(content.join(' '), row);
  if (pdf && direct.needsItemization) {
    await checkSession();
    if (content.some(page => !page.trim())) direct.issues.push('PDF com texto parcial. Confira todas as páginas.');
    return direct;
  }
  if (pdf && content.every(page => page.trim()) && direct.amount !== null && direct.date !== null) {
    await checkSession();
    return direct;
  }
  await checkSession();
  const { recognizeReceipt } = await import('./receiptOcr');
  const recognized = await recognizeReceipt(data, pdf, signal);
  await checkSession();
  const result = checkReceipt(recognized.text, row);
  result.ocr = true;
  // O OCR pode omitir um aviso legível na camada de texto do PDF.
  if (direct.issues.includes(paymentStatusIssue) && !result.issues.includes(paymentStatusIssue)) {
    result.issues.push(paymentStatusIssue);
  }
  if (content.some(page => page.trim())) result.issues.push('PDF com texto parcial. Confira todas as páginas.');
  if (!(recognized.confidence >= 85)) result.issues.push('Leitura incerta. Confira o documento original.');
  if ((direct.amount !== null && direct.amount !== result.amount) || (direct.date && direct.date !== result.date) ||
      (direct.name && direct.name !== result.name)) result.issues.push('Texto e imagem divergem. Confira o original.');
  return result;
}
