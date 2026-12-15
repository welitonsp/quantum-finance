import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';
import { isValidChaveAcesso, type NfceParseResult } from './nfceParser';

export interface FiscalPdfCell {
  text: string;
  x: number;
  y: number;
  width: number;
}

interface PdfLine {
  text: string;
  cells: FiscalPdfCell[];
}

const BRL = /^(?:R\$\s*)?(?:\d+|\d{1,3}(?:\.\d{3})+),\d{2}$/;
const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

function layoutPage(cells: readonly FiscalPdfCell[]): PdfLine[] {
  const groups: { y: number; cells: FiscalPdfCell[] }[] = [];
  const sorted = cells.filter(c => c.text.trim() && Number.isFinite(c.x) && Number.isFinite(c.y))
    .sort((a, b) => b.y - a.y || a.x - b.x);
  for (const cell of sorted) {
    const group = groups[groups.length - 1];
    if (group && Math.abs(group.y - cell.y) <= 2) group.cells.push(cell);
    else groups.push({ y: cell.y, cells: [cell] });
  }
  return groups.map(group => {
    const joined: FiscalPdfCell[] = [];
    for (const cell of group.cells.sort((a, b) => a.x - b.x)) {
      const last = joined[joined.length - 1];
      if (last && cell.x - last.x - last.width <= 5) {
        const right = Math.max(last.x + last.width, cell.x + cell.width);
        last.text = [last.text, cell.text.trim()].join(' ');
        last.width = right - last.x;
      } else joined.push({ ...cell, text: cell.text.trim() });
    }
    return { cells: joined, text: joined.map(c => c.text).join(' ') };
  });
}

function asCents(value: Decimal): Centavos | null {
  return value.isInteger() && value.gte(0) && value.lte(Number.MAX_SAFE_INTEGER)
    ? value.toNumber() as Centavos : null;
}

function parseBrl(raw: string): Centavos | null {
  if (!BRL.test(raw)) return null;
  return asCents(new Decimal(raw.replace(/^R\$\s*/, '').replace(/\./g, '').replace(',', '.')).times(100));
}

/**
 * Value of one label cell: inline after the label or aligned on the line below.
 * undefined = label absent or without a value (keep looking); null = ambiguous.
 */
function valueFor(
  lines: PdfLine[], index: number, cell: FiscalPdfCell, label: RegExp, accept: (s: string) => boolean, strictTail = false,
): string | null | undefined {
  const match = label.exec(normalize(cell.text));
  if (!match) return undefined;
  const tail = cell.text.slice(match[0].length).trim();
  if (tail && accept(tail)) return tail;
  // Um rótulo seguido de outro texto (frase livre) não procura valor na linha de baixo.
  if (tail && strictTail) return null;
  const below = lines[index + 1]?.cells.filter(c => accept(c.text)) ?? [];
  const leftAligned = below.filter(c => Math.abs(c.x - cell.x) <= 8);
  if (leftAligned.length === 1) return leftAligned[0]!.text;
  if (leftAligned.length > 1) return null;
  const underLabel = below.filter(c => {
    const middle = c.x + c.width / 2;
    return middle >= cell.x && middle <= cell.x + cell.width;
  });
  if (underLabel.length === 1) return underLabel[0]!.text;
  if (underLabel.length > 1) return null;
  return undefined;
}

/** Reads visible values only when the label and its value align in the layout. */
function field(lines: PdfLine[], label: RegExp, accept: (s: string) => boolean): string | null {
  for (const [index, line] of lines.entries()) {
    for (const cell of line.cells) {
      const value = valueFor(lines, index, cell, label, accept);
      if (value !== undefined) return value;
    }
  }
  return null;
}

/**
 * Optional informative value: every matching label must point to the same
 * amount. Missing, unreadable or conflicting labels give null (fail-soft).
 */
function optionalAmount(lines: PdfLine[], label: RegExp): Centavos | null {
  const found = new Set<Centavos | null>();
  for (const [index, line] of lines.entries()) {
    for (const cell of line.cells) {
      const value = valueFor(lines, index, cell, label, s => leadingBrl(s) !== null, true);
      if (value !== undefined) found.add(value === null ? null : leadingBrl(value));
    }
  }
  const [only] = found;
  return found.size === 1 && only !== undefined ? only : null;
}

/** "R$ 12,34" or "12,34 (8,50%)" → cents; anything else → null. */
function leadingBrl(raw: string): Centavos | null {
  const m = /^(?:R\$\s*)?((?:\d+|\d{1,3}(?:\.\d{3})+),\d{2})(?:\s*\(\s*\d{1,3}(?:,\d{1,2})?\s*%\s*\))?$/.exec(raw.trim());
  return m?.[1] ? parseBrl(m[1]) : null;
}

const TRIBUTOS_LABEL = /^(?:valor\s+)?(?:aproximado\s+)?(?:total\s+)?(?:dos\s+)?tributos\b(?:\s+totais)?(?:\s+incidentes)?(?:\s*\(lei federal\s*(?:n[oº.]*\s*)?12\.?741\/2012\))?\s*:?\s*/;
const IBS_LABEL = /^(?:valor\s+)?(?:total\s+)?(?:do\s+)?ibs\b\s*:?\s*/;
const CBS_LABEL = /^(?:valor\s+)?(?:total\s+)?(?:da\s+|do\s+)?cbs\b\s*:?\s*/;

function parseIssueDate(raw: string): string | null {
  const m = /^([0-9]{2})\/([0-9]{2})\/([0-9]{4})\b/.exec(raw);
  if (!m) return null;
  const iso = [m[3], m[2], m[1]].join('-');
  const d = new Date(iso + 'T12:00:00Z');
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : null;
}

function section(lines: PdfLine[], title: string): number {
  const positions = lines.flatMap((l, i) => normalize(l.text) === title ? [i] : []);
  return positions.length === 1 ? positions[0]! : -1;
}

export class NfcePdfImportError extends Error {}

function bad(message: string): never {
  throw new NfcePdfImportError(message);
}

export function parseNfcePdfLayout(pages: readonly (readonly FiscalPdfCell[])[]): NfceParseResult {
  const pageLines = pages.map(layoutPage);
  const lines = pageLines.flat();
  const emitterStart = section(lines, 'dados do emitente');
  const itemsStart = section(lines, 'dados dos produtos');
  const totalsStart = section(lines, 'totais');
  if (emitterStart < 0 || itemsStart <= emitterStart || totalsStart <= itemsStart) {
    bad('Não encontrei uma única tabela completa de produtos neste PDF da NFC-e.');
  }

  const keys = new Set<string>();
  const headerLines = new Set(lines.slice(0, emitterStart));
  for (const page of pageLines) {
    for (const [index, line] of page.entries()) {
      const label = normalize(line.text);
      const inline = /^chave de acesso\s*:?\s*((?:\d\s*){44})(?!\s*\d)/.exec(label);
      let key = inline?.[1];
      if (!key && headerLines.has(line) && /^chave de acesso\s*:?$/.test(label)) {
        const next = page[index + 1];
        const from = line.cells[0];
        const to = next?.cells[0];
        // Só associa a linha imediatamente abaixo, próxima, alinhada e no cabeçalho da mesma página.
        if (next && headerLines.has(next) && from && to &&
          from.y - to.y > 2 && from.y - to.y <= 32 && Math.abs(from.x - to.x) <= 12 &&
          /^\d(?:\s*\d){43}$/.test(next.text)) {
          key = next.text;
        }
      }
      if (!key) continue;
      const digits = key.replace(/\s/g, '');
      if (!isValidChaveAcesso(digits) || digits.slice(20, 22) !== '65') {
        bad('A chave de acesso da NFC-e no PDF não é válida.');
      }
      keys.add(digits);
    }
  }
  if (keys.size !== 1) bad('O PDF deve informar a chave de acesso de uma única NFC-e.');
  const [chaveAcesso] = keys;
  if (!chaveAcesso) bad('A chave de acesso não foi encontrada.');

  const emitter = field(lines.slice(emitterStart + 1, itemsStart), /^nome\s*\/\s*razao social\s*:?\s*/, s => /\p{L}{2}/u.test(s));
  const rawDate = field(lines.slice(0, emitterStart), /^data de emissao\s*:?\s*/, s => parseIssueDate(s) !== null);
  const issue = rawDate ? parseIssueDate(rawDate) : null;
  if (!emitter || !issue) bad('Não consegui conferir o emitente e a data de emissão do PDF.');

  const head = lines[itemsStart + 1];
  if (!head || !/^num\.?\s+descricao\s+qtd\.?\s+unidade\s+valor\s*\(r\$\)$/.test(normalize(head.text))) {
    bad('A tabela deste PDF não tem as colunas esperadas da NFC-e.');
  }
  const supportedUnits = /^(UN|UND|UNID|PC|KG|G|GR|L|LT|LTS|ML|CX|PCT|PT|DZ)$/i;
  const rows = lines.slice(itemsStart + 2, totalsStart);
  if (!rows.length || rows.length > 200) bad('Não encontrei uma lista válida de produtos neste PDF.');
  const items = rows.map((line, index) => {
    const m = /^(\d+)\s+(.+?)\s+(\d+(?:,\d{1,4})?)\s+([\p{L}\d]{1,10})\s+((?:\d+|\d{1,3}(?:\.\d{3})+),\d{2})$/u.exec(line.text);
    if (!m || Number(m[1]) !== index + 1 || !m[2] || !m[3] || !m[4] || !m[5]) {
      return bad('Uma linha de produto do PDF está incompleta ou fora de ordem. Nada foi importado.');
    }
    const qty = new Decimal(m[3].replace(',', '.'));
    const amount = parseBrl(m[5]);
    if (!qty.gt(0) || qty.gt(1e9) || amount === null || !supportedUnits.test(m[4]) || m[2].length > 240) return bad('Quantidade ou valor inválido na tabela de produtos.');
    return { name: m[2], unit: m[4], qty, amount };
  });

  const totals = lines.slice(totalsStart + 1);
  const productsText = field(totals, /^valor total (?:dos )?produtos\s*:?\s*/, s => parseBrl(s) !== null);
  const noteText = field(totals, /^valor total da (?:nota|nf-?e|nfc-?e)\s*:?\s*/, s => parseBrl(s) !== null);
  const productsTotal = productsText ? parseBrl(productsText) : null;
  const noteTotal = noteText ? parseBrl(noteText) : null;
  if (productsTotal === null || noteTotal === null) bad('O PDF não informa os totais necessários para conferir os produtos.');

  const amounts = items.map(it => it.amount);
  const extended = items.map(it => asCents(it.qty.times(it.amount)));
  const sum = (values: readonly (number | null)[]) => values.some(v => v === null)
    ? null : asCents(values.reduce<Decimal>((a, v) => a.plus(v ?? 0), new Decimal(0)));
  const totalsMatch = sum(amounts) === productsTotal;
  const unitsMatch = sum(extended) === productsTotal;
  if ((!totalsMatch && !unitsMatch)
    || (totalsMatch && unitsMatch && extended.some((v, i) => v !== amounts[i]))) {
    bad('Não consegui conciliar o valor da tabela com o total dos produtos da nota. Nada foi importado.');
  }
  return {
    chaveAcesso,
    emitenteNome: emitter,
    emitenteCnpj: chaveAcesso.slice(6, 20),
    emitidoEm: issue,
    somaItensCents: productsTotal,
    totalNotaCents: noteTotal,
    // Informativos: o PDF da consulta mostra os tributos da Lei 12.741/2012 e,
    // quando a UF já exibe, IBS e CBS. Rótulo ausente ou em conflito fica nulo.
    tributos: {
      aproximadoCents: optionalAmount(totals, TRIBUTOS_LABEL),
      ibsCents: optionalAmount(totals, IBS_LABEL),
      cbsCents: optionalAmount(totals, CBS_LABEL),
    },
    itens: items.map((it, i) => {
      const total = (totalsMatch ? amounts : extended)[i];
      if (total === null || total === undefined) return bad('O valor de um produto não pôde ser confirmado.');
      const unit = asCents(new Decimal(total).div(it.qty));
      const unitCents = unit !== null && it.qty.times(unit).eq(total) ? unit : null;
      return {
        codigo: '',
        ean: null,
        descricaoFiscal: it.name,
        unidade: it.unit,
        quantidadeStr: it.qty.toString(),
        valorUnitarioStr: unitCents === null ? '' : new Decimal(unitCents).div(100).toFixed(2),
        totalCents: total,
        descontoCents: 0 as Centavos,
      };
    }),
  };
}
