import { describe, expect, it } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { compareContract, debtFromContract, debtsForContract, openTotalCents, parseLoanContract, type PdfCell } from './loanContract';
import { fakeContract } from './loanContract.fixture';

const debt = (patch: Partial<Debt> = {}): Debt => ({
  id: 'd1', uid: 'u', name: 'Banco Exemplo (rubrica 123456)', creditor: 'Caixa', category: 'emprestimo', active: true,
  totalCents: 120000 as Centavos, remainingCents: 30000 as Centavos, interestRate: 0, installments: 12, paidInstallments: 9,
  dueDayOfMonth: 1, startDate: '2029-04-01', createdAt: '', updatedAt: '', ...patch,
});

describe('planilha de evolução do contrato', () => {
  it('lê os números e separa o saldo do total com juros', () => {
    const contract = parseLoanContract(fakeContract());
    expect(contract).toMatchObject({
      asOf: '2029-12-20', installmentCents: 10000, financedCents: 106000, monthlyRate: 0.02, payroll: true,
      installments: 12, paid: 8, postponed: [], contractedOn: '2029-03-05',
    });
    expect(contract.open.map(row => row.dueOn)).toEqual(['2030-01-05', '2030-02-05', '2030-03-05', '2030-04-05']);
    expect(openTotalCents(contract)).toBe(40000);
    expect(contract.balanceCents).toBeLessThan(40000);
  });

  it('não conta a parcela prorrogada e acha a que foi para o fim', () => {
    const contract = parseLoanContract(fakeContract({ postponed: 3 }));
    expect(contract.postponed).toEqual(['2029-06-05']);
    expect(contract).toMatchObject({ installments: 12, paid: 8 });
    expect(contract.open).toHaveLength(4);
  });

  it('recusa outro documento, parcela variável e conta que não fecha', () => {
    expect(() => parseLoanContract([[{ text: 'Outro', x: 0, y: 0 }]])).toThrow(/não é a/);
    expect(() => parseLoanContract(fakeContract({ system: 'SAC' }))).toThrow(/parcela fixa/);
    expect(() => parseLoanContract(fakeContract({ balance: 'R$ 999,00' }))).toThrow(/conferir as contas/);
    const missing = fakeContract().map(page => page.filter((c: PdfCell) => c.text !== '5'));
    expect(() => parseLoanContract(missing)).toThrow(/conferir as contas/);
  });
});

describe('comparação com Dívidas', () => {
  const contract = parseLoanContract(fakeContract());
  const capital = (n: number) => contract.open.slice(-n).reduce((s, r) => s + r.principalCents, 0);

  it('reconhece a parcela já descontada na folha e ainda sem baixa no banco', () => {
    // 9 parcelas desde abril: a última foi na folha de dezembro, que paga a de 05/01.
    const result = compareContract(contract, debt());
    expect(result.withheld.map(r => r.dueOn)).toEqual(['2030-01-05']);
    expect(result.extraInPayroll).toBe(0);
    expect(result.update).toMatchObject({ remainingCents: capital(3), totalCents: 106000 });
    expect(result.update).not.toHaveProperty('paidInstallments');
    expect(result.update?.interestRate).toBeCloseTo(0.02, 3);
    expect(compareContract(contract, debt(result.update!)).upToDate).toBe(true);
  });

  it('aponta quando a folha prevê parcelas a mais ou a menos', () => {
    expect(compareContract(contract, debt({ installments: 13 }))).toMatchObject({ extraInPayroll: 1, appLeft: 4 });
    expect(compareContract(contract, debt({ installments: 11 }))).toMatchObject({ extraInPayroll: -1, appLeft: 2 });
  });

  it('não altera a dívida quando a contagem da folha não cabe no contrato', () => {
    expect(compareContract(contract, debt({ installments: 20 })).update).toBeNull();
  });

  it('fora da folha usa a contagem do banco', () => {
    const result = compareContract(contract, debt({ name: 'Empréstimo comum' }));
    expect(result).toMatchObject({ withheld: [], extraInPayroll: 0, update: { installments: 12, paidInstallments: 8, remainingCents: capital(4) } });
  });

  it('acha a dívida pela parcela e só cadastra o que não vem da folha', () => {
    expect(debtsForContract(contract, [debt(), debt({ id: 'd2', remainingCents: 90000 as Centavos })]).map(d => d.id)).toEqual(['d1']);
    expect(debtFromContract(contract, 'X')).toBeNull();
    const common = parseLoanContract(fakeContract({ payment: 'Débito em conta' }));
    expect(debtsForContract(common, [debt()])).toEqual([]);
    expect(debtFromContract(common, 'X')).toMatchObject({ installments: 12, paidInstallments: 8, dueDayOfMonth: 5, startDate: '2029-03-05' });
    expect(formatBRL(common.installmentCents)).toContain('100,00');
  });
});
