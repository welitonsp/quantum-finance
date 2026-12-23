import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import {
  canonicalizeTransactionType,
  getTransactionOriginLabel,
  isExpense,
  isImportedTransaction,
  isIncome,
  isImportedUnreconciledTransaction,
  isReconciledTransaction,
  isTransfer,
  isInvoicePayment,
  isInvestmentMovement,
  isConsumptionExpense,
} from './transactionUtils';

const cents = (value: number): Centavos => value as Centavos;

function tx(overrides: Partial<Transaction>): Transaction {
  return {
    id: 'tx-test',
    description: 'Movimentacao',
    value_cents: cents(0),
    schemaVersion: 2,
    type: 'saida',
    category: 'Outros',
    date: '2026-05-01',
    ...overrides,
  } as Transaction;
}

describe('transaction status helpers', () => {
  it('getTransactionOriginLabel identifica origens corretamente', () => {
    expect(getTransactionOriginLabel({ source: 'manual' })).toBe('Manual');
    expect(getTransactionOriginLabel({})).toBe('Manual');
    expect(getTransactionOriginLabel({ source: 'csv' })).toBe('CSV');
    expect(getTransactionOriginLabel({ source: 'ofx' })).toBe('OFX');
    expect(getTransactionOriginLabel({ source: 'pdf' })).toBe('PDF');
    expect(getTransactionOriginLabel({ source: 'unknown' as unknown as Exclude<Transaction['source'], undefined> })).toBe('UNKNOWN');
  });

  it('isImportedTransaction identifica transacoes nao manuais', () => {
    expect(isImportedTransaction({ source: 'manual' })).toBe(false);
    expect(isImportedTransaction({})).toBe(false);
    expect(isImportedTransaction({ source: 'csv' })).toBe(true);
    expect(isImportedTransaction({ source: 'ofx' })).toBe(true);
    expect(isImportedTransaction({ source: 'pdf' })).toBe(true);
    expect(isImportedTransaction({ source: 'unknown' as unknown as Exclude<Transaction['source'], undefined> })).toBe(false);
  });

  it('isReconciledTransaction identifica transacoes conciliadas', () => {
    expect(isReconciledTransaction({ reconciliationStatus: 'reconciled' })).toBe(true);
    expect(isReconciledTransaction({})).toBe(false);
    expect(isReconciledTransaction({ reconciliationStatus: 'pending' as unknown as Exclude<Transaction['reconciliationStatus'], undefined> })).toBe(false);
  });

  it('isImportedUnreconciledTransaction identifica importadas pendentes de conciliacao', () => {
    expect(isImportedUnreconciledTransaction({})).toBe(false);
    expect(isImportedUnreconciledTransaction({ source: 'csv' })).toBe(true);
    expect(isImportedUnreconciledTransaction({ source: 'ofx' })).toBe(true);
    expect(isImportedUnreconciledTransaction({ source: 'pdf' })).toBe(true);
    expect(isImportedUnreconciledTransaction({ source: 'manual' })).toBe(false);
    expect(isImportedUnreconciledTransaction({ source: 'csv', reconciliationStatus: 'reconciled' })).toBe(false);
    expect(isImportedUnreconciledTransaction({ source: 'ofx', reconciliationStatus: 'reconciled' })).toBe(false);
    expect(isImportedUnreconciledTransaction({ source: 'pdf', reconciliationStatus: 'reconciled' })).toBe(false);
  });
});

// ── FASE 11A-1: Primitivo de transferência ───────────────────────────────────

describe('isTransfer', () => {
  it('retorna true apenas para "transferencia"', () => {
    expect(isTransfer('transferencia')).toBe(true);
  });

  it('retorna false para tipos de receita e despesa', () => {
    expect(isTransfer('entrada')).toBe(false);
    expect(isTransfer('saida')).toBe(false);
    expect(isTransfer('receita')).toBe(false);
    expect(isTransfer('despesa')).toBe(false);
  });

  it('retorna false para strings vazias e desconhecidas', () => {
    expect(isTransfer('')).toBe(false);
    expect(isTransfer('outro')).toBe(false);
  });
});

describe('isIncome — exclui transferencia', () => {
  it('retorna true para entrada e receita', () => {
    expect(isIncome('entrada')).toBe(true);
    expect(isIncome('receita')).toBe(true);
  });

  it('retorna false para transferencia', () => {
    expect(isIncome('transferencia')).toBe(false);
  });

  it('retorna false para saida e despesa', () => {
    expect(isIncome('saida')).toBe(false);
    expect(isIncome('despesa')).toBe(false);
  });
});

describe('isExpense — exclui transferencia', () => {
  it('retorna true para saida e despesa', () => {
    expect(isExpense('saida')).toBe(true);
    expect(isExpense('despesa')).toBe(true);
  });

  it('retorna false para transferencia', () => {
    expect(isExpense('transferencia')).toBe(false);
  });

  it('retorna false para entrada e receita', () => {
    expect(isExpense('entrada')).toBe(false);
    expect(isExpense('receita')).toBe(false);
  });
});

describe('canonicalizeTransactionType — transferencia', () => {
  it('preserva transferencia sem alterar para entrada ou saida', () => {
    expect(canonicalizeTransactionType('transferencia')).toBe('transferencia');
  });

  it('continua mapeando entrada/receita para entrada', () => {
    expect(canonicalizeTransactionType('entrada')).toBe('entrada');
    expect(canonicalizeTransactionType('receita')).toBe('entrada');
  });

  it('continua mapeando saida/despesa/desconhecido para saida', () => {
    expect(canonicalizeTransactionType('saida')).toBe('saida');
    expect(canonicalizeTransactionType('despesa')).toBe('saida');
    expect(canonicalizeTransactionType('outro')).toBe('saida');
    expect(canonicalizeTransactionType(undefined)).toBe('saida');
  });
});

describe('isInvoicePayment', () => {
  it('retorna true quando paidInvoiceMonth está presente', () => {
    expect(isInvoicePayment(tx({ paidInvoiceMonth: '2026-06' }))).toBe(true);
  });

  it('retorna false quando paidInvoiceMonth está ausente', () => {
    expect(isInvoicePayment(tx({}))).toBe(false);
  });

  it('fatura sem compras lançadas: o pagamento continua contando como gasto', () => {
    expect(isInvoicePayment(tx({ paidInvoiceMonth: '2026-06', invoiceWithoutDetail: true }))).toBe(false);
  });
});

describe('isConsumptionExpense', () => {
  it('retorna true para saida sem paidInvoiceMonth', () => {
    expect(isConsumptionExpense(tx({ type: 'saida' }))).toBe(true);
    expect(isConsumptionExpense(tx({ type: 'despesa' }))).toBe(true);
  });

  it('retorna false para pagamento de fatura (saida com paidInvoiceMonth)', () => {
    expect(isConsumptionExpense(tx({ type: 'saida', paidInvoiceMonth: '2026-06' }))).toBe(false);
  });

  it('retorna false para entradas e transferências', () => {
    expect(isConsumptionExpense(tx({ type: 'entrada' }))).toBe(false);
    expect(isConsumptionExpense(tx({ type: 'transferencia' }))).toBe(false);
  });
});

describe('isInvestmentMovement', () => {
  const t = (type: string, description: string, category = 'Diversos') =>
    ({ type, description, category }) as unknown as Transaction;

  it('reconhece aplicação e resgate dos extratos', () => {
    expect(isInvestmentMovement(t('saida', 'APLIC AUT MAIS'))).toBe(true);
    expect(isInvestmentMovement(t('entrada', 'RES APLIC AUT MAIS'))).toBe(true);
    expect(isInvestmentMovement(t('entrada', 'Resgate RDB'))).toBe(true);
    expect(isInvestmentMovement(t('saida', 'Aplicação CDB Liquidez'))).toBe(true);
  });

  it('saída na categoria Investimento é aporte', () => {
    expect(isInvestmentMovement(t('saida', 'Tesouro Selic', 'Investimento'))).toBe(true);
  });

  it('rendimento, aplicativo e entrada comum de Investimento não são movimentação', () => {
    expect(isInvestmentMovement(t('entrada', 'REND PAGO APLIC AUT MAIS'))).toBe(false);
    expect(isInvestmentMovement(t('saida', 'UBER APLICATIVO'))).toBe(false);
    expect(isInvestmentMovement(t('entrada', 'Dividendos ITSA4', 'Investimento'))).toBe(false);
  });
});
