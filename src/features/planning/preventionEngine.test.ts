import { expect, it } from 'vitest';
import { contracts, provision, calendarFile } from './preventionEngine';
import { toCentavos } from '../../shared/types/money';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';

const today = '2026-12-31';
const goal = { targetCents: toCentavos(100), currentCents: toCentavos(20), deadline: '2027-03-01' };
it('reserva a diferença em meses civis e arredonda para cima', () => {
  expect(provision(goal, today)).toEqual({ missing: 8000, deposits: 3, amount: 2667 });
  expect(provision(goal, '2027-03-15')?.amount).toBe(8000);
  expect(provision({ ...goal, deadline: null }, today)).toBeNull();
  expect(provision({ ...goal, currentCents: goal.targetCents }, today)).toBeNull();
});
const task: RecurringTask = { id: 'a', description: 'Internet', value: 99.9, category: 'Casa', active: true, dueDay: 1 };
const charge = (date: string, value: number): Transaction => ({
  id: date, date, description: ' internet ', category: 'Casa', type: 'saida', value_cents: toCentavos(value),
});
const payments = [charge('2026-11-01',99.9),charge('2026-12-01',129.9)];
it('estima o aumento sem incluir parcelas, duplicatas ou cobranças anuais', () => {
  expect(contracts([task], payments, today)[0]?.rise?.annual).toBe(36000);
  expect(contracts([task], [...payments, charge('2026-12-20', 1)], today)).toHaveLength(0);
  expect(contracts([task], payments.map(p => ({ ...p, installmentGroupId: 'a' })), today)).toHaveLength(0);
  expect(contracts([{ ...task, frequency: 'anual' }], payments, today)).toHaveLength(0);
  expect(contracts([task, task], payments, today)).toHaveLength(0);
});
it('mantém prazo ativo mesmo sem reajuste', () => {
  expect(contracts([{ ...task, endDate: today }], [], today)).toHaveLength(1);
  expect(contracts([{ ...task, endDate: '2026-12-30' }], payments, today)).toHaveLength(0);
});
it('escapa texto da nota e mantém o dia civil', () => {
  const ics = calendarFile('TV, Loja\r\nEND:VEVENT', today, new Date(), 'id').split('\r\n ').join('');
  expect(ics).toContain('DTSTART;VALUE=DATE:20261231');
  expect(ics.match(/\r\nEND:VEVENT/g)).toHaveLength(1);
  expect(ics).toContain('TRIGGER:-P7D');
});
