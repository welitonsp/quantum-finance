import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { challengeDates, computeChallengeProgress, type Challenge } from './useChallenges';

const challenge = (over: Partial<Challenge> = {}): Challenge => ({
  id: 'c1', category: 'Alimentação', targetPct: 20, baselineCents: 100000,
  deadlineDays: 20, startDate: '2026-06-01', endDate: '2026-06-21',
  xp: 0, status: 'active', schemaVersion: 1, ...over,
});

describe('computeChallengeProgress', () => {
  beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date('2026-06-15T12:00:00Z')); });
  afterEach(() => vi.useRealTimers());

  it('boa redução → progresso alto, XP máximo e sem próximo marco', () => {
    const r = computeChallengeProgress(challenge(), 30000); // gasto baixo vs baseline pro-rateada
    expect(r.progressPct).toBe(100);
    expect(r.xpEarned).toBe(500);
    expect(r.nextMilestone).toBeNull();
    expect(r.isExpired).toBe(false);
  });

  it('sem redução → progresso 0, XP 0 e próximo marco em 25%', () => {
    const r = computeChallengeProgress(challenge(), 200000); // gastou mais que baseline
    expect(r.progressPct).toBe(0);
    expect(r.xpEarned).toBe(0);
    expect(r.nextMilestone?.pct).toBe(25);
    expect(r.currentReductionPct).toBeLessThanOrEqual(0);
  });

  it('marca isExpired quando hoje passou do endDate', () => {
    vi.setSystemTime(new Date('2026-07-01T12:00:00Z'));
    const r = computeChallengeProgress(challenge(), 10000);
    expect(r.isExpired).toBe(true);
  });

  it('targetPct 0 e janela degenerada não geram NaN', () => {
    const r = computeChallengeProgress(challenge({ targetPct: 0, startDate: '2026-06-15', endDate: '2026-06-15' }), 0);
    expect(r.progressPct).toBe(0);
    expect(Number.isFinite(r.currentReductionPct)).toBe(true);
  });
});

describe('dia civil do desafio de economia', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['Date'] }); });
  afterEach(() => vi.useRealTimers());

  it('cria a janela de sete dias a partir do dia local à noite', () => {
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
    expect(challengeDates(7)).toEqual({ startDate: '2026-12-10', endDate: '2026-12-17' });
  });

  it('mantém o último dia inclusivo e encerra no primeiro dia seguinte', () => {
    const lastDay = challenge({ startDate: '2026-12-03', endDate: '2026-12-10' });
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
    expect(computeChallengeProgress(lastDay, 0).isExpired).toBe(false);
    vi.setSystemTime(new Date(2026, 11, 11, 0, 0));
    expect(computeChallengeProgress(lastDay, 0).isExpired).toBe(true);
  });

  it('preserva dois dias civis ao cruzar a data da mudança de horário em Nova York', () => {
    vi.setSystemTime(new Date(2026, 2, 7, 12));
    expect(challengeDates(2)).toEqual({ startDate: '2026-03-07', endDate: '2026-03-09' });
  });
});
