import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import { previewPayrollCredit } from './previewPayrollCredit';

const c = (x: number) => x as Centavos;
const row = { id: 'credit-1', uid: 'fixture', accountId: 'bank-a', date: '2027-01-04', type: 'entrada', source: 'ofx', value_cents: c(400000) } as const;
const input = {
  payroll: { gross: c(500000), discounts: c(100000), net: c(400000) },
  bank: { complete: true, uid: 'fixture', accountId: 'bank-a', date: row.date, rows: [row] },
};

describe('conferência do crédito de remuneração', () => {
  it('exige seleção e preserva um único crédito; descontos não saem do caixa', () => {
    expect(previewPayrollCredit(input)).toEqual({ status: 'review-required', transactionId: row.id });
    expect(previewPayrollCredit({ ...input, selectedId: row.id })).toEqual({
      status: 'confirmed-preview', accountId: row.accountId, transactionId: row.id,
      analytics: { gross: 500000, withheld: 100000, net: 400000 }, cashDeltaCents: 0,
    });
  });
  it('não interpreta zero, histórico parcial ou data impossível como depósito', () => {
    expect(previewPayrollCredit({ ...input, payroll: { gross: c(0), discounts: c(0), net: c(0) } }).status).toBe('no-credit-expected');
    expect(previewPayrollCredit({ ...input, bank: { ...input.bank, complete: false } }).status).toBe('unconfirmed-history');
    expect(previewPayrollCredit({ ...input, bank: { ...input.bank, date: '2027-02-29' } }).status).toBe('unconfirmed-history');
  });
  it('não escolhe entre dois créditos iguais nem tolera linhas duplicadas', () => {
    const variants = [[row, { ...row, id: 'credit-2' }], [row, row], [row, { ...row, uid: 'other' }]];
    for (const rows of variants) {
      expect(previewPayrollCredit({ ...input, bank: { ...input.bank, rows }, selectedId: row.id }).status).toBe('ambiguous');
    }
  });
  it('exclui outra conta, outro titular, data diferente, transferência, registro excluído e valor de exibição', () => {
    const rows = [{ ...row, accountId: 'bank-b' }, { ...row, uid: 'other' }, { ...row, date: '2027-01-05' },
      { ...row, fromAccountId: 'bank-b' }, { ...row, isDeleted: true }, { id: row.id, uid: row.uid, accountId: row.accountId, date: row.date, type: row.type, source: row.source, value: 4000 }];
    expect(previewPayrollCredit({ ...input, bank: { ...input.bank, rows }, selectedId: row.id }).status).toBe('not-found');
  });
  it('não confirma seleção anterior se a folha mudar por um centavo', () => {
    const payroll = { gross: c(500001), discounts: c(100000), net: c(400001) };
    expect(previewPayrollCredit({ ...input, payroll, selectedId: row.id }).status).toBe('not-found');
    expect(previewPayrollCredit({ ...input, payroll: { ...payroll, net: c(400000) } }).status).toBe('invalid-payroll');
  });
});
