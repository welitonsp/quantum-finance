import { describe, expect, it } from 'vitest';
import { renderHook } from '@testing-library/react';
import { computeFinancialMetrics, useFinancialMetrics } from './useFinancialMetrics';
import type { Account, Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

const c = (value: number): Centavos => value as Centavos;

const mkTx = (overrides: Partial<Transaction>): Transaction => ({
  id: 'tx-test',
  description: 'Test',
  value_cents: c(0),
  schemaVersion: 2,
  type: 'saida',
  category: 'Diversos',
  date: '2026-04-01',
  ...overrides,
} as Transaction);

const mkAcc = (overrides: Partial<Account>): Account => ({
  id: 'acc-test',
  name: 'Conta',
  type: 'corrente',
  balance: c(0),
  schemaVersion: 2,
  ...overrides,
} as Account);

describe('computeFinancialMetrics - bens', () => {
  it('bem aumenta o patrimônio, mas não a reserva nem o dinheiro disponível', () => {
    const txs = [1, 2, 3].map(m => mkTx({ id: `m${m}`, value_cents: c(100000), category: 'Moradia', date: `2026-0${m}-05` }));
    const run = (assets?: number) => computeFinancialMetrics(
      txs, [mkAcc({ balance: c(500000) })], 4, 2026, 0, 4_000_000, undefined, assets);
    const without = run();
    const withHouse = run(20_000_000);
    expect(without.patrimonioLiquido).toBe(-35000);
    expect(withHouse.patrimonioLiquido).toBe(165000);
    expect(withHouse.endividamento).toBeLessThan(without.endividamento);
    expect(withHouse.reservaMeses).toBe(without.reservaMeses);
    expect(withHouse.ativosCents).toBe(500000);
  });
});

describe('computeFinancialMetrics - centavos canônicos', () => {
  it('calcula receitas, despesas e poupança a partir de value_cents', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(500000), type: 'entrada', category: 'Salário' }),
      mkTx({ id: '2', value_cents: c(120000), type: 'saida', category: 'Moradia' }),
      mkTx({ id: '3', value_cents: c(30000), type: 'saida', category: 'Lazer' }),
    ];

    const metrics = computeFinancialMetrics(txs);

    expect(metrics.receita).toBe(5000);
    expect(metrics.despesa).toBe(1500);
    // sem contas: ativos = líquido acumulado (5.000 − 1.500)
    expect(metrics.ativos).toBe(3500);
    expect(metrics.passivos).toBe(0);
    expect(metrics.taxaPoupanca).toBe(70);
  });

  it('métricas batem receitas - despesas no patrimônio legado sem contas', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(100000), type: 'entrada' }),
      mkTx({ id: '2', value_cents: c(25000), type: 'saida' }),
    ];

    const metrics = computeFinancialMetrics(txs);

    expect(metrics.patrimonioLiquido).toBe(metrics.receita - metrics.despesa);
    expect(metrics.patrimonioLiquido).toBe(750);
  });

  it('usa accounts.balance em centavos para ativos/passivos quando contas existem', () => {
    const accounts: Account[] = [
      mkAcc({ id: 'a1', type: 'corrente', balance: c(100000) }),
      mkAcc({ id: 'a2', type: 'investimento', balance: c(250000) }),
      mkAcc({ id: 'a3', type: 'cartao', balance: c(-50000) }),
    ];

    const metrics = computeFinancialMetrics([], accounts);

    expect(metrics.ativos).toBe(3500);
    expect(metrics.passivos).toBe(500);
    expect(metrics.patrimonioLiquido).toBe(3000);
    expect(metrics.endividamento).toBe(12.5);
  });

  it('cardOpenInvoicesCents é subtraído do patrimônio líquido como passivo corrente', () => {
    const accounts: Account[] = [
      mkAcc({ id: 'a1', type: 'corrente',    balance: c(500000) }),  // R$ 5.000
      mkAcc({ id: 'a2', type: 'investimento', balance: c(300000) }), // R$ 3.000
    ];
    // Fatura aberta: R$ 200,00 = 20000 centavos
    const metrics = computeFinancialMetrics([], accounts, undefined, undefined, 20000);

    expect(metrics.ativos).toBe(8000);       // 5000 + 3000
    expect(metrics.passivos).toBe(200);      // 20000 centavos = R$ 200
    expect(metrics.patrimonioLiquido).toBe(7800); // 8000 - 200
  });

  it('cardOpenInvoicesCents zero não altera patrimônio líquido', () => {
    const accounts: Account[] = [
      mkAcc({ id: 'a1', type: 'corrente', balance: c(100000) }),
    ];
    const sem  = computeFinancialMetrics([], accounts);
    const zero = computeFinancialMetrics([], accounts, undefined, undefined, 0);
    expect(sem.patrimonioLiquido).toBe(zero.patrimonioLiquido);
    expect(sem.patrimonioLiquido).toBe(1000);
  });

  it('filtra por mês/ano sem depender de value legado', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(500000), type: 'entrada', date: '2026-04-10' }),
      mkTx({ id: '2', value_cents: c(120000), type: 'saida', category: 'Moradia', date: '2026-04-15' }),
      mkTx({ id: '3', value_cents: c(900000), type: 'entrada', date: '2026-03-10' }),
    ];

    const metrics = computeFinancialMetrics(txs, [], 4, 2026);

    expect(metrics.receita).toBe(5000);
    expect(metrics.despesa).toBe(1200);
    expect(metrics.custoFixoMensal).toBe(1200);
    expect(metrics.comprometimento).toBe(24);
  });

  it('ignora value legado em documentos v2 sem value_cents', () => {
    const corrupt = mkTx({ id: '1', schemaVersion: 2, type: 'entrada' });
    delete corrupt.value_cents;
    corrupt.value = 999999;
    const metrics = computeFinancialMetrics([corrupt]);

    expect(metrics.receita).toBe(0);
  });

  it('transações fora do período não afetam métricas mensais', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(200000), type: 'entrada', date: '2026-03-01' }),
    ];
    const metrics = computeFinancialMetrics(txs, [], 4, 2026);
    expect(metrics.receita).toBe(0);
    expect(metrics.despesa).toBe(0);
  });
});

// ─── Suite: useFinancialMetrics hook branches (uid vazio, sem dados) ──────────

describe('useFinancialMetrics — branches do hook', () => {

  it('retorna null quando uid está vazio', () => {
    const { result } = renderHook(() => useFinancialMetrics('', [], []));
    expect(result.current.metrics).toBeNull();
  });

  it('retorna null quando não há transações nem contas', () => {
    const { result } = renderHook(() => useFinancialMetrics('uid-1', [], []));
    expect(result.current.metrics).toBeNull();
  });

  it('computa métricas quando há apenas contas sem transações', () => {
    const accounts: Account[] = [
      mkAcc({ id: 'a1', type: 'corrente', balance: c(50000) }),
    ];
    const { result } = renderHook(() => useFinancialMetrics('uid-1', [], accounts));
    expect(result.current.metrics).not.toBeNull();
    expect(result.current.metrics!.ativos).toBe(500);
  });
});

describe('computeFinancialMetrics — reserva de emergência e dívidas', () => {
  const accounts: Account[] = [mkAcc({ id: 'a1', type: 'corrente', balance: c(990000) })]; // R$ 9.900

  it('reserva = ativos ÷ média dos 3 meses anteriores de despesas essenciais (inclui alimentação e transporte)', () => {
    const txs: Transaction[] = [
      // janeiro: aluguel 1.500 + mercado 1.200 + transporte 300 = 3.000
      mkTx({ id: 'j1', value_cents: c(150000), category: 'Moradia', date: '2026-01-10' }),
      mkTx({ id: 'j2', value_cents: c(120000), category: 'Alimentação', date: '2026-01-12' }),
      mkTx({ id: 'j3', value_cents: c(30000), category: 'Transporte', date: '2026-01-15' }),
      // fevereiro: aluguel 1.500 + mercado 1.800 = 3.300; lazer não é essencial
      mkTx({ id: 'f1', value_cents: c(150000), category: 'Moradia', date: '2026-02-10' }),
      mkTx({ id: 'f2', value_cents: c(180000), category: 'Alimentação', date: '2026-02-12' }),
      mkTx({ id: 'f3', value_cents: c(90000), category: 'Lazer', date: '2026-02-20' }),
      // março: só uma receita (mês ativo sem gasto essencial conta como zero)
      mkTx({ id: 'm1', value_cents: c(500000), type: 'entrada', category: 'Salário', date: '2026-03-05' }),
      // abril (mês de referência, ainda sem aluguel): não entra na média
      mkTx({ id: 'a1', value_cents: c(5000), category: 'Alimentação', date: '2026-04-02' }),
    ];
    const m = computeFinancialMetrics(txs, accounts, 4, 2026);
    // (3.000 + 3.300 + 0) / 3 = 2.100 → 9.900 / 2.100 = 4,7 meses
    expect(m.custoEssencialMensal).toBe(2100);
    expect(m.reservaMeses).toBe(4.7);
  });

  it('sem histórico usa o próprio mês de referência', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(150000), category: 'Moradia', date: '2026-04-10' }),
      mkTx({ id: '2', value_cents: c(180000), category: 'Alimentação', date: '2026-04-12' }),
    ];
    const m = computeFinancialMetrics(txs, accounts, 4, 2026);
    expect(m.custoEssencialMensal).toBe(3300);
    expect(m.reservaMeses).toBe(3);
  });

  it('com referência da reserva, a meta não muda com o mês visto (QF-06)', () => {
    const txs: Transaction[] = [
      mkTx({ id: 's1', value_cents: c(100000), category: 'Moradia', date: '2026-09-10' }),
      mkTx({ id: 'o1', value_cents: c(300000), category: 'Moradia', date: '2026-10-10' }),
      mkTx({ id: 'n1', value_cents: c(500000), category: 'Moradia', date: '2026-11-10' }),
      mkTx({ id: 'd1', value_cents: c(10000), category: 'Moradia', date: '2026-12-02' }),
    ];
    const hoje = { month: 12, year: 2026 };
    const vistos = [[10, 2026], [11, 2026], [12, 2026]].map(([mes, ano]) =>
      computeFinancialMetrics(txs, accounts, mes, ano, undefined, undefined, hoje));
    for (const m of vistos) {
      expect(m.custoEssencialMensal).toBe(3000);
      expect(m.reservaMeses).toBe(3.3);
    }
    // Sem a referência, outubro usaria só setembro e novembro usaria set+out.
    expect(computeFinancialMetrics(txs, accounts, 10, 2026).custoEssencialMensal).toBe(1000);
    expect(computeFinancialMetrics(txs, accounts, 11, 2026).custoEssencialMensal).toBe(2000);
    // Receita e despesa continuam sendo as do mês visto.
    expect(vistos[0]!.despesa).toBe(3000);
    expect(vistos[1]!.despesa).toBe(5000);
    expect(vistos[2]!.despesa).toBe(100);
  });

  it('pagamento de fatura não entra no custo essencial', () => {
    const txs: Transaction[] = [
      mkTx({ id: '1', value_cents: c(100000), category: 'Moradia', date: '2026-04-10' }),
      mkTx({ id: '2', value_cents: c(500000), category: 'Moradia', date: '2026-04-11', paidInvoiceMonth: '2026-03' }),
    ];
    expect(computeFinancialMetrics(txs, accounts, 4, 2026).custoEssencialMensal).toBe(1000);
  });

  it('dívidas do módulo Dívidas entram nos passivos e no endividamento', () => {
    const m = computeFinancialMetrics([], accounts, undefined, undefined, 10000, 4000000);
    // passivos = fatura 100 + dívida 40.000
    expect(m.passivos).toBe(40100);
    expect(m.patrimonioLiquido).toBe(-30200);
    expect(m.endividamento).toBeCloseTo(80.2, 1);
  });
});

describe('computeFinancialMetrics — sem contas cadastradas', () => {
  it('não usa as receitas do mês como ativos nem as despesas como passivos', () => {
    const txs: Transaction[] = [
      mkTx({ id: 'a', value_cents: c(500000), type: 'entrada', date: '2026-10-05' }),
      mkTx({ id: 'b', value_cents: c(450000), type: 'saida', date: '2026-10-15' }),
      mkTx({ id: 'c', value_cents: c(500000), type: 'entrada', date: '2026-11-05' }),
      mkTx({ id: 'd', value_cents: c(100000), type: 'saida', date: '2026-11-10' }),
    ];
    const m = computeFinancialMetrics(txs, [], 11, 2026);
    // acumulado: 10.000 − 5.500 = 4.500 (não os 5.000 de receita de novembro)
    expect(m.ativos).toBe(4500);
    expect(m.passivos).toBe(0);
    expect(m.endividamento).toBe(0);
  });

  it('acumulado negativo vira passivo', () => {
    const txs: Transaction[] = [
      mkTx({ id: 'a', value_cents: c(10000), type: 'entrada' }),
      mkTx({ id: 'b', value_cents: c(30000), type: 'saida' }),
    ];
    const m = computeFinancialMetrics(txs);
    expect(m.ativos).toBe(0);
    expect(m.passivos).toBe(200);
    expect(m.reservaMeses).toBe(0);
  });
});

describe('computeFinancialMetrics — aplicação e resgate', () => {
  it('aplicar não reduz a taxa de poupança e resgatar não infla a receita', () => {
    const txs: Transaction[] = [
      mkTx({ id: 's', value_cents: c(500000), type: 'entrada', category: 'Salário', date: '2026-11-05' }),
      mkTx({ id: 'g', value_cents: c(300000), type: 'saida', category: 'Moradia', date: '2026-11-06' }),
      mkTx({ id: 'ap', value_cents: c(100000), type: 'saida', category: 'Investimento', description: 'Tesouro Selic', date: '2026-11-07' }),
      mkTx({ id: 'rs', value_cents: c(1000000), type: 'entrada', category: 'Investimento', description: 'Resgate CDB', date: '2026-11-08' }),
    ];
    const m = computeFinancialMetrics(txs, [], 11, 2026);
    expect(m.receita).toBe(5000);
    expect(m.despesa).toBe(3000);
    expect(m.taxaPoupanca).toBe(40);
  });
});
