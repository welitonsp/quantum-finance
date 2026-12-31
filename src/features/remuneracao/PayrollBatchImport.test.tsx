// P15 · R5b: vários contracheques em fila. Dados fictícios.
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { formatBRL, type Centavos } from '../../shared/types/money';

const h = vi.hoisted(() => ({ read: vi.fn(), save: vi.fn(), debts: [] as unknown[] }));
vi.mock('./readRhnetPayslip', () => {
  class RhnetReadError extends Error {}
  return { RhnetReadError, readRhnetDocument: (file: File) => h.read(file, RhnetReadError) };
});
vi.mock('./savePayrollPreview', () => ({ savePayrollPreview: h.save }));
vi.mock('./PayrollLoansSync', () => ({ default: () => null }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: h.debts, loading: false }) }));
import PayrollBatchImport, { MAX_BATCH_FILES } from './PayrollBatchImport';

const c = (n: number) => n as Centavos;
const monthly = (reference: string, net: number) => ({ kind: 'monthly', preview: { reference, gross: c(net), discounts: c(0), net: c(net),
  items: [{ code: '1', description: 'Base ' + reference, quantity: null, cents: c(net), nature: 'Provento' }] } });
const files = (...names: string[]) => names.map(name => new File(['x'], name, { type: 'application/pdf' }));

beforeEach(() => {
  h.debts = [];
  h.save.mockReset().mockResolvedValue({ status: 'saved', revision: 1, recordId: 'r' });
  h.read.mockReset().mockImplementation(async (file: File, ReadError: new (m: string) => Error) => {
    if (file.name === 'ruim.pdf') throw new ReadError('Este PDF não é um contracheque do RHNet.');
    if (file.name === 'anual.pdf') return { kind: 'annual', preview: {} };
    return monthly(file.name.slice(0, 7), 1000);
  });
});
const open = (list: File[], onSaved = vi.fn()) => {
  render(<PayrollBatchImport uid="u" files={list} canSave format={formatBRL} onSaved={onSaved} />);
  return onSaved;
};

it('um PDF inválido e uma ficha anual não impedem os demais; cada mês é confirmado sozinho', async () => {
  const onSaved = open(files('2030-09.pdf', 'ruim.pdf', 'anual.pdf', '2030-08.pdf'));
  expect(await screen.findByText('2 de 4 arquivos lidos.')).toBeInTheDocument();
  const items = within(screen.getByRole('list', { name: 'Arquivos da fila' })).getAllByRole('listitem').filter(li => li.parentElement?.getAttribute('aria-label') === 'Arquivos da fila');
  expect(items.map(li => li.textContent)).toEqual([
    expect.stringContaining('08/2030'), expect.stringContaining('09/2030'),
    expect.stringContaining('não é um contracheque'), expect.stringContaining('aba Ficha anual'),
  ]);
  expect(h.save).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: /Conferir 08\/2030/ }));
  fireEvent.change(screen.getByLabelText('Fonte pagadora'), { target: { value: 'Fonte fictícia' } });
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Salvar folha' }));
  await waitFor(() => expect(onSaved).toHaveBeenCalledTimes(1));
  expect(h.save).toHaveBeenCalledTimes(1);
  expect(h.save.mock.calls[0]?.[2]).toMatchObject({ reference: '2030-08' });
  expect(screen.getByText(/08\/2030.*salva/)).toBeInTheDocument();
});

it('avisa competência repetida na fila', async () => {
  open(files('2030-08 a.pdf', '2030-08 b.pdf'));
  expect(await screen.findAllByText(/mesma competência/)).toHaveLength(2);
});

it('lê até o limite e diz quantos ficaram de fora', async () => {
  open(files(...Array.from({ length: MAX_BATCH_FILES + 2 }, (_, i) => `2030-${String((i % 12) + 1).padStart(2, '0')} ${i}.pdf`)));
  expect(screen.getByText(/Importe os outros 2 depois/)).toBeInTheDocument();
  expect(await screen.findByText(`${MAX_BATCH_FILES} de ${MAX_BATCH_FILES} arquivos lidos.`)).toBeInTheDocument();
  expect(h.read).toHaveBeenCalledTimes(MAX_BATCH_FILES);
});

it('avisa na fila quando o contracheque traz um empréstimo que não está em Dívidas', async () => {
  h.read.mockImplementation(async (file: File) => {
    const document = monthly(file.name.slice(0, 7), 1000);
    document.preview.items.push({ code: '900010', description: 'Consignado fictício', quantity: '3 de 48' as never, cents: c(100), nature: 'Desconto' });
    return document;
  });
  open(files('2090-08.pdf', '2001-08.pdf'));
  // O antigo não avisa: a contagem dele já ficou para trás.
  expect(await screen.findAllByText(/Empréstimo novo encontrado neste contracheque/)).toHaveLength(1);
});

it('avisa na fila que há parcela a baixar, e não avisa de novo depois da baixa', async () => {
  const debt = { id: 'd', name: 'Consignado (rubrica 900010)', category: 'emprestimo', active: true, installments: 48, paidInstallments: 2, startDate: '2090-06-01' };
  h.debts = [debt];
  h.read.mockImplementation(async () => {
    const document = monthly('2090-08', 1000);
    document.preview.items.push({ code: '900010', description: 'Consignado fictício', quantity: '3 de 48' as never, cents: c(100), nature: 'Desconto' });
    return document;
  });
  const { unmount } = render(<PayrollBatchImport uid="u" files={files('2090-08.pdf')} canSave format={formatBRL} onSaved={vi.fn()} />);
  expect(await screen.findByText(/pagou parcela de 1 empréstimo/)).toBeInTheDocument();
  unmount();
  h.debts = [{ ...debt, paidInstallments: 3 }];
  render(<PayrollBatchImport uid="u" files={files('2090-08.pdf')} canSave format={formatBRL} onSaved={vi.fn()} />);
  expect(await screen.findByText(/^1 de 1 arquivo/)).toBeInTheDocument();
  expect(screen.queryByText(/pagou parcela/)).toBeNull();
});
