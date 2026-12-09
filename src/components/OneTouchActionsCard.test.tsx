import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PrivacyProvider, usePrivacy } from '../contexts/PrivacyContext';
import type { RecurringTask } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';
import OneTouchActionsCard from './OneTouchActionsCard';

const { runAction, mark, reset } = vi.hoisted(() => ({
  runAction: vi.fn(), mark: vi.fn(), reset: vi.fn(),
}));
vi.mock('../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../shared/api/firebase/index', () => ({ db: undefined }));
vi.mock('../shared/services/transactionRepo', () => ({ transactionRepo: {} }));
vi.mock('../hooks/supabase/recurringOneTouchSupabase', () => ({
  markRecurringExecutedSupabase: mark,
}));
vi.mock('../hooks/useAgentAction', () => ({
  useAgentAction: () => ({ status: 'idle', error: null, runAction, reset }),
}));

function Fixture() {
  const { togglePrivacy } = usePrivacy();
  const task: RecurringTask = {
    id: 'mensal-teste', description: 'Conta fictícia', value: 45.67,
    value_cents: 4567 as Centavos, category: 'Moradia', type: 'saida',
    frequency: 'mensal', dueDay: new Date().getDate(), active: true,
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

describe('OneTouchActionsCard', () => {
  beforeEach(() => {
    localStorage.clear();
    vi.resetAllMocks();
  });

  it('oculta a lista e descarta a prévia não confirmada ao ligar a privacidade', () => {
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    expect(screen.getAllByText(/45,67/)).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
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
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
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

  it('mantém o vínculo do mesmo lançamento já confirmado, sem abrir uma nova proposta', async () => {
    let finishMark!: () => void;
    runAction.mockResolvedValue({ id: 'lancamento-ficticio', decisionId: null });
    mark.mockImplementation(() => new Promise<void>(resolve => { finishMark = resolve; }));
    render(<PrivacyProvider><Fixture /></PrivacyProvider>);
    fireEvent.click(screen.getByRole('button', { name: 'Registrar' }));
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
