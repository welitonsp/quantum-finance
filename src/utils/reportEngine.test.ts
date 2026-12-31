import { describe, it, expect } from 'vitest';
import { calcPatrimonyEvolution, calcPareto } from './reportEngine';
import type { Transaction, Account } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

const c = (n: number): Centavos => n as Centavos;

describe('calcPatrimonyEvolution - determinismo', () => {
  const FIXED_DATE = new Date('2026-04-26T12:00:00Z');

  it('mesmo input + mesma referenceDate produz output identico', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'Conta', type: 'corrente', balance: c(100_000) },
    ];

    const r1 = calcPatrimonyEvolution([], accounts, FIXED_DATE);
    const r2 = calcPatrimonyEvolution([], accounts, FIXED_DATE);

    expect(r1).toEqual(r2);
  });

  it('retorna 6 pontos de evolucao', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(100_000) },
    ];

    const result = calcPatrimonyEvolution([], accounts, FIXED_DATE);

    expect(result).toHaveLength(6);
    expect(result[5]!.monthLabel).toBe('Atual');
  });

  it('nao muta accounts nem referenceDate', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(100_000) },
    ];

    const refCopy = new Date(FIXED_DATE.getTime());

    calcPatrimonyEvolution([], accounts, FIXED_DATE);

    expect(FIXED_DATE.getTime()).toBe(refCopy.getTime());
  });
});

describe('calcPatrimonyEvolution - precisao financeira em centavos', () => {
  const FIXED_DATE = new Date('2026-04-26T12:00:00Z');

  it('soma de 3 contas em centavos nao tem drift float', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C1', type: 'corrente', balance: c(1_010) },
      { id: 'a2', name: 'C2', type: 'corrente', balance: c(2_020) },
      { id: 'a3', name: 'C3', type: 'corrente', balance: c(3_010) },
    ];

    const result = calcPatrimonyEvolution([], accounts, FIXED_DATE);

    expect(result[5]!.patrimonio).toBe(60.4);
  });

  it('rebobina transacao de despesa do mes corretamente usando value legado em centavos', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(10_000) },
    ];

    const transactions: Transaction[] = [
      {
        id: 't1',
        description: 'Despesa Abr',
        value: 3_000,
        type: 'despesa',
        category: 'Lazer',
        date: '2026-04-15',
      } as Transaction,
    ];

    const result = calcPatrimonyEvolution(transactions, accounts, FIXED_DATE);

    expect(result[5]!.patrimonio).toBe(100);
    expect(result[4]!.patrimonio).toBe(130);
  });

  it('rebobina receita do mes corretamente usando value legado em centavos', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(10_000) },
    ];

    const transactions: Transaction[] = [
      {
        id: 't1',
        description: 'Receita Abr',
        value: 5_000,
        type: 'receita',
        category: 'Salário',
        date: '2026-04-15',
      } as Transaction,
    ];

    const result = calcPatrimonyEvolution(transactions, accounts, FIXED_DATE);

    expect(result[5]!.patrimonio).toBe(100);
    expect(result[4]!.patrimonio).toBe(50);
  });

  it('prioriza value_cents quando value e value_cents coexistem', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(10_000) },
    ];

    const transactions: Transaction[] = [
      {
        id: 't1',
        description: 'Despesa Abr',
        value: 999_999,
        value_cents: c(3_000),
        type: 'saida',
        category: 'Lazer',
        date: '2026-04-15',
      } as Transaction,
    ];

    const result = calcPatrimonyEvolution(transactions, accounts, FIXED_DATE);

    expect(result[5]!.patrimonio).toBe(100);
    expect(result[4]!.patrimonio).toBe(130);
  });
});

describe('calcPatrimonyEvolution - mesma regra do extrato da conta', () => {
  it('compra no cartão não mexe na conta, o pagamento da fatura mexe, e a transferência só troca de conta', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(100_000), openingDate: '2026-04-05' },
      { id: 'a2', name: 'P', type: 'poupanca', balance: c(50_000) },
    ];
    const tx = (over: Record<string, unknown>) => ({ id: 'x', description: 'x', type: 'saida', category: 'Outros', date: '2026-04-15', accountId: 'a1', ...over }) as Transaction;
    const result = calcPatrimonyEvolution([
      tx({ value_cents: c(7_000), accountId: null, cardId: 'k1' }),
      tx({ value_cents: c(20_000), cardId: 'k1', paidInvoiceMonth: '2026-02' }),
      tx({ value_cents: c(9_000), type: 'transferencia', fromAccountId: 'a1', toAccountId: 'a2', accountId: null }),
      // Antes da abertura já está dentro do saldo de abertura.
      tx({ value_cents: c(500_000), type: 'entrada', date: '2026-04-05' }),
    ], accounts, new Date('2026-04-26T12:00:00Z'));
    expect(result[4]!.patrimonio).toBe(1700);
  });
});

describe('calcPareto - despesas por categoria', () => {
  it('retorna array vazio sem despesas', () => {
    expect(calcPareto([])).toEqual([]);
  });

  it('classifica top 20 corretamente', () => {
    const txs: Transaction[] = [
      {
        id: '1',
        description: 'A',
        value: 10_000,
        type: 'despesa',
        category: 'Alimentação',
        date: '2026-01-01',
      } as Transaction,
      {
        id: '2',
        description: 'B',
        value: 5_000,
        type: 'despesa',
        category: 'Transporte',
        date: '2026-01-02',
      } as Transaction,
      {
        id: '3',
        description: 'C',
        value: 1_000,
        type: 'despesa',
        category: 'Lazer',
        date: '2026-01-03',
      } as Transaction,
    ];

    const result = calcPareto(txs);

    expect(result).toHaveLength(3);
    expect(result[0]!.category).toBe('Alimentação');
    expect(result[0]!.isInTop20).toBe(true);
  });

  it('ignora despesa sem value_cents e sem value numérico', () => {
    const txs: Transaction[] = [
      { id: '1', description: 'X', type: 'despesa', category: 'Lazer', date: '2026-01-01' } as Transaction,
    ];
    // value ausente → getReportTransactionAbsCentavos retorna 0 → descartada
    expect(calcPareto(txs)).toEqual([]);
  });

  it('trata value legado decimal como reais e converte para centavos', () => {
    const txs: Transaction[] = [
      { id: '1', description: 'X', value: 12.34, type: 'despesa', category: 'Lazer', date: '2026-01-01' } as Transaction,
    ];
    const result = calcPareto(txs);
    expect(result).toHaveLength(1);
    // 12.34 reais → 1234 centavos → fromCentavos → 12.34
    expect(result[0]!.total).toBe(12.34);
  });
});

describe('calcPatrimonyEvolution - branches de robustez', () => {
  const FIXED_DATE = new Date('2026-04-26T12:00:00Z');

  it('ignora conta com balance não finito (NaN → 0)', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'Boa', type: 'corrente', balance: c(100_000) },
      { id: 'a2', name: 'Ruim', type: 'corrente', balance: NaN as unknown as Centavos },
    ];
    const result = calcPatrimonyEvolution([], accounts, FIXED_DATE);
    // Apenas a conta boa conta: 100_000 centavos = 1000 reais
    expect(result[5]!.patrimonio).toBe(1000);
  });

  it('ignora transação com data inválida', () => {
    const accounts: Account[] = [
      { id: 'a1', name: 'C', type: 'corrente', balance: c(100_000) },
    ];
    const txs: Transaction[] = [
      { id: 't1', description: 'inválida', value_cents: c(5000), type: 'despesa', category: 'Lazer', date: 'not-a-date' } as Transaction,
    ];
    const result = calcPatrimonyEvolution(txs, accounts, FIXED_DATE);
    // Data inválida descartada → patrimônio atual inalterado (1000 reais)
    expect(result[5]!.patrimonio).toBe(1000);
  });
});

it('mantém só despesas de consumo no Pareto de Tendências sem alterar a leitura de centavos', () => {
  const rows = [
    { id: '1', type: 'saida', category: 'Mercado', description: 'Compra', value_cents: 10025 },
    { id: '2', type: 'saida', category: 'Investimento', description: 'Aporte', value_cents: 40000 },
    { id: '3', type: 'saida', category: 'Diversos', description: 'Aplicação automática', value_cents: 60000 },
  ] as Transaction[];

  expect(calcPareto(rows)).toEqual([
    { category: 'Mercado', total: 100.25, cumPct: 100, isInTop20: true },
  ]);
});
