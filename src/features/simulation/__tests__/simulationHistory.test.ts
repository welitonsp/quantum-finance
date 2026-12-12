import { describe, expect, it } from 'vitest';
import type { Transaction } from '../../../shared/types/transaction';
import { buildSimulationHistory, transactionMonthKey } from '../simulationHistory';

const tx = (date: string, value_cents = 10000, type: Transaction['type'] = 'saida') =>
  ({ date, value_cents, type, schemaVersion: 2 }) as Transaction;

describe('cobertura do histórico dos simuladores', () => {
  it.each(['2026-00-15', '2026-04-31', '2026-02-29', '2026-03', '2026-03-10T25:00:00Z', 'sem data', ''])(
    'pausa em vez de distorcer a média ou omitir um gasto com data inválida: %j',
    date => {
      expect(transactionMonthKey(tx(date))).toBeNull();
      expect(buildSimulationHistory([tx('2026-03-10'), tx(date)], '2026-05')).toEqual({
        status: 'unavailable', stats: null, reason: 'date',
      });
    },
  );

  it('preserva mês civil, data bissexta e exclusão do mês em curso e futuro', () => {
    expect(transactionMonthKey(tx('2024-02-29'))).toBe('2024-02');
    expect(transactionMonthKey(tx('2026-04-01T00:10:00.000Z'))).toBe('2026-04');
    expect(buildSimulationHistory([
      tx('2026-03-10', 10000), tx('2026-04-01', 30000),
      tx('2026-05-01', 1000000), tx('2026-06-01', 1000000),
    ], '2026-05')).toMatchObject({ status: 'ready', stats: { despesaTotalCents: 20000 } });
  });

  it('preserva a indicação de erro monetário em histórico com data válida', () => {
    const missingAmount = tx('2026-03-10');
    delete missingAmount.value_cents;
    expect(buildSimulationHistory([missingAmount], '2026-05')).toEqual({
      status: 'unavailable', stats: null, reason: 'amount',
    });
  });

  it('não pausa por data inválida de uma transferência, que já fica fora da média', () => {
    expect(buildSimulationHistory([
      tx('2026-03-10', 10000), tx('sem data', 1000000, 'transferencia'),
    ], '2026-05')).toMatchObject({ status: 'ready', stats: { despesaTotalCents: 10000 } });
  });
});
