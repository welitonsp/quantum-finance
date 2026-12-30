import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { toCentavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import { suggestTaxDeductionType } from '../remuneracao/annualTaxSummary';
import { rubricHint } from '../remuneracao/RubricGuide';
import { familyReview, searchPayments } from './tax/familyReview';
import { reconcileFamily } from './tax/familyReconciliation';
import { lastTaxSimulation } from './tax/taxChat';
import { computeAnnualAdjustment } from './tax/taxEngine';
import AnnualAdjustmentPanel from './AnnualAdjustmentPanel';

const payment = (id: string, description: string, amount = '200,00'): Transaction => ({
  id, uid: 'u', date: '2026-01-07', type: 'saida', description, category: 'Outros', value_cents: toCentavos(amount),
});
const initial = { calendarYear: 2026, taxableIncomeCents: 10000000, withholdingCents: 0, officialPensionCents: 1800000 };
function start(...transactions: Transaction[]) {
  render(<AnnualAdjustmentPanel uid="u" prefill={{ input: initial, missingData: [],
    contributions: [{ month: 1, kind: 'officialPension', amount: 60000 }] }}
    history={{ transactions, loading: false, error: false, reload: vi.fn() }} />);
  fireEvent.click(screen.getByText(/Conferir saúde e educação/));
}
function assign(description: string) {
  const select = screen.getByLabelText('Conferência de ' + description + ' em 2026-01-07');
  fireEvent.change(select, { target: { value: 'Titular' } });
  return within(select.closest('li')!).getByRole('checkbox');
}
const tax = () => lastTaxSimulation('u')?.assessedTaxCents;

describe('Previdência na folha e no extrato', () => {
  it.each(['PENSAO E INATIVIDADE', 'Pensão e Inatividade Militar', 'CONTRIB. INATIVIDADE E PENSÕES',
    'PENS. / INATIV.', 'Inatividade e pensão'])('reconhece a contribuição militar %s', description => {
    expect(suggestTaxDeductionType(description)).toBe('officialPension');
    expect(rubricHint({ nature: 'Desconto', description }).basis).toBeNull();
  });

  it('não trata pensão isolada, reversões, parcela patronal ou 13º como contribuição oficial anual', () => {
    expect(suggestTaxDeductionType('Pensão alimentícia')).toBe('alimony');
    for (const label of ['Pensão militar', 'Inatividade', 'PENSÃO E INATIVIDADE patronal',
      'Estorno pensão e inatividade', 'PENSÃO E INATIVIDADE sobre 13º', 'Pensão e inatividade + VGBL']) {
      expect(suggestTaxDeductionType(label)).toBeNull();
    }
  });

  it('não permite importar DAS de dependente pelo extrato, pela busca ou por marcação manual', () => {
    const transactions = [
      payment('a', 'DAS-MEI INSS'), payment('b', 'INSS PGMEI'), payment('c', 'Pagamento D.A.S.'),
      { ...payment('d', 'INSS'), category: 'MEI' }, { ...payment('e', 'INSS'), notes: 'DAS do MEI de dependente' },
      { ...payment('f', 'INSS'), tags: ['SIMEI'] },
    ];
    const manual = new Map(transactions.map(t => [t.id, 'officialPension'] as const));
    expect(familyReview(transactions, 'u', 2026, manual)).toEqual([]);
    expect(searchPayments(transactions, 'u', 2026, '200,00')).toEqual([]);
    start(...transactions);
    expect(screen.queryByText(/Só previdência/)).toBeNull();
    expect(screen.getByLabelText(/Condição do titular para deduzir/)).toHaveValue('unknown');
    expect(tax()).toBe(computeAnnualAdjustment(initial).best!.assessedTaxCents);
  });

  it('não atribui uma guia de outra pessoa ao titular da conta debitada', () => {
    const guide = payment('a', 'INSS');
    const rows = familyReview([guide], 'u', 2026);
    expect(reconcileFamily(rows, ['Titular', 'Dependente 1'], new Map([['a', 'Dependente 1']]),
      new Map(), new Set(['a'])).items.size).toBe(0);
    start(guide);
    fireEvent.change(screen.getByLabelText(/Conferência de INSS/), { target: { value: 'De outra pessoa ou dependente' } });
    expect(screen.queryByRole('checkbox', { name: /Usar na simulação/ })).toBeNull();
    expect(tax()).toBe(computeAnnualAdjustment(initial).best!.assessedTaxCents);
  });

  it.each(['S.P.S.M. GO', 'GOIÁS PREV', 'CONTR. PREVID.', 'PROT. SOC. MIL.', 'RGPS', 'I.N.S.S.'])(
    'reconhece %s como oficial', name => expect(suggestTaxDeductionType(name)).toBe('officialPension'));
  it.each(['PGBL', 'F.A.P.I.', 'PREV. COMPL.', 'Plano Gerador de Benefício Livre'])(
    'reconhece %s como complementar', name => expect(suggestTaxDeductionType(name)).toBe('privatePension'));
  it.each(['PGBL patrocinador', 'VGBL', 'SPSM 13º', 'Estorno INSS', 'DAS MEI INSS', 'INSS patronal',
    'PGBL + INSS', 'Resgate PGBL', 'V.G.B.L. Previdência', 'Contribuição extraordinária FUNPRESP'])(
    'não importa %s como contribuição', name => {
      expect(suggestTaxDeductionType(name)).toBeNull();
      expect(familyReview([payment('p', name)], 'u', 2026).filter(row => !row.reversal)).toHaveLength(0);
    });

  it('protege o valor da folha e só leva novos pagamentos líquidos confirmados ao cálculo', () => {
    start(payment('a', 'SPSM', '600,00'), payment('b', 'INSS'),
      { ...payment('c', 'Aplicação PGBL', '300,00'), category: 'Investimento' });
    fireEvent.click(screen.getByRole('button', { name: 'Só previdência (3)' }));
    expect(assign('SPSM')).toBeDisabled();
    const official = assign('INSS');
    const plan = assign('Aplicação PGBL');
    expect(tax()).toBe(computeAnnualAdjustment(initial).best!.assessedTaxCents);
    fireEvent.click(official);
    fireEvent.click(plan);
    const inputs = { ...initial, officialPensionCents: 1820000, privatePensionCents: 30000 };
    expect(tax()).toBe(computeAnnualAdjustment(inputs).best!.assessedTaxCents);
    expect(screen.getByLabelText('Previdência oficial')).toHaveValue('18.000,00');
    expect(screen.getByText(/Oficial · R/)).toHaveTextContent('18.200,00');
    fireEvent.change(screen.getByLabelText(/Condição do titular para deduzir/), { target: { value: 'contributor' } });
    expect(tax()).toBe(computeAnnualAdjustment({ ...inputs, contributesToOfficialPension: true }).best!.assessedTaxCents);
    fireEvent.change(screen.getByLabelText('Previdência oficial'), { target: { value: '18.200,00' } });
    expect(official).not.toBeChecked();
    expect(plan).not.toBeChecked();
    expect(screen.queryByText('Previdência na simulação')).toBeNull();
  });

  it('vincula a devolução antes de incluir o valor líquido', () => {
    start(payment('p', 'INSS'), { ...payment('r', 'Estorno INSS', '40,00'), type: 'entrada' });
    expect(assign('INSS')).toBeDisabled();
    fireEvent.change(screen.getByLabelText(/Destino de Estorno INSS/), { target: { value: 'p' } });
    fireEvent.click(screen.getByRole('checkbox', { name: /Usar na simulação/ }));
    expect(tax()).toBe(computeAnnualAdjustment({ ...initial, officialPensionCents: 1816000 }).best!.assessedTaxCents);
  });

  it('permite identificar o tipo no comprovante e impede soma duplicada ou de outra conta', () => {
    const a = payment('a', 'Previdência');
    start(a, { ...a, uid: 'outra', id: 'b' }, { ...a, id: 'c', date: '2025-01-02' });
    fireEvent.click(screen.getByRole('button', { name: 'Previdência oficial' }));
    fireEvent.click(assign('Previdência'));
    expect(tax()).toBe(computeAnnualAdjustment({ ...initial, officialPensionCents: 1820000 }).best!.assessedTaxCents);
    const repeat = payment('d', 'PGBL');
    expect(familyReview([repeat, { ...repeat, id: 'e' }], 'u', 2026).every(r => r.duplicate)).toBe(true);
  });
});
