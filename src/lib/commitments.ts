/**
 * commitments.ts — confere o combinado com o que aconteceu. Motor puro, sem
 * React e sem I/O. Centavos inteiros.
 *
 * Fontes do combinado: o Diário de Decisões (ações que a pessoa confirmou), os
 * limites por categoria e as metas com prazo. O resultado vem sempre dos
 * lançamentos e registros de hoje; nada é gravado nem estimado.
 */
import type { SavingsGoal, Transaction } from '../shared/types/transaction';
import { formatBRL } from '../shared/types/money';
import type { AIDecision } from '../hooks/useDecisions';
import { budgetSpentCents, getTransactionAbsCentavos } from '../utils/transactionUtils';

export type CommitmentStatus =
  | 'cumprido'
  | 'andamento'
  | 'nao-cumprido'
  /** O registro foi mudado depois da confirmação. */
  | 'alterado'
  /** O registro não existe mais. */
  | 'desfeito'
  /** Faltam dados para afirmar. */
  | 'sem-prova';

export interface CommitmentResult { status: CommitmentStatus; text: string }
export interface Commitment extends CommitmentResult { id: string; label: string; when: string }

export interface BudgetPromise { id: string; category: string; month: string; limitCents: number }

export interface CommitmentData {
  todayISO: string;
  /** Histórico inteiro; sem isso nada é afirmado. */
  complete: boolean;
  transactions: readonly Transaction[];
  budgets: readonly BudgetPromise[];
  goals: ReadonlyArray<Pick<SavingsGoal, 'id' | 'name' | 'targetCents' | 'currentCents' | 'deadline'>>;
  debts: ReadonlyArray<{ id: string; remainingCents: number }>;
}

const LOADING: CommitmentResult = { status: 'sem-prova', text: 'Seus lançamentos ainda não carregaram por inteiro.' };
const norm = (text: string | undefined) => (text ?? '').trim().toLowerCase();
const isActive = (tx: Transaction) => tx.isDeleted !== true && !tx.deletedAt;
const brDate = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');
const cents = (value: unknown): number | null =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : null;

/** Limite de gasto numa categoria e mês, contra os lançamentos. */
export function verifyLimit(promise: Omit<BudgetPromise, 'id'>, data: CommitmentData): CommitmentResult {
  if (!data.complete) return LOADING;
  const current = data.todayISO.slice(0, 7);
  if (promise.month > current) return { status: 'andamento', text: 'O mês ainda não começou.' };
  const month = data.transactions.filter(tx => isActive(tx) && (tx.date ?? '').slice(0, 7) === promise.month);
  if (month.length === 0) return { status: 'sem-prova', text: 'Não há lançamentos desse mês no app.' };
  const spent = month.reduce((sum, tx) => norm(tx.category) === norm(promise.category) ? sum + budgetSpentCents(tx) : sum, 0);
  const text = `Gasto de ${formatBRL(spent)} para um limite de ${formatBRL(promise.limitCents)}.`;
  if (spent > promise.limitCents) return { status: 'nao-cumprido', text };
  return { status: promise.month === current ? 'andamento' : 'cumprido', text };
}

/** Meta: chegou ao valor, ainda no prazo ou prazo vencido. */
export function verifyGoal(goal: CommitmentData['goals'][number], todayISO: string): CommitmentResult {
  const text = `Guardado ${formatBRL(goal.currentCents)} de ${formatBRL(goal.targetCents)}.`;
  if (goal.targetCents > 0 && goal.currentCents >= goal.targetCents) return { status: 'cumprido', text };
  if (goal.deadline && goal.deadline.slice(0, 10) < todayISO) return { status: 'nao-cumprido', text: `${text} O prazo era ${brDate(goal.deadline)}.` };
  return { status: 'andamento', text };
}

function verifyTransaction(decision: AIDecision, data: CommitmentData): CommitmentResult {
  if (!data.complete) return LOADING;
  const { kind, payload } = decision.proposedAction;
  const tx = data.transactions.find(t => t.id === decision.resultId && isActive(t));
  if (!tx) return { status: 'desfeito', text: 'O lançamento foi excluído depois.' };
  const type = kind === 'register_income' ? 'entrada' : kind === 'register_transfer' ? 'transferencia' : 'saida';
  const now = getTransactionAbsCentavos(tx);
  if (now !== cents(payload['amountCents'])) return { status: 'alterado', text: `O valor do lançamento hoje é ${formatBRL(now)}.` };
  if (tx.type !== type || (tx.date ?? '').slice(0, 10) !== payload['date']) {
    return { status: 'alterado', text: 'O lançamento mudou de data ou de tipo depois.' };
  }
  return { status: 'cumprido', text: 'O lançamento está gravado com o valor e a data confirmados.' };
}

/** Resultado de uma ação do Diário de Decisões. */
export function verifyDecision(decision: AIDecision, data: CommitmentData): CommitmentResult {
  if (decision.userDecision !== 'confirmed' || decision.outcomeStatus !== 'applied') {
    return { status: 'sem-prova', text: 'A ação não foi aplicada.' };
  }
  const { kind, payload } = decision.proposedAction;
  if (!decision.resultId) return { status: 'sem-prova', text: 'O diário não guardou qual registro foi criado.' };
  if (kind === 'register_purchase' || kind === 'register_income' || kind === 'register_transfer') return verifyTransaction(decision, data);
  if (!data.complete) return LOADING;
  if (kind === 'create_budget') {
    const limitCents = cents(payload['limitCents']);
    const { category, competencia } = payload;
    if (limitCents === null || typeof category !== 'string' || typeof competencia !== 'string') {
      return { status: 'sem-prova', text: 'O diário não guardou o limite combinado.' };
    }
    const result = verifyLimit({ category, month: competencia, limitCents }, data);
    const stored = data.budgets.find(b => b.id === decision.resultId);
    return stored ? result : { ...result, text: `${result.text} O limite foi apagado depois.` };
  }
  if (kind === 'contribute_to_goal') {
    const goal = data.goals.find(g => g.id === decision.resultId);
    return goal ? verifyGoal(goal, data.todayISO) : { status: 'desfeito', text: 'A meta foi excluída depois.' };
  }
  if (kind === 'register_debt_payment') {
    const debt = data.debts.find(d => d.id === decision.resultId);
    if (!debt) return { status: 'desfeito', text: 'A dívida foi excluída depois.' };
    return debt.remainingCents === 0
      ? { status: 'cumprido', text: 'A dívida está quitada.' }
      : { status: 'andamento', text: `Ainda faltam ${formatBRL(debt.remainingCents)}.` };
  }
  return { status: 'sem-prova', text: 'Este tipo de ação ainda não tem conferência.' };
}

function previousMonths(todayISO: string, count: number): string {
  const [y, m] = todayISO.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m - 1 - count, 1)).toISOString().slice(0, 7);
}

/** Limites do mês e dos 6 anteriores, e metas com prazo ou já alcançadas; os mais recentes primeiro. */
export function listCommitments(data: CommitmentData): Commitment[] {
  const from = previousMonths(data.todayISO, 6);
  const current = data.todayISO.slice(0, 7);
  const limits = data.budgets.filter(b => b.month >= from && b.month <= current)
    .sort((a, b) => b.month.localeCompare(a.month) || a.category.localeCompare(b.category, 'pt-BR'))
    .map(b => ({ id: `limite:${b.id}`, label: `Limite de ${b.category}`, when: `${b.month.slice(5)}/${b.month.slice(0, 4)}`, ...verifyLimit(b, data) }));
  const goals = data.goals.filter(g => g.deadline)
    .map(g => ({ id: `meta:${g.id}`, label: `Meta ${g.name}`, when: `até ${brDate(g.deadline!)}`, ...verifyGoal(g, data.todayISO) }));
  return [...goals, ...limits];
}

/** Só o que já tem resultado: cumprido ou não. */
export function commitmentScore(results: readonly CommitmentResult[]): { kept: number; closed: number } {
  const kept = results.filter(r => r.status === 'cumprido').length;
  return { kept, closed: kept + results.filter(r => r.status === 'nao-cumprido').length };
}
