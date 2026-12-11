import React from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import PurchaseSimulator from './PurchaseSimulator';

const ANIM_PROPS = new Set([
  'initial', 'animate', 'exit', 'transition', 'whileHover', 'whileTap', 'whileInView', 'layout', 'variants', 'drag',
]);
vi.mock('framer-motion', () => ({
  AnimatePresence: ({ children }: { children: React.ReactNode }) =>
    React.createElement(React.Fragment, null, children),
  motion: new Proxy(
    {},
    {
      get: (_t, tag: string) =>
        ({ children, ...props }: { children?: React.ReactNode } & Record<string, unknown>) => {
          const rest: Record<string, unknown> = {};
          for (const k of Object.keys(props)) if (!ANIM_PROPS.has(k)) rest[k] = props[k];
          return React.createElement(tag, rest, children);
        },
    },
  ),
}));

vi.mock('../../contexts/PrivacyContext', () => ({
  usePrivacy: () => ({ isPrivacyMode: false }),
}));
vi.mock('../../hooks/useAgentAction', () => ({
  useAgentAction: () => ({ status: 'idle', error: null, runAction: vi.fn(), reset: vi.fn() }),
}));
vi.mock('../ai-agent/ActionConfirmationSheet', () => ({
  ActionConfirmationSheet: () => null,
}));

const simulator = () => <PurchaseSimulator transactions={[]} balances={null} />;
const dateField = () => screen.getByLabelText('Data da compra');
const simulateWithClosingDay11 = () => {
  fireEvent.change(screen.getByLabelText('Dia de fechamento'), { target: { value: '11' } });
  fireEvent.change(screen.getByLabelText('Valor da compra (R$)'), { target: { value: '120' } });
};

describe('Simulador de Compra — data civil', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 11, 10, 22, 30));
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('preenche a data do aparelho ao abrir à noite', () => {
    render(simulator());
    expect(dateField()).toHaveValue('2026-12-10');
  });

  it('atribui a compra anterior ao fechamento à fatura do próprio mês', async () => {
    render(simulator());
    simulateWithClosingDay11();
    expect(await screen.findByText('Dez/2026')).toBeInTheDocument();
    expect(screen.queryByText('Jan/2027')).not.toBeInTheDocument();
  });

  it('usa a data editada e a preserva ao renderizar novamente', async () => {
    const view = render(simulator());
    simulateWithClosingDay11();
    fireEvent.change(dateField(), { target: { value: '2026-12-11' } });
    view.rerender(simulator());
    expect(dateField()).toHaveValue('2026-12-11');
    expect(await screen.findByText('Jan/2027')).toBeInTheDocument();
    expect(screen.queryByText('Dez/2026')).not.toBeInTheDocument();
  });
});
