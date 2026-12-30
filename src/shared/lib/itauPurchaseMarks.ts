// Símbolos ao lado da data na fatura do Itaú: dizem como a compra foi paga.
// São imagens, não texto, e a legenda fica na segunda página do PDF:
//   celular    "Compra com carteira digital"
//   @          "Compra com cartão virtual"
//   chip       "Compra presencial com o uso do cartão e senha"
// Cada símbolo tem sempre o mesmo tamanho em pixels (conferido em 14 faturas de
// 2026). Tamanho desconhecido fica sem marca: nada é adivinhado.
import type { CardChannel } from '../types/transaction';
import type { PdfTextItem } from './itauCardInvoice';

export interface PdfImage { x: number; y: number; width: number; height: number; pixelWidth: number; pixelHeight: number }

const SIZES: Record<string, CardChannel> = {
  '90x85': 'carteira_digital', '90x90': 'carteira_digital',
  '34x36': 'virtual', '36x36': 'virtual',
  '34x34': 'cartao_senha',
};
/** Caracteres de uso privado: viajam no começo da linha e não aparecem em texto de verdade. */
const MARK_CHAR: Record<CardChannel, string> = { carteira_digital: '\uE001', virtual: '\uE002', cartao_senha: '\uE003' };

/** Põe a marca na frente da data que está logo à direita do símbolo, na mesma altura. */
export function markPurchaseDates(items: readonly PdfTextItem[], images: readonly PdfImage[]): PdfTextItem[] {
  const marks = images.flatMap(image => {
    const channel = SIZES[`${image.pixelWidth}x${image.pixelHeight}`];
    return channel && image.width >= 6 && image.width <= 12 ? [{ ...image, channel }] : [];
  });
  return items.map(item => {
    if (!/^\s*\d{2}\/\d{2}/.test(item.str)) return item;
    const mark = marks.find(m => item.x - m.x > 4 && item.x - m.x < 15 && Math.abs(item.y - m.y) <= 4);
    return mark ? { ...item, str: MARK_CHAR[mark.channel] + item.str.trimStart() } : item;
  });
}

/** Separa a marca do texto da linha. */
export function takePurchaseMark(line: string): { channel: CardChannel | null; text: string } {
  const found = (Object.keys(MARK_CHAR) as CardChannel[]).find(channel => line.startsWith(MARK_CHAR[channel]));
  return found ? { channel: found, text: line.slice(1) } : { channel: null, text: line };
}

type Matrix = readonly [number, number, number, number, number, number];
const IDENTITY: Matrix = [1, 0, 0, 1, 0, 0];
const multiply = (m: Matrix, n: ArrayLike<number>): Matrix => {
  const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = Array.from(n);
  return [
    m[0] * a + m[2] * b, m[1] * a + m[3] * b, m[0] * c + m[2] * d, m[1] * c + m[3] * d,
    m[0] * e + m[2] * f + m[4], m[1] * e + m[3] * f + m[5],
  ];
};

export interface PdfOperators { fnArray: readonly number[]; argsArray: readonly unknown[] }
export type PdfOps = Record<
  'save' | 'restore' | 'transform' | 'paintFormXObjectBegin' | 'paintFormXObjectEnd' | 'paintImageMaskXObject' | 'paintImageXObject',
  number
>;

/** Posição e tamanho de cada imagem desenhada na página (lista de operações do pdf.js). */
export function paintedImages({ fnArray, argsArray }: PdfOperators, ops: PdfOps): PdfImage[] {
  const images: PdfImage[] = [];
  const stack: Matrix[] = [];
  let matrix = IDENTITY;
  const add = (pixelWidth: unknown, pixelHeight: unknown) => {
    if (typeof pixelWidth !== 'number' || typeof pixelHeight !== 'number') return;
    images.push({ x: matrix[4], y: matrix[5], width: Math.abs(matrix[0]), height: Math.abs(matrix[3]), pixelWidth, pixelHeight });
  };
  fnArray.forEach((fn, i) => {
    const args = (argsArray[i] ?? []) as ArrayLike<unknown>;
    if (fn === ops.save) stack.push(matrix);
    else if (fn === ops.restore || fn === ops.paintFormXObjectEnd) matrix = stack.pop() ?? IDENTITY;
    else if (fn === ops.transform) matrix = multiply(matrix, args as ArrayLike<number>);
    else if (fn === ops.paintFormXObjectBegin) {
      stack.push(matrix);
      if (args[0]) matrix = multiply(matrix, args[0] as ArrayLike<number>);
    } else if (fn === ops.paintImageMaskXObject) {
      const image = args[0] as { width?: unknown; height?: unknown } | undefined;
      add(image?.width, image?.height);
    } else if (fn === ops.paintImageXObject) add(args[1], args[2]);
  });
  return images;
}
