// Regras do cadastro de dívida, sem tela. Dados fictícios.
import { describe, expect, it } from 'vitest';
import { bankPlan, debtFromForm, emptyDebtForm, fixedPlan, validateDebtForm, type DebtForm } from './debtForm';

const form = (over: Partial<DebtForm>): DebtForm =>
  ({ ...emptyDebtForm('2026-12-01'), name: 'Dívida fictícia', creditor: 'Banco fictício', dueDay: '10', ...over });
const price = (over: Partial<DebtForm> = {}) =>
  form({ shape: 'price', total: '1.000,00', interestRate: '1,85', installments: '10', ...over });

describe('validateDebtForm', () => {
  it('aceita cada tipo preenchido', () => {
    expect(validateDebtForm(price())).toEqual({});
    expect(validateDebtForm(form({ installment: '500,00', installments: '48' }))).toEqual({});
    expect(validateDebtForm(form({ shape: 'fixo', total: '1.000,00', fixedPayment: '300,00' }))).toEqual({});
    expect(validateDebtForm(price({ shape: 'sac', balance: '800,00' }))).toEqual({});
  });

  it('número quebrado não vira inteiro calado', () => {
    expect(validateDebtForm(price({ installments: '10.5', paidInstallments: '1.5', dueDay: '5.9' })))
      .toEqual({ installments: 'Número de parcelas entre 1 e 600', paidInstallments: 'Número inválido', dueDay: 'Dia inválido (1-31)' });
  });

  it('confere limites de texto, valores negativos e saldo do SAC', () => {
    expect(validateDebtForm(price({ name: 'x'.repeat(81), fee: '-1', paid: '-1', startDate: '' }))).toEqual({
      name: 'Nome com até 80 caracteres', fee: 'Valor não pode ser negativo', paid: 'Valor não pode ser negativo', startDate: 'Data de início obrigatória',
    });
    expect(validateDebtForm(price({ fee: 'abc', paid: 'abc' }))).toEqual({ fee: 'Valor inválido', paid: 'Valor inválido' });
    expect(validateDebtForm(price({ shape: 'sac', balance: '1.000,01' }))).toEqual({ balance: 'O saldo não pode passar do valor total' });
  });

  it('valor combinado: recusa mais de 600 parcelas', () => {
    expect(validateDebtForm(form({ shape: 'fixo', total: '7.000,00', fixedPayment: '10,00' }))).toEqual({ fixedPayment: 'Com esse valor passariam de 600 parcelas' });
  });
});

describe('planos mostrados no cadastro', () => {
  it('valor combinado: a última parcela leva o resto', () => {
    expect(fixedPlan({ total: '1.000,00', paid: '', fixedPayment: '300,00' })).toEqual({ paymentCents: 30000, left: 4, lastCents: 10000 });
    expect(fixedPlan({ total: '1.000,00', paid: '1.000,00', fixedPayment: '300,00' })).toBeNull();
    expect(fixedPlan({ total: '', paid: '', fixedPayment: '300,00' })).toBeNull();
  });

  it('banco: nulo enquanto falta algo ou as parcelas acabaram', () => {
    const base = { installment: '500,00', installments: '48', paidInstallments: '6', bankBalance: '' };
    expect(bankPlan(base)).toMatchObject({ left: 42, leftToPayCents: 2_100_000, interestRate: 0 });
    expect(bankPlan({ ...base, installments: '' })).toBeNull();
    expect(bankPlan({ ...base, paidInstallments: '48' })).toBeNull();
    expect(bankPlan({ ...base, bankBalance: 'abc' })).toBeNull();
  });
});

describe('debtFromForm', () => {
  it('ignora o que foi digitado antes de trocar o tipo da parcela', () => {
    const leftovers = { paid: '200,00', fee: '15,00', interestRate: '2', balance: '700,00' };
    expect(debtFromForm(form({ ...leftovers, shape: 'fixo', total: '1.000,00', fixedPayment: '300,00', paidInstallments: '2' })))
      .toMatchObject({ remainingCents: 80000, interestRate: 0, installments: 5, monthlyFeeCents: 0, fixedPaymentCents: 30000 });
    const sac = debtFromForm(price({ ...leftovers, shape: 'sac' }));
    expect(sac).toMatchObject({ remainingCents: 70000, monthlyFeeCents: 1500, amortization: 'sac' });
    expect(sac).not.toHaveProperty('fixedPaymentCents');
  });

  it('não monta dívida de formulário incompleto', () => {
    expect(() => debtFromForm(form({}))).toThrow();
    expect(() => debtFromForm(form({ shape: 'fixo', total: '10,00' }))).toThrow();
  });
});
