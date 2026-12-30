import type { Transaction } from '../../shared/types/transaction';
import { getTransactionCentavos, isExpense, isIncome, isImportedUnreconciledTransaction } from '../../utils/transactionUtils';
import { parseBRLToCents } from './transactionGroupUtils';

export const quickDays = [7, 15, 30, 60, 90, 180, 365];
export const normalize = (v: string) => v.normalize('NFD').replace(/\p{M}/gu, '')
  .toLowerCase().trim().replace(/\s+/g, ' ');
const months = 'janeiro fevereiro marco abril maio junho julho agosto setembro outubro novembro dezembro'.split(' ');
const iso = (d: Date) => [d.getFullYear(), String(d.getMonth()+1).padStart(2,'0'), String(d.getDate()).padStart(2,'0')].join('-');

export function lastDays(days: number, now = new Date()) {
  const start = new Date(now);
  start.setDate(start.getDate() - days + 1);
  return { from: iso(start), to: iso(now) };
}

export function readAmount(text: string) {
  const s = text.trim().replace(/^r\$\s*/i,'');
  if (/\s/.test(s)) return null;
  return parseBRLToCents(/^\d+\.\d{1,2}$/.test(s) ? s.replace('.', ',') : s);
}

export interface Names {
  accounts?: ReadonlyMap<string,string>;
  cards?: ReadonlyMap<string,string>;
}

export interface Query {
  terms: string[];
  period?: {from: string; to: string};
  min?: number;
  max?: number;
  type?: 'entrada' | 'saida' | 'transferencia';
  pending?: boolean;
  card?: boolean;
  error?: string;
}

// Um número isolado representa reais. Anos após texto representam período.
// Aspas preservam descrições numéricas, nomes de meses e outras palavras reservadas.
export function parseSearch(text: string, year = new Date().getFullYear(), now = new Date()): Query {
  const q: Query = { terms: [] };
  let s = normalize(text);
  if (!s) return q;
  if (s.startsWith('"') && s.endsWith('"') && s.length > 2) {
    q.terms = [s.slice(1,-1)];
    return q;
  }
  const remove = (match: string) => { s = s.replace(match, ' ').trim().replace(/\s+/g,' '); };
  const days = s.match(/\bultimos? (\d+) dias?\b/);
  const date = s.match(/\b(\d{1,2})\/(\d{1,2})\/(\d{4})\b/);
  const month = months.findIndex(m => s.split(' ').includes(m));
  // Limites monetários como "entre 1000 e 2026" não são anos.
  const y = Array.from(s.matchAll(/(?:^| )(?:ano |em )?((?:19|20)\d{2})(?= |$)/g)).find(hit => {
    const left = s.slice(0, hit.index).trim();
    const right = s.slice((hit.index ?? 0) + hit[0].length).trim();
    return !/(?:r\$|[<>=]|\d (?:a|ate|e))$/.test(left) &&
      !/^(?:a|ate|e) (?:r\$ ?)?\d/.test(right);
  });
  if (days) {
    const n = Number(days[1]);
    if (!Number.isSafeInteger(n) || n < 1 || n > 36500) q.error = 'Confira o número de dias.';
    else q.period = lastDays(n,now);
    remove(days[0]);
  } else if (date) {
    const day = new Date(Number(date[3]),Number(date[2])-1,Number(date[1]));
    if (day.getDate() !== Number(date[1]) || day.getMonth()+1 !== Number(date[2]) || day.getFullYear() !== Number(date[3])) q.error = 'Confira a data digitada.';
    else q.period = lastDays(1, day);
    remove(date[0]);
  } else if (month >= 0 || (y && s !== y[1])) {
    const yr = y ? Number(y[1]) : year;
    const m = month < 0 ? 0 : month;
    q.period = { from: iso(new Date(yr,m,1)), to: iso(new Date(yr,month < 0 ? 12 : m+1,0)) };
    if (y) remove(y[0]);
    if (month >= 0) s = s.split(' ').filter(word => word !== months[month]).join(' ');
  }
  const range = s.match(/(?:^| )(?:entre )?((?:r\$ ?)?[\d.,]+) (?:a|ate|e) ((?:r\$ ?)?[\d.,]+)(?= |$)/);
  const amount = s.match(/(?:^| )([<>]=?|=)? *((?:r\$ ?)?[\d.,]+)(?= |$)/);
  const invalid = 'Confira o valor. Use 93,56 ou 1.234,56.';
  if (range) {
    const min = readAmount(range[1]!), max = readAmount(range[2]!);
    if (min === null || max === null) q.error = invalid;
    else if (min > max) q.error = 'O valor mínimo supera o máximo.';
    else { q.min = min; q.max = max; }
    remove(range[0]);
  } else if (amount && (amount[0].trim() === s || amount[1] || /[.,$]/.test(amount[2]!))) {
    const cents = readAmount(amount[2]!);
    const op = amount[1];
    if (cents === null) q.error = invalid;
    else if (op === '>' || op === '>=') q.min = cents + Number(op === '>');
    else if (op === '<' || op === '<=') q.max = cents - Number(op === '<');
    else { q.min = cents; q.max = cents; }
    remove(amount[0]);
  }
  if (/[<>=]|r\$|^-\d/.test(s)) q.error = invalid;
  if (/\b(nao conciliad[oa]s?|a conciliar)\b/.test(s)) {
    q.pending = true;
    s = s.replace(/\b(nao conciliad[oa]s?|a conciliar)\b/, ' ');
  }
  q.terms = s.split(' ').filter(word => {
    if (/^(saidas|despesas)$/.test(word)) q.type = 'saida';
    else if (/^(entradas|receitas)$/.test(word)) q.type = 'entrada';
    else if (word === 'transferencias') q.type = 'transferencia';
    else if (word === 'cartao') q.card = true;
    else return !!word;
    return false;
  });
  // Mantém o prefixo junto do número em descrições como "Mercado fictício 49".
  if (q.terms.length > 1 && /^\d+$/.test(q.terms[q.terms.length-1]!)) {
    q.terms = [q.terms.join(' ')];
  }
  return q;
}

export function matches(tx: Transaction, q: Query, names: Names) {
  if (q.error || (q.pending && !isImportedUnreconciledTransaction(tx))) return false;
  if (q.type === 'saida' && !isExpense(tx.type)) return false;
  if (q.type === 'entrada' && !isIncome(tx.type)) return false;
  if (q.type === 'transferencia' && tx.type !== 'transferencia') return false;
  const date = tx.date?.slice(0,10);
  if (q.period && (!date || date < q.period.from || date > q.period.to)) return false;
  if (q.min !== undefined || q.max !== undefined) {
    const cents = getTransactionCentavos(tx);
    if (cents === null) return false;
    const value = Math.abs(cents);
    if ((q.min !== undefined && value < q.min) || (q.max !== undefined && value > q.max)) return false;
  }
  const card = names.cards?.get(tx.cardId || tx.toAccountId || '');
  if (q.card && !tx.cardId && !card && !normalize(tx.description ?? '').includes('cartao') && !normalize(tx.category ?? '').includes('cartao')) return false;
  if (!q.terms.length) return true;
  const fields = q.card ? [card,tx.description,tx.category,tx.cardHolder] : [tx.description, tx.category, tx.account, tx.cardHolder, card, ...(tx.tags ?? []),
    ...[tx.accountId,tx.fromAccountId,tx.toAccountId].map(id => id && names.accounts?.get(id))];
  const haystack = fields.filter(Boolean).map(x => normalize(x!));
  return q.terms.every(term => haystack.some(v => v.includes(term)));
}
