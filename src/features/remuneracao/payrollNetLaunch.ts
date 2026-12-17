/**
 * P15 · R9 — líquido da folha em Movimentações (decisões D2 e D4 do dono, 17/12/2026).
 *
 * O caixa é o líquido: só ele entra em Movimentações, uma única vez por folha salva.
 * Antes de lançar, procura um crédito igual já existente na conta (vindo do extrato ou
 * de outro lançamento): se houver um, a pessoa só confirma que é o mesmo; se houver
 * mais de um, escolhe. A data é a do pagamento informada pela pessoa (dia da fonte),
 * nunca a competência.
 *
 * Puro: sem I/O. Centavos inteiros.
 */

import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

/** Marca do lançamento feito por aqui; a chave de idempotência impede duplicar no servidor. */
export const PAYROLL_NET_TAG = 'folha-liquido';
/** Dias antes e depois da data informada em que um crédito igual conta como o mesmo pagamento. */
export const MATCH_WINDOW_DAYS = 5;

export type PayrollNetRecord = { id: string; competence: string; label: string; net: Centavos };

export type NetLaunchDecision =
  | { kind: 'launched'; transactionId: string }
  | { kind: 'existing'; candidates: Transaction[] }
  /** Já houve lançamento desta competência com outro valor (retificação, complementar ou 13º). */
  | { kind: 'previous'; previous: Transaction[] }
  | { kind: 'none' };

/** Chave estável por folha salva: reenviar devolve o lançamento já gravado. */
export function payrollNetIdempotencyKey(recordId: string): string {
  if (!/^[0-9a-f-]{36}$/i.test(recordId)) throw new RangeError('Identificador de folha inválido.');
  return `payroll-net-${recordId.toLowerCase()}`;
}

/** "2026-12-01" → "12/2026". */
export function competenceLabel(competence: string): string {
  const m = /^(\d{4})-(\d{2})-01$/.exec(competence);
  if (!m) throw new RangeError('Competência inválida.');
  return `${m[2]}/${m[1]}`;
}

export function payrollNetDescription(record: PayrollNetRecord): string {
  return `Líquido da folha ${competenceLabel(record.competence)} · ${record.label}`.slice(0, 200);
}

/** Janela [data − 5, data + 5] em YYYY-MM-DD, sem fuso (datas civis). */
export function matchWindow(payDate: string): { start: string; end: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(payDate)) throw new RangeError('Data de pagamento inválida.');
  const base = Date.UTC(Number(payDate.slice(0, 4)), Number(payDate.slice(5, 7)) - 1, Number(payDate.slice(8, 10)));
  const day = 86_400_000;
  const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
  return { start: iso(base - MATCH_WINDOW_DAYS * day), end: iso(base + MATCH_WINDOW_DAYS * day) };
}

/**
 * Decide o que fazer com o líquido diante dos lançamentos da conta na janela.
 * - já lançado por aqui (marca + descrição da competência) → nada a fazer;
 * - lançado por aqui com outro valor → mostrar o anterior: retificação se ajusta em
 *   Movimentações; complementar/13º a pessoa lança como pagamento adicional;
 * - crédito(s) de mesmo valor → mostrar para a pessoa confirmar que é o mesmo pagamento;
 * - nenhum → oferecer o lançamento.
 */
export function decideNetLaunch(record: PayrollNetRecord, inWindow: readonly Transaction[]): NetLaunchDecision {
  const active = inWindow.filter(tx => tx.type === 'entrada' && !tx.deletedAt);
  const description = payrollNetDescription(record);
  const isOwn = (tx: Transaction) => (tx.tags ?? []).includes(PAYROLL_NET_TAG);
  const ownSameCompetence = active.filter(tx => isOwn(tx) && tx.description === description);
  const own = ownSameCompetence.find(tx => tx.value_cents === record.net);
  if (own) return { kind: 'launched', transactionId: own.id };
  if (ownSameCompetence.length) return { kind: 'previous', previous: ownSameCompetence };
  const others = active.filter(tx => !isOwn(tx) && tx.value_cents === record.net);
  return others.length ? { kind: 'existing', candidates: others } : { kind: 'none' };
}
