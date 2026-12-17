// Achados da auditoria da Remuneração (17/12/2026), um teste por achado.
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { suggestIncomeTaxType, suggestTaxDeductionType } from './annualTaxSummary';
import { suggestEarningType } from './annualEarningsComposition';
import { planAnnualPayrollMonths } from './annualPayrollMonths';
import { payrollPrefKey, readPayrollPref } from './PayrollNetLaunch';

const debts = vi.hoisted(() => ({ list: [] as unknown[], update: vi.fn(), add: vi.fn() }));
vi.mock('../../hooks/useDebts', () => ({
  useDebts: () => ({ debts: debts.list, loading: false, addDebt: debts.add, updateDebt: debts.update }),
}));
const sources = vi.hoisted(() => vi.fn());
vi.mock('./payrollHistory', () => ({ listPayrollSources: sources }));

import PayrollLoansSync from './PayrollLoansSync';
import PayrollSourceField from './PayrollSourceField';
import AnnualPayrollSavePanel from './AnnualPayrollSavePanel';

const c = (n: number) => n as Centavos;
const none = (n: number) => Array<Centavos | null>(n).fill(null);

describe('13º no Imposto de Renda', () => {
  it('não sugere 13º como rendimento tributável comum', () => {
    for (const name of ['13º SALARIO', '13 SALARIO', 'GRATIFICACAO NATALINA', 'ADIANTAMENTO 13 SALARIO', 'DECIMO TERCEIRO']) {
      expect(suggestIncomeTaxType(name)).toBeNull();
      expect(suggestEarningType(name)).toBe('decimo');
    }
    expect(suggestIncomeTaxType('SUBSIDIO')).toBe('taxable');
  });
  it('não confunde artigo 13 ou 13 anos com 13º', () => {
    for (const name of ['GRATIFICACAO ART 13', 'GRATIFICACAO ART. 13', 'ADICIONAL 13 ANOS', 'ADICIONAL TEMPO SERVICO 13%']) {
      expect(suggestEarningType(name)).not.toBe('decimo');
    }
    expect(suggestTaxDeductionType('IRRF 13 SALARIO')).toBe('withheldDecimo');
    expect(suggestTaxDeductionType('IRRF')).toBe('withheld');
  });
});

describe('sugestão de tipo de desconto', () => {
  it('previdência complementar abreviada vai para previdência privada (limite de 12%)', () => {
    expect(suggestTaxDeductionType('CONTRIB PREV. COMPLEMENTAR')).toBe('privatePension');
    expect(suggestTaxDeductionType('PREVCOM')).toBe('privatePension');
    expect(suggestTaxDeductionType('GOIASPREV')).toBe('officialPension');
  });
  it('associação com saúde no nome fica para a pessoa decidir', () => {
    expect(suggestTaxDeductionType('ASSOCIACAO MILITARES SAUDE')).toBeNull();
    expect(suggestTaxDeductionType('ASSOCIACAO DOS SUBTENENTES')).toBe('other');
    expect(suggestTaxDeductionType('IPASGO SAUDE')).toBe('health');
  });
});

function ficha(): AnnualPayroll {
  const months: AnnualPayroll['months'] = Array.from({ length: 12 }, () => ({ gross: c(0), discounts: c(0), net: c(0), payment: null }));
  months[0] = { gross: c(500000), discounts: c(100000), net: c(400000), payment: 'liberado' };
  months[1] = { gross: c(490000), discounts: c(100000), net: c(390000), payment: 'liberado' };
  months[2] = { gross: c(500000), discounts: c(100000), net: c(400000), payment: 'não liberado' };
  return {
    year: '2031', months, totals: { gross: c(1490000), discounts: c(300000), net: c(1190000) },
    rubrics: [
      { code: '900001', description: 'Base fictícia', nature: 'Provento', months: [c(500000), c(500000), c(500000), ...none(9)], total: c(1500000) },
      { code: '900002', description: 'Estorno fictício', nature: 'Provento', months: [null, c(-10000), null, ...none(9)], total: c(-10000) },
      { code: '900003', description: 'Retenção fictícia', nature: 'Desconto', months: [c(100000), c(100000), c(100000), ...none(9)], total: c(300000) },
    ],
  };
}

describe('salvar a ficha anual', () => {
  it('não salva mês não liberado nem mês com estorno, e diz quais ficaram de fora', () => {
    const plan = planAnnualPayrollMonths(ficha());
    expect(plan.months.map(m => m.reference)).toEqual(['2031-01']);
    expect(plan.skipped).toEqual([
      { reference: '2031-02', reason: 'reversal' },
      { reference: '2031-03', reason: 'not_released' },
    ]);
  });
  it('mostra na tela os meses que não serão salvos', () => {
    sources.mockResolvedValue([]);
    render(<AnnualPayrollSavePanel uid="sintetico" payroll={ficha()} />);
    expect(screen.getByRole('button', { name: 'Salvar 1 meses' })).toBeTruthy();
    expect(screen.getByText(/fev\/2031: tem estorno/i)).toBeTruthy();
    expect(screen.getByText(/mar\/2031: pagamento ainda não liberado/i)).toBeTruthy();
  });
});

describe('consignados em Dívidas', () => {
  beforeEach(() => { debts.update.mockReset().mockResolvedValue(undefined); });
  const preview = {
    reference: '2031-05',
    items: [{ code: '900010', description: 'Consignado fictício', quantity: '5 de 48', cents: c(30000), nature: 'Desconto' as const }],
  };
  it('abrir o contracheque não muda Dívidas; só o botão atualiza as parcelas', async () => {
    debts.list = [{
      id: 'd1', name: 'Consignado fictício (rubrica 900010)', category: 'emprestimo', active: true,
      installments: 48, paidInstallments: 4, startDate: '2031-01-01',
    }];
    render(<PayrollLoansSync uid="sintetico" preview={preview} format={v => String(v)} />);
    await act(async () => { await Promise.resolve(); });
    expect(debts.update).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Atualizar parcelas em Dívidas' }));
    await waitFor(() => expect(debts.update).toHaveBeenCalledWith('d1', { paidInstallments: 5 }));
  });
});

describe('fonte pagadora', () => {
  it('sugere e preenche o nome já usado', async () => {
    sources.mockResolvedValue(['Fonte fictícia', 'Fonte antiga']);
    const change = vi.fn();
    render(<PayrollSourceField uid="sintetico" id="f" value="" onChange={change} />);
    await waitFor(() => expect(change).toHaveBeenCalledWith('Fonte fictícia'));
  });
});

describe('preferências do líquido no aparelho', () => {
  afterEach(() => localStorage.clear());
  it('a chave não leva o nome da fonte e é por usuário', () => {
    const key = payrollPrefKey('u1', 'Fonte Fictícia');
    expect(key).not.toMatch(/fonte/i);
    expect(key).toBe(payrollPrefKey('u1', ' fonte fictícia '));
    expect(key).not.toBe(payrollPrefKey('u2', 'Fonte Fictícia'));
  });
  it('move a preferência da chave antiga para a nova', () => {
    localStorage.setItem('quantum_payroll_pay:fonte fictícia', JSON.stringify({ accountId: 'a1', day: 5 }));
    expect(readPayrollPref('u1', 'Fonte Fictícia')).toEqual({ accountId: 'a1', day: 5 });
    expect(localStorage.getItem('quantum_payroll_pay:fonte fictícia')).toBeNull();
    expect(localStorage.getItem(payrollPrefKey('u1', 'Fonte Fictícia'))).not.toBeNull();
  });
});
