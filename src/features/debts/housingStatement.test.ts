import { describe, expect, it } from 'vitest';
import type { Debt } from '../../hooks/useDebts';
import { debtInstallment } from '../../lib/debtMath';
import type { Centavos } from '../../shared/types/money';
import { fakeHousing } from './housingStatement.fixture';
import { compareHousing, debtsForHousing, isHousingStatement, parseHousingStatement } from './housingStatement';
import { fakeContract } from './loanContract.fixture';

const house = (patch: Partial<Debt> = {}): Debt => ({
  id: 'h1', uid: 'u', name: 'Casa', creditor: 'Banco', category: 'financiamento', active: true, amortization: 'sac',
  totalCents: 10000000 as Centavos, remainingCents: 6003000 as Centavos, interestRate: 0.005, monthlyFeeCents: 1950 as Centavos,
  installments: 100, paidInstallments: 40, dueDayOfMonth: 1, startDate: '2026-09-01', createdAt: '', updatedAt: '', ...patch,
});

describe('demonstrativo do financiamento da casa', () => {
  it('lê saldo, contagem, próxima prestação e o pago no ano', () => {
    expect(isHousingStatement(fakeHousing())).toBe(true);
    expect(isHousingStatement(fakeContract())).toBe(false);
    expect(parseHousingStatement(fakeHousing())).toEqual({
      asOf: '2029-12-20', balanceOn: '2029-12-01', balanceCents: 6000000, monthlyRate: 0.005, installments: 100, paid: 40,
      next: { dueOn: '2030-01-01', totalCents: 132000, insuranceCents: 2000 },
      overdue: { count: 0, totalCents: 0 }, paidInYear: { year: '2029', count: 12, totalCents: 1590000 },
    });
  });

  it('separa prestação em atraso da próxima', () => {
    expect(parseHousingStatement(fakeHousing({ overdue: true }))).toMatchObject({ overdue: { count: 1, totalCents: 132000 }, next: { dueOn: '2030-01-01' } });
  });

  it('recusa outro sistema e números que não combinam', () => {
    expect(() => parseHousingStatement(fakeHousing({ system: 'PRICE' }))).toThrow(/SAC/);
    expect(() => parseHousingStatement(fakeHousing({ nextTotal: '1.900,00' }))).toThrow(/conferir as contas/);
  });

  it('não mexe quando só a correção do mês separa os saldos', () => {
    const statement = parseHousingStatement(fakeHousing());
    expect(compareHousing(statement, house())).toMatchObject({ upToDate: true, differenceCents: 3000, appLeft: 60, bankLeft: 60 });
  });

  it('atualiza saldo e contagem, e a prestação do app fica igual à do banco', () => {
    const statement = parseHousingStatement(fakeHousing());
    const behind = house({ paidInstallments: 39, remainingCents: 6100000 as Centavos });
    const result = compareHousing(statement, behind);
    expect(result).toMatchObject({ upToDate: false, appLeft: 61, update: { remainingCents: 6000000, paidInstallments: 40, monthlyFeeCents: 2000 } });
    expect(debtInstallment({ ...behind, ...result.update }).totalCents).toBe(132000);
    expect(compareHousing(statement, house({ amortization: 'price' })).upToDate).toBe(false);
  });

  it('só acha financiamento com o mesmo prazo', () => {
    const statement = parseHousingStatement(fakeHousing());
    expect(debtsForHousing(statement, [house(), house({ id: 'x', installments: 120 }), house({ id: 'y', category: 'emprestimo' })]).map(d => d.id)).toEqual(['h1']);
  });
});
