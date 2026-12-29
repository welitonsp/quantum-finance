import { expect, it } from 'vitest';
import { compareExtra } from './PayrollImpact';

const base = { calendarYear: 2026, taxableIncomeCents: 9600000, withholdingCents: 1440000 };
it('mantém a retenção separada do ganho anual e não altera a entrada', () => {
  const a = compareExtra(base, 100000, 0, 0);
  const b = compareExtra(base, 100000, 20000, 0);
  expect(a?.difference).toBe(27500);
  expect(a?.takeHome).toBe(72500);
  expect(a?.takeHome).toBe(b?.takeHome);
  expect(b!.refund - b!.due - (a!.refund - a!.due)).toBe(20000);
  expect(base.taxableIncomeCents).toBe(9600000);
});
it('não exibe estimativas com valores inconsistentes ou sem conferência obrigatória', () => {
  expect(compareExtra(base, 100, 80, 30)).toBeNull();
  expect(compareExtra(base, 60000000, 0, 0)).toBeNull();
  expect(compareExtra({ ...base, calendarYear: 2099 }, 100, 0, 0)).toBeNull();
});
