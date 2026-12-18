import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import NotesReceiptField, { commitReceiptDraft, type ReceiptDraft } from './NotesReceiptField';
import { buildReceiptPath, prepareReceiptFile, ReceiptError } from '../../shared/services/supabase/receiptStorage';
import { buildEditPayload } from '../../hooks/useTransactionActions';
import type { Transaction } from '../../shared/types/transaction';
import { toCentavos } from '../../shared/types/money';

vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: vi.fn() }));

const UID = '11111111-2222-3333-4444-555555555555';

function file(name: string, type: string, bytes = 10): File {
  return new File([new Uint8Array(bytes)], name, { type });
}

function renderField(receipt: ReceiptDraft, onReceiptChange = vi.fn(), receiptEnabled = true) {
  render(
    <NotesReceiptField
      notes=""
      onNotesChange={vi.fn()}
      receipt={receipt}
      onReceiptChange={onReceiptChange}
      receiptEnabled={receiptEnabled}
    />,
  );
  return onReceiptChange;
}

describe('receiptStorage', () => {
  it('monta o caminho dentro da pasta da conta', () => {
    expect(buildReceiptPath(UID, 'image/jpeg', 'abc')).toBe(`${UID}/abc.jpg`);
    expect(buildReceiptPath(UID, 'application/pdf', 'abc')).toBe(`${UID}/abc.pdf`);
  });

  it('recusa tipo que não é foto nem PDF', async () => {
    await expect(prepareReceiptFile(file('a.txt', 'text/plain'))).rejects.toBeInstanceOf(ReceiptError);
  });

  it('aceita arquivo pequeno sem mexer', async () => {
    const small = file('nota.png', 'image/png');
    await expect(prepareReceiptFile(small)).resolves.toBe(small);
  });

  it('recusa PDF acima de 2 MB', async () => {
    const big = file('nota.pdf', 'application/pdf', 2 * 1024 * 1024 + 1);
    await expect(prepareReceiptFile(big)).rejects.toThrow(/2 MB/);
  });
});

describe('commitReceiptDraft', () => {
  it('envia o arquivo novo e marca o antigo para apagar', async () => {
    const upload = vi.fn().mockResolvedValue(`${UID}/novo.jpg`);
    const result = await commitReceiptDraft(UID, { existingPath: `${UID}/velho.jpg`, file: file('a.jpg', 'image/jpeg'), removed: false }, upload);
    expect(upload).toHaveBeenCalledOnce();
    expect(result).toEqual({ receiptPath: `${UID}/novo.jpg`, uploadedPath: `${UID}/novo.jpg`, oldPath: `${UID}/velho.jpg` });
  });

  it('tirar o comprovante grava vazio e apaga o antigo', async () => {
    const upload = vi.fn();
    const result = await commitReceiptDraft(UID, { existingPath: `${UID}/velho.jpg`, removed: true }, upload);
    expect(upload).not.toHaveBeenCalled();
    expect(result).toEqual({ receiptPath: '', oldPath: `${UID}/velho.jpg` });
  });

  it('sem mudança não grava nada', async () => {
    const result = await commitReceiptDraft(UID, { existingPath: `${UID}/velho.jpg`, removed: false }, vi.fn());
    expect(result).toEqual({});
  });
});

describe('buildEditPayload: observação e comprovante', () => {
  const previous = {
    id: 't1', description: 'Mercado', type: 'saida', category: 'Alimentação', date: '2026-12-18',
    value_cents: toCentavos('45,90'), schemaVersion: 2,
  } as Transaction;

  it('não grava observação vazia quando já não havia', () => {
    expect(buildEditPayload(previous, { notes: '', receiptPath: '' })).toEqual({});
  });

  it('grava observação nova e tira o comprovante', () => {
    const withReceipt = { ...previous, receiptPath: `${UID}/a.jpg` } as Transaction;
    expect(buildEditPayload(withReceipt, { notes: '  garantia  ', receiptPath: '' }))
      .toEqual({ notes: 'garantia', receiptPath: '' });
  });
});

describe('NotesReceiptField', () => {
  it('anexa uma foto escolhida', () => {
    const onChange = renderField({ removed: false });
    const photo = file('nota.jpg', 'image/jpeg');
    fireEvent.change(screen.getByTestId('receipt-file-input'), { target: { files: [photo] } });
    expect(onChange).toHaveBeenCalledWith({ removed: false, file: photo });
  });

  it('avisa quando o arquivo não é foto nem PDF', () => {
    const onChange = renderField({ removed: false });
    fireEvent.change(screen.getByTestId('receipt-file-input'), { target: { files: [file('a.txt', 'text/plain')] } });
    expect(onChange).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(/foto/);
  });

  it('mostra ver, trocar e tirar para um comprovante salvo', () => {
    const onChange = renderField({ existingPath: `${UID}/a.jpg`, removed: false });
    expect(screen.getByRole('button', { name: 'Ver comprovante' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Trocar' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Tirar comprovante' }));
    expect(onChange).toHaveBeenCalledWith({ existingPath: `${UID}/a.jpg`, removed: true });
  });

  it('esconde o comprovante quando o armazenamento não está ligado', () => {
    renderField({ removed: false }, vi.fn(), false);
    expect(screen.queryByText(/Comprovante/)).not.toBeInTheDocument();
    expect(screen.getByText(/Observação/)).toBeInTheDocument();
  });
});
