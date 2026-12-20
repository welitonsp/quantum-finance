import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { parseImportedMoneyToCentavos } from '../../shared/lib/importMoneyParser';
import { isRhnetAnnual, parseRhnetAnnual, type AnnualPayroll } from './parseRhnetAnnual';
import type { Centavos } from '../../shared/types/money';

export type Cell = { text: string; x: number; y: number; width?: number };
type Rubric = { code: string; description: string; quantity: string | null; cents: Centavos };
type Totals = { gross: Centavos; discounts: Centavos; net: Centavos };

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PAGES = 12;
const MAX_CELLS = 20_000;
/** IR-006b: tempo máximo para abrir e ler o texto do PDF no aparelho. */
export const READ_TIMEOUT_MS = 20_000;
export const READ_TIMEOUT_MESSAGE =
  'A leitura do PDF passou de 20 segundos e foi interrompida. Feche outros apps e tente de novo; se repetir, baixe o PDF outra vez do RHNet.';
const MONEY = /^(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}$/;
const QUANTITY = /^(?:\d+(?:[.,]\d+)?|\d+\s+de\s+\d+)$/i;
const CODE = /^(\d{6})(?:\s+(.+))?$/;
const INVALID = 'Não foi possível conferir todas as rubricas e os totais. Selecione o PDF completo, com texto selecionável, baixado do RHNet.';

export class RhnetReadError extends Error {}

/**
 * Corre `work` contra um prazo. No prazo, rejeita com RhnetReadError e chama `onTimeout`
 * (que encerra a leitura). Uma rejeição tardia de `work` é absorvida.
 */
export function withReadTimeout<T>(work: Promise<T>, ms: number, onTimeout: () => void): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const deadline = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      // Rejeita antes de encerrar: o erro do encerramento não pode ganhar a corrida.
      reject(new RhnetReadError(READ_TIMEOUT_MESSAGE));
      onTimeout();
    }, ms);
  });
  work.catch(() => undefined);
  return Promise.race([work, deadline]).finally(() => clearTimeout(timer));
}

function fail(): never { throw new RhnetReadError(INVALID); }
function folded(value: string) {
  return value.normalize('NFD').replace(/\p{Diacritic}/gu, '').toUpperCase();
}
function money(value: string): Centavos {
  if (!MONEY.test(value)) fail();
  try { return parseImportedMoneyToCentavos(value); } catch { return fail(); }
}
function reference(value: string) {
  const numeric = /^(0[1-9]|1[0-2])\s*\/\s*(20\d{2})$/.exec(value);
  if (numeric) return `${numeric[2]}-${numeric[1]}`;
  const named = /^([A-Z]+)\s*(?:\/|DE|-)\s*(20\d{2})$/.exec(folded(value));
  const months = 'JANEIRO FEVEREIRO MARCO ABRIL MAIO JUNHO JULHO AGOSTO SETEMBRO OUTUBRO NOVEMBRO DEZEMBRO'.split(' ');
  const month = months.indexOf(named?.[1] ?? '') + 1;
  return month && named ? `${named[2]}-${String(month).padStart(2, '0')}` : null;
}

function lines(cells: Cell[]) {
  const rows: Cell[][] = [];
  for (const cell of [...cells].sort((a, b) => b.y - a.y || a.x - b.x)) {
    const row = rows[rows.length - 1];
    if (row && Math.abs(row[0]!.y - cell.y) <= 2) row.push(cell);
    else rows.push([cell]);
  }
  return rows.map(row => row.sort((a, b) => a.x - b.x));
}

export function parseRhnetPayslip(pages: Cell[][]) {
  const rubrics: Rubric[] = [];
  const references = new Set<string>();
  let totals: Totals | null = null;
  let continuationColumns: { label: number; quantity: number; value: number } | null = null;
  let sawSplitRubric = false;
  for (const page of pages) {
    if (!page.length) fail();
    const rows = lines(page);
    let columns: { label: number; quantity: number; value: number } | null = sawSplitRubric ? continuationColumns : null;
    let previous: Rubric | undefined;
    let previousY = 0;
    const pairedRows = new Set<number>();
    for (const [index, initialRow] of rows.entries()) {
      if (pairedRows.has(index)) continue;
      let row = initialRow;
      const labels = row.map(c => folded(c.text));
      const refIndex = labels.findIndex(l => /^REFERENCIA(?:\s*:.*)?$/.test(l));
      if (refIndex >= 0) {
        const anchor = row[refIndex]!;
        const inline = anchor.text.split(':').slice(1).join(':').trim();
        const below = (rows[index + 1] ?? []).filter(c => Math.abs(c.x - anchor.x) <= 12 && anchor.y - c.y <= 20);
        const found = [inline, row[refIndex + 1]?.text, ...below.map(c => c.text)].flatMap(value => value ? [reference(value)] : []).filter((v): v is string => v !== null);
        new Set(found).forEach(value => references.add(value));
      }
      const indexes = ['RENDIMENTOS', 'DESCONTOS', 'LIQUIDO'].map(l => labels.indexOf(l));
      if (indexes.every(i => i >= 0)) {
        if (totals || !rubrics.length) fail();
        const following = rows[index + 1] ?? [];
        if (!following.length || row[0]!.y - following[0]!.y > 24) fail();
        const [gross, discounts, net] = indexes.map(i => {
          const x = row[i]!.x;
          const next = row[i + 1]?.x ?? Infinity;
          const values = following.filter(c => c.x >= x - 5 && c.x < next - 5);
          if (values.length !== 1) fail();
          return money(values[0]!.text);
        }) as [Centavos, Centavos, Centavos];
        totals = { gross, discounts, net };
        columns = null;
        previous = undefined;
        continue;
      }
      const header = labels.findIndex(l => /^PROVENTOS\s*\/\s*DESCONTOS$/.test(l));
      const qtde = labels.findIndex(l => /^(?:QTDE|QTD|QUANTIDADE)\.?$/.test(l));
      const amount = labels.indexOf('VALOR');
      if (header >= 0 && qtde > header && amount > qtde) {
        if (totals) fail();
        columns = { label: row[header]!.x, quantity: row[qtde]!.x, value: row[amount]!.x };
        continuationColumns = columns;
        previous = undefined;
        continue;
      }
      if (!columns) continue;
      const first = row[0]!;
      const { label: labelX, quantity: quantityX, value: valueX } = columns;
      const valueStart = Math.max(valueX - 65, quantityX + 52);
      // Na impressão do RHNet uma rubrica longa pode ter quantidade e valor
      // na linha imediatamente abaixo. Não aceite uma linha de outro código.
      const next = rows[index + 1];
      if (next && CODE.test(row.filter(c => c.x < quantityX - 10).map(c => c.text).join(' ')) &&
          row.every(c => c.x < quantityX - 10) && first.y - next[0]!.y <= 8 &&
          next.every(c => c.x >= quantityX - 10) &&
          next.filter(c => c.x >= valueStart).length === 1 &&
          next.some(c => c.x >= valueStart && MONEY.test(c.text))) {
        row = [...row, ...next];
        pairedRows.add(index + 1);
        sawSplitRubric = true;
      }
      const valueCells = row.filter(c => c.x >= valueStart);
      const labelCells = row.filter(c => c.x < quantityX - 10);
      const quantityCells = row.filter(c => c.x >= quantityX - 10 && c.x < valueStart).map(c => c.text);
      const label = labelCells.map(c => c.text).join(' ');
      const match = CODE.exec(label);
      if (match) {
        if (valueCells.length !== 1 || !match[2] || match[2].length > 200) fail();
        const quantity = quantityCells.join(' ');
        if (quantity && !QUANTITY.test(quantity)) fail();
        const cents = money(valueCells[0]!.text);
        if (cents <= 0) fail();
        previous = { code: match[1]!, description: match[2], quantity: quantity || null, cents };
        previousY = first.y;
        rubrics.push(previous);
      } else if (previous && label && !valueCells.length && !quantityCells.length &&
        Math.abs(first.x - labelX) <= 16 && previousY - first.y <= 13) {
        // Só anexa continuação junto à rubrica; o restante do documento não sai do leitor.
        if (/\b(?:CPF|PIS|PASEP|MATR[IÍ]CULA|NOME SERVIDOR|IDENTIDADE)\b/i.test(label)) fail();
        const description = `${previous.description} ${label}`;
        if (description.length > 200) fail();
        previous.description = description;
        previous = undefined;
      } else if (valueCells.some(c => MONEY.test(c.text))) {
        fail();
      } else {
        previous = undefined;
      }
    }
  }
  if (!totals || references.size !== 1 || !rubrics.length || totals.gross - totals.discounts !== totals.net) fail();
  let sum = 0;
  let boundary = totals.gross === 0 ? 0 : -1;
  for (const [index, item] of rubrics.entries()) {
    sum += item.cents;
    if (!Number.isSafeInteger(sum)) fail();
    if (sum === totals.gross) boundary = index + 1;
  }
  if (boundary < 0 || sum - totals.gross !== totals.discounts) fail();
  // Somente campos necessários à prévia; nunca devolva texto bruto nem dados cadastrais.
  return {
    reference: [...references][0]!,
    ...totals,
    items: rubrics.map((r, i) => ({ ...r, nature: i < boundary ? 'Provento' : 'Desconto' } as const)),
  };
}

export type RhnetPreview = ReturnType<typeof parseRhnetPayslip>;

export async function readRhnetCells(file: File): Promise<Cell[][]> {
  if (!file.size || file.size > MAX_BYTES) throw new RhnetReadError('Selecione um PDF de até 2 MB.');
  const bytes = new Uint8Array(await file.arrayBuffer());
  if (new TextDecoder().decode(bytes.subarray(0, 5)) !== '%PDF-') throw new RhnetReadError('O arquivo não é um PDF válido.');
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({ data: bytes, stopAtErrors: true, useWorkerFetch: false, useWasm: false, enableXfa: false });
  const extract = async (): Promise<Cell[][]> => {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new RhnetReadError('Selecione um PDF de até 12 páginas.');
    const pages: Cell[][] = [];
    let count = 0;
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      try {
        const viewport = page.getViewport({ scale: 1 });
        const { items } = await page.getTextContent();
        count += items.length;
        if (count > MAX_CELLS) fail();
        const cells: Cell[] = [];
        for (const item of items) {
          if (!('str' in item)) continue;
          const [,,,, x, y] = item.transform;
          const text = item.str.trim().replace(/\s+/g, ' ');
          if (text && x !== undefined && y !== undefined) {
            const [displayX, displayY] = viewport.convertToViewportPoint(x, y);
            cells.push({ text, x: displayX, y: -displayY, width: item.width });
          }
        }
        pages.push(cells);
      } finally {
        page.cleanup();
      }
    }
    return pages;
  };
  try {
    return await withReadTimeout(extract(), READ_TIMEOUT_MS, () => { void task.destroy(); });
  } catch (error) {
    if (error instanceof RhnetReadError) throw error;
    if (error instanceof Error && error.name === 'PasswordException') {
      throw new RhnetReadError('O PDF está protegido por senha. Selecione uma cópia do RHNet que possa ser aberta sem senha.');
    }
    return fail();
  } finally {
    await task.destroy();
  }
}

export type RhnetDocument =
  | { kind: 'monthly'; preview: RhnetPreview }
  | { kind: 'annual'; preview: AnnualPayroll };

export async function readRhnetDocument(file: File): Promise<RhnetDocument> {
  const pages = await readRhnetCells(file);
  if (!isRhnetAnnual(pages)) return { kind: 'monthly', preview: parseRhnetPayslip(pages) };
  const preview = parseRhnetAnnual(pages);
  if (!preview) throw new RhnetReadError(
    'Não foi possível conferir a ficha anual. Use o PDF completo de uma página, com texto selecionável e totais de janeiro a dezembro.',
  );
  return { kind: 'annual', preview };
}
