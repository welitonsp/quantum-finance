// Várias faturas de cartão de uma vez. Motor puro, sem I/O.
//
// Só entra no lote a fatura que o app consegue conferir sozinho: vencimento
// lido e soma das linhas igual ao total impresso. O resto fica de fora com o
// motivo, e a pessoa abre o arquivo sozinho para conferir linha a linha.
import type { CreditCard, Transaction } from '../../../shared/types/transaction';
import type { CardInvoiceSummary } from '../../../shared/lib/itauCardInvoice';
import { getTransactionAbsCentavos, isIncome, isSmsPurchase } from '../../../utils/transactionUtils';
import { findMergeCandidate } from '../ReconciliationEngine';
import type { ParsedTransaction } from './importTypes';
import { addDays, cardTarget, competenciaForDueDate, prepareCardStatementRows } from './cardStatementImport';
import { overlapFingerprint, reviewStatementWithDeleted } from './prepareStatementRows';
import { scopeImportHistory } from './importConstants';

export type BatchReadProblem = 'locked' | 'unreadable';

export interface BatchFile {
  key: string;
  file: File;
  rows: ParsedTransaction[];
  summary: CardInvoiceSummary | null;
  problem: BatchReadProblem | null;
}

export type HoldReason =
  | BatchReadProblem | 'not_invoice' | 'no_due_date' | 'total_mismatch' | 'repeated' | 'same_due_date' | 'history';

export interface BatchInvoice {
  key: string;
  file: File;
  summary: CardInvoiceSummary;
  dueDateISO: string;
  competencia: string;
  /** Linhas já com o cartão e dentro da janela da fatura. */
  rows: ParsedTransaction[];
}

export interface HeldFile { key: string; file: File; reason: HoldReason; summary: CardInvoiceSummary | null }

export interface BatchPlan { ready: BatchInvoice[]; held: HeldFile[] }

/** Débitos menos créditos, em centavos. */
export function netChargesCents(rows: readonly ParsedTransaction[]): number {
  return rows.reduce((sum, tx) => sum + (isIncome(tx.type) ? -1 : 1) * getTransactionAbsCentavos(tx), 0);
}

const signature = (rows: readonly ParsedTransaction[]) => rows.map(overlapFingerprint).sort().join('\n');

/** Separa as faturas que fecham com o total das que precisam de conferência. */
export function planBatch(files: readonly BatchFile[], card: Pick<CreditCard, 'id' | 'closingDay' | 'dueDay'>): BatchPlan {
  const candidates: BatchInvoice[] = [];
  const held: HeldFile[] = [];
  const hold = (item: { key: string; file: File; summary: CardInvoiceSummary | null }, reason: HoldReason) =>
    held.push({ key: item.key, file: item.file, summary: item.summary, reason });

  for (const item of files) {
    const { summary } = item;
    if (item.problem) { hold(item, item.problem); continue; }
    if (!summary) { hold(item, 'not_invoice'); continue; }
    if (!summary.matchesTotal) { hold(item, 'total_mismatch'); continue; }
    const competencia = summary.dueDateISO ? competenciaForDueDate(card, summary.dueDateISO) : null;
    if (!summary.dueDateISO || !competencia) { hold(item, 'no_due_date'); continue; }
    const { rows } = prepareCardStatementRows(item.rows, card, competencia);
    // O que vai ser gravado também precisa fechar, não só o que foi lido.
    if (netChargesCents(rows) !== summary.checkedAgainstCents) { hold(item, 'total_mismatch'); continue; }
    candidates.push({ key: item.key, file: item.file, summary, dueDateISO: summary.dueDateISO, competencia, rows });
  }

  const byCompetencia = new Map<string, BatchInvoice[]>();
  for (const invoice of candidates) {
    byCompetencia.set(invoice.competencia, [...(byCompetencia.get(invoice.competencia) ?? []), invoice]);
  }
  const ready: BatchInvoice[] = [];
  for (const group of byCompetencia.values()) {
    const first = group[0]!;
    // Duas faturas diferentes no mesmo mês: o app não adivinha qual vale (ou se é outro cartão).
    if (group.some(invoice => signature(invoice.rows) !== signature(first.rows))) {
      group.forEach(invoice => hold(invoice, 'same_due_date'));
      continue;
    }
    ready.push(first);
    group.slice(1).forEach(invoice => hold(invoice, 'repeated'));
  }
  ready.sort((a, b) => a.dueDateISO.localeCompare(b.dueDateISO));
  return { ready, held };
}

const MANUAL_MATCH_DAYS = 3;

/** Período a buscar no histórico: as datas da fatura e a folga da procura por lançamento manual. */
export function historyPeriod(rows: readonly ParsedTransaction[]): { start: string; end: string } | null {
  const dates = rows.map(tx => String(tx.date ?? '').slice(0, 10)).filter(Boolean).sort();
  if (!dates.length) return null;
  return { start: addDays(dates[0]!, -MANUAL_MATCH_DAYS), end: addDays(dates[dates.length - 1]!, MANUAL_MATCH_DAYS) };
}

export interface InvoiceReview {
  /** Linhas novas sem contar as que a pessoa já tinha excluído. */
  fresh: ParsedTransaction[];
  /** Linhas novas mais as excluídas antes, quando a pessoa pede para voltar. */
  freshWithDeleted: ParsedTransaction[];
  /** Linhas que já estão gravadas no cartão. */
  alreadySaved: number;
  /** Linhas iguais que aparecem mais vezes na fatura do que no app. */
  missingRepeats: number;
  deletedBefore: ParsedTransaction[];
  /** Ids de linhas parecidas com um lançamento feito à mão no cartão. */
  manualMatches: Set<string>;
}

export function reviewInvoice(invoice: BatchInvoice, cardId: string, history: readonly Transaction[]): InvoiceReview {
  const target = cardTarget(cardId);
  const unique = [...new Map(history.map(tx => [tx.id, tx])).values()];
  const { deletedBefore, without, restoring } = reviewStatementWithDeleted(invoice.rows, unique, target);
  const live = scopeImportHistory(unique, target);

  const saved = new Map<string, number>();
  for (const tx of live) {
    if (tx.source === 'manual') continue;
    const key = overlapFingerprint(tx);
    saved.set(key, (saved.get(key) ?? 0) + 1);
  }
  let missingRepeats = 0;
  for (const tx of restoring.overlaps) {
    const key = overlapFingerprint(tx);
    const left = saved.get(key) ?? 0;
    if (left > 0) saved.set(key, left - 1);
    else missingRepeats++;
  }

  // Cada lançamento manual explica no máximo uma linha da fatura. A compra do SMS
  // fica de fora: ao gravar, o banco põe a linha da fatura no lugar dela.
  let manual = live.filter(tx => tx.source === 'manual' && !isSmsPurchase(tx));
  const manualMatches = new Set<string>();
  for (const tx of restoring.fresh) {
    const sameDirection = manual.filter(row => isIncome(row.type) === isIncome(tx.type));
    const match = findMergeCandidate(tx as Transaction, sameDirection);
    if (!match) continue;
    manualMatches.add(tx.id);
    manual = manual.filter(row => row.id !== match.transaction.id);
  }

  return {
    fresh: without.fresh,
    freshWithDeleted: restoring.fresh,
    alreadySaved: restoring.duplicates + restoring.overlaps.length - missingRepeats,
    missingRepeats,
    deletedBefore,
    manualMatches,
  };
}

export interface BatchChoices { restoreDeleted: boolean; includeManualMatches: boolean }

/** Linhas da fatura que serão gravadas, conforme as escolhas da revisão. */
export function rowsToSave(review: InvoiceReview, choices: BatchChoices): ParsedTransaction[] {
  const rows = choices.restoreDeleted ? review.freshWithDeleted : review.fresh;
  return choices.includeManualMatches ? rows : rows.filter(tx => !review.manualMatches.has(tx.id));
}
