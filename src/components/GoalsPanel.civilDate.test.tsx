import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import GoalsPanel from './GoalsPanel';
import type { SavingsGoal } from '../shared/types/transaction';
import type { Centavos } from '../shared/types/money';

const { store } = vi.hoisted(() => ({ store: vi.fn() }));
vi.mock('../hooks/useGoals', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../hooks/useGoals')>();
  return {
    ...actual,
    useGoals: () => ({ goals: (store() as SavingsGoal[]).map((g) => actual.enrichGoal(g)), loading: false }),
  };
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  store.mockReset();
});

describe('prazo no painel de metas', () => {
  it.each([
    ['2026-12-09', 'Prazo expirado'],
    ['2026-12-10', 'Prazo hoje!'],
    ['2026-12-11', '1 dia restante'],
  ])('exibe o dia civil correto para %s', (deadline, label) => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
    store.mockReturnValue([{
      id: 'meta-ficticia',
      name: 'Meta fictícia',
      targetCents: 100000 as Centavos,
      currentCents: 20000 as Centavos,
      deadline,
    } satisfies SavingsGoal]);
    render(<GoalsPanel uid="pessoa-ficticia" />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('não anuncia vencimento para meta sem prazo', () => {
    store.mockReturnValue([{
      id: 'meta-ficticia',
      name: 'Meta sem prazo',
      targetCents: 100000 as Centavos,
      currentCents: 20000 as Centavos,
      deadline: null,
    } satisfies SavingsGoal]);
    render(<GoalsPanel uid="pessoa-ficticia" />);
    expect(screen.getByText('Meta sem prazo')).toBeInTheDocument();
    expect(screen.queryByText(/Prazo hoje!|Prazo expirado|dias? restantes?/)).not.toBeInTheDocument();
  });
});
