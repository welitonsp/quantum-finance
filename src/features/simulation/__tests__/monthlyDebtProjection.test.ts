import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MonteCarloRequest, MonteCarloResponse } from '../workers/monteCarloWorker';

const postMessage = vi.fn();
const workerScope = {
  postMessage,
  onmessage: null as ((event: { data: MonteCarloRequest }) => void) | null,
};

beforeAll(async () => {
  vi.stubGlobal('self', workerScope);
  try {
    await import('../workers/monteCarloWorker');
  } finally {
    vi.unstubAllGlobals();
  }
});

beforeEach(() => { postMessage.mockClear(); });

function simulate(overrides: Partial<MonteCarloRequest> = {}) {
  if (!workerScope.onmessage) throw new Error('Worker não inicializado');
  workerScope.onmessage({
    data: {
      saldoCents: 0, receitaMensalCents: 500_000, despesaFixaCents: 0,
      mediaVariavelCents: 0, desvioVariavelCents: 0, inflacaoBps: 0,
      corteDespesasBps: 0, aumentoSalarialBps: 0, meses: 24, iteracoes: 10,
      ...overrides,
    },
  });
  expect(postMessage).toHaveBeenCalledTimes(1);
  const result = postMessage.mock.calls[0]?.[0] as MonteCarloResponse;
  if (!result?.success) throw new Error('Simulação falhou');
  return result;
}

describe('Monte Carlo mensal — dívidas com prazo', () => {
  it('encerra duas prestações no segundo mês em vez de repetir por 24 meses', () => {
    const result = simulate({ debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }] });
    expect(result.chartData[1]?.p50).toBe(400_000);
    expect(result.chartData[2]?.p50).toBe(800_000);
    expect(result.chartData[3]?.p50).toBe(1_300_000);
    expect(result.p50Final).toBe(11_800_000);
  });

  it('encerra dívidas simultâneas em prazos independentes', () => {
    const result = simulate({ debtPaymentTerms: [
      { paymentCents: 100_000, remainingMonths: 2 },
      { paymentCents: 50_000, remainingMonths: 3 },
    ] });
    expect(result.p50Final).toBe(11_650_000);
  });

  it('preserva o contrato anterior do Centro sem termos de dívida', () => {
    expect(simulate({ despesaFixaCents: 100_000 }).p50Final).toBe(9_600_000);
  });

  it('não lança termo encerrado', () => {
    expect(simulate({ debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 0 }] }).p50Final)
      .toBe(12_000_000);
  });

  it('respeita horizonte inferior ao prazo', () => {
    expect(simulate({ meses: 1, debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }] }).p50Final)
      .toBe(400_000);
  });

  it('mantém os gastos permanentes após o fim das dívidas', () => {
    expect(simulate({ despesaFixaCents: 200_000, debtPaymentTerms: [
      { paymentCents: 100_000, remainingMonths: 2 },
    ] }).p50Final).toBe(7_000_000);
  });
});
