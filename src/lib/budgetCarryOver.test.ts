// Sobra do orçamento de um mês para o outro. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import { calculateBudgetAlerts } from '../utils/dashboardUtils';
import { cardBudget } from './cardBudget';
import { withCarryOver, type CarryOverBudget } from './budgetCarryOver';

let seq = 0;
function spend(date: string, cents: number, category = 'Lazer', over: Partial<Transaction> = {}): Transaction {
  seq += 1;
  return { id: `t${seq}`, date, type: 'saida', value_cents: cents as Centavos, category, description: `item ${seq}`, ...over } as Transaction;
}
const budget = (month: string, cents: number, carryOver = false, category = 'Lazer'): CarryOverBudget & { id: string } =>
  ({ id: `${category}-${month}`, category, month, targetAmountCents: cents as Centavos, carryOver });

const run = <T extends CarryOverBudget>(budgets: T[], txs: Transaction[], over = {}) =>
  withCarryOver(budgets, txs, { currentMonth: '2026-12', historyComplete: true, ...over });

describe('withCarryOver', () => {
  it('ligado, soma ao limite o que sobrou do mês anterior', () => {
    const [, dez] = run([budget('2026-11', 50_000), budget('2026-12', 50_000, true)], [spend('2026-11-10', 38_001)]);
    expect(dez).toMatchObject({ availableCents: 11_999, carriedCents: 11_999, limitCents: 61_999, noCarryReason: null });
  });

  it('desligado, informa a sobra mas não mexe no limite', () => {
    const [, dez] = run([budget('2026-11', 50_000), budget('2026-12', 50_000)], [spend('2026-11-10', 38_000)]);
    expect(dez).toMatchObject({ availableCents: 12_000, carriedCents: 0, limitCents: 50_000 });
  });

  it('o que passou do limite não desconta do mês seguinte', () => {
    const [, dez] = run([budget('2026-11', 50_000), budget('2026-12', 50_000, true)], [spend('2026-11-10', 70_000)]);
    expect(dez).toMatchObject({ carriedCents: 0, limitCents: 50_000, noCarryReason: 'nothing-left' });
  });

  it('acumula mês a mês, e para num mês com a opção desligada', () => {
    const txs = [spend('2026-10-05', 40_000), spend('2026-11-05', 45_000)];
    const chain = run([budget('2026-12', 50_000, true), budget('2026-11', 50_000, true), budget('2026-10', 50_000)], txs);
    expect(chain[0]).toMatchObject({ carriedCents: 15_000, limitCents: 65_000 }); // 10.000 de out + 5.000 de nov
    const broken = run([budget('2026-12', 50_000, true), budget('2026-11', 50_000), budget('2026-10', 50_000)], txs);
    expect(broken[0]).toMatchObject({ carriedCents: 5_000 });
  });

  it('um lançamento atrasado diminui a sobra', () => {
    const budgets = [budget('2026-11', 50_000), budget('2026-12', 50_000, true)];
    const txs = [spend('2026-11-10', 30_000)];
    expect(run(budgets, txs)[1]).toMatchObject({ carriedCents: 20_000 });
    expect(run(budgets, [...txs, spend('2026-11-28', 15_000)])[1]).toMatchObject({ carriedCents: 5_000 });
  });

  it('não soma mês aberto, sem limite, sem lançamentos ou com histórico incompleto', () => {
    const txs = [spend('2026-12-02', 1_000), spend('2026-11-02', 1_000)];
    expect(run([budget('2026-12', 50_000), budget('2027-01', 50_000, true)], txs)[1])
      .toMatchObject({ carriedCents: 0, noCarryReason: 'month-open' });
    expect(run([budget('2026-12', 50_000, true)], txs)[0]).toMatchObject({ carriedCents: 0, noCarryReason: 'no-previous' });
    expect(run([budget('2026-11', 50_000), budget('2026-12', 50_000, true)], [txs[0]!])[1])
      .toMatchObject({ carriedCents: 0, noCarryReason: 'no-entries' });
    expect(run([budget('2026-11', 50_000), budget('2026-12', 50_000, true)], txs, { historyComplete: false })[1])
      .toMatchObject({ carriedCents: 0, noCarryReason: 'history-loading' });
  });

  it('atravessa a virada do ano e ignora maiúsculas, outras categorias, fatura paga e excluídos', () => {
    const txs = [
      spend('2026-12-05', 10_000, 'LAZER '),
      spend('2026-12-05', 90_000, 'Saúde'),
      spend('2026-12-06', 90_000, 'Lazer', { paidInvoiceMonth: '2026-11' }),
      spend('2026-12-07', 90_000, 'Lazer', { isDeleted: true }),
      spend('2026-12-08', 90_000, 'Lazer', { type: 'entrada' }),
    ];
    const [, jan] = run([budget('2026-12', 50_000), budget('2027-01', 50_000, true)], txs, { currentMonth: '2027-01' });
    expect(jan).toMatchObject({ carriedCents: 40_000, limitCents: 90_000 });
  });
});

describe('alertas usam o limite com a sobra', () => {
  const txs = [spend('2026-11-10', 10_000), spend('2026-12-10', 45_000)];
  const budgets = run([budget('2026-11', 50_000), budget('2026-12', 50_000, true)], txs);

  it('no Centro de Comando', () => {
    expect(calculateBudgetAlerts(budgets, txs)).toEqual([]); // 45.000 de 90.000
    expect(calculateBudgetAlerts([budget('2026-12', 50_000)], txs)).toHaveLength(1);
  });

  it('na fatura do cartão', () => {
    expect(cardBudget(txs, budgets, 'c1', '2026-12-31').lines[0]).toMatchObject({ targetCents: 90_000, level: 'ok' });
  });
});
