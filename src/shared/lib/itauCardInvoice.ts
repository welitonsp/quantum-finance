// itauCardInvoice.ts — Leitor da fatura do cartão Itaú (PDF). Motor puro.
//
// A fatura do Itaú tem duas colunas por página e um bloco por cartão (titular,
// adicionais, virtuais), cada um com subtotal. Logo abaixo de cada compra vem a
// categoria do banco ("ALIMENTAÇÃO .CIDADE"). Depois do "Total dos lançamentos
// atuais" vem a lista "Compras parceladas - próximas faturas": essas parcelas
// ainda NÃO são da fatura e não podem entrar.
//
// Entrada: o texto de cada página com posição (o que o pdf.js entrega).
// Saída: lançamentos da fatura + dados do cabeçalho + conferência da soma.

import type { AllowedCategory } from '../schemas/financialSchemas';
import type { Centavos } from '../types/money';
import type { CardChannel } from '../types/transaction';
import { takePurchaseMark } from './itauPurchaseMarks';

export interface PdfTextItem { str: string; x: number; y: number }
export interface PdfTextPage { items: readonly PdfTextItem[] }

export type ItauRowKind = 'compra' | 'credito' | 'servico' | 'iof';

export interface ItauInvoiceRow {
  /** AAAA-MM-DD */
  date: string;
  description: string;
  /** Centavos, sempre positivo; `kind` diz se é débito ou crédito. */
  cents: number;
  kind: ItauRowKind;
  /** "03/10" quando é parcela (parcela 3 de 10). */
  installment: string | null;
  /** Categoria do app tirada da categoria do banco; null quando o banco não ajuda. */
  bankCategory: AllowedCategory | null;
  /** Final do cartão (físico, virtual ou adicional) que fez a compra. */
  cardFinal: string | null;
  /** Nome impresso no bloco desse final. */
  cardHolder: string | null;
  /** Símbolo ao lado da data; null quando a fatura não traz nenhum. */
  cardChannel: CardChannel | null;
}

export interface ItauInvoiceMeta {
  /** Vencimento da fatura (AAAA-MM-DD). */
  dueDateISO: string | null;
  /** "Total desta fatura". */
  totalCents: number | null;
  /** "Total dos lançamentos atuais" (o que a soma das linhas deve dar). */
  currentChargesCents: number | null;
  limitCents: number | null;
  nextClosingISO: string | null;
  /** Soma das linhas lidas (débitos menos créditos). */
  sumCents: number;
  /** A soma lida bate com o total dos lançamentos atuais. */
  matchesTotal: boolean;
  /** Parcelas de faturas futuras que ficaram de fora. */
  futureInstallmentsSkipped: number;
}

export interface ItauInvoice { rows: ItauInvoiceRow[]; meta: ItauInvoiceMeta }

const HEADER = 'lançamentos: compras e saques';
const norm = (s: string) => s.replace(/\s+/g, ' ').trim();
const lower = (s: string) => norm(s).toLowerCase();

/** Centavos de "1.234,56" (sem sinal). */
export function brlToCents(raw: string): number {
  const clean = raw.replace(/\s/g, '').replace(/\./g, '');
  const m = /^(\d+),(\d{2})$/.exec(clean);
  if (!m) return NaN;
  return Number(m[1]) * 100 + Number(m[2]);
}

/** É fatura de cartão do Itaú (tem o bloco de compras e o total dos lançamentos). */
export function isItauCardInvoice(pages: readonly PdfTextPage[]): boolean {
  const all = pages.map(p => lower(p.items.map(i => i.str).join(' '))).join(' ');
  return all.includes(HEADER) && all.includes('total dos lançamentos atuais');
}

/** Linhas de uma coluna: itens na mesma altura viram uma linha, da esquerda para a direita. */
function columnLines(items: readonly PdfTextItem[]): string[] {
  const sorted = [...items].sort((a, b) => b.y - a.y || a.x - b.x);
  const lines: PdfTextItem[][] = [];
  for (const item of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs((last[0]?.y ?? 0) - item.y) <= 2.5) last.push(item);
    else lines.push([item]);
  }
  return lines.map(l => norm([...l].sort((a, b) => a.x - b.x).map(i => i.str).join(' '))).filter(Boolean);
}

// Títulos que só aparecem no começo de uma coluna: marcam onde cada coluna começa.
const COLUMN_STARTS = [
  HEADER, 'lançamentos: produtos e serviços', 'lançamentos internacionais',
  'compras parceladas - próximas faturas', 'lançamentos no cartão (final',
];

/**
 * Linhas da página na ordem de leitura: coluna da esquerda inteira, depois a
 * da direita. A divisa sai da posição dos títulos de seção (compras, produtos
 * e serviços, internacionais, parceladas, subtotal do cartão): quando eles
 * começam em duas margens bem separadas, a da direita é a divisa. Sem isso a
 * página é lida como uma coluna só.
 */
export function itauPageLines(page: PdfTextPage): string[] {
  const items = page.items.filter(i => i.str.trim());
  const starts = items
    .filter(i => { const l = lower(i.str); return COLUMN_STARTS.some(h => l.startsWith(h)); })
    .map(i => i.x);
  const left = Math.min(...starts);
  const right = Math.max(...starts);
  if (starts.length < 2 || right - left < 120) return columnLines(items);
  const split = right - 3;
  return [...columnLines(items.filter(i => i.x < split)), ...columnLines(items.filter(i => i.x >= split))];
}

const BANK_CATEGORY: Record<string, AllowedCategory> = {
  'ALIMENTACAO': 'Alimentação',
  'SAUDE': 'Saúde',
  'VEICULOS': 'Transporte',
  'VESTUARIO': 'Vestuário',
  'EDUCACAO': 'Educação',
  'MORADIA': 'Moradia',
  'TURISMO E ENTRETENIM': 'Lazer',
  'TURISMO E ENTRETENIMENTO': 'Lazer',
  'HOBBY': 'Lazer',
};

const unaccent = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();

/** Categoria do app para a categoria do banco ("DIVERSOS" e desconhecidas: null). */
export function mapItauCategory(raw: string): AllowedCategory | null {
  return BANK_CATEGORY[norm(unaccent(raw))] ?? null;
}

// O "L" e o "=" do resumo ficam encostados na coluna da esquerda: sobra no fim da linha.
const TX = /^(\d{2})\/(\d{2})\s+(.+?)\s+(-\s*)?(\d{1,3}(?:\.\d{3})*,\d{2})(?:\s+[L=+])?$/;
const CATEGORY_LINE = /^([A-ZÀ-Ý][A-ZÀ-Ý ]*?)\s*\.(.*)$/;
const INSTALLMENT_TAIL = /\s*(\d{2}\/\d{2})$/;
const SUBTOTAL = /^Lançamentos no cartão \(final (\d{4})\)/i;
const HOLDER = /^(.*?)\s*\(final (\d{4})\)\s*$/i;

function iso(day: string, month: string, due: string | null): string | null {
  const d = Number(day), m = Number(month);
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  // Sem ano na linha: o ano do vencimento; se a data cairia depois dele, ano anterior.
  const dueYear = due ? Number(due.slice(0, 4)) : new Date().getFullYear();
  let year = dueYear;
  const candidate = `${year}-${month}-${day}`;
  if (due && candidate > due) year -= 1;
  const out = `${year}-${month}-${day}`;
  const check = new Date(`${out}T00:00:00Z`);
  return Number.isNaN(check.getTime()) || check.toISOString().slice(0, 10) !== out ? null : out;
}

function dmyToIso(s: string | undefined): string | null {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(s ?? '');
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

function readMeta(pages: readonly PdfTextPage[]) {
  const text = norm(pages.map(p => p.items.map(i => i.str).join(' ')).join(' '));
  const money = (re: RegExp) => { const m = re.exec(text); return m?.[1] ? brlToCents(m[1]) : null; };
  return {
    dueDateISO: dmyToIso(/Vencimento:\s*(\d{2}\/\d{2}\/\d{4})/i.exec(text)?.[1]),
    totalCents: money(/Total desta fatura\s*(?:R\$\s*)?([\d.]+,\d{2})/i),
    currentChargesCents: money(/Total dos lançamentos atuais\s*(?:R\$\s*)?([\d.]+,\d{2})/i),
    limitCents: money(/Limite total de crédito\s*(?:R\$\s*)?([\d.]+,\d{2})/i),
    nextClosingISO: dmyToIso(/pr[oó]x(?:imo|\.)\s*fechamento:?\s*(\d{2}\/\d{2}\/\d{4})/i.exec(text)?.[1]),
  };
}

/** Lê a fatura inteira. Lança erro se o arquivo não for fatura do Itaú. */
export function parseItauCardInvoice(pages: readonly PdfTextPage[]): ItauInvoice {
  if (!isItauCardInvoice(pages)) throw new Error('O arquivo não parece uma fatura de cartão do Itaú.');
  const head = readMeta(pages);
  const rows: ItauInvoiceRow[] = [];
  let section: 'compras' | 'servicos' | 'internacional' | 'futuras' | null = null;
  let card: string | null = null;
  let person: string | null = null;
  let pending: ItauInvoiceRow | null = null;
  let futureInstallmentsSkipped = 0;

  for (const page of pages) {
    for (const marked of itauPageLines(page)) {
      const { channel, text: line } = takePurchaseMark(marked);
      const low = line.toLowerCase();
      if (low.startsWith(HEADER)) { section = 'compras'; pending = null; continue; }
      if (low.startsWith('lançamentos: produtos e serviços')) { section = 'servicos'; pending = null; continue; }
      if (low.startsWith('lançamentos internacionais')) { section = 'internacional'; pending = null; continue; }
      if (low.startsWith('compras parceladas - próximas faturas')) { section = 'futuras'; pending = null; continue; }
      if (/total dos lançamentos atuais/.test(low)) { section = null; pending = null; continue; }
      if (low.startsWith('total para próximas faturas')) { section = null; pending = null; continue; }
      if (section === null) continue;

      if (SUBTOTAL.test(line) || /^lançamentos produtos e serviços/i.test(line)) { pending = null; continue; }
      const holder = HOLDER.exec(line);
      if (holder && !TX.test(line)) { person = holder[1] || null; card = holder[2] ?? null; pending = null; continue; }

      if (section === 'internacional') {
        const iof = /^Repasse de IOF em R\$\s*([\d.]+,\d{2})$/i.exec(line);
        const last = rows[rows.length - 1];
        if (iof?.[1] && last) {
          rows.push({
            date: last.date, description: 'IOF COMPRA INTERNACIONAL', cents: brlToCents(iof[1]),
            kind: 'iof', installment: null, bankCategory: 'Tarifas Bancárias', cardFinal: last.cardFinal,
            cardHolder: last.cardHolder, cardChannel: last.cardChannel,
          });
          continue;
        }
      }

      const tx = TX.exec(line);
      if (tx) {
        if (section === 'futuras') { futureInstallmentsSkipped++; continue; }
        const [, day = '', month = '', rawDesc = '', neg, value = ''] = tx;
        const date = iso(day, month, head.dueDateISO);
        const cents = brlToCents(value);
        if (!date || !Number.isFinite(cents) || cents === 0) continue;
        const inst = INSTALLMENT_TAIL.exec(rawDesc);
        const base = norm(inst ? rawDesc.slice(0, inst.index) : rawDesc);
        const installment = inst?.[1] ?? null;
        const description = installment ? `${base} ${installment}` : base;
        const row: ItauInvoiceRow = {
          date,
          description,
          cents,
          kind: neg ? 'credito' : section === 'servicos' ? 'servico' : 'compra',
          installment,
          bankCategory: null,
          cardFinal: section === 'servicos' ? null : card,
          cardHolder: section === 'servicos' ? null : person,
          cardChannel: section === 'servicos' ? null : channel,
        };
        rows.push(row);
        pending = section === 'compras' || section === 'internacional' ? row : null;
        continue;
      }

      // Linha logo abaixo da compra: "CATEGORIA .CIDADE" (ou só a cidade).
      if (pending) {
        const cat = CATEGORY_LINE.exec(line);
        if (cat?.[1]) pending.bankCategory = mapItauCategory(cat[1]);
        pending = null;
      }
    }
  }

  const sumCents = rows.reduce((sum, r) => sum + (r.kind === 'credito' ? -r.cents : r.cents), 0);
  return {
    rows,
    meta: {
      ...head,
      sumCents,
      matchesTotal: head.currentChargesCents !== null && head.currentChargesCents === sumCents,
      futureInstallmentsSkipped,
    },
  };
}

/** Resumo da fatura que segue com as linhas até a tela de importação. */
export interface CardInvoiceSummary {
  bank: 'itau';
  dueDateISO: string | null;
  totalCents: number | null;
  sumCents: number;
  matchesTotal: boolean;
  /** Valor com que a soma foi conferida (total dos lançamentos atuais ou da fatura). */
  checkedAgainstCents: number | null;
  rowCount: number;
  futureInstallmentsSkipped: number;
}

export interface ItauParsedRow {
  id: string;
  date: string;
  description: string;
  value: number;
  value_cents: Centavos;
  schemaVersion: 2;
  type: 'entrada' | 'saida';
  category: string;
  account: 'cartao_credito';
  source: 'pdf';
  /** Categoria do banco, usada depois das regras e do dicionário do app. */
  _bankCategory?: string;
  cardFinal?: string;
  cardHolder?: string;
  cardChannel?: CardChannel;
}

const CREDIT_WORD = /\b(ESTORNO|CASHBACK|REEMBOLSO|DEVOLUCAO)\b/;

/**
 * Linhas no formato do importador. Crédito da fatura vira entrada marcada como
 * "ESTORNO" (o app só abate crédito com essa marca; sem ela seria tomado como
 * pagamento da fatura e ficaria de fora).
 */
export function itauInvoiceToParsedRows(invoice: ItauInvoice, source: 'pdf' = 'pdf'): ItauParsedRow[] {
  return invoice.rows.map((r, i) => {
    const plain = r.description.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase();
    const description = r.kind === 'credito' && !CREDIT_WORD.test(plain) ? `ESTORNO ${r.description}` : r.description;
    const row: ItauParsedRow = {
      id: `${source}:itau:${i}:${r.date}:${r.cents}`,
      date: r.date,
      description: description.slice(0, 80),
      value: r.cents / 100,
      value_cents: r.cents as Centavos,
      schemaVersion: 2,
      type: r.kind === 'credito' ? 'entrada' : 'saida',
      category: 'Importado',
      account: 'cartao_credito',
      source,
    };
    if (r.bankCategory) row._bankCategory = r.bankCategory;
    if (r.cardFinal) row.cardFinal = r.cardFinal;
    if (r.cardHolder) row.cardHolder = r.cardHolder.slice(0, 80);
    if (r.cardChannel) row.cardChannel = r.cardChannel;
    return row;
  });
}

export function cardInvoiceSummary(invoice: ItauInvoice): CardInvoiceSummary {
  const against = invoice.meta.currentChargesCents ?? invoice.meta.totalCents;
  return {
    bank: 'itau',
    dueDateISO: invoice.meta.dueDateISO,
    totalCents: invoice.meta.totalCents,
    sumCents: invoice.meta.sumCents,
    matchesTotal: against !== null && against === invoice.meta.sumCents,
    checkedAgainstCents: against,
    rowCount: invoice.rows.length,
    futureInstallmentsSkipped: invoice.meta.futureInstallmentsSkipped,
  };
}
