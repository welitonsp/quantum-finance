import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { CreditCard } from '../../../shared/types/transaction';
import type { ParsedTransaction } from './importTypes';
import { BatchInvoicePanel } from './BatchInvoicePanel';

vi.mock('../../../shared/services/FirestoreService', () => ({ FirestoreService: {} }));

const card = { id: 'c1', name: 'Cartão A', closingDay: 28, dueDay: 5 } as unknown as CreditCard;
const other = { ...card, id: 'c2', name: 'Cartão B' } as CreditCard;
const months = { jan: ['2026-01-05', '2025-12-10'], fev: ['2026-02-05', '2026-01-10'], mar: ['2026-03-05', '2026-02-10'] } as const;

function parsed(name: keyof typeof months, ok = true) {
  const [dueDateISO, date] = months[name];
  const rows = [{
    id: 'pdf:0', description: `COMPRA ${name.toUpperCase()}`, value_cents: 1_000, type: 'saida', category: 'Outros',
    date, source: 'pdf', account: 'cartao_credito', schemaVersion: 2,
  }];
  const total = ok ? 1_000 : 5_000;
  return Object.assign(rows, { cardInvoice: {
    bank: 'itau', dueDateISO, totalCents: total, sumCents: 1_000, matchesTotal: ok, checkedAgainstCents: total,
    rowCount: 1, futureInstallmentsSkipped: 0,
  } });
}

const nameOf = (file: File) => file.name.replace('.pdf', '') as keyof typeof months;
const saveAll = () => vi.fn(async (rows: ParsedTransaction[]) => ({ added: rows.length, duplicates: 0 }));
function setup({ onSave = saveAll(), ...over }: Partial<React.ComponentProps<typeof BatchInvoicePanel>> & { onSave?: ReturnType<typeof saveAll> } = {}) {
  const props = {
    files: (['jan', 'fev', 'mar'] as const).map(name => new File(['x'], `${name}.pdf`)),
    uid: 'u1', cards: [card],
    parseFile: vi.fn(async (file: File) => parsed(nameOf(file)) as never),
    loadHistory: vi.fn(async () => []), categorize: vi.fn(async () => {}),
    onBusyChange: vi.fn(), onOpenSingle: vi.fn(), onRestart: vi.fn(), onClose: vi.fn(), ...over, onSave,
  };
  render(<BatchInvoicePanel {...props} />);
  return props;
}

describe('BatchInvoicePanel', () => {
  it('com um cartão só, vai direto à revisão e grava cada fatura separada', async () => {
    const props = setup();
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 3 lançamentos' }));
    expect(await screen.findByText('3 lançamentos gravados em 3 faturas')).toBeInTheDocument();
    expect(props.onSave).toHaveBeenCalledTimes(3);
    expect(props.categorize).toHaveBeenCalledOnce();
    expect(props.onSave.mock.calls.every(([rows]) => rows.every(tx => tx.cardId === 'c1'))).toBe(true);
    // O aviso sai num efeito, que pode rodar logo depois de o texto final aparecer.
    await waitFor(() => expect(props.onBusyChange).toHaveBeenLastCalledWith(false));
  });

  it('pede o cartão uma vez quando há mais de um', async () => {
    const props = setup({ cards: [card, other] });
    const select = await screen.findByLabelText('Cartão das faturas');
    expect(screen.getByRole('button', { name: 'Nada novo para importar' })).toBeDisabled();
    fireEvent.change(select, { target: { value: 'c2' } });
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 3 lançamentos' }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledTimes(3));
    expect(props.onSave.mock.calls[0]![0][0]!.cardId).toBe('c2');
  });

  it('a fatura que não bate fica de fora e pode ser aberta sozinha no fim', async () => {
    const props = setup({ parseFile: vi.fn(async (file: File) => parsed(nameOf(file), file.name !== 'fev.pdf') as never) });
    expect(await screen.findByText(/mas a fatura diz/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }));
    fireEvent.click(await screen.findByRole('button', { name: /Conferir este arquivo fev\.pdf/ }));
    expect(props.onSave).toHaveBeenCalledTimes(2);
    expect(props.onOpenSingle).toHaveBeenCalledWith(props.files[1]);
  });

  it('deixa desmarcar uma fatura', async () => {
    const props = setup();
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Importar a fatura que vence em 05/02/2026' }));
    fireEvent.click(screen.getByRole('button', { name: 'Importar 2 lançamentos' }));
    await waitFor(() => expect(props.onSave).toHaveBeenCalledTimes(2));
  });

  it('se uma gravação falha, as outras seguem e a tela diz qual falhou', async () => {
    setup({ onSave: vi.fn(async (rows: { description: string }[]) => (rows[0]!.description === 'COMPRA FEV' ? undefined : { added: 1, duplicates: 0 })) as never });
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 3 lançamentos' }));
    expect(await screen.findByText('2 lançamentos gravados em 2 faturas')).toBeInTheDocument();
    expect(screen.getByText('Vence 05/02/2026').parentElement).toHaveTextContent('Gravação não confirmada');
  });

  it('sem conferir o histórico, a fatura não entra', async () => {
    const props = setup({ loadHistory: vi.fn(async () => null) });
    expect(await screen.findAllByText(/Não consegui conferir o que já está no cartão/)).toHaveLength(3);
    expect(screen.getByRole('button', { name: 'Nada novo para importar' })).toBeDisabled();
    expect(props.onSave).not.toHaveBeenCalled();
  });

  it('uma senha abre todos os PDFs protegidos', async () => {
    const parseFile = vi.fn(async (file: File, opts?: Record<string, unknown>) => {
      if (opts?.['password'] !== '123') throw new Error('PASSWORD_REQUIRED');
      return parsed(nameOf(file)) as never;
    });
    setup({ parseFile });
    fireEvent.change(await screen.findByLabelText(/3 PDFs têm senha/), { target: { value: 'x' } });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(await screen.findByText('Essa senha não abriu todos os arquivos.')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/3 PDFs têm senha/), { target: { value: '123' } });
    fireEvent.click(screen.getByRole('button', { name: 'Abrir' }));
    expect(await screen.findByRole('button', { name: 'Importar 3 lançamentos' })).toBeEnabled();
  });
});
