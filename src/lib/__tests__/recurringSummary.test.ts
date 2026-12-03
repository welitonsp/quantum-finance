import { describe, it, expect } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask } from '../../shared/types/transaction';
import { summarizeRecurring, recurringCents, isRecurringIncome } from '../recurringSummary';

const task = (o: Partial<RecurringTask>): RecurringTask => ({
  id: Math.random().toString(36), description: 'x', value: 0, category: 'Outros',
  dueDay: 5, active: true, type: 'saida', frequency: 'mensal', ...o,
});

describe('summarizeRecurring', () => {
  it('não soma receita fixa no impacto das despesas', () => {
    const r = summarizeRecurring([
      task({ description: 'Aluguel', value_cents: 180000 as Centavos }),
      task({ description: 'Salário', value_cents: 650000 as Centavos, type: 'entrada' }),
    ]);
    expect(r.despesaMensalCents).toBe(180000);
    expect(r.despesaAnualCents).toBe(2160000);
    expect(r.receitaMensalCents).toBe(650000);
    expect(r.despesasAtivas).toBe(1);
    expect(r.receitasAtivas).toBe(1);
  });

  it('anual entra como 1/12 no mensal sem float e exato no anual', () => {
    const r = summarizeRecurring([task({ frequency: 'anual', value_cents: 100000 as Centavos })]);
    expect(r.despesaMensalCents).toBe(8333);
    expect(r.despesaAnualCents).toBe(100000);
  });

  it('ignora pausadas e lista vazia', () => {
    expect(summarizeRecurring([task({ active: false, value_cents: 5000 as Centavos })]).despesaMensalCents).toBe(0);
    expect(summarizeRecurring(undefined).despesasAtivas).toBe(0);
  });

  it('usa value_cents e só converte value legado na falta dele', () => {
    expect(recurringCents({ value_cents: 1234 as Centavos, value: 99 })).toBe(1234);
    expect(recurringCents({ value: 12.34 })).toBe(1234);
  });

  it('identifica receita pelo tipo', () => {
    expect(isRecurringIncome({ type: 'entrada' })).toBe(true);
    expect(isRecurringIncome({ type: 'saida' })).toBe(false);
    expect(isRecurringIncome({})).toBe(false);
  });
});
