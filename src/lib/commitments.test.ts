import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import type { AIDecision } from '../hooks/useDecisions';
import { commitmentScore, listCommitments, verifyDecision, verifyGoal, verifyLimit, type CommitmentData } from './commitments';

const c = (n: number) => n as Centavos;
const tx = (id: string, cents: number, p: Partial<Transaction> = {}): Transaction =>
  ({ id, description: 'X', type: 'saida', category: 'Lazer', date: '2026-11-10', schemaVersion: 2, value_cents: c(cents), ...p } as Transaction);
const data = (p: Partial<CommitmentData> = {}): CommitmentData =>
  ({ todayISO: '2026-12-20', complete: true, transactions: [], budgets: [], goals: [], debts: [], ...p });
const decision = (kind: string, payload: Record<string, unknown>, resultId?: string): AIDecision => ({
  id: 'd', intent: 'i', question: 'q', userDecision: 'confirmed', outcomeStatus: 'applied', createdAt: null,
  proposedAction: { kind, payload }, ...(resultId ? { resultId } : {}),
});

describe('limite combinado', () => {
  const limite = { category: 'lazer ', month: '2026-11', limitCents: 1000 };
  it.each([
    ['no limite exato', [tx('a', 1000)], 'cumprido'],
    ['um centavo acima', [tx('a', 1001)], 'nao-cumprido'],
    ['estorno do cartão abate', [tx('a', 1100, { cardId: 'c' }), tx('b', 100, { type: 'entrada', cardId: 'c', description: 'ESTORNO LOJA' })], 'cumprido'],
    ['outra categoria não conta', [tx('a', 5000, { category: 'Moradia' })], 'cumprido'],
    ['excluído não conta', [tx('a', 5000, { isDeleted: true }), tx('b', 1)], 'cumprido'],
    ['mês sem lançamento', [], 'sem-prova'],
  ] as const)('%s', (_nome, transactions, status) => {
    expect(verifyLimit(limite, data({ transactions })).status).toBe(status);
  });

  it('mês corrente só vira não cumprido quando passa; mês futuro espera', () => {
    const now = { ...limite, month: '2026-12' };
    expect(verifyLimit(now, data({ transactions: [tx('a', 900, { date: '2026-12-01' })] })).status).toBe('andamento');
    expect(verifyLimit(now, data({ transactions: [tx('a', 1001, { date: '2026-12-01' })] })).status).toBe('nao-cumprido');
    expect(verifyLimit({ ...limite, month: '2027-01' }, data()).status).toBe('andamento');
  });

  it('sem o histórico inteiro não afirma nada', () => {
    expect(verifyLimit(limite, data({ complete: false, transactions: [tx('a', 1)] })).status).toBe('sem-prova');
  });
});

describe('ações confirmadas', () => {
  const payload = { amountCents: 500, date: '2026-11-10' };
  it('compara o lançamento gravado com o que foi confirmado', () => {
    const d = decision('register_purchase', payload, 't');
    expect(verifyDecision(d, data({ transactions: [tx('t', 500)] })).status).toBe('cumprido');
    expect(verifyDecision(d, data({ transactions: [tx('t', 501)] })).status).toBe('alterado');
    expect(verifyDecision(d, data({ transactions: [tx('t', 500, { date: '2026-11-11' })] })).status).toBe('alterado');
    expect(verifyDecision(d, data()).status).toBe('desfeito');
    expect(verifyDecision(d, data({ complete: false })).status).toBe('sem-prova');
    expect(verifyDecision(decision('register_purchase', payload), data()).status).toBe('sem-prova');
  });

  it('confere o limite combinado, mesmo que ele tenha mudado ou sumido', () => {
    const d = decision('create_budget', { category: 'Lazer', limitCents: 1000, competencia: '2026-11' }, 'b');
    const gasto = [tx('a', 1500)];
    const budgets = [{ id: 'b', category: 'Lazer', month: '2026-11', limitCents: 9999 }];
    expect(verifyDecision(d, data({ transactions: gasto, budgets })).status).toBe('nao-cumprido');
    expect(verifyDecision(d, data({ transactions: gasto })).text).toContain('apagado depois');
  });

  it('meta e dívida seguem o saldo de hoje', () => {
    const goal = { id: 'g', name: 'Reserva', targetCents: c(1000), currentCents: c(1000), deadline: null };
    expect(verifyDecision(decision('contribute_to_goal', payload, 'g'), data({ goals: [goal] })).status).toBe('cumprido');
    expect(verifyDecision(decision('contribute_to_goal', payload, 'g'), data()).status).toBe('desfeito');
    expect(verifyDecision(decision('register_debt_payment', payload, 'v'), data({ debts: [{ id: 'v', remainingCents: 1 }] })).status).toBe('andamento');
    expect(verifyDecision(decision('register_debt_payment', payload, 'v'), data({ debts: [{ id: 'v', remainingCents: 0 }] })).status).toBe('cumprido');
  });
});

it('meta vence só depois do dia do prazo', () => {
  const goal = { id: 'g', name: 'Viagem', targetCents: c(1000), currentCents: c(10), deadline: '2026-12-20' };
  expect(verifyGoal(goal, '2026-12-20').status).toBe('andamento');
  expect(verifyGoal(goal, '2026-12-21').status).toBe('nao-cumprido');
});

it('lista só o mês e os 6 anteriores, e o placar conta apenas o que encerrou', () => {
  const b = (month: string) => ({ id: month, category: 'Lazer', month, limitCents: 1000 });
  const list = listCommitments(data({
    budgets: [b('2026-05'), b('2026-06'), b('2026-11'), b('2026-12'), b('2027-01')],
    transactions: [tx('a', 1), tx('b', 2000, { date: '2026-06-02' }), tx('c', 5, { date: '2026-12-02' })],
  }));
  expect(list.map(i => i.when)).toEqual(['12/2026', '11/2026', '06/2026']);
  expect(commitmentScore(list)).toEqual({ kept: 1, closed: 2 });
});
