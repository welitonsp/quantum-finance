import { expect, it } from 'vitest';
import { nextScheduledAfter } from './recurringDueDate';
import { summarizeRecurring } from '../../lib/recurringSummary';
import type { RecurringTask } from '../../shared/types/transaction';

const task: RecurringTask = { id: 'a', category: 'Outros', description: 'Teste', dueDay: 31, active: true,
  value: 10, frequency: 'mensal', startDate: '2027-01-31', endDate: '2027-03-31' };

it('pula meses anteriores, ajusta fevereiro e encerra após o último vencimento', () => {
  expect(nextScheduledAfter(task, '2025-02-01')).toBe('2027-01-31');
  expect(nextScheduledAfter(task, '2027-01-31')).toBe('2027-02-28');
  expect(nextScheduledAfter(task, '2027-02-28')).toBe('2027-03-31');
  expect(nextScheduledAfter(task, '2027-03-31')).toBeNull();
  expect(summarizeRecurring([task], new Date(2026, 11, 1))).toMatchObject({
    despesaAnualCents: 3000, despesaMensalCents: 0, despesasAtivas: 0,
  });
  expect(summarizeRecurring([task], new Date(2027, 3, 1)).despesaAnualCents).toBe(0);
});

it('respeita contrato de um dia mesmo quando o ajuste atravessaria o limite', () => {
  const once = { ...task, dueDay: 14, startDate: '2026-02-14', endDate: '2026-02-14' };
  for (const businessDayRule of ['antecipar', 'postergar'] as const) {
    expect(nextScheduledAfter({ ...once, businessDayRule }, '2026-02-01')).toBe('2026-02-14');
  }
});
