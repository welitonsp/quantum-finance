import { renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { store } = vi.hoisted(() => ({
  store: {
    rawGoals: [] as SavingsGoal[], loading: false,
    addGoal: async () => 'g', updateGoal: async () => undefined, removeGoal: async () => undefined, setProgress: async () => undefined,
  },
}));
vi.mock('./supabase/useGoalsSupabase', () => ({ useGoalStoreSupabase: () => store }));

import { enrichGoal, useGoals } from './useGoals';
import type { SavingsGoal } from '../shared/types/transaction';

const goal = (over: Record<string, unknown>): SavingsGoal =>
  ({ id: 'g1', name: 'Meta', targetCents: 100000, currentCents: 0, ...over }) as SavingsGoal;

const TODAY = new Date(2026, 0, 1, 12).getTime(); // 2026-01-01 no fuso local

beforeEach(() => { store.rawGoals = []; });

describe('enrichGoal', () => {
  it('sem prazo → daysRemaining null e contribuição 0', () => {
    const r = enrichGoal(goal({ deadline: undefined }), TODAY);
    expect(r.daysRemaining).toBeNull();
    expect(r.monthlyContributionNeeded).toBe(0);
  });

  it('prazo futuro com déficit → contribuição mensal positiva', () => {
    const r = enrichGoal(goal({ targetCents: 100000, currentCents: 20000, deadline: '2026-03-02' }), TODAY);
    expect(r.daysRemaining).toBeGreaterThan(0);
    expect(r.monthlyContributionNeeded).toBeGreaterThan(0);
  });

  it('prazo expirado → daysRemaining negativo e contribuição 0', () => {
    const r = enrichGoal(goal({ targetCents: 100000, currentCents: 0, deadline: '2025-12-01' }), TODAY);
    expect(r.daysRemaining).toBeLessThan(0);
    expect(r.monthlyContributionNeeded).toBe(0);
  });

  it('IPCA: alvo corrigido até o prazo e contribuição para o alvo corrigido', () => {
    // 365 dias ≈ 11,99 meses → alvo ~1,045× ; contribuição real > nominal
    const r = enrichGoal(goal({ targetCents: 1_200_000, currentCents: 0, deadline: '2027-01-01' }), TODAY);
    expect(r.inflatedTargetCents).toBeGreaterThan(1_250_000);
    expect(r.inflatedTargetCents).toBeLessThan(1_254_001);
    expect(r.monthlyContributionNeededReal).toBeGreaterThan(r.monthlyContributionNeeded);
    expect(Number.isSafeInteger(r.inflatedTargetCents)).toBe(true);
  });

  it('IPCA: sem prazo ou vencida, alvo corrigido = alvo e contribuição real 0', () => {
    const semPrazo = enrichGoal(goal({ deadline: undefined }), TODAY);
    expect(semPrazo.inflatedTargetCents).toBe(100000);
    expect(semPrazo.monthlyContributionNeededReal).toBe(0);
    const vencida = enrichGoal(goal({ deadline: '2025-12-01' }), TODAY);
    expect(vencida.inflatedTargetCents).toBe(100000);
  });

  it('meta já atingida → contribuição 0 mesmo com prazo futuro', () => {
    const r = enrichGoal(goal({ targetCents: 100000, currentCents: 120000, deadline: '2026-06-01' }), TODAY);
    expect(r.monthlyContributionNeeded).toBe(0);
  });
});

describe('useGoals — carregamento', () => {
  it('carrega e enriquece metas do snapshot', async () => {
    store.rawGoals = [goal({ currentCents: 50000, deadline: '2027-01-01' })];
    const { result } = renderHook(() => useGoals('u1'));
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.goals).toHaveLength(1);
    expect(result.current.goals[0]!.id).toBe('g1');
    expect(result.current.goals[0]!).toHaveProperty('daysRemaining');
  });
});

describe('prazos civis das metas', () => {
  const late = new Date(2026, 11, 10, 22, 30).getTime();

  it.each([
    ['2026-12-09', -1],
    ['2026-12-10', 0],
    ['2026-12-11', 1],
    [null, null],
  ])('conta a data %s pelo calendário do aparelho', (deadline, expected) => {
    expect(enrichGoal(goal({ deadline }), late).daysRemaining).toBe(expected);
  });

  it('usa o dia restante no cálculo existente e preserva os valores registrados', () => {
    const r = enrichGoal(goal({ deadline: '2026-12-11', targetCents: 100000, currentCents: 20000 }), late);
    expect(r).toMatchObject({ targetCents: 100000, currentCents: 20000, monthlyContributionNeeded: 2435000 });
    expect(r.inflatedTargetCents).toBeGreaterThan(r.targetCents);
  });

  it('preserva a aritmética anterior para prazo legado com horário explícito', () => {
    const deadline = new Date(late + 2 * 60 * 60 * 1000).toISOString();
    expect(enrichGoal(goal({ deadline }), late).daysRemaining).toBe(1);
  });

  it('atualiza a contagem ao renderizar no novo dia sem novo snapshot', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      vi.setSystemTime(new Date(2026, 11, 10, 12));
      store.rawGoals = [goal({ deadline: '2026-12-11' })];
      const view = renderHook(() => useGoals('u1'));
      expect(view.result.current.goals[0]?.daysRemaining).toBe(1);
      vi.setSystemTime(new Date(2026, 11, 11, 12));
      view.rerender();
      expect(view.result.current.goals[0]?.daysRemaining).toBe(0);
    } finally {
      vi.useRealTimers();
    }
  });
});
