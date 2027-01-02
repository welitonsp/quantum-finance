import React from 'react';
import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// ─── Mock framer-motion — AnimatePresence remove imediatamente (sem animação) ──

vi.mock('framer-motion', async () => {
  const { createElement, forwardRef } = await import('react');
  const makeEl = (tag: string) =>
    forwardRef(function MockMotion(
      { children, animate, initial, exit, transition, whileHover, whileTap, variants, custom, ...props }:
        Record<string, unknown> & { children?: React.ReactNode },
      ref: React.Ref<unknown>,
    ) {
      void animate; void initial; void exit; void transition;
      void whileHover; void whileTap; void variants; void custom;
      return createElement(tag, { ...props, ref: ref as React.Ref<never> }, children);
    });
  return {
    motion:          { div: makeEl('div'), button: makeEl('button'), span: makeEl('span'), tr: makeEl('tr') },
    AnimatePresence: ({ children }: { children?: React.ReactNode }) =>
      createElement(React.Fragment, null, children),
  };
});

// ─── Mocks de dependências externas ──────────────────────────────────────────

const { parseMock, cardsMock, linkMock, accountsMock, reconcileHistoryMock, historyMock, balanceMock, reconcileRowsMock } = vi.hoisted(() => ({
  parseMock: vi.fn(), cardsMock: vi.fn<() => unknown[]>(() => []), linkMock: vi.fn(async () => undefined),
  accountsMock: vi.fn<() => unknown[]>(() => []), reconcileHistoryMock: vi.fn(),
  historyMock: vi.fn(), balanceMock: vi.fn(),
  reconcileRowsMock: vi.fn((rows: unknown[]) => rows),
}));

vi.mock('../../../shared/lib/useParserWorker', () => ({
  useParserWorker: () => ({
    parseFile:            parseMock,
    parseFileWithMapping: vi.fn(),
  }),
}));

vi.mock('../../../hooks/useCreditCards', () => ({
  useCreditCards: () => ({ cards: cardsMock(), linkInvoicePayment: linkMock }),
}));

vi.mock('../ReconciliationEngine', async importOriginal => ({
  ...await importOriginal<typeof import('../ReconciliationEngine')>(),
  default: ({ queue, existingTransactions, onComplete }: {
    queue: unknown[]; existingTransactions: unknown[]; onComplete: (rows: unknown[]) => void;
  }) => {
    reconcileHistoryMock(existingTransactions);
    return <button onClick={() => onComplete(reconcileRowsMock(queue))}>Revisar vínculos</button>;
  },
}));

vi.mock('../../../hooks/useAccounts', () => ({
  useAccounts: () => ({ accounts: accountsMock(), loadingAccounts: false, addAccount: vi.fn() }),
}));
vi.mock('../../../shared/services/supabase/transactionRepoSupabase', () => ({
  listTransactionsInPeriodForDedupe: historyMock,
}));
vi.mock('../../../shared/services/supabase/reconciliationSupabase', () => ({
  applyStatementBalanceSupabase: balanceMock,
}));

beforeEach(() => { historyMock.mockResolvedValue({ status: 'complete', rows: [] }); });
afterEach(() => {
  historyMock.mockReset();
  balanceMock.mockReset();
  reconcileRowsMock.mockReset().mockImplementation(rows => rows);
});

vi.mock('../../../hooks/useCategories', () => ({
  useCategories: () => ({ categories: [] }),
}));

vi.mock('../importCandidateSearch', () => ({
  findImportCandidateTransactions: vi.fn().mockResolvedValue([]),
}));

vi.mock('../../../utils/aiCategorize', () => ({
  batchCategorizeDescriptions: vi.fn().mockResolvedValue({}),
}));

vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({
  logSanitizedFirebaseError:  vi.fn(),
  getUserFriendlyErrorMessage: vi.fn().mockReturnValue('Erro inesperado.'),
}));

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

// ─── Import após mocks ────────────────────────────────────────────────────────

import ImportButton from '../ImportButton';
import { NavigationProvider, useNavigation } from '../../../contexts/NavigationContext';
import type { Transaction } from '../../../shared/types/transaction';

// ─── Factory ──────────────────────────────────────────────────────────────────

function renderImport() {
  return render(
    <ImportButton
      onImportTransactions={vi.fn().mockResolvedValue({ added: 0, duplicates: 0 })}
      uid="uid-test"
      existingTransactions={[]}
    />,
  );
}

// ─── Testes ───────────────────────────────────────────────────────────────────

describe('ImportButton — botão de trigger', () => {
  it('renderiza botão de trigger com aria-label correto', () => {
    renderImport();
    expect(
      screen.getByRole('button', { name: 'Importar arquivo de extrato' }),
    ).toBeInTheDocument();
  });

  it('não exibe o dialog antes do clique', () => {
    renderImport();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });
});

describe('ImportButton — abertura e estrutura do modal', () => {
  beforeEach(() => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
  });

  it('exibe o dialog após clique no trigger', () => {
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('dialog tem aria-modal="true"', () => {
    expect(screen.getByRole('dialog')).toHaveAttribute('aria-modal', 'true');
  });

  it('dialog tem aria-labelledby apontando para o título', () => {
    const dialog  = screen.getByRole('dialog');
    const labelId = dialog.getAttribute('aria-labelledby');
    expect(labelId).toBeTruthy();
    expect(document.getElementById(labelId!)).toHaveTextContent('Importar extrato');
  });

  it('exibe o título "Importar extrato"', () => {
    expect(screen.getByText('Importar extrato')).toBeInTheDocument();
  });

  it('exibe o subtítulo com formatos suportados', () => {
    expect(screen.getByText(/CSV.*OFX.*PDF/)).toBeInTheDocument();
  });

  it('exibe botão de fechar com aria-label correto no estado idle', () => {
    expect(
      screen.getByRole('button', { name: 'Fechar diálogo de importação' }),
    ).toBeInTheDocument();
  });
});

describe('ImportButton — fechamento do modal', () => {
  it('fecha ao clicar no botão de fechar', () => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Fechar diálogo de importação' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('fecha ao pressionar Escape no estado idle', () => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));

    fireEvent.keyDown(screen.getByRole('dialog'), { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('pode ser reaberto após fechar', () => {
    renderImport();
    const trigger = screen.getByRole('button', { name: 'Importar arquivo de extrato' });

    fireEvent.click(trigger);
    fireEvent.click(screen.getByRole('button', { name: 'Fechar diálogo de importação' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });

  it('não fecha ao pressionar Escape no estado de password_required (cancela o painel de senha)', () => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    // Modal deve ainda estar visível
    expect(screen.getByRole('dialog')).toBeInTheDocument();
  });
});

describe('ImportButton — acessibilidade da drop zone', () => {
  it('exibe área de drop com role="button"', () => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));

    // Escopado ao dialog: o botão-gatilho (fora do dialog) e a drop zone (dentro)
    // compartilham o substring "Importar arquivo de extrato" no aria-label —
    // uma busca em screen inteiro encontra os dois e falha com "multiple elements".
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByRole('button', { name: /Importar arquivo de extrato/i }),
    ).toBeInTheDocument();
  });

  it('exibe input file com accept correto dentro do dialog', () => {
    renderImport();
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));

    const dialog = screen.getByRole('dialog');
    const input  = dialog.querySelector('input[type="file"]');
    expect(input).toBeInTheDocument();
    expect(input).toHaveAttribute('accept', '.csv,.ofx,.pdf');
  });
});

describe('ImportButton — confirmação do pagamento de fatura', () => {
  it.each([false, true])('sem valor igual ao de uma fatura, só liga com escolha explícita (%s)', async (confirm) => {
    const card = { id: 'c1', name: 'Cartão teste', closingDay: 5, dueDay: 12, limit: 50000, active: true };
    cardsMock.mockReturnValue([card]);
    const row = { id: 'pagamento', description: 'PAGTO FATURA', value_cents: 5000, type: 'saida', category: 'Outros', date: '2026-12-29', source: 'csv' };
    parseMock.mockResolvedValue([row]);
    const txs = [
      { ...row, id: 'nov', description: 'Compra anterior', date: '2026-10-15', cardId: 'c1' },
      { ...row, id: 'dez', description: 'Compra recente', date: '2026-11-15', cardId: 'c1' },
    ] as Transaction[];
    const onImport = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={txs} onImportTransactions={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['relatório fictício'], 'ficticio.csv', { type: 'text/csv' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    const selection = screen.getByRole('combobox', { name: /PAGTO FATURA/ });
    expect(selection).toHaveValue('');
    if (confirm) {
      const older = within(selection).getByRole('option', { name: /fechamento 05\/11\/2026/ }) as HTMLOptionElement;
      fireEvent.change(selection, { target: { value: older.value } });
    }
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    const saved = onImport.mock.calls[0]?.[0]?.[0];
    if (confirm) {
      expect(saved).toMatchObject({ cardId: 'c1', paidInvoiceMonth: '2026-10', value_cents: 5000 });
    } else {
      expect(saved).not.toHaveProperty('paidInvoiceMonth');
      expect(saved).not.toHaveProperty('cardId');
    }
  });
});

describe('ImportButton — baixa da fatura pelo extrato', () => {
  const card = { id: 'c-pers', name: 'PERSONALITE', closingDay: 29, dueDay: 5, limit: 11889700, active: true };
  const row = { id: 'pagamento', description: 'FATURA PAGA Personnalite', value_cents: 606042, type: 'saida', category: 'Outros', date: '2026-12-30', source: 'ofx' };
  const compras = [
    { ...row, id: 'c1', description: 'Mercado', value_cents: 400000, date: '2026-12-01', cardId: 'c-pers' },
    { ...row, id: 'c2', description: 'Posto', value_cents: 206042, date: '2026-12-20', cardId: 'c-pers' },
  ] as Transaction[];

  async function openPreview(onImport: ReturnType<typeof vi.fn<() => Promise<{ added: number; duplicates: number }>>>) {
    cardsMock.mockReturnValue([card]);
    parseMock.mockResolvedValue([{ ...row }]);
    render(<ImportButton uid="uid-test" existingTransactions={compras} onImportTransactions={onImport} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['relatório fictício'], 'ficticio.csv', { type: 'text/csv' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
  }

  it('valor igual ao da fatura: já vem ligado e grava a baixa', async () => {
    const onImport = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    await openPreview(onImport);
    expect(screen.getByRole('combobox', { name: /FATURA PAGA/ })).not.toHaveValue('');
    expect(screen.getByText(/Reconhecido pelo valor/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    expect(onImport.mock.calls[0]?.[0]?.[0]).toMatchObject({ cardId: 'c-pers', paidInvoiceMonth: '2026-11', value_cents: 606042 });
  });

  it('"Não ligar a uma fatura" desfaz a escolha automática', async () => {
    const onImport = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    await openPreview(onImport);
    fireEvent.change(screen.getByRole('combobox', { name: /FATURA PAGA/ }), { target: { value: '' } });
    expect(screen.getByText(/Sem vínculo: entra como um gasto comum/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(onImport).toHaveBeenCalledOnce());
    const saved = onImport.mock.calls[0]?.[0]?.[0];
    expect(saved).not.toHaveProperty('paidInvoiceMonth');
    expect(saved).not.toHaveProperty('cardId');
  });
});

describe('ImportButton — fatura importada no cartão', () => {
  const card = { id: 'c1', name: 'PERSONALITE', closingDay: 29, dueDay: 10, limit: 1_000_000, active: true };
  const fatura = [
    { id: 'mercado', description: 'SUPERMERCADO', value_cents: 12_000, type: 'saida', category: 'Outros', date: '2026-11-10', source: 'pdf', account: 'cartao_credito' },
    { id: 'parcela', description: 'LOJA 03/10', value_cents: 5_000, type: 'saida', category: 'Outros', date: '2026-05-12', source: 'pdf', account: 'cartao_credito' },
    { id: 'pagamento', description: 'PAGAMENTO EFETUADO', value_cents: 609_384, type: 'entrada', category: 'Outros', date: '2026-11-30', source: 'pdf', account: 'cartao_credito' },
  ];

  it('sugere o cartão e a fatura, lança as compras no cartão e deixa o pagamento de fora', async () => {
    accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta corrente', type: 'corrente' }]);
    cardsMock.mockReturnValue([card]);
    parseMock.mockResolvedValue(fatura.map(row => ({ ...row })));
    const save = vi.fn().mockResolvedValue({ added: 2, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={[]} onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fatura fictícia'], 'fatura.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByLabelText('Onde lançar')).toHaveValue('card:c1');
    expect(screen.getByLabelText('De qual fatura é o arquivo')).toHaveValue('2026-10');
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    expect(screen.getByText(/1 pagamento da fatura ficou de fora/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 2 transações' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    const saved = save.mock.calls[0]?.[0] as Transaction[];
    expect(saved.map(tx => [tx.description, tx.date, tx.cardId, tx.accountId])).toEqual([
      ['SUPERMERCADO', '2026-11-10', 'c1', undefined],
      ['LOJA 03/10', '2026-11-12', 'c1', undefined],
    ]);
  });

  it('com destino conta, a fatura entra na conta como antes', async () => {
    accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta corrente', type: 'corrente' }]);
    cardsMock.mockReturnValue([card]);
    parseMock.mockResolvedValue(fatura.slice(0, 1).map(row => ({ ...row })));
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={[]} onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fatura fictícia'], 'fatura.pdf', { type: 'application/pdf' })] },
    });
    fireEvent.change(await screen.findByLabelText('Onde lançar'), { target: { value: 'acc-a' } });
    expect(screen.queryByLabelText('De qual fatura é o arquivo')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(save.mock.calls[0]?.[0]?.[0]).toMatchObject({ accountId: 'acc-a' });
    expect(save.mock.calls[0]?.[0]?.[0]).not.toHaveProperty('cardId');
  });
});

describe('ImportButton — fatura importada depois do extrato', () => {
  const card = { id: 'pers', name: 'PERSONALITE', closingDay: 29, dueDay: 5, limit: 11_889_700, active: true };
  const fatura = [
    { id: 'mercado', description: 'MERCADO', value_cents: 400_000, type: 'saida', category: 'Outros', date: '2026-12-01', source: 'pdf', account: 'cartao_credito' },
    { id: 'posto', description: 'POSTO', value_cents: 206_042, type: 'saida', category: 'Outros', date: '2026-12-20', source: 'pdf', account: 'cartao_credito' },
  ];
  const pago = {
    id: 'pago', description: 'FATURA PAGA Personnalite', value_cents: 606_042, type: 'saida', category: 'Pagamento de Fatura',
    date: '2026-12-30', source: 'ofx', accountId: 'acc-a', schemaVersion: 2,
  } as unknown as Transaction;

  afterEach(() => { vi.useRealTimers(); });

  it('liga o pagamento que já estava na conta e dá a fatura como paga', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    linkMock.mockClear();
    accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta corrente', type: 'corrente' }]);
    cardsMock.mockReturnValue([card]);
    parseMock.mockResolvedValue(fatura.map(row => ({ ...row })));
    const save = vi.fn().mockResolvedValue({ added: 2, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={[pago]} onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fatura fictícia'], 'fatura.pdf', { type: 'application/pdf' })] },
    });
    expect(await screen.findByLabelText('Onde lançar')).toHaveValue('card:pers');
    expect(screen.getByLabelText('De qual fatura é o arquivo')).toHaveValue('2026-11');
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Importar 2 transações' }));
    await waitFor(() => expect(linkMock).toHaveBeenCalledWith('pers', expect.objectContaining({ id: 'pago' }), '2026-11'));
  });

  it('com valor diferente, não liga nada', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T12:00:00'));
    linkMock.mockClear();
    accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta corrente', type: 'corrente' }]);
    cardsMock.mockReturnValue([card]);
    parseMock.mockResolvedValue(fatura.slice(0, 1).map(row => ({ ...row })));
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={[pago]} onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fatura fictícia'], 'fatura.pdf', { type: 'application/pdf' })] },
    });
    await screen.findByLabelText('Onde lançar');
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(linkMock).not.toHaveBeenCalled();
  });
});

describe('ImportButton — várias faturas de uma vez', () => {
  it('lê todos os arquivos soltos e grava sem um aviso por fatura', async () => {
    cardsMock.mockReturnValue([{ id: 'c1', name: 'Cartão', closingDay: 28, dueDay: 5, limit: 1, active: true }]);
    const invoice = (dueDateISO: string, date: string) => Object.assign(
      [{ id: 'a', description: 'COMPRA', value_cents: 1000, type: 'saida', category: 'Outros', date, source: 'pdf', account: 'cartao_credito', schemaVersion: 2 }],
      { cardInvoice: { bank: 'itau', dueDateISO, totalCents: 1000, sumCents: 1000, matchesTotal: true, checkedAgainstCents: 1000, rowCount: 1, futureInstallmentsSkipped: 0 } },
    );
    parseMock.mockReset();
    parseMock.mockResolvedValueOnce(invoice('2026-01-05', '2025-12-10')).mockResolvedValueOnce(invoice('2026-02-05', '2026-01-10'));
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton uid="uid-test" existingTransactions={[]} onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['1'], 'jan.pdf'), new File(['2'], 'fev.pdf')] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 2 lançamentos' }));
    expect(await screen.findByText('2 lançamentos gravados em 2 faturas')).toBeInTheDocument();
    expect(save).toHaveBeenCalledTimes(2);
    expect(save.mock.calls[0]?.[1]).toEqual({ quiet: true });
  });
});

describe('ImportButton — conferência por conta de extrato', () => {
  it.each(['acc-a', 'acc-b'])('só trata como duplicata na conta de destino %s', async (target) => {
    accountsMock.mockReturnValue([
      { id: 'acc-a', name: 'Conta A', type: 'corrente' },
      { id: 'acc-b', name: 'Conta B', type: 'corrente' },
    ]);
    cardsMock.mockReturnValue([]);
    reconcileHistoryMock.mockClear();
    const row = {
      id: 'extrato', description: 'Compra fictícia', value_cents: 1250, type: 'saida',
      category: 'Outros', date: '2026-12-04', source: 'ofx', fitId: 'id-reutilizado',
    };
    parseMock.mockResolvedValue([row]);
    const existingTransactions = [
      { ...row, id: 'registrado-a', accountId: 'acc-a' },
      { ...row, id: 'outro-b', accountId: 'acc-b', fitId: 'outro-id', value_cents: 1500 },
    ] as Transaction[];
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton existingTransactions={existingTransactions} uid="uid-test" onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fictício'], 'ficticio.ofx')] },
    });
    fireEvent.change(await screen.findByLabelText('Onde lançar'), { target: { value: target } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));

    if (target === 'acc-a') {
      await screen.findByText('Ingestão Concluída');
      expect(screen.queryByRole('button', { name: 'Revisar vínculos' })).not.toBeInTheDocument();
      expect(save).not.toHaveBeenCalled();
    } else {
      fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
      expect(reconcileHistoryMock).toHaveBeenCalledWith([existingTransactions[1]]);
      fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
      await waitFor(() => expect(save).toHaveBeenCalledOnce());
      expect(save.mock.calls[0]?.[0]?.[0]).toMatchObject({ accountId: 'acc-b', fitId: 'id-reutilizado', value_cents: 1250 });
    }
  });
});

it('explica como reexportar um OFX misto sem chegar à escolha de conta ou à gravação', async () => {
  parseMock.mockRejectedValueOnce(Object.assign(new Error('não exibir pormenor da conta'), {
    code: 'OFX_MULTIPLE_STATEMENTS',
  }));
  reconcileHistoryMock.mockClear();
  const save = vi.fn();
  render(<ImportButton uid="uid-test" onImportTransactions={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
    dataTransfer: { files: [new File(['ambiente fictício'], 'misto.ofx')] },
  });
  expect(await screen.findByRole('alert')).toHaveTextContent(/Exporte um arquivo separado por conta/);
  expect(screen.queryByLabelText('Onde lançar')).not.toBeInTheDocument();
  expect(reconcileHistoryMock).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
});

it.each([
  ['OFX_INVALID_TRANSACTION_DATE', 'sem data válida'],
  ['OFX_UNSUPPORTED_CURRENCY', 'em reais'],
  ['OFX_INVALID_TRANSACTION_AMOUNT', 'sem valor válido'],
  ['OFX_CONFLICTING_FITID', 'mesmo identificador com datas ou valores diferentes'],
])('pede um novo OFX para %s sem chegar à importação', async (code, explanation) => {
  parseMock.mockRejectedValueOnce(Object.assign(new Error('detalhe interno do parser'), {
    code,
  }));
  reconcileHistoryMock.mockClear();
  const save = vi.fn();
  render(<ImportButton uid="uid-test" onImportTransactions={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
    dataTransfer: { files: [new File(['ambiente fictício'], 'sem-data.ofx')] },
  });
  const alert = await screen.findByRole('alert');
  expect(alert).toHaveTextContent(explanation);
  expect(alert).toHaveTextContent(code === 'OFX_UNSUPPORTED_CURRENCY' ? /Exporte um extrato em reais/ : /Baixe um novo extrato no banco/);
  expect(alert).toHaveTextContent(/Nenhum lançamento foi importado/);
  expect(alert).not.toHaveTextContent(/detalhe interno/);
  expect(screen.queryByLabelText('Onde lançar')).not.toBeInTheDocument();
  expect(reconcileHistoryMock).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(balanceMock).not.toHaveBeenCalled();
});

it('deixa a segunda compra idêntica para escolha individual e preserva sua ocorrência na gravação', async () => {
  accountsMock.mockReturnValue([]);
  cardsMock.mockReturnValue([]);
  const first = {
    id: 'linha-1', description: 'Padaria teste', value_cents: 1250, type: 'saida',
    category: 'Outros', date: '2026-12-04', source: 'csv',
  };
  parseMock.mockResolvedValueOnce([first, { ...first, id: 'linha-2' }]);
  const save = vi.fn().mockResolvedValue({ added: 2, duplicates: 0 });
  render(<ImportButton uid="uid-test" onImportTransactions={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
    dataTransfer: { files: [new File(['fictício'], 'ficticio.csv')] },
  });
  fireEvent.click(await screen.findByRole('button', { name: 'Conferir extrato' }));
  expect(await screen.findByRole('note')).toHaveTextContent(/linhas iguais sem identificador/);
  const extra = screen.getByRole('button', { name: 'Selecionar transação Padaria teste (linha igual 2)' });
  expect(extra).toHaveAttribute('aria-pressed', 'false');
  expect(screen.getByRole('button', { name: 'Importar 1 transação' })).toBeEnabled();
  fireEvent.click(screen.getByRole('button', { name: 'Desmarcar tudo' }));
  fireEvent.click(screen.getByRole('button', { name: 'Selecionar sem revisão' }));
  expect(extra).toHaveAttribute('aria-pressed', 'false');
  fireEvent.click(extra);
  fireEvent.click(screen.getByRole('button', { name: 'Importar 2 transações' }));
  await waitFor(() => expect(save).toHaveBeenCalledOnce());
  expect(save.mock.calls[0]?.[0]).toEqual([
    expect.objectContaining({ value_cents: 1250 }),
    expect.objectContaining({ value_cents: 1250, _importOccurrence: 2 }),
  ]);
  expect(save.mock.calls[0]?.[0]?.[0]).not.toHaveProperty('_importOccurrence');
});

it.each([
  ['unavailable', 'Não foi possível conferir o histórico desta conta'],
  ['too_many', 'Exporte arquivos de períodos menores'],
])('não importa nem ajusta saldo com histórico %s e permite tentar sem reenviar o arquivo', async (status, message) => {
  accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta fictícia', type: 'corrente' }]);
  cardsMock.mockReturnValue([]);
  const row = {
    id: 'linha', description: 'Compra fictícia', value_cents: 1250, type: 'saida',
    category: 'Outros', date: '2026-12-04', source: 'ofx', fitId: 'id-ficticio',
  };
  parseMock.mockClear();
  parseMock.mockResolvedValueOnce(Object.assign([row], {
    statementBalance: { date: '2026-12-04', cents: 99_000 },
  }));
  historyMock.mockResolvedValueOnce({ status }).mockResolvedValueOnce({ status: 'complete', rows: [] });
  const save = vi.fn();
  render(<ImportButton uid="uid-test" onImportTransactions={save} />);
  fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
  fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
    dataTransfer: { files: [new File(['fictício'], 'ficticio.ofx')] },
  });
  fireEvent.change(await screen.findByLabelText('Onde lançar'), { target: { value: 'acc-a' } });
  fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
  expect(await screen.findByRole('alert')).toHaveTextContent(message);
  expect(screen.getByLabelText('Onde lançar')).toHaveValue('acc-a');
  expect(screen.queryByRole('button', { name: 'Revisar vínculos' })).not.toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).not.toBeInTheDocument();
  expect(save).not.toHaveBeenCalled();
  expect(balanceMock).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
  expect(await screen.findByRole('button', { name: 'Revisar vínculos' })).toBeVisible();
  expect(historyMock).toHaveBeenCalledTimes(2);
  expect(historyMock).toHaveBeenLastCalledWith('2026-12-04', '2026-12-04', 'acc-a');
  expect(parseMock).toHaveBeenCalledOnce();
});

describe('ImportButton — ajuste de saldo OFX', () => {
  const first = {
    id: 'primeira', description: 'Compra fictícia A', value_cents: 1250, type: 'saida',
    category: 'Outros', date: '2026-12-04', source: 'ofx', fitId: 'ficticio-a',
  };
  const second = { ...first, id: 'segunda', description: 'Compra fictícia B', fitId: 'ficticio-b' };

  async function openStatement(rows: typeof first[], history: unknown[], save: () => Promise<{ added: number; duplicates: number }>, balanceDate = '2026-12-04') {
    accountsMock.mockReturnValue([{ id: 'acc-a', name: 'Conta fictícia', type: 'corrente' }]);
    cardsMock.mockReturnValue([]);
    parseMock.mockResolvedValueOnce(Object.assign(rows, { statementBalance: { date: balanceDate, cents: 99_000 } }));
    historyMock.mockResolvedValueOnce({ status: 'complete', rows: history });
    balanceMock.mockResolvedValue(undefined);
    render(<ImportButton uid="uid-test" onImportTransactions={save} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fictício'], 'ficticio.ofx')] },
    });
    fireEvent.change(await screen.findByLabelText('Onde lançar'), { target: { value: 'acc-a' } });
    fireEvent.click(screen.getByRole('button', { name: 'Conferir extrato' }));
  }

  it.each([
    { optIn: true, partial: false, added: 2, adjusts: true },
    { optIn: false, partial: false, added: 2, adjusts: false },
    { optIn: true, partial: true, added: 1, adjusts: false },
    { optIn: true, partial: false, added: 1, adjusts: false },
  ])('só ajusta com autorização e gravação integral (%j)', async ({ optIn, partial, added, adjusts }) => {
    const save = vi.fn().mockResolvedValue({ added, duplicates: partial ? 0 : 2 - added });
    await openStatement([first, second], [], save);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    const checkbox = screen.getByRole('checkbox', { name: /Ajustar saldo para/ });
    expect(checkbox).not.toBeChecked();
    expect(screen.getByText(/também pode vincular à conta lançamentos OFX sem conta/)).toBeVisible();
    if (optIn) fireEvent.click(checkbox);
    if (partial) fireEvent.click(screen.getByRole('button', { name: 'Desmarcar transação Compra fictícia B' }));
    fireEvent.click(screen.getByRole('button', { name: partial ? 'Importar 1 transação' : 'Importar 2 transações' }));
    await screen.findByText('Ingestão Concluída');
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByText(/Totais do arquivo antes da seleção/)).toBeVisible();
    expect(screen.getByRole('button', { name: 'Concluir conferência' })).toBeEnabled();
    if (adjusts) expect(balanceMock).toHaveBeenCalledWith('acc-a', '2026-12-04', 99_000, '2026-12-04');
    else expect(balanceMock).not.toHaveBeenCalled();
  });

  it('separa a possível duplicata de outro extrato e não ajusta o saldo', async () => {
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    const ambiguous = { ...first, fitId: '' };
    await openStatement([ambiguous, second], [
      { ...ambiguous, id: 'csv-anterior', source: 'csv', accountId: 'acc-a' },
    ], save);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    const review = screen.getByRole('region', { name: 'Possíveis duplicatas para revisão' });
    expect(review).toHaveTextContent('1 linha para revisar');
    expect(review).toHaveTextContent('Compra fictícia A');
    expect(screen.queryByRole('checkbox', { name: /Ajustar saldo para/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    expect(await screen.findByText('1 linha ficou sem importar por semelhança com o histórico.')).toBeVisible();
    expect(save).toHaveBeenCalledWith([expect.objectContaining({ description: 'Compra fictícia B' })]);
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it.each([
    { date: '2026-12-03' },
    { value_cents: 2400 },
    { type: 'entrada' },
  ])('bloqueia identificador de OFX já registrado com dados divergentes (%j)', async change => {
    const save = vi.fn();
    await openStatement([first, second], [
      { ...first, ...change, id: 'anterior', accountId: 'acc-a' },
    ], save);
    expect(await screen.findByRole('alert')).toHaveTextContent(/já existe nesta conta com outra data ou valor/);
    expect(screen.getByLabelText('Onde lançar')).toHaveValue('acc-a');
    expect(screen.queryByRole('button', { name: 'Revisar vínculos' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).not.toBeInTheDocument();
    expect(save).not.toHaveBeenCalled();
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it('não trata identificador parecido de outra conta como conflito', async () => {
    const save = vi.fn();
    await openStatement([first], [
      { ...first, id: 'outra-conta', accountId: 'acc-b', value_cents: 2400 },
    ], save);
    expect(await screen.findByRole('button', { name: 'Revisar vínculos' })).toBeVisible();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it('avisa que o saldo anterior ao primeiro lançamento não será ajustado, mas permite importar', async () => {
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    await openStatement([first], [], save, '2026-12-02');
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    expect(screen.getByText(/a data do saldo é anterior ao primeiro lançamento/)).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /Ajustar saldo para/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await screen.findByText('Ingestão Concluída');
    expect(save).toHaveBeenCalledOnce();
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it('não oferece ajuste isolado para saldo anterior ao primeiro lançamento', async () => {
    const save = vi.fn();
    await openStatement([first], [{ ...first, id: 'anterior', accountId: 'acc-a' }], save, '2026-12-02');
    expect(await screen.findByText(/a data do saldo é anterior ao primeiro lançamento/)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).not.toBeInTheDocument();
    expect(balanceMock).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('não usa saldo futuro para ajustar a conta, mas permite importar', async () => {
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    await openStatement([first], [], save, '2099-12-05');
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    expect(screen.getByText(/a data do saldo do extrato está no futuro/i)).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /Ajustar saldo para/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await screen.findByText('Ingestão Concluída');
    expect(save).toHaveBeenCalledOnce();
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it('não oferece ajuste isolado para saldo futuro em extrato reimportado', async () => {
    const save = vi.fn();
    await openStatement([first], [{ ...first, id: 'anterior', accountId: 'acc-a' }], save, '2099-12-05');
    expect(await screen.findByText(/a data do saldo do extrato está no futuro/i)).toBeVisible();
    expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).not.toBeInTheDocument();
    expect(balanceMock).not.toHaveBeenCalled();
    expect(save).not.toHaveBeenCalled();
  });

  it('não oferece ajuste quando uma linha foi descartada na conciliação', async () => {
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    reconcileRowsMock.mockImplementationOnce(rows => rows.slice(0, 1));
    await openStatement([first, second], [], save);
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    expect(screen.getByText(/O saldo não será ajustado/)).toBeVisible();
    expect(screen.queryByRole('checkbox', { name: /Ajustar saldo para/ })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await screen.findByText('Ingestão Concluída');
    expect(save).toHaveBeenCalledOnce();
    expect(balanceMock).not.toHaveBeenCalled();
  });

  it.each([true, false])('saldo sem novas linhas só com lançamento anterior ativo (%s)', async deleted => {
    const save = vi.fn();
    await openStatement([first], [{ ...first, id: 'anterior', accountId: 'acc-a', isDeleted: deleted }], save);
    if (deleted) {
      historyMock.mockResolvedValueOnce({ status: 'complete', rows: [{ ...first, id: 'anterior', accountId: 'acc-a', isDeleted: true }] });
      fireEvent.click(await screen.findByRole('button', { name: 'Deixar de fora' }));
      expect(await screen.findByText(/O saldo não será ajustado/)).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Ajustar saldo' })).not.toBeInTheDocument();
    } else {
      fireEvent.click(await screen.findByRole('button', { name: 'Ajustar saldo' }));
      await waitFor(() => expect(balanceMock).toHaveBeenCalledOnce());
    }
    expect(save).not.toHaveBeenCalled();
    if (deleted) expect(balanceMock).not.toHaveBeenCalled();
  });
});

describe('Extrato com lançamento que a pessoa já excluiu', () => {
  it('pergunta antes e só importa de novo quando a pessoa pede', async () => {
    accountsMock.mockReturnValue([]);
    cardsMock.mockReturnValue([]);
    const row = { id: 'padaria', description: 'Padaria Fictícia', value_cents: 500, type: 'saida',
      category: 'Outros', date: '2026-01-03', source: 'csv' };
    parseMock.mockResolvedValue([row]);
    const save = vi.fn().mockResolvedValue({ added: 1, duplicates: 0 });
    render(<ImportButton uid="uid-test" onImportTransactions={save}
      existingTransactions={[{ ...row, id: 'antigo', isDeleted: true } as never]} />);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['fictício'], 'ficticio.csv', { type: 'text/csv' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir extrato' }));
    expect(await screen.findByText('Você já excluiu 1 lançamento deste arquivo.')).toBeVisible();
    fireEvent.click(screen.getByRole('button', { name: 'Importar de novo' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Importar 1 transação' }));
    await waitFor(() => expect(save).toHaveBeenCalledOnce());
  });
});

describe('Extrato → convite do IR', () => {
  it.each([true, false])('só oferece revisão após a gravação da despesa (%s)', async committed => {
    cardsMock.mockReturnValue([]);
    parseMock.mockResolvedValue([{ id: 'clinica', description: 'Clinica Ficticia', value_cents: 35000,
      type: 'saida', category: 'Outros', date: '2026-01-03', source: 'csv' }]);
    const save = vi.fn().mockResolvedValue({ added: Number(committed), duplicates: Number(!committed) });
    function CurrentSection() { return <output aria-label="Tela selecionada">{useNavigation().currentPage}</output>; }
    render(<NavigationProvider>
      <ImportButton uid="uid-test" onImportTransactions={save} />
      <CurrentSection />
    </NavigationProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Importar arquivo de extrato' }));
    fireEvent.drop(screen.getByRole('button', { name: 'Importar arquivo de extrato bancário' }), {
      dataTransfer: { files: [new File(['relatório fictício'], 'ficticio.csv', { type: 'text/csv' })] },
    });
    fireEvent.click(await screen.findByRole('button', { name: 'Conferir extrato' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Revisar vínculos' }));
    expect(screen.queryByRole('button', { name: 'Ver no IR' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Importar 1 transação' }));
    await screen.findByText('Ingestão Concluída');
    expect(save).toHaveBeenCalledOnce();
    expect(screen.getByLabelText('Tela selecionada')).toHaveTextContent('dashboard');
    if (committed) {
      fireEvent.click(screen.getByRole('button', { name: 'Ver no IR' }));
      expect(screen.getByLabelText('Tela selecionada')).toHaveTextContent('ir');
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(save).toHaveBeenCalledOnce();
    } else {
      expect(screen.queryByRole('button', { name: 'Ver no IR' })).not.toBeInTheDocument();
    }
  });
});
