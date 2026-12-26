// P15 · R12: a folha em Planejamento e no Gêmeo. Dados fictícios.
import { render, screen } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';

const h = vi.hoisted(() => ({ index: vi.fn(), months: vi.fn(), privacy: false, debts: [] as unknown[] }));
vi.mock('./payrollSaveEnabled', () => ({ PAYROLL_SAVE_ENABLED: true }));
vi.mock('./savedPayroll', () => ({ loadMonthIndex: h.index, loadSavedMonths: h.months }));
vi.mock('../../contexts/PrivacyContext', () => ({ usePrivacy: () => ({ isPrivacyMode: h.privacy }) }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: h.debts }) }));
import PayrollReferenceCard, { PayrollReferenceLine } from './PayrollReferenceCard';

const c = (n: number) => n as Centavos;
const saved = { id: 'r', source: 's', label: 'Fonte fictícia', reference: '2030-12', revision: 1, gross: c(500_000), discounts: c(100_000), net: c(400_000) };

beforeEach(() => {
  localStorage.clear();
  h.privacy = false;
  h.debts = [];
  h.index.mockReset().mockResolvedValue([saved]);
  h.months.mockReset().mockResolvedValue([{ ...saved, items: [{ code: '1', description: '13º SALARIO', quantity: null, cents: c(250_000), nature: 'Provento' }] }]);
});

it('mostra líquido, 13º e fim do consignado como referência', async () => {
  h.debts = [{ id: 'd', name: 'Consignado (rubrica 900010)', category: 'emprestimo', active: true, installments: 10, paidInstallments: 9, startDate: '2030-04-01' }];
  render(<PayrollReferenceCard uid="u" />);
  expect(await screen.findByText(/R\$\s4\.000,00/)).toBeInTheDocument();
  expect(await screen.findByText(/12\/2030: R\$\s2\.500,00/)).toBeInTheDocument();
  expect(screen.getByText('Dia ainda não informado')).toBeInTheDocument();
  expect(screen.getByText(/falta 1 parcela, última prevista em 01\/2031/)).toBeInTheDocument();
  expect(screen.getByText(/não muda saldo/)).toBeInTheDocument();
});

it('sem folha salva diz que não há base e nunca mostra zero', async () => {
  h.index.mockResolvedValue([]);
  const { container, rerender } = render(<PayrollReferenceCard uid="u" />);
  expect(await screen.findByText(/Sem folha salva para usar como base/)).toBeInTheDocument();
  rerender(<PayrollReferenceLine uid="u" />);
  expect(await screen.findByText(/Sem folha salva para comparar/)).toBeInTheDocument();
  expect(container).not.toHaveTextContent('R$');
});

it('no modo privacidade não consulta nem mostra', () => {
  h.privacy = true;
  const { container } = render(<><PayrollReferenceCard uid="u" /><PayrollReferenceLine uid="u" /></>);
  expect(container).toBeEmptyDOMElement();
  expect(h.index).not.toHaveBeenCalled();
});

it('no Gêmeo avisa que a projeção não usa o valor', async () => {
  render(<PayrollReferenceLine uid="u" />);
  expect(await screen.findByText(/Fonte fictícia, 12\/2030, líquido de R\$\s4\.000,00/)).toHaveTextContent('A projeção não usa nem soma este valor');
});
