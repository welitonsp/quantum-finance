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

  it('prestação que diminui (SAC) cai um pouco a cada mês', () => {
    const result = simulate({ debtPaymentTerms: [{ paymentCents: 100_000, remainingMonths: 3, monthlyDecreaseCents: 10_000 }] });
    // 100.000 + 90.000 + 80.000 em vez de 300.000
    expect(result.p50Final).toBe(12_000_000 - 270_000);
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

describe('Monte Carlo mensal — intervalo seguro de centavos', () => {
  it('preserva saldo positivo acima do limite de Int32, inclusive centavos', () => {
    const result = simulate({ saldoCents: 2_147_483_648, receitaMensalCents: 101, meses: 2 });
    expect(result.chartData.map(point => point.p50)).toEqual([2_147_483_648, 2_147_483_749, 2_147_483_850]);
    expect(result.p10Final).toBe(2_147_483_850);
    expect(result.p90Final).toBe(2_147_483_850);
  });

  it('preserva saldo negativo abaixo do limite de Int32', () => {
    const result = simulate({ saldoCents: -2_147_483_649, receitaMensalCents: 0, despesaFixaCents: 103, meses: 1 });
    expect(result.chartData[0]?.p50).toBe(-2_147_483_649);
    expect(result.p50Final).toBe(-2_147_483_752);
    expect(result.probabilidadeSobrevivencia).toBe(0);
  });

  it('não satura uma trajetória que cruza o limite de Int32', () => {
    const result = simulate({ saldoCents: 2_147_483_600, receitaMensalCents: 100, meses: 2 });
    expect(result.chartData.map(point => point.p50)).toEqual([2_147_483_600, 2_147_483_700, 2_147_483_800]);
  });

  it.each([
    { saldoCents: Number.MAX_SAFE_INTEGER + 1 },
    { saldoCents: Number.MAX_SAFE_INTEGER, receitaMensalCents: 1 },
    { saldoCents: Number.NaN },
    { despesaFixaCents: 10.5 },
    { debtPaymentTerms: [{ paymentCents: Number.POSITIVE_INFINITY, remainingMonths: 1 }] },
    { cardInvoicePayments: [{ month: 1, paymentCents: Number.MAX_SAFE_INTEGER }, { month: 1, paymentCents: 1 }] },
  ] satisfies Partial<MonteCarloRequest>[])('rejeita centavos inválidos ou estouro: %j', (overrides) => {
    workerScope.onmessage?.({ data: {
      saldoCents: 0, receitaMensalCents: 0, despesaFixaCents: 0,
      mediaVariavelCents: 0, desvioVariavelCents: 0, inflacaoBps: 0,
      corteDespesasBps: 0, aumentoSalarialBps: 0, meses: 1, iteracoes: 10,
      ...overrides,
    } });
    expect(postMessage).toHaveBeenCalledTimes(1);
    expect(postMessage.mock.calls[0]?.[0]).toEqual({
      success: false, error: 'Simulação fora do intervalo seguro de centavos.',
    });
  });
});

describe('Monte Carlo mensal — sobrevivência ao longo da trajetória', () => {
  it('não considera sobrevivente quem fecha um mês negativo e recupera até o final', () => {
    const result = simulate({
      saldoCents: 100_000, receitaMensalCents: 100_000, meses: 3,
      cardInvoicePayments: [{ month: 1, paymentCents: 250_000 }],
    });
    expect(result.chartData.map(point => point.p50)).toEqual([100_000, -50_000, 50_000, 150_000]);
    expect(result.p50Final).toBe(150_000);
    expect(result.probabilidadeSobrevivencia).toBe(0);
  });

  it('considera saldo inicial negativo mesmo se o primeiro fechamento for positivo', () => {
    const result = simulate({ saldoCents: -1, receitaMensalCents: 100, meses: 1 });
    expect(result.p50Final).toBe(99);
    expect(result.probabilidadeSobrevivencia).toBe(0);
  });

  it('aceita saldo zero inicial e intermediário sem confundir ausência de folga com dívida', () => {
    const result = simulate({
      saldoCents: 0, receitaMensalCents: 100_000, meses: 2,
      cardInvoicePayments: [{ month: 1, paymentCents: 100_000 }],
    });
    expect(result.chartData.map(point => point.p50)).toEqual([0, 0, 100_000]);
    expect(result.probabilidadeSobrevivencia).toBe(100);
  });

  it('aceita saldo zero no último fechamento quando não houve déficit', () => {
    const result = simulate({
      saldoCents: 100, receitaMensalCents: 0, despesaFixaCents: 100, meses: 1,
    });
    expect(result.p50Final).toBe(0);
    expect(result.probabilidadeSobrevivencia).toBe(100);
  });

  it('preserva a sobrevivência quando todos os saldos permanecem positivos', () => {
    const result = simulate({ saldoCents: 100, receitaMensalCents: 100, meses: 3 });
    expect(result.p50Final).toBe(400);
    expect(result.probabilidadeSobrevivencia).toBe(100);
  });
});


describe('Monte Carlo mensal — dimensões válidas', () => {
  it.each([0, -1, 1.5, 61, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejeita horizonte inválido: %s', (meses) => {
      workerScope.onmessage?.({ data: {
        saldoCents: 100, receitaMensalCents: 0, despesaFixaCents: 0,
        mediaVariavelCents: 0, desvioVariavelCents: 0, meses, iteracoes: 10,
      } });
      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(postMessage.mock.calls[0]?.[0]).toEqual({
        success: false, error: 'Horizonte inválido: informe de 1 a 60 meses.',
      });
    },
  );

  it.each([0, -1, 1.5, 1001, Number.NaN, Number.POSITIVE_INFINITY])(
    'rejeita número de iterações inválido: %s', (iteracoes) => {
      workerScope.onmessage?.({ data: {
        saldoCents: 100, receitaMensalCents: 0, despesaFixaCents: 0,
        mediaVariavelCents: 0, desvioVariavelCents: 0, meses: 1, iteracoes,
      } });
      expect(postMessage).toHaveBeenCalledTimes(1);
      expect(postMessage.mock.calls[0]?.[0]).toEqual({
        success: false, error: 'Número de iterações inválido: informe de 1 a 1000.',
      });
    },
  );

  it('preserva a menor dimensão válida', () => {
    const result = simulate({ meses: 1, iteracoes: 1 });
    expect(result.chartData).toHaveLength(2);
    expect(result.p50Final).toBe(500_000);
    expect(result.probabilidadeSobrevivencia).toBe(100);
  });

  it('preserva o cenário máximo disponível nas interfaces', () => {
    const result = simulate({ meses: 60, iteracoes: 1000 });
    expect(result.chartData).toHaveLength(61);
    expect(result.p50Final).toBe(30_000_000);
    expect(result.probabilidadeSobrevivencia).toBe(100);
  });
});

describe('Monte Carlo mensal — despesa fixa no cartão (lote F)', () => {
  it('"Reduzir gastos" corta a assinatura futura no cartão, mas não a cobrança já na fatura', () => {
    const base = {
      receitaMensalCents: 0, meses: 2,
      cardInvoicePayments: [{ month: 1, paymentCents: 10_000 }], // já lançada: devida
      adjustableCardPayments: [{ month: 2, paymentCents: 10_000 }], // próxima ocorrência
    };
    const semCorte = simulate(base);
    postMessage.mockClear();
    const comCorte = simulate({ ...base, corteDespesasBps: 2_000 });
    expect(semCorte.chartData[1]?.p50).toBe(-10_000);
    expect(comCorte.chartData[1]?.p50).toBe(-10_000);
    expect(semCorte.chartData[2]?.p50).toBe(-20_000);
    expect(comCorte.chartData[2]?.p50).toBe(-18_000);
  });
});
