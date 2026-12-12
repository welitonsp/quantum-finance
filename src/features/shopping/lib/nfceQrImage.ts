import jsQR from 'jsqr';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const MAX_PIXELS = 32_000_000;
const MAX_EDGE = 1600;
const FORMATS = new Set(['image/jpeg', 'image/png', 'image/webp']);

export function decodeNfceQrPixels(data: Uint8ClampedArray, width: number, height: number): string | null {
  return jsQR(data, width, height, { inversionAttempts: 'attemptBoth' })?.data ?? null;
}

export class NfceQrImageError extends Error {}

/** Apenas pixels locais; não abre links nem envia a imagem. */
export async function readNfceQrImage(file: File): Promise<string | null> {
  if (!FORMATS.has(file.type) || !file.size || file.size > MAX_FILE_BYTES) {
    throw new NfceQrImageError('Selecione uma imagem JPG, PNG ou WebP de até 8 MB.');
  }
  const bitmap = await createImageBitmap(file);
  try {
    if (!bitmap.width || !bitmap.height || bitmap.width * bitmap.height > MAX_PIXELS) {
      throw new NfceQrImageError('A imagem é grande demais. Faça um recorte com o QR Code e tente novamente.');
    }
    const scale = Math.min(1, MAX_EDGE / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) throw new NfceQrImageError('Não foi possível preparar a imagem neste navegador.');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    return decodeNfceQrPixels(ctx.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width, canvas.height);
  } finally {
    bitmap.close();
  }
}
