// P15 · R12: folha salva como referência nas outras telas. Dados fictícios.
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import {
  decimoMonths, hasSalaryRecurring, latestPayrolls, nextPayrollPayment, payrollLoanEnds, payrollPaymentIn,
} from './payrollReference';
import type { SavedMonth } from './savedPayroll';

const c = (n: number) => n as Centavos;
const month = (source: string, reference: string, net = 1000): SavedMonth => ({
  id: source + reference, source, label: 'Fonte ' + source, reference, revision: 1, gross: c(net + 100), discounts: c(100), net: c(net),
});

describe('última folha de cada fonte', () => {
  it('fica com a mais recente e tira a fonte parada há mais de um mês', () => {
    const rows = [month('A', '2031-01', 5000), month('A', '2030-12'), month('B', '2030-12', 700), month('C', '2030-11')];
    expect(latestPayrolls(rows).map(r => [r.source, r.reference, r.net])).toEqual([['A', '2031-01', 5000], ['B', '2030-12', 700]]);
    expect(latestPayrolls([])).toEqual([]);
  });
});

describe('próximo pagamento', () => {
  const payroll = { source: 'A', label: 'Fonte A', reference: '2030-11', net: c(4000) };
  it('sem dia lembrado não inventa data', () => {
    expect(nextPayrollPayment('2030-12-01', payroll, undefined)).toBeNull();
  });
  it('usa a data da própria folha e depois a estimativa do mês seguinte', () => {
    expect(nextPayrollPayment('2030-12-05', payroll, 5)).toMatchObject({ date: '2030-12-05', estimated: false });
    expect(nextPayrollPayment('2030-12-06', payroll, 5)).toMatchObject({ date: '2031-01-05', estimated: true });
  });
  it('limita o dia ao fim do mês e não marca meses já passados', () => {
    expect(payrollPaymentIn('2031-02', payroll, 31)?.date).toBe('2031-02-28');
    expect(payrollPaymentIn('2030-11', payroll, 5)).toBeNull();
  });
  it('reconhece o salário já cadastrado como receita fixa, para não mostrar duas vezes', () => {
    expect(hasSalaryRecurring([{ active: true, type: 'entrada', category: 'Salário' }])).toBe(true);
    expect(hasSalaryRecurring([{ active: false, type: 'entrada', category: 'Salário' }])).toBe(false);
    expect(hasSalaryRecurring([{ active: true, type: 'saida', category: 'Salário' }])).toBe(false);
  });
});

it('acha o 13º só em proventos', () => {
  const item = (description: string, cents: number, nature: 'Provento' | 'Desconto' = 'Provento') => ({ code: '1', description, quantity: null, cents: c(cents), nature });
  const sheet = (reference: string, items: ReturnType<typeof item>[]) => ({ reference, gross: c(0), discounts: c(0), net: c(0), items });
  expect(decimoMonths([
    sheet('2030-06', [item('13º SALARIO', 300), item('GRATIFICACAO NATALINA', 200), item('IR 13º', 50, 'Desconto')]),
    sheet('2030-12', [item('13º SALARIO', 700)]),
    sheet('2030-07', [item('VENCIMENTO', 900)]),
  ])).toEqual([{ reference: '2030-12', cents: 700 }, { reference: '2030-06', cents: 500 }]);
});

it('calcula o fim previsto só dos consignados ativos ligados à folha', () => {
  const debt = { id: 'd', name: 'Consignado (rubrica 900010)', category: 'emprestimo', active: true, installments: 24, paidInstallments: 20, startDate: '2029-03-01' };
  expect(payrollLoanEnds([
    debt, { ...debt, id: 'q', active: false }, { ...debt, id: 'x', name: 'Empréstimo pessoal' }, { ...debt, id: 'f', paidInstallments: 24 },
  ])).toEqual([{ debtId: 'd', name: 'Consignado', left: 4, endMonth: '2031-02' }]);
});
