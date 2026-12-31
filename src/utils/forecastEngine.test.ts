import { describe, expect, it } from 'vitest';
import { forecastFromTimeline } from './forecastEngine';
import type { DailyBalance } from '../lib/cashflowTimeline';

const days = (...cents: number[]) => cents.map((balanceCents, i) => ({
  date: `2027-01-0${i + 1}`, balanceCents, events: [],
})) as unknown as DailyBalance[];

describe('forecastFromTimeline', () => {
  it('saldo final, menor saldo e pontos saem da mesma projeção diária', () => {
    expect(forecastFromTimeline(days(9000, 2000, 15050), 100)).toEqual({
      points: [
        { date: '2027-01-01', balance: 90 }, { date: '2027-01-02', balance: 20 }, { date: '2027-01-03', balance: 150.5 },
      ],
      finalBalance: 150.5, minBalance: 20, health: 'good',
    });
  });
  it('fica em atenção quando termina abaixo de hoje e em risco quando passa por saldo negativo', () => {
    expect(forecastFromTimeline(days(9000, 8000), 100).health).toBe('warning');
    expect(forecastFromTimeline(days(-1, 20000), 100)).toMatchObject({ health: 'danger', minBalance: -0.01 });
  });
  it('sem projeção, repete o saldo de hoje sem alarme', () => {
    expect(forecastFromTimeline([], -30)).toEqual({ points: [], finalBalance: -30, minBalance: -30, health: 'good' });
  });
});
