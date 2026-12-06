import { describe, expect, it } from 'vitest';
import { pendingRecurringIncomeCents } from '../recurringIncome';
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask } from '../../shared/types/transaction';

const task = (over: Partial<RecurringTask>): RecurringTask => ({
  id: crypto.randomUUID(),
  description: 'Salário',
  value: 0,
  value_cents: 500000 as Centavos,
  category: 'Salário',
  dueDay: 5,
  active: true,
  type: 'entrada',
  frequency: 'mensal',
  ...over,
});

describe('pendingRecurringIncomeCents', () => {
  it('soma receitas mensais ativas ainda não lançadas no mês', () => {
    expect(pendingRecurringIncomeCents([task({}), task({ value_cents: 120000 as Centavos })], '2026-12')).toBe(620000);
  });

  it('ignora a que o servidor já lançou no mês (evita contar duas vezes)', () => {
    expect(pendingRecurringIncomeCents([task({ lastExecutedMonth: '2026-12' })], '2026-12')).toBe(0);
    expect(pendingRecurringIncomeCents([task({ lastExecutedMonth: '2026-11' })], '2026-12')).toBe(500000);
  });

  it('ignora despesas, inativas e anuais de outro mês', () => {
    const tasks = [
      task({ type: 'saida' }),
      task({ active: false }),
      task({ frequency: 'anual', dueMonth: 3 }),
    ];
    expect(pendingRecurringIncomeCents(tasks, '2026-12')).toBe(0);
  });

  it('conta anual no mês de vencimento e aceita o tipo legado "receita"', () => {
    expect(pendingRecurringIncomeCents([task({ frequency: 'anual', dueMonth: 12, type: 'receita' })], '2026-12')).toBe(500000);
  });

  it('usa o valor legado quando falta value_cents', () => {
    const { value_cents: _omit, ...legacy } = task({ value: 1234.56 });
    expect(pendingRecurringIncomeCents([legacy as RecurringTask], '2026-12')).toBe(123456);
  });
});
