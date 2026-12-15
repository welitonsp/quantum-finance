// Inflação oficial de alimentos para comparar com a sua cesta.
// Fonte: IBGE, IPCA (tabela 7060 do SIDRA), variação mensal (variável 63) do
// subgrupo "11. Alimentação no domicílio" (classificação 315, categoria 7171).
// É a parte do IPCA que mede comida comprada para casa, a mais parecida com a
// cesta do mercado.
//
// Só a busca sai do aparelho, e ela não leva nenhum dado do usuário: é sempre a
// mesma URL pública. Fail-closed: erro, demora ou resposta estranha = sem
// comparação (o card continua mostrando só a sua cesta).

import Decimal from 'decimal.js';
import type { BasketInflation } from './basketInflation';

export const IBGE_FOOD_IPCA_URL =
  'https://apisidra.ibge.gov.br/values/t/7060/n1/all/v/63/p/last%2036/c315/7171';
export const IBGE_TIMEOUT_MS = 6000;
const CACHE_KEY = 'qf:ibge-ipca-alimentacao-domicilio:v1';
const CACHE_TTL_MS = 12 * 60 * 60 * 1000;

/** Variação de um mês, em pontos-base (1,31% → 131). */
export interface OfficialMonth {
  /** aaaa-mm */
  month: string;
  bps: number;
}

export interface OfficialComparison {
  /** Primeiro e último mês do IPCA usados (aaaa-mm). */
  fromMonth: string;
  toMonth: string;
  /** Último mês que o IBGE já divulgou (aaaa-mm). */
  lastPublished: string;
  /**
   * Quanto a cesta teria variado se cada produto tivesse acompanhado o IPCA de
   * alimentação no domicílio no próprio período, com o mesmo peso (preço
   * inicial) que tem na sua cesta. Em pontos-base.
   * null quando algum produto tem meses que o IBGE ainda não divulgou.
   */
  bps: number | null;
  /** Algum produto tem meses que o IBGE ainda não divulgou. */
  partial: boolean;
  /** Sua cesta menos a referência oficial, em pontos-base. null quando parcial. */
  diffBps: number | null;
}

const VALUE_RE = /^-?\d+(\.\d+)?$/;

/** Lê a resposta JSON do SIDRA. Linha de cabeçalho e valores "..." ou "-" ficam de fora. */
export function parseSidraMonthly(json: unknown): OfficialMonth[] | null {
  if (!Array.isArray(json) || json.length < 2) return null;
  const header = json[0] as Record<string, unknown> | null;
  if (!header || typeof header !== 'object') return null;
  const monthKey = Object.keys(header).find(
    (k) => typeof header[k] === 'string' && (header[k] as string).startsWith('Mês (Código)'),
  );
  if (!monthKey) return null;

  const byMonth = new Map<string, number>();
  for (const row of json.slice(1)) {
    if (!row || typeof row !== 'object') continue;
    const r = row as Record<string, unknown>;
    const code = r[monthKey];
    const value = r.V;
    if (typeof code !== 'string' || !/^\d{6}$/.test(code)) continue;
    if (typeof value !== 'string' || !VALUE_RE.test(value)) continue;
    const mm = Number(code.slice(4));
    if (mm < 1 || mm > 12) continue;
    const bps = new Decimal(value).times(100).toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
    byMonth.set(`${code.slice(0, 4)}-${code.slice(4)}`, bps);
  }
  if (byMonth.size === 0) return null;
  return [...byMonth.entries()]
    .sort((a, b) => (a[0] < b[0] ? -1 : 1))
    .map(([month, bps]) => ({ month, bps }));
}

function addMonth(ym: string, n: number): string {
  const [y, m] = ym.split('-').map(Number);
  const idx = (y ?? 0) * 12 + ((m ?? 1) - 1) + n;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, '0')}`;
}

/**
 * Compara a sua cesta com o IPCA de alimentação no domicílio.
 * Cada produto é comparado no próprio período: o IPCA de um mês mede a
 * variação contra o mês anterior, então entram os meses depois do mês do
 * primeiro preço até o mês do último. A referência soma os preços iniciais
 * corrigidos pelo IPCA, com o mesmo peso que a sua cesta usa. Sem nenhum
 * produto atravessando a virada de um mês, ou com um mês faltando no meio da
 * série, não há comparação.
 */
export function compareWithOfficial(
  basket: BasketInflation | null,
  official: readonly OfficialMonth[] | null,
): OfficialComparison | null {
  if (!basket || !official || official.length === 0 || basket.items.length === 0) return null;
  const lastPublished = official[official.length - 1]!.month;
  const byMonth = new Map(official.map((o) => [o.month, o.bps]));

  let fromMonth: string | null = null;
  let toMonth: string | null = null;
  let partial = false;
  let base = new Decimal(0);
  let corrected = new Decimal(0);
  for (const item of basket.items) {
    const start = addMonth(item.fromDate.slice(0, 7), 1);
    const end = item.toDate.slice(0, 7);
    let factor = new Decimal(1);
    if (start <= end) {
      if (fromMonth === null || start < fromMonth) fromMonth = start;
      if (toMonth === null || end > toMonth) toMonth = end;
      if (end > lastPublished) {
        partial = true;
      } else {
        for (let m = start; m <= end; m = addMonth(m, 1)) {
          const bps = byMonth.get(m);
          if (bps === undefined) return null;
          factor = factor.times(new Decimal(10000).plus(bps).dividedBy(10000));
        }
      }
    }
    base = base.plus(item.fromCents);
    corrected = corrected.plus(factor.times(item.fromCents));
  }
  if (fromMonth === null || toMonth === null || base.lte(0)) return null;
  if (partial) {
    return { fromMonth, toMonth, lastPublished, bps: null, partial: true, diffBps: null };
  }
  const bps = corrected.dividedBy(base).minus(1).times(10000)
    .toDecimalPlaces(0, Decimal.ROUND_HALF_UP).toNumber();
  return { fromMonth, toMonth, lastPublished, bps, partial: false, diffBps: basket.bps - bps };
}

const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];

/** 2026-10 → out/2026 */
export function formatMonthBr(ym: string): string {
  const [y, m] = ym.split('-');
  const name = MESES[Number(m) - 1];
  return name && y ? `${name}/${y}` : ym;
}

type FetchLike = (input: string, init?: RequestInit) => Promise<Pick<Response, 'ok' | 'json'>>;

interface CacheEntry { savedAt: number; months: OfficialMonth[] }

function readCache(now: number): OfficialMonth[] | null {
  try {
    const raw = globalThis.localStorage?.getItem(CACHE_KEY);
    if (!raw) return null;
    const entry = JSON.parse(raw) as CacheEntry;
    if (typeof entry.savedAt !== 'number' || now - entry.savedAt > CACHE_TTL_MS || now < entry.savedAt) return null;
    if (!Array.isArray(entry.months)) return null;
    const ok = entry.months.every((m) => typeof m?.month === 'string' && /^\d{4}-\d{2}$/.test(m.month)
      && Number.isSafeInteger(m.bps));
    return ok && entry.months.length > 0 ? entry.months : null;
  } catch {
    return null;
  }
}

function writeCache(months: OfficialMonth[], now: number): void {
  try {
    globalThis.localStorage?.setItem(CACHE_KEY, JSON.stringify({ savedAt: now, months } satisfies CacheEntry));
  } catch { /* sem espaço ou modo privado: segue sem cache */ }
}

export interface FetchOfficialOptions {
  fetchImpl?: FetchLike;
  timeoutMs?: number;
  now?: number;
}

/** Busca (ou lê do cache de 12 h) a série mensal. null quando não deu. */
export async function fetchOfficialFoodInflation(
  { fetchImpl, timeoutMs = IBGE_TIMEOUT_MS, now = Date.now() }: FetchOfficialOptions = {},
): Promise<OfficialMonth[] | null> {
  const cached = readCache(now);
  if (cached) return cached;

  const doFetch: FetchLike | undefined = fetchImpl ?? (typeof fetch === 'function' ? fetch.bind(globalThis) : undefined);
  if (!doFetch) return null;
  const controller = typeof AbortController === 'function' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await doFetch(IBGE_FOOD_IPCA_URL, {
      signal: controller?.signal ?? null,
      credentials: 'omit',
      referrerPolicy: 'no-referrer',
    });
    if (!res.ok) return null;
    const months = parseSidraMonthly(await res.json());
    if (months) writeCache(months, now);
    return months;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}
