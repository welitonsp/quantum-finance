// SMS de compra no cartão, colados pela pessoa. Motor puro, sem I/O.
//
// O banco avisa cada compra por SMS antes de a fatura fechar. A compra entra como
// lançamento provisório do cartão, marcado pelo `fit_id` que começa com "sms:".
// Quando a fatura é importada, a linha dela toma o lugar do provisório: isso
// acontece no banco (migration sms_vira_fatura), que usa as mesmas regras de
// `sameStore`, NAMED_DAYS e UNNAMED_DAYS daqui. Mudou um lado, mude o outro.
import type { CreditCard, Transaction } from '../shared/types/transaction';
import { CATEGORY_KEYWORDS } from '../shared/data/categoryKeywords';
import { getTransactionAbsCentavos, isExpense, isSmsPurchase, SMS_PURCHASE_PREFIX } from '../utils/transactionUtils';
import { categoryFromUserRules } from '../utils/userCategoryRules';
import type { UserCategoryRule } from '../hooks/useCategoryRules';
import { invoiceCompetenciaForDate } from './cardProjection';

/** Mesma loja: o app pode ter levado a data da linha até a borda da fatura. */
export const NAMED_DAYS = 6;
/** Loja com outro nome na fatura: só com a data praticamente igual. */
export const UNNAMED_DAYS = 1;
export const MAX_SMS_TEXT = 20_000;
const GENERIC_CATEGORIES: ReadonlySet<string> = new Set(['Diversos', 'Outros', 'Importado']);

export interface SmsPurchase {
  /** Identidade do aviso: data, hora, cartão e loja. Colar de novo dá a mesma. */
  fitId: string;
  store: string;
  cents: number;
  date: string;
  time: string;
  /** Final impresso no SMS; o cartão adicional pode vir sem ele. */
  cardFinal: string | null;
}

export interface SmsReading {
  purchases: SmsPurchase[];
  /** Trechos que não são uma compra à vista no formato conhecido. */
  unread: string[];
}

const PURCHASE = new RegExp([
  '^compra aprovada n[oa] (?:seu |sua )?.{1,60}?',
  '(?: final (\\d{4}))?',
  '(?: p/ ?.{1,60}?)?',
  ' - (.{2,60}?)',
  ' valor r[$s] ?(\\d{1,3}(?:\\.\\d{3}){1,3}|\\d{1,9}),(\\d{2})',
  ' em (\\d{2})/(\\d{2})(?:/(\\d{4}))? ?,? ?[aà]s (\\d{1,2})[h:](\\d{2})(?!\\d)',
].join(''), 'i');
/** O aviso fala de parcelas: o valor pode ser o total ou o de uma parcela. */
const INSTALLMENT = /parcel|(?:^|\s)\d{1,2} ?x(?:\s|$|[.,])/i;

const compact = (text: string) => text.toLowerCase().replace(/[^a-z0-9]+/g, '');

function realDate(year: number, month: number, day: number): string | null {
  const iso = `${String(year).padStart(4, '0')}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Sem ano no SMS, vale a data mais recente que não está no futuro. */
function purchaseDate(day: number, month: number, year: string | undefined, todayISO: string): string | null {
  const thisYear = Number(todayISO.slice(0, 4));
  const candidates = year ? [Number(year)] : [thisYear, thisYear - 1];
  for (const candidate of candidates) {
    const date = realDate(candidate, month, day);
    if (date && date <= todayISO) return date;
  }
  return null;
}

function readOne(chunk: string, todayISO: string): { purchase: SmsPurchase; rest: string } | null {
  const match = PURCHASE.exec(chunk);
  if (!match) return null;
  const [whole, final, rawStore, reais, centavos, day, month, year, hour, minute] = match;
  const rest = chunk.slice(whole.length).replace(/^[\s.,;]+/, '');
  if (INSTALLMENT.test(rest) || INSTALLMENT.test(rawStore!)) return null;
  const date = purchaseDate(Number(day), Number(month), year, todayISO);
  const cents = Number(reais!.replace(/\./g, '')) * 100 + Number(centavos);
  if (!date || cents === 0 || Number(hour) > 23 || Number(minute) > 59) return null;
  const store = rawStore!.trim();
  const time = `${hour!.padStart(2, '0')}:${minute}`;
  const cardFinal = final ?? null;
  const fitId = `${SMS_PURCHASE_PREFIX}${date}T${time}:${cardFinal ?? 'adicional'}:${compact(store)}`.slice(0, 128);
  return { purchase: { fitId, store, cents, date, time, cardFinal }, rest };
}

/** Lê um ou vários SMS colados juntos. O que não reconhece é devolvido, nunca adivinhado. */
export function readCardSms(text: string, todayISO: string): SmsReading {
  const purchases = new Map<string, SmsPurchase>();
  const unread: string[] = [];
  const flat = text.slice(0, MAX_SMS_TEXT).replace(/\s+/g, ' ').trim();
  for (const part of flat.split(/(?=compra (?:[^ ]{1,20} )?aprovada)/i)) {
    const chunk = part.trim();
    if (!chunk) continue;
    const read = readOne(chunk, todayISO);
    if (read) purchases.set(`${read.purchase.fitId}|${read.purchase.cents}`, read.purchase);
    const left = read ? read.rest : chunk;
    if (/[a-z0-9]/i.test(left)) unread.push(left);
  }
  return { purchases: [...purchases.values()], unread };
}

/** O banco corta o nome da loja, então um pode ser o começo do outro. */
export function sameStore(a: string, b: string): boolean {
  const [x, y] = [compact(a), compact(b)];
  if (x === y) return x !== '';
  return Math.min(x.length, y.length) >= 8 && (x.startsWith(y) || y.startsWith(x));
}

const dayOf = (tx: Pick<Transaction, 'date'>) => String(tx.date ?? '').slice(0, 10);
const daysApart = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / 86_400_000;
const isDeleted = (tx: Transaction) => tx.isDeleted === true || Boolean(tx.deletedAt);
const isImported = (tx: Transaction) => tx.source === 'pdf' || tx.source === 'csv' || tx.source === 'ofx';
/** Parcela na fatura: a data é a da compra original e o valor é o de uma parcela. */
const isInstallment = (tx: Transaction) => tx.installmentCount !== undefined || / \d{2}\/\d{2}$/.test(tx.description.trim());

export type SmsStatus = 'new' | 'saved' | 'invoice' | 'manual' | 'deleted' | 'closed';
export interface SmsReviewItem { purchase: SmsPurchase; status: SmsStatus }

/** Compara os SMS com tudo o que já está no cartão (inclusive o que foi excluído). */
export function reviewSms(
  purchases: readonly SmsPurchase[],
  history: readonly Transaction[],
  card: Pick<CreditCard, 'id' | 'closingDay'>,
): SmsReviewItem[] {
  const rows = history.filter(tx => tx.cardId === card.id && !tx.paidInvoiceMonth);
  const live = rows.filter(tx => !isDeleted(tx));
  const total = (tx: Transaction) => tx.splitTotalCents ?? getTransactionAbsCentavos(tx);
  const sameSms = (list: Transaction[], item: SmsPurchase) =>
    list.some(tx => tx.fitId === item.fitId && total(tx) === item.cents);

  const status = new Map<SmsPurchase, SmsStatus>();
  for (const item of purchases) if (sameSms(live, item)) status.set(item, 'saved');

  // Cada lançamento explica no máximo um SMS; primeiro os de mesma loja.
  const pairs = purchases.filter(item => !status.has(item)).flatMap(item => live
    .filter(tx => !isSmsPurchase(tx) && isExpense(tx.type) && !isInstallment(tx) && total(tx) === item.cents)
    .map(tx => ({ item, tx, named: sameStore(item.store, tx.description), days: daysApart(item.date, dayOf(tx)) }))
    .filter(pair => pair.days <= (pair.named ? NAMED_DAYS : UNNAMED_DAYS)));
  pairs.sort((a, b) => Number(b.named) - Number(a.named) || a.days - b.days);
  const used = new Set<string>();
  for (const { item, tx } of pairs) {
    if (status.has(item) || used.has(tx.id)) continue;
    used.add(tx.id);
    status.set(item, isImported(tx) ? 'invoice' : 'manual');
  }

  const deleted = rows.filter(isDeleted);
  const closed = importedInvoices(live, card);
  return purchases.map(purchase => ({
    purchase,
    status: status.get(purchase)
      ?? (sameSms(deleted, purchase) ? 'deleted'
        : closed.has(invoiceCompetenciaForDate(purchase.date, card.closingDay)) ? 'closed' : 'new'),
  }));
}

/** Faturas do cartão que já entraram por arquivo. */
function importedInvoices(live: readonly Transaction[], card: Pick<CreditCard, 'id' | 'closingDay'>): Set<string> {
  return new Set(live
    .filter(tx => tx.cardId === card.id && isImported(tx) && !tx.paidInvoiceMonth && isExpense(tx.type))
    .map(tx => invoiceCompetenciaForDate(dayOf(tx), card.closingDay)));
}

/** Compras do SMS que continuam sozinhas num período cuja fatura já foi importada. */
export function smsMissingFromInvoice(
  transactions: readonly Transaction[],
  cards: ReadonlyArray<Pick<CreditCard, 'id' | 'closingDay'>>,
): Transaction[] {
  const live = transactions.filter(tx => !isDeleted(tx));
  const waiting = live.filter(isSmsPurchase);
  if (!waiting.length) return [];
  return cards.flatMap(card => {
    const closed = importedInvoices(live, card);
    return waiting.filter(tx => tx.cardId === card.id && closed.has(invoiceCompetenciaForDate(dayOf(tx), card.closingDay)));
  });
}

/** Regra da pessoa, depois a última categoria usada na mesma loja, depois o dicionário. */
export function categoryForSms(
  store: string,
  transactions: readonly Transaction[],
  rules: readonly UserCategoryRule[],
): string {
  const byRule = categoryFromUserRules(store, 'saida', rules);
  if (byRule) return byRule;
  let last: Transaction | undefined;
  for (const tx of transactions) {
    if (isDeleted(tx) || !isExpense(tx.type) || GENERIC_CATEGORIES.has(tx.category) || !sameStore(store, tx.description)) continue;
    if (!last || dayOf(tx) > dayOf(last)) last = tx;
  }
  if (last) return last.category;
  const upper = store.toUpperCase();
  return Object.entries(CATEGORY_KEYWORDS)
    .find(([, words]) => words.some(word => upper.includes(word.toUpperCase())))?.[0] ?? 'Diversos';
}
