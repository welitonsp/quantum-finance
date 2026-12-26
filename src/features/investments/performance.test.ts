// Rentabilidade por período. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { Account, Transaction } from '../../shared/types/transaction';
import { buildSeries, findUnlinkedMovements, formatRate, measurePeriod, measureStretch, mergeSeries, monthEnd } from './performance';

const c = (n: number) => n as Centavos;
const account = (over: Partial<Account> = {}): Account => ({
  id: 'inv', name: 'CDB', type: 'investimento', balance: c(0), openingBalance: c(100_000), openingDate: '2026-01-31', ...over,
});
let seq = 0;
const tx = (over: Partial<Transaction>): Transaction => ({
  id: `t${++seq}`, description: 'Aplicação em CDB', value_cents: c(10_000), schemaVersion: 2, type: 'entrada',
  category: 'Investimento', date: '2026-02-10', accountId: 'inv', ...over,
} as Transaction);
const informed = (date: string, cents: number, accountId = 'inv') => ({ accountId, date, cents: c(cents) });

describe('measureStretch', () => {
  it('sem movimento, é a variação simples', () => {
    expect(measureStretch({ date: '2026-01-31', cents: c(100_000) }, { date: '2026-02-28', cents: c(101_000) }, []))
      .toMatchObject({ gainCents: 1_000, netFlowCents: 0, rate: 0.01 });
  });

  it('aporte não vira rendimento e pesa pelos dias em que rendeu', () => {
    // 28 dias; aporte faltando 14 dias vale metade: base 100.000 + 50.000.
    const s = measureStretch({ date: '2026-01-31', cents: c(100_000) }, { date: '2026-02-28', cents: c(201_500) },
      [{ date: '2026-02-14', cents: c(100_000) }]);
    expect(s).toMatchObject({ gainCents: 1_500, netFlowCents: 100_000 });
    expect(s.rate).toBeCloseTo(0.01, 10);
  });

  it('movimento no dia do saldo inicial já está nele; no do final, entra', () => {
    const flows = [{ date: '2026-01-31', cents: c(5_000) }, { date: '2026-02-28', cents: c(-20_000) }];
    expect(measureStretch({ date: '2026-01-31', cents: c(100_000) }, { date: '2026-02-28', cents: c(81_000) }, flows))
      .toMatchObject({ netFlowCents: -20_000, gainCents: 1_000, rate: 0.01 });
  });

  it('sem dinheiro investido não inventa porcentagem', () => {
    const start = { date: '2026-01-31', cents: c(0) };
    expect(measureStretch(start, { date: '2026-02-28', cents: c(0) }, []).rate).toBe(0);
    expect(measureStretch(start, { date: '2026-02-28', cents: c(50) }, [])).toMatchObject({ gainCents: 50, rate: null });
  });
});

describe('buildSeries', () => {
  it('separa aporte e resgate de rendimento, imposto e taxa', () => {
    const { flows } = buildSeries(account(), [], [
      tx({ value_cents: c(1) }),
      tx({ value_cents: c(2), type: 'saida', description: 'Resgate em CDB' }),
      tx({ value_cents: c(3), description: 'REND PAGO APLIC' }),
      tx({ value_cents: c(4), description: 'Dividendos ITSA4' }),
      tx({ value_cents: c(5), description: 'Crédito mensal' }),
      tx({ value_cents: c(6), type: 'saida', description: 'IRRF s/ resgate' }),
      tx({ value_cents: c(7), type: 'saida', description: 'Taxa de custódia' }),
      tx({ value_cents: c(8), type: 'transferencia', accountId: '', fromAccountId: 'cc', toAccountId: 'inv' }),
      tx({ value_cents: c(9), date: '2026-01-31' }),
      tx({ value_cents: c(10), accountId: 'outra' }),
      tx({ value_cents: c(11), isDeleted: true }),
    ] as Transaction[]);
    expect(flows.map(f => f.cents)).toEqual([1, -2, 8]);
  });

  it('ignora saldo informado até a data inicial e de outra conta', () => {
    const { points } = buildSeries(account(), [
      informed('2026-03-31', 3), informed('2026-01-31', 1), informed('2026-02-28', 2), informed('2026-02-28', 9, 'x'),
    ], []);
    expect(points).toEqual([
      { date: '2026-01-31', cents: 100_000 }, { date: '2026-02-28', cents: 2 }, { date: '2026-03-31', cents: 3 },
    ]);
  });
});

describe('measurePeriod', () => {
  const series = {
    points: [
      { date: '2025-11-30', cents: c(100_000) }, { date: '2025-12-31', cents: c(110_000) },
      { date: '2026-01-31', cents: c(99_000) }, { date: '2026-02-28', cents: c(108_900) },
    ],
    flows: [],
  };
  it('encadeia os trechos', () => {
    const all = measurePeriod(series, 'tudo', '2026-03-05')!;
    expect(all.rate).toBeCloseTo(0.089, 10);
    expect(all).toMatchObject({ from: '2025-11-30', to: '2026-02-28', gainCents: 8_900 });
    expect(all.stretches).toHaveLength(3);
  });
  it('último mês e este ano começam no saldo certo', () => {
    expect(measurePeriod(series, 'mes', '2026-03-05')).toMatchObject({ from: '2026-01-31', gainCents: 9_900 });
    expect(measurePeriod(series, 'ano', '2026-03-05')).toMatchObject({ from: '2025-12-31', gainCents: -1_100 });
  });
  it('não puxa o começo para antes do período', () => {
    const gap = { points: [series.points[0]!, series.points[3]!], flows: [] };
    expect(measurePeriod(gap, 'mes', '2026-03-05')).toBeNull();
    expect(measurePeriod(gap, '12m', '2026-03-05')).toMatchObject({ from: '2025-11-30' });
    expect(measurePeriod({ points: series.points.slice(0, 2), flows: [] }, 'ano', '2026-03-05')).toBeNull();
  });
  it('um trecho sem porcentagem deixa o total sem porcentagem, com o ganho em reais', () => {
    const zero = { points: [{ date: '2026-01-31', cents: c(0) }, { date: '2026-02-28', cents: c(50) }], flows: [] };
    expect(measurePeriod(zero, 'tudo', '2026-03-05')).toMatchObject({ gainCents: 50, rate: null });
  });
  it('monthEnd atravessa o ano', () => {
    expect(monthEnd('2026-01-15', -1)).toBe('2025-12-31');
    expect(monthEnd('2028-03-31', -1)).toBe('2028-02-29');
  });
});

it('mergeSeries usa só as datas em comum e a transferência entre investimentos se anula', () => {
  const a = { points: [{ date: '2026-01-31', cents: c(100) }, { date: '2026-02-10', cents: c(1) }, { date: '2026-02-28', cents: c(60) }], flows: [{ date: '2026-02-05', cents: c(-50) }] };
  const b = { points: [{ date: '2026-01-31', cents: c(100) }, { date: '2026-02-28', cents: c(160) }], flows: [{ date: '2026-02-05', cents: c(50) }] };
  const merged = mergeSeries([a, b]);
  expect(merged.points.map(p => p.cents)).toEqual([200, 220]);
  expect(measurePeriod(merged, 'tudo', '2026-03-01')).toMatchObject({ gainCents: 20, netFlowCents: 0, rate: 0.1 });
});

describe('findUnlinkedMovements', () => {
  const bank = (over: Partial<Transaction>) => tx({ type: 'saida', description: 'APLICACAO FUNDO XYZ', accountId: 'cc', date: '2026-02-10', ...over });
  it('acha aplicação e resgate da conta corrente; ignora rendimento e aplicação automática', () => {
    const found = findUnlinkedMovements([
      bank({ id: 'a' }), bank({ id: 'r', type: 'entrada', description: 'RESGATE FUNDO', date: '2026-02-20' }),
      bank({ description: 'APLIC AUT MAIS', category: 'Diversos' }), bank({ type: 'entrada', description: 'REND PAGO APLIC AUT MAIS' }),
    ], []);
    expect(found.map(t => t.id)).toEqual(['r', 'a']);
  });
  it('some quando existe o outro lado, uma vez por lançamento', () => {
    const found = findUnlinkedMovements([bank({ id: 'a' }), bank({ id: 'b' }), tx({ date: '2026-02-12' })], [account()]);
    expect(found.map(t => t.id)).toEqual(['b']);
  });
  it('some quando o investimento nasceu dela, sem esconder as mais antigas', () => {
    const inv = account({ openingBalance: c(10_000), openingDate: '2026-02-10' });
    expect(findUnlinkedMovements([bank({ id: 'a' }), bank({ id: 'antiga', date: '2026-01-05', value_cents: c(777) })], [inv]).map(t => t.id))
      .toEqual(['antiga']);
  });
  it('some quando é anterior a um investimento cadastrado com saldo já formado', () => {
    expect(findUnlinkedMovements([bank({ date: '2026-01-05', value_cents: c(777) })], [account()])).toEqual([]);
  });
});

it('formatRate usa vírgula e sinal', () => {
  expect([0.01234, -0.5, 0].map(formatRate)).toEqual(['+1,23%', '−50,00%', '0,00%']);
});
