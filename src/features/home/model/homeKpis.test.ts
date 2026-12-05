import { describe, expect, it } from 'vitest';
import {
  calculateCash, calculateCashFlow, calculateCommitment, calculateNetWorth, calculateRunway,
  calculateSavings, medianOfThreeCompleteMonths, type CashEvent,
} from './homeKpis';

const position = { coverage: 'complete', clearedCents: 500_000, encumberedCents: 72_000 } as const;
const rent: CashEvent = { id: 'rent', date: '2026-12-12', cents: 500_000, kind: 'obligation', state: 'open' };

describe('Home Hoje: caixa é posição, não resultado do mês', () => {
  it('deduplica obrigações e aponta falta de caixa mesmo com fechamento positivo', () => {
    const result = calculateCash('2026-12-05', position, {
      coverage: 'complete',
      unmodeledFutureCentsPerDay: 500,
      events: [
        rent, { ...rent }, // mesma obrigação em duas fontes
        { id: 'payroll', date: '2026-12-15', cents: 300_000, kind: 'inflow', state: 'confirmed' },
        { id: 'card-already-paid', date: '2026-12-07', cents: 15_000, kind: 'obligation', state: 'settled' },
        { id: 'refund-unconfirmed', date: '2026-12-08', cents: 45_000, kind: 'inflow', state: 'tentative' },
        { id: 'next-month', date: '2027-01-01', cents: 99_000, kind: 'obligation', state: 'open' },
      ],
    });
    expect(result.available).toEqual({ state: 'ready', value: 428_000 });
    expect(result.closing).toEqual({ state: 'ready', value: {
      mode: 'projection', closingCents: 215_000, firstNegativeDate: '2026-12-12',
    } });
  });

  it('trata atraso no dia atual e dinheiro variável desconhecido como contas cadastradas', () => {
    const result = calculateCash('2026-12-05', position, {
      coverage: 'complete', events: [{ ...rent, date: '2026-12-01' }], unmodeledFutureCentsPerDay: null,
    });
    expect(result.closing).toEqual({ state: 'ready', value: {
      mode: 'known-bills-only', closingCents: -72_000, firstNegativeDate: '2026-12-05',
    } });
  });

  it('não transforma falta de cobertura em R$ 0', () => {
    expect(calculateCash('2026-12-05', { ...position, coverage: 'stale' },
      { coverage: 'complete', events: [], unmodeledFutureCentsPerDay: 0 }))
      .toEqual({ available: { state: 'stale' }, closing: { state: 'stale' } });
    expect(calculateCash('2026-12-05', position,
      { coverage: 'partial', events: [], unmodeledFutureCentsPerDay: null }))
      .toEqual({ available: { state: 'ready', value: 428_000 }, closing: { state: 'partial' } });
  });

  it('rejeita duplicata conflitante, data civil inválida e fração de centavo', () => {
    expect(() => calculateCash('2026-12-05', position, {
      coverage: 'complete', events: [rent, { ...rent, cents: 490_000 }], unmodeledFutureCentsPerDay: 0,
    })).toThrow(/Conflicting/);
    expect(() => calculateCash('2026-02-29', position, {
      coverage: 'complete', events: [], unmodeledFutureCentsPerDay: 0,
    })).toThrow(/Invalid civil/);
    expect(() => calculateCash('2026-12-05', { ...position, clearedCents: 500_000.1 }, {
      coverage: 'complete', events: [], unmodeledFutureCentsPerDay: 0,
    })).toThrow(/integer cents/);
  });

  it('não confunde caixa atual negativo com fechamento diário negativo', () => {
    const result = calculateCash('2026-12-05', { ...position, clearedCents: 62_000 }, {
      coverage: 'complete', unmodeledFutureCentsPerDay: 0,
      events: [
        { id: 'today-pay', date: '2026-12-05', cents: 20_000, kind: 'inflow', state: 'confirmed' },
        { id: 'later-rent', date: '2026-12-12', cents: 20_000, kind: 'obligation', state: 'open' },
      ],
    });
    expect(result.available).toEqual({ state: 'ready', value: -10_000 });
    expect(result.closing).toEqual({ state: 'ready', value: {
      mode: 'projection', closingCents: -10_000, firstNegativeDate: '2026-12-12',
    } });
  });

  it('fecha fevereiro bissexto sem cruzar mês e não aplica ritmo no dia atual', () => {
    const result = calculateCash('2028-02-28', position, {
      coverage: 'complete', unmodeledFutureCentsPerDay: 500,
      events: [{ ...rent, date: '2028-03-01' }],
    });
    expect(result.closing).toEqual({ state: 'ready', value: {
      mode: 'projection', closingCents: 427_500, firstNegativeDate: null,
    } });
  });
});

describe('Home Hoje: indicadores normalizados', () => {
  it('separa pagamento, transferência, aporte e entrada de crédito', () => {
    expect(calculateCashFlow('complete', [
      { kind: 'receipt', cents: 500_000 }, { kind: 'payment', cents: 376_000 },
      { kind: 'internal', cents: 43_000 }, { kind: 'investment', cents: 25_000 },
      { kind: 'loan', cents: 200_000 },
    ])).toEqual({ state: 'ready', value: 124_000 });
  });

  it('não confunde ausência de renda com zero de poupança e arredonda sem binário', () => {
    expect(calculateSavings('complete', 500_000, 410_000)).toEqual({ state: 'ready', value: 1800 });
    expect(calculateSavings('complete', 8, 9)).toEqual({ state: 'ready', value: -1250 });
    expect(calculateSavings('complete', 0, 1)).toEqual({ state: 'no-base' });
    expect(calculateSavings('partial', 500_000, 410_000)).toEqual({ state: 'partial' });
  });

  it('mede reserva apenas com a base essencial e compromisso sem usar crédito', () => {
    expect(medianOfThreeCompleteMonths([280_000, 250_000, 160_000])).toBe(250_000);
    expect(medianOfThreeCompleteMonths([250_000, 160_000])).toBeNull();
    expect(calculateRunway('complete', 850_000, 250_000)).toEqual({ state: 'ready', value: 34 });
    expect(calculateRunway('complete', 850_000, null)).toEqual({ state: 'no-base' });
    expect(calculateCommitment('complete', 210_000, 500_000)).toEqual({ state: 'ready', value: 4200 });
  });

  it('preserva mudança nominal ao cruzar zero e não inventa tendência parcial', () => {
    expect(calculateNetWorth('complete', 90_000, 100_000, { previousCents: 20_000, latestCents: -10_000 }))
      .toEqual({ state: 'ready', value: { cents: -10_000, monthChangeCents: -30_000, monthChangeBps: null } });
    expect(calculateNetWorth('partial', 90_000, 100_000, { previousCents: 20_000, latestCents: -10_000 }))
      .toEqual({ state: 'partial', value: { cents: -10_000, monthChangeCents: null, monthChangeBps: null } });
    expect(calculateNetWorth('complete', 110_000, 8_800, { previousCents: 100_000, latestCents: 101_200 }))
      .toEqual({ state: 'ready', value: { cents: 101_200, monthChangeCents: 1_200, monthChangeBps: 120 } });
  });
});
