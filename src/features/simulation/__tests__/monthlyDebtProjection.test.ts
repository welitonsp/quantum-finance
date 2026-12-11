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

describe('Monte Carlo mensal — faturas futuras com prazo', () => {
  const schedule = [
    { month: 2, paymentCents: 100_000 },
    { month: 4, paymentCents: 200_000 },
  ];

  it('preserva lacunas e encerra a despesa após a última fatura', () => {
    const result = simulate({ cardInvoicePayments: schedule });
    expect(result.chartData.slice(0, 6).map(point => point.p50))
      .toEqual([0, 500_000, 900_000, 1_400_000, 1_700_000, 2_200_000]);
    expect(result.p50Final).toBe(11_700_000);
  });

  it('exclui faturas além do horizonte', () => {
    expect(simulate({ meses: 3, cardInvoicePayments: schedule }).p50Final).toBe(1_400_000);
  });

  it('preserva contrato sem cartão', () => {
    expect(simulate().p50Final).toBe(12_000_000);
  });

  it('combina cartão, dívidas finitas e despesas permanentes', () => {
    expect(simulate({
      despesaFixaCents: 200_000,
      debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }],
      cardInvoicePayments: schedule,
    }).p50Final).toBe(6_700_000);
  });

  it('soma faturas coincidentes sem perder centavos', () => {
    expect(simulate({ cardInvoicePayments: [
      { month: 2, paymentCents: 100_001 },
      { month: 2, paymentCents: 200_002 },
    ] }).p50Final).toBe(11_699_997);
  });
});

describe('Monte Carlo mensal — parâmetros macro e parcelas assumidas', () => {
  it.each([
    ['corte', 2000, 0],
    ['inflação', 0, 1200],
    ['corte e inflação', 2000, 1200],
  ] as const)('preserva os valores nominais de dívida e cartão com %s', (_, corteDespesasBps, inflacaoBps) => {
    const result = simulate({
      meses: 3, corteDespesasBps, inflacaoBps,
      debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }],
      cardInvoicePayments: [{ month: 1, paymentCents: 50_000 }],
    });
    expect(result.chartData.map(point => point.p50)).toEqual([0, 350_000, 750_000, 1_250_000]);
  });

  it('continua aplicando corte e inflação aos gastos recorrentes e variáveis', () => {
    const result = simulate({
      meses: 1, despesaFixaCents: 100_000, mediaVariavelCents: 100_000,
      corteDespesasBps: 2000, inflacaoBps: 1200,
      debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 2 }],
      cardInvoicePayments: [{ month: 1, paymentCents: 50_000 }],
    });
    expect(result.p50Final).toBe(188_400);
  });
});
