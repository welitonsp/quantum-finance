import { describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { useState } from 'react';
import { TopTabs } from './TopTabs';

const TABS = [
  { id: 'history', label: 'Movimentações' },
  { id: 'accounts', label: 'Contas' },
  { id: 'recurring', label: 'Despesas Fixas' },
];

function Harness({ onChange }: { onChange?: (id: string) => void }) {
  const [active, setActive] = useState('history');
  return <TopTabs tabs={TABS} activeTab={active} onTabChange={(id) => { setActive(id); onChange?.(id); }} />;
}

describe('TopTabs (layout)', () => {
  it('mostra todas as abas na ordem e mantém só a ativa na sequência de Tab', () => {
    render(<Harness />);
    const [history, accounts, recurring] = screen.getAllByRole('tab');
    expect(history).toHaveAttribute('tabindex', '0');
    expect(accounts).toHaveAttribute('tabindex', '-1');
    expect(recurring).toHaveAttribute('tabindex', '-1');
    expect(history).toHaveAttribute('aria-selected', 'true');
  });

  it('Home e End mudam a seleção e o foco', () => {
    render(<Harness />);
    const history = screen.getByRole('tab', { name: 'Movimentações' });
    const last = screen.getByRole('tab', { name: 'Despesas Fixas' });
    fireEvent.keyDown(history, { key: 'End' });
    expect(last).toHaveFocus();
    expect(last).toHaveAttribute('aria-selected', 'true');
    fireEvent.keyDown(last, { key: 'Home' });
    expect(history).toHaveFocus();
    expect(history).toHaveAttribute('aria-selected', 'true');
  });

  it('seta para a direita troca de aba e leva o foco junto', async () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    const [first] = screen.getAllByRole('tab');
    first!.focus();
    fireEvent.keyDown(first!, { key: 'ArrowRight' });
    expect(onChange).toHaveBeenCalledWith('accounts');
    await new Promise((r) => requestAnimationFrame(() => r(null)));
    expect(document.activeElement?.textContent).toBe('Contas');
    expect(screen.getByRole('tab', { name: 'Contas' }).getAttribute('aria-selected')).toBe('true');
  });

  it('seta para a esquerda na primeira aba vai para a última', () => {
    const onChange = vi.fn();
    render(<Harness onChange={onChange} />);
    fireEvent.keyDown(screen.getAllByRole('tab')[0]!, { key: 'ArrowLeft' });
    expect(onChange).toHaveBeenCalledWith('recurring');
  });
});
