import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import EconomyChallengeWidget from './EconomyChallengeWidget';
import type { Challenge } from '../hooks/useChallenges';
import type { Transaction } from '../shared/types/transaction';
import { toCentavos } from '../shared/types/money';

const mockStore = vi.hoisted(() => ({ useChallenges: vi.fn(), updateXP: vi.fn() }));
vi.mock('../hooks/useChallenges', async importOriginal => ({
  ...await importOriginal<typeof import('../hooks/useChallenges')>(),
  useChallenges: mockStore.useChallenges,
}));

const expired: Challenge = {
  id: 'desafio-1', category: 'Outros', targetPct: 20, baselineCents: 10000,
  deadlineDays: 30, startDate: '2025-01-01', endDate: '2025-01-31',
  xp: 0, status: 'active', schemaVersion: 1,
};

function allTransactions(value: number, date = '2025-01-15'): Transaction[] {
  return [{ id: 'despesa-1', category: 'Outros', type: 'saida', date, description: 'Despesa fictícia',
    schemaVersion: 2, value_cents: toCentavos(value) }];
}

function challengeStore(challenge: Challenge) {
  mockStore.useChallenges.mockReturnValue({ challenges: [challenge], loading: false,
    createChallenge: vi.fn(), updateXP: mockStore.updateXP, deleteChallenge: vi.fn() });
}

describe('Resultado do Desafio de Economia', () => {
  beforeEach(() => { vi.clearAllMocks(); mockStore.updateXP.mockResolvedValue(undefined); });

  it('grava vitória com XP em uma só atualização e não repete em novo render', async () => {
    challengeStore(expired);
    const first = render(<EconomyChallengeWidget uid="uid-sintetico" transactions={allTransactions(70)} />);
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenCalledWith('desafio-1', 500, 'won'));
    first.rerender(<EconomyChallengeWidget uid="uid-sintetico" transactions={allTransactions(70)} />);
    expect(mockStore.updateXP).toHaveBeenCalledTimes(1);
  });

  it('encerra sem reduzir XP já confirmado se a meta não foi alcançada', async () => {
    challengeStore({ ...expired, xp: 200 });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={allTransactions(110)} />);
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenCalledWith('desafio-1', 200, 'lost'));
    expect(mockStore.updateXP).toHaveBeenCalledTimes(1);
  });

  it('aguarda a gravação de um marco pendente antes de salvar o resultado', async () => {
    const future = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    let releaseMilestone!: () => void;
    mockStore.updateXP.mockImplementationOnce(() => new Promise<void>(resolve => { releaseMilestone = resolve; }));
    challengeStore({ ...expired, endDate: future });
    const card = render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenCalledWith('desafio-1', 200, 'active'));

    challengeStore(expired);
    card.rerender(<EconomyChallengeWidget uid="uid-sintetico" transactions={allTransactions(110)} />);
    expect(mockStore.updateXP).toHaveBeenCalledTimes(1);
    releaseMilestone();
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenNthCalledWith(2, 'desafio-1', 200, 'lost'));
    expect(mockStore.updateXP).toHaveBeenCalledTimes(2);
  });

  it('não altera um desafio já encerrado, mesmo que o extrato mude', () => {
    challengeStore({ ...expired, status: 'lost', xp: 0 });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    expect(screen.getByText('❌ Prazo encerrado')).toBeInTheDocument();
    expect(mockStore.updateXP).not.toHaveBeenCalled();
  });

  it('mantém a conquista provisória antes do fim da janela', async () => {
    const start = new Date(Date.now() - 10 * 86400000).toISOString().slice(0, 10);
    const end = new Date(Date.now() + 10 * 86400000).toISOString().slice(0, 10);
    challengeStore({ ...expired, startDate: start, endDate: end });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenCalledWith('desafio-1', 200, 'active'));
    expect(mockStore.updateXP).toHaveBeenCalledTimes(1);
    expect(screen.getByText(/resultado final após o prazo/i)).toBeInTheDocument();
  });
});

describe('prazo civil no Desafio de Economia', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockStore.updateXP.mockResolvedValue(undefined);
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
  });
  afterEach(() => vi.useRealTimers());

  it('não grava resultado final à noite no último dia local', () => {
    challengeStore({ ...expired, startDate: '2026-12-03', endDate: '2026-12-10', xp: 200 });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    expect(screen.getByText(/0 dias restantes/)).toBeInTheDocument();
    expect(mockStore.updateXP).not.toHaveBeenCalled();
  });

  it('grava o resultado no primeiro dia seguinte sem mudar o XP final', async () => {
    vi.setSystemTime(new Date(2026, 11, 11));
    challengeStore({ ...expired, startDate: '2026-12-03', endDate: '2026-12-10', xp: 200 });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    await waitFor(() => expect(mockStore.updateXP).toHaveBeenCalledWith('desafio-1', 500, 'won'));
    expect(mockStore.updateXP).toHaveBeenCalledTimes(1);
  });

  it('mostra um dia restante na véspera mesmo quando o UTC já virou', () => {
    challengeStore({ ...expired, startDate: '2026-12-04', endDate: '2026-12-11', xp: 200 });
    render(<EconomyChallengeWidget uid="uid-sintetico" transactions={[]} />);
    expect(screen.getByText(/1 dias restantes/)).toBeInTheDocument();
    expect(mockStore.updateXP).not.toHaveBeenCalled();
  });
});
