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
  it('rótulos não quebram linha e a lista rola na horizontal no celular', () => {
    render(<Harness />);
    const list = screen.getByRole('tablist');
    expect(list.className).toContain('overflow-x-auto');
    for (const tab of screen.getAllByRole('tab')) {
      expect(tab.className).toContain('whitespace-nowrap');
      expect(tab.className).toContain('shrink-0');
    }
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
