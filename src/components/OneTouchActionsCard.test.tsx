import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrivacyProvider, usePrivacy } from '../contexts/PrivacyContext';
import type { RecurringTask } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import OneTouchActionsCard from './OneTouchActionsCard';

const { runAction, mark, reset, lookup } = vi.hoisted(() => ({
  runAction: vi.fn(), mark: vi.fn(), reset: vi.fn(), lookup: vi.fn(),
}));
vi.mock('../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../shared/api/firebase/index', () => ({ db: undefined }));
vi.mock('../shared/services/transactionRepo', () => ({ transactionRepo: {} }));
vi.mock('../hooks/supabase/recurringOneTouchSupabase', async (original) => ({
  ...await original<typeof import('../hooks/supabase/recurringOneTouchSupabase')>(),
  markRecurringExecutedSupabase: mark,
  readRegisteredOccurrences: lookup,
}));
vi.mock('../shared/api/supabase/client', () => ({ getSupabase: vi.fn() }));
vi.mock('../hooks/useAgentAction', () => ({
  useAgentAction: () => ({ status: 'idle', error: null, runAction, reset }),
}));

function Fixture({ cardId }: { cardId?: string } = {}) {
  const { togglePrivacy } = usePrivacy();
  const task: RecurringTask = {
    id: 'mensal-teste', description: 'Conta fictícia', value: 45.67,
    value_cents: 4567 as Centavos, category: 'Moradia', type: 'saida',
    frequency: 'mensal', dueDay: new Date().getDate(), active: true,
    ...(cardId ? { cardId } : {}),
  };
  return (
    <>
      <button onClick={togglePrivacy}>Alternar privacidade</button>
      <OneTouchActionsCard uid="uid-teste" recurringTasks={[task]} />
    </>
  );
}

function togglePrivacy() {
  fireEvent.click(screen.getByRole('button', { name: 'Alternar privacidade' }));
}

/** O botão só libera depois que o servidor responde se o mês já foi registrado. */
async function openPreview() {
  await waitFor(() => expect(screen.getByRole('button', { name: 'Registrar' })).toBeEnabled());
  fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
}

describe('OneTouchActionsCard', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
    lookup.mockResolvedValue(new Map());
  });

  it('despesa fixa no cartão lança a compra no mesmo cartão', async () => {
    runAction.mockResolvedValue({ id: 'lancamento-ficticio', decisionId: null });
    mark.mockResolvedValue(undefined);
    render(<PrivacyProvider><Fixture cardId="cartao-ficticio" /></PrivacyProvider>);
    await openPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(mark).toHaveBeenCalledTimes(1));
    const proposal = runAction.mock.calls[0]?.[0] as { kind: string; payload: Record<string, unknown> };
    expect(proposal.kind).toBe('register_purchase');
    expect(proposal.payload).toMatchObject({ cardId: 'cartao-ficticio', amountCents: 4567 });
  });

  it('despesa fixa sem cartão não manda cartão', async () => {
    runAction.mockResolvedValue({ id: 'lancamento-ficticio', decisionId: null });
    mark.mockResolvedValue(undefined);
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    await openPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(mark).toHaveBeenCalledTimes(1));
    const proposal = runAction.mock.calls[0]?.[0] as { payload: Record<string, unknown> };
    expect(proposal.payload).not.toHaveProperty('cardId');
  });

  it('oculta a lista e descarta a prévia não confirmada ao ligar a privacidade', async () => {
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    expect(screen.getAllByText(/45,67/)).toHaveLength(1);
    await openPreview();
    expect(screen.getByRole('dialog', { name: 'Registrar recorrente' })).toBeInTheDocument();
    expect(runAction).not.toHaveBeenCalled();
    togglePrivacy();
    expect(screen.queryAllByText('Conta fictícia')).toHaveLength(0);
    expect(screen.queryByText(/45,67/)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    togglePrivacy();
    expect(screen.getByText('Conta fictícia')).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(runAction).not.toHaveBeenCalled();
    expect(mark).not.toHaveBeenCalled();
  });

  it('avisa quando o lançamento existe mas o vínculo não foi confirmado', async () => {
    runAction.mockResolvedValue({ id: 'lancamento-ficticio', decisionId: null });
    mark.mockRejectedValue(new Error('Resposta fictícia do vínculo'));
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    await openPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('O lançamento foi criado, mas não foi possível confirmar o vínculo com a recorrência.');
    expect(alert).toHaveTextContent('Confira em Movimentações antes de registrar de novo.');
    expect(screen.queryByText('Ação registrada com sucesso.')).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar' })).not.toBeInTheDocument();

    togglePrivacy();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    togglePrivacy();
    expect(screen.getByRole('alert')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Registrar' })).not.toBeInTheDocument();
    expect(runAction).toHaveBeenCalledTimes(1);
    expect(mark).toHaveBeenCalledTimes(1);
  });

  it('confirma novamente a mesma prévia sem criar um segundo lançamento se a primeira resposta se perde', async () => {
    const stored = new Map<string | undefined, string>();
    runAction.mockImplementation(async (_proposal, context: { idempotencyKey?: string }) => {
      const key = context.idempotencyKey;
      const existing = key === undefined ? undefined : stored.get(key);
      if (existing) return { id: existing, decisionId: null };
      const id = 'lancamento-' + (runAction.mock.calls.length);
      stored.set(key, id);
      if (runAction.mock.calls.length === 1) throw new Error('Resposta fictícia perdida após gravar');
      return { id, decisionId: null };
    });
    mark.mockResolvedValue(undefined);
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    await openPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled());
    expect(runAction).toHaveBeenCalledTimes(1);
    expect(mark).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(mark).toHaveBeenCalledTimes(1));
    const first = runAction.mock.calls[0];
    const second = runAction.mock.calls[1];
    expect(first?.[1].idempotencyKey).toMatch(/^[0-9a-f-]{36}$/);
    expect(second).toEqual(first);
    expect(mark.mock.calls[0]?.[1]).toBe('lancamento-1');
  });

  it('depois de recarregar, conclui o lançamento já registrado sem criar outro', async () => {
    lookup.mockImplementation(async (refs: string[]) => new Map(refs.map(ref => [ref, { transactionId: 'lancamento-gravado', attempts: 1 }])));
    mark.mockResolvedValue(undefined);
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    fireEvent.click(await screen.findByRole('button', { name: 'Concluir' }));
    await waitFor(() => expect(screen.queryByText('Conta fictícia')).not.toBeInTheDocument());
    expect(mark).toHaveBeenCalledWith('mensal-teste', 'lancamento-gravado', expect.stringMatching(/^\d{4}-\d{2}$/));
    expect(runAction).not.toHaveBeenCalled();
  });

  it('na confirmação, aproveita o lançamento que outro aparelho acabou de registrar', async () => {
    mark.mockResolvedValue(undefined);
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    await openPreview();
    lookup.mockImplementation(async (refs: string[]) => new Map(refs.map(ref => [ref, { transactionId: 'de-outro-aparelho', attempts: 1 }])));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(mark).toHaveBeenCalledWith('mensal-teste', 'de-outro-aparelho', expect.any(String)));
    expect(runAction).not.toHaveBeenCalled();
  });

  it('usa a mesma chave depois de recarregar e outra só após a exclusão do lançamento', async () => {
    runAction.mockRejectedValue(new Error('Resposta fictícia perdida'));
    const confirmOnce = async () => {
      const view = render(<PrivacyProvider><Fixture /></PrivacyProvider>);
      await openPreview();
      const before = runAction.mock.calls.length;
      fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
      await waitFor(() => expect(runAction).toHaveBeenCalledTimes(before + 1));
      await waitFor(() => expect(screen.getByRole('button', { name: 'Confirmar' })).toBeEnabled());
      view.unmount();
      return runAction.mock.calls[before]?.[1] as { idempotencyKey: string; snapshotRef: string };
    };
    const first = await confirmOnce();
    const reloaded = await confirmOnce();
    expect(first.snapshotRef).toMatch(/^recurring:mensal-teste:\d{4}-\d{2}$/);
    expect(first.idempotencyKey).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(reloaded.idempotencyKey).toBe(first.idempotencyKey);
    lookup.mockImplementation(async (refs: string[]) => new Map(refs.map(ref => [ref, { transactionId: null, attempts: 1 }])));
    expect((await confirmOnce()).idempotencyKey).not.toBe(first.idempotencyKey);
  });

  it('sem conseguir conferir no servidor, não deixa registrar e oferece nova tentativa', async () => {
    lookup.mockRejectedValueOnce(new Error('sem rede'));
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    expect(await screen.findByRole('alert')).toHaveTextContent('Não foi possível conferir');
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    await openPreview();
    lookup.mockRejectedValueOnce(new Error('sem rede'));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(await screen.findByText(/Nada foi lançado agora/)).toBeInTheDocument();
    expect(runAction).not.toHaveBeenCalled();
  });

  it('mantém o vínculo do mesmo lançamento já confirmado, sem abrir uma nova proposta', async () => {
    let finishMark!: () => void;
    runAction.mockResolvedValue({ id: 'lancamento-ficticio', decisionId: null });
    mark.mockImplementation(() => new Promise<void>(resolve => { finishMark = resolve; }));
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    await openPreview();
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar' }));
    await waitFor(() => expect(mark).toHaveBeenCalledTimes(1));
    togglePrivacy();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    togglePrivacy();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Registrar' })).toBeDisabled();
    await act(async () => { finishMark(); });
    expect(screen.queryByRole('button', { name: 'Registrar' })).not.toBeInTheDocument();
    expect(runAction).toHaveBeenCalledTimes(1);
    expect(mark).toHaveBeenCalledWith('mensal-teste', 'lancamento-ficticio', expect.stringMatching(/^\d{4}-\d{2}$/));
  });
});
