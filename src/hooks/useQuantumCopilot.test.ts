import { renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import { toCentavos } from '../shared/types/money';
import { useQuantumCopilot } from './useQuantumCopilot';

const expenses: Transaction[] = [{
  id: 'despesa-sintetica', type: 'saida', category: 'Outros', description: 'Gasto fictício',
  date: '2026-06-10', value_cents: toCentavos(3000), schemaVersion: 2,
}];

describe('fontes da estimativa local de caixa', () => {
  beforeEach(() => vi.setSystemTime(new Date(2026, 5, 15, 12)));
  afterEach(() => vi.useRealTimers());

  it('calcula o ritmo só com extrato e saldo confirmados', () => {
    const { result, rerender } = renderHook(({ balance, historyReady }: { balance: number | null; historyReady: boolean }) =>
      useQuantumCopilot({ uid: 'ficticio', transactions: expenses, recurringTasks: [], timeRange: '30d',
        historyReady, recurringReady: true, balance }),
    { initialProps: { balance: null as number | null, historyReady: true } });
    expect(result.current.insights).toEqual([]);
    rerender({ balance: 1000, historyReady: false });
    expect(result.current.insights).toEqual([]);
    rerender({ balance: 1000, historyReady: true });
    expect(result.current.insights).toEqual([expect.objectContaining({
      title: 'Ritmo de uso do caixa',
      body: expect.stringMatching(/saldo atual cobriria cerca de 5 dias sem novas entradas/),
    })]);
  });
});
