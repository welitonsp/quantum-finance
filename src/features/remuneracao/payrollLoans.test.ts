import { describe, it, expect } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import {
  estimatedStartDate, extractPayrollLoans, installmentPaidOn, isRecentPayslip, loanAmortizationCents, loanCreditor, loanDebtName, planLoanSync, rubricOf,
  type LoanDebt, type PayslipItem,
} from './payrollLoans';

// Dados fictícios.
const item = (over: Partial<PayslipItem>): PayslipItem => ({
  code: '900001', description: 'EMPRESTIMO BANCO FICTICIO', quantity: '72 de 95', cents: 50_000 as Centavos, nature: 'Desconto', ...over,
});
const debt = (over: Partial<LoanDebt>): LoanDebt => ({
  id: 'd1', name: 'EMPRESTIMO BANCO FICTICIO (rubrica 900001)', category: 'emprestimo', active: true,
  installments: 95, paidInstallments: 71, startDate: '2020-12-01', ...over,
});

describe('R10 · consignados em Dívidas (D3)', () => {
  it('lê só descontos "x de y" válidos', () => {
    const loans = extractPayrollLoans([
      item({}),
      item({ code: '100001', nature: 'Provento' }),
      item({ code: '200002', quantity: '30,00' }),
      item({ code: '300003', quantity: '96 de 95' }),
      item({ code: '400004', quantity: null }),
    ]);
    expect(loans).toEqual([{ code: '900001', description: 'EMPRESTIMO BANCO FICTICIO', installmentCents: 50_000, paid: 72, total: 95 }]);
  });

  it('caso 1 — primeiro contracheque: propõe criar, com 1ª parcela estimada', () => {
    const plan = planLoanSync('2026-11', extractPayrollLoans([item({})]), []);
    expect(plan).toEqual([{ kind: 'propose', loan: expect.objectContaining({ paid: 72, total: 95 }), startDate: '2020-12-01' }]);
  });

  it('caso 2 — mês seguinte: atualiza parcelas pagas sozinho, só para frente', () => {
    const loans = extractPayrollLoans([item({})]);
    expect(planLoanSync('2026-11', loans, [debt({})])).toEqual([{ kind: 'update', loan: loans[0], debtId: 'd1', from: 71 }]);
    expect(planLoanSync('2026-11', loans, [debt({ paidInstallments: 72 })])).toEqual([{ kind: 'current', loan: loans[0], debtId: 'd1' }]);
    // contracheque antigo nunca faz voltar
    expect(planLoanSync('2026-11', loans, [debt({ paidInstallments: 80 })])[0]?.kind).toBe('current');
  });

  it('caso 3 — consignado some: alerta, sem baixa automática', () => {
    expect(planLoanSync('2026-11', [], [debt({})])).toEqual([{ kind: 'missing', debtId: 'd1', name: debt({}).name, paid: 71, total: 95 }]);
  });

  it('não alerta para contracheque fora do prazo da dívida, dívida quitada ou sem marcador', () => {
    expect(planLoanSync('2019-05', [], [debt({})])).toEqual([]);
    expect(planLoanSync('2026-11', [], [debt({ paidInstallments: 95 })])).toEqual([]);
    expect(planLoanSync('2026-11', [], [debt({ name: 'Empréstimo pessoal' })])).toEqual([]);
    expect(planLoanSync('2026-11', [], [debt({ active: false })])).toEqual([]);
  });

  it('dívida quitada com a mesma rubrica, prazo e início não vira proposta; outro prazo ou início é contrato novo', () => {
    const loans = extractPayrollLoans([item({})]);
    const paid = loans[0]?.paid ?? 0; const total = loans[0]?.total ?? 0;
    const settled = debt({ active: false, paidInstallments: paid, installments: total, startDate: estimatedStartDate('2026-11', paid) });
    expect(planLoanSync('2026-11', loans, [settled])).toEqual([{ kind: 'current', loan: loans[0], debtId: 'd1' }]);
    expect(planLoanSync('2026-11', loans, [debt({ active: false, paidInstallments: paid, installments: total + 12 })])[0]?.kind).toBe('propose');
    // saldo zerou antes da contagem do contracheque: continua sendo a quitada
    expect(planLoanSync('2026-11', loans, [debt({ ...settled, paidInstallments: paid - 1 })])[0]?.kind).toBe('current');
    // contrato novo com o mesmo prazo depois da quitação: "1 de 95" começa agora, não no início da quitada
    const fresh = extractPayrollLoans([item({ quantity: '1 de 95' })]);
    expect(planLoanSync('2026-11', fresh, [settled])[0]?.kind).toBe('propose');
  });

  it('não altera contrato ativo de mesma rubrica mas prazo ou início diferente', () => {
    const [loan] = extractPayrollLoans([item({})]);
    expect(planLoanSync('2026-11', [loan!], [debt({ installments: 120 })]))
      .toEqual([{ kind: 'review', loan, reason: 'contract_divergent' }]);
    expect(planLoanSync('2026-11', [loan!], [debt({ startDate: '2024-01-01' })]))
      .toEqual([{ kind: 'review', loan, reason: 'contract_divergent' }]);
  });

  it('não escolhe arbitrariamente entre duas dívidas ativas ou rubricas repetidas', () => {
    const loans = extractPayrollLoans([item({})]);
    expect(planLoanSync('2026-11', loans, [debt({}), debt({id: 'd2'})])[0]?.kind).toBe('review');
    const repeated = extractPayrollLoans([item({}), item({ quantity: '40 de 60' })]);
    expect(planLoanSync('2026-11', repeated, [debt({})])[0]).toMatchObject({ kind: 'review', reason: 'rubric_repeated' });
    expect(planLoanSync('2026-11', repeated, [])[0]?.kind).toBe('review');
  });

  it('marcador do vínculo e data estimada', () => {
    const loan = extractPayrollLoans([item({ description: 'X'.repeat(100) })])[0]!;
    const name = loanDebtName(loan);
    expect(name.length).toBeLessThanOrEqual(80);
    expect(rubricOf(name)).toBe('900001');
    expect(estimatedStartDate('2026-01', 2)).toBe('2025-12-01');
    expect(estimatedStartDate('2026-01', 1)).toBe('2026-01-01');
  });
});

describe('abate do contracheque no saldo', () => {
  it('com juros: abate a parcela menos os juros do mês', () => {
    // saldo 10.000,00 a 2% → juros 200,00; parcela 450,00 → amortiza 250,00
    expect(loanAmortizationCents({ remainingCents: 1_000_000, interestRate: 0.02, installmentCents: 45_000, installmentsLeft: 30 })).toBe(25_000);
  });
  it('sem juros: divide o saldo pelas parcelas que faltam', () => {
    expect(loanAmortizationCents({ remainingCents: 1_000_000, interestRate: 0, installmentCents: 45_000, installmentsLeft: 40 })).toBe(25_000);
  });
  it('juros que não fecham com a parcela caem na divisão simples', () => {
    expect(loanAmortizationCents({ remainingCents: 1_000_000, interestRate: 0.1, installmentCents: 45_000, installmentsLeft: 4 })).toBe(250_000);
  });
  it('última parcela leva o saldo todo; saldo zerado não abate', () => {
    expect(loanAmortizationCents({ remainingCents: 12_345, interestRate: 0.02, installmentCents: 45_000, installmentsLeft: 1 })).toBe(12_345);
    expect(loanAmortizationCents({ remainingCents: 0, interestRate: 0.02, installmentCents: 45_000, installmentsLeft: 3 })).toBe(0);
  });
  it('nunca abate mais que o saldo', () => {
    expect(loanAmortizationCents({ remainingCents: 10_000, interestRate: 0.01, installmentCents: 45_000, installmentsLeft: 5 })).toBe(10_000);
  });
  it('data de cada parcela recua pela competência', () => {
    expect(installmentPaidOn('2027-02', 5, 5)).toBe('2027-02-01');
    expect(installmentPaidOn('2027-02', 5, 3)).toBe('2026-12-01');
  });
});

describe('empréstimo novo no contracheque', () => {
  const plan = (quantity: string, debts: LoanDebt[] = []) => planLoanSync('2026-11', extractPayrollLoans([item({ quantity })]), debts);

  it('contrato que começou depois na mesma rubrica: propõe trocar, sem duplicar', () => {
    expect(plan('2 de 60', [debt({})])).toEqual([expect.objectContaining({ kind: 'renewed', debtId: 'd1', startDate: '2026-10-01', paid: 71, total: 95 })]);
    // depois de encerrar o antigo, o novo continua proposto
    expect(plan('2 de 60', [debt({ active: false })])[0]?.kind).toBe('propose');
    // e com o novo cadastrado não sobra proposta
    expect(plan('2 de 60', [debt({ active: false }), debt({ id: 'd2', installments: 60, paidInstallments: 2, startDate: '2026-10-01' })])[0]?.kind).toBe('current');
    // mesmo início com outro prazo é dado divergente, não contrato novo
    expect(plan('72 de 96', [debt({})])[0]?.kind).toBe('review');
  });

  it('dívida parecida cadastrada à mão: oferece ligar; com duas parecidas não escolhe', () => {
    const manual = debt({ id: 'm1', name: 'Empréstimo do banco', startDate: '2024-01-01' });
    expect(plan('72 de 95', [manual])).toEqual([expect.objectContaining({ kind: 'propose', similar: { debtId: 'm1', name: 'Empréstimo do banco' } })]);
    expect(plan('72 de 95', [manual, { ...manual, id: 'm2' }])[0]).not.toHaveProperty('similar');
    expect(plan('72 de 95', [{ ...manual, installments: 48 }])[0]).not.toHaveProperty('similar');
    expect(plan('72 de 95', [{ ...manual, active: false }])[0]).not.toHaveProperty('similar');
  });

  it('última parcela de um empréstimo não cadastrado não pede cadastro', () => {
    expect(plan('95 de 95')[0]?.kind).toBe('finished');
  });

  it('credor sai da descrição e contracheque antigo não cadastra', () => {
    expect(loanCreditor({ description: 'BANCO FICTICIO - EMPRESTIMO 02' })).toBe('BANCO FICTICIO');
    expect(loanCreditor({ description: 'EMPRESTIMO' })).toBe('');
    expect(isRecentPayslip('2026-10', '2026-12-30')).toBe(true);
    expect(isRecentPayslip('2026-09', '2026-12-30')).toBe(false);
    expect(isRecentPayslip('2026-12', '2027-01-05')).toBe(true);
  });
});
