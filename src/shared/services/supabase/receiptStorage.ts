import { getSupabase } from '../../api/supabase/client';

/**
 * Comprovante de um lançamento no armazenamento do Supabase (bucket privado
 * "comprovantes", plano gratuito). Cada arquivo fica na pasta da própria conta
 * (`<uid>/<id>.<ext>`), e a RLS do bucket só deixa essa conta ler ou gravar.
 */
export const RECEIPT_BUCKET = 'comprovantes';
export const RECEIPT_MAX_BYTES = 2 * 1024 * 1024;
const COMPRESS_MAX_EDGE = 1600;
const COMPRESS_QUALITY = 0.8;
const SIGNED_URL_SECONDS = 300;

const EXTENSION_BY_TYPE: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

export class ReceiptError extends Error {}

export function isAllowedReceiptType(type: string): boolean {
  return type in EXTENSION_BY_TYPE;
}

/** Caminho novo dentro da pasta da conta; aceito pela regra do banco. */
export function buildReceiptPath(uid: string, type: string, randomId: string): string {
  const ext = EXTENSION_BY_TYPE[type];
  if (!ext) throw new ReceiptError('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
  return `${uid}/${randomId}.${ext}`;
}

async function compressImage(file: Blob): Promise<Blob | null> {
  if (typeof createImageBitmap !== 'function' || typeof document === 'undefined') return null;
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return null;
  }
  try {
    const scale = Math.min(1, COMPRESS_MAX_EDGE / Math.max(bitmap.width, bitmap.height, 1));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | null>(resolve => {
      canvas.toBlob(blob => resolve(blob), 'image/jpeg', COMPRESS_QUALITY);
    });
  } finally {
    bitmap.close();
  }
}

/**
 * Confere tipo e tamanho. Foto acima de 2 MB é reduzida no próprio aparelho;
 * PDF acima de 2 MB é recusado (o plano gratuito tem espaço limitado).
 */
export async function prepareReceiptFile(file: File): Promise<Blob> {
  if (!isAllowedReceiptType(file.type)) {
    throw new ReceiptError('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
  }
  if (!file.size) throw new ReceiptError('O arquivo está vazio.');
  if (file.size <= RECEIPT_MAX_BYTES) return file;
  if (file.type === 'application/pdf') {
    throw new ReceiptError('O PDF passa de 2 MB. Envie uma versão menor ou uma foto.');
  }
  const compressed = await compressImage(file);
  if (!compressed || compressed.size > RECEIPT_MAX_BYTES) {
    throw new ReceiptError('A foto passa de 2 MB e não deu para reduzir. Tente uma foto menor.');
  }
  return compressed;
}

function randomId(): string {
  return crypto.randomUUID();
}

/** Envia o comprovante e devolve o caminho para gravar no lançamento. */
export async function uploadReceipt(uid: string, file: File): Promise<string> {
  const blob = await prepareReceiptFile(file);
  const type = blob.type || file.type;
  const path = buildReceiptPath(uid, type, randomId());
  const { error } = await getSupabase().storage
    .from(RECEIPT_BUCKET)
    .upload(path, blob, { contentType: type, upsert: false });
  if (error) throw new ReceiptError('Não foi possível enviar o comprovante. Tente de novo.');
  return path;
}

/** Link temporário (5 minutos) para abrir o comprovante. */
export async function getReceiptUrl(path: string): Promise<string> {
  const { data, error } = await getSupabase().storage
    .from(RECEIPT_BUCKET)
    .createSignedUrl(path, SIGNED_URL_SECONDS);
  if (error || !data?.signedUrl) throw new ReceiptError('Não foi possível abrir o comprovante.');
  return data.signedUrl;
}

/** Apaga um comprovante que não chegou a ser gravado no lançamento. Falha não atrapalha. */
export async function removeReceipt(path: string): Promise<void> {
  try {
    await getSupabase().storage.from(RECEIPT_BUCKET).remove([path]);
  } catch {
    // Melhor esforço: o arquivo órfão não aparece em lugar nenhum.
  }
}
