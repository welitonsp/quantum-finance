// src/components/CommandPalette.test.tsx
// Foco do input da paleta ⌘K ao abrir (inclusive no primeiro carregamento lazy).
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../contexts/PrivacyContext', () => ({
  usePrivacy: () => ({ isPrivacyMode: false, togglePrivacy: vi.fn() }),
}));

const setCurrentPage = vi.hoisted(() => vi.fn());
vi.mock('../contexts/NavigationContext', () => ({
  useNavigation: () => ({ currentPage: 'dashboard', setCurrentPage }),
}));


import CommandPalette from './CommandPalette';

describe('CommandPalette — foco do input ao abrir', () => {
  beforeEach(() => {
    // jsdom não implementa scrollIntoView (usado na navegação por setas).
    Element.prototype.scrollIntoView = vi.fn();
  });

  it('input recebe foco quando a paleta abre', async () => {
    const { rerender } = render(<CommandPalette onNewTransaction={vi.fn()} isOpen={false} onClose={vi.fn()} />);
    expect(screen.queryByRole('searchbox')).toBeNull();

    rerender(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    const input = screen.getByRole('searchbox', { name: 'Paleta de Comandos' });
    await waitFor(() => expect(input).toHaveFocus());
  });

  it('input tem foco quando já monta aberta (carregamento lazy com isOpen=true)', async () => {
    render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    await waitFor(() => expect(screen.getByRole('searchbox')).toHaveFocus());
  });

  it('consome Escape na busca e não o entrega ao formulário que está por trás', () => {
    const onClose = vi.fn();
    const behind = vi.fn();
    window.addEventListener('keydown', behind);
    try {
      render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={onClose} />);
      const input = screen.getByRole('searchbox', { name: 'Paleta de Comandos' });
      fireEvent.change(input, { target: { value: 'Nova Transação' } });
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(input).toHaveValue('');
      expect(onClose).not.toHaveBeenCalled();
      fireEvent.keyDown(input, { key: 'Escape' });
      expect(onClose).toHaveBeenCalledExactlyOnceWith();
      expect(behind).not.toHaveBeenCalled();
    } finally {
      window.removeEventListener('keydown', behind);
    }
  });

  it('Enter abre o primeiro resultado mesmo com o cursor parado sobre a lista', () => {
    setCurrentPage.mockClear();
    render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    const options = screen.getAllByRole('option');
    fireEvent.mouseEnter(options[5]!);
    expect(options[0]).toHaveAttribute('aria-selected', 'true');
    fireEvent.mouseMove(options[5]!);
    expect(options[5]).toHaveAttribute('aria-selected', 'true');

    const input = screen.getByRole('searchbox', { name: 'Paleta de Comandos' });
    fireEvent.change(input, { target: { value: 'Cofre & Governança' } });
    fireEvent.keyDown(input, { key: 'Enter' });
    expect(setCurrentPage).toHaveBeenCalledExactlyOnceWith('cofre');
  });

  it('limpa rAF e timeout ao desmontar', () => {
    const cancelSpy = vi.spyOn(window, 'cancelAnimationFrame');
    const clearSpy  = vi.spyOn(window, 'clearTimeout');
    const { unmount } = render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    unmount();
    expect(cancelSpy).toHaveBeenCalled();
    expect(clearSpy).toHaveBeenCalled();
    cancelSpy.mockRestore();
    clearSpy.mockRestore();
  });
});

describe('CommandPalette — só comandos que funcionam, dentro da tela', () => {
  beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });

  it('não oferece comandos que ainda não existem', () => {
    render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    expect(screen.queryByText(/em breve/i)).not.toBeInTheDocument();
    expect(screen.queryByText('Qual hábito está me matando?')).not.toBeInTheDocument();
    expect(screen.getAllByRole('option')[0]).toHaveTextContent('Nova Transação');
  });

  // O framer-motion anula translate por classe; centralizar assim tirava metade da paleta da tela.
  it('centraliza sem depender de translate', () => {
    render(<CommandPalette onNewTransaction={vi.fn()} isOpen onClose={vi.fn()} />);
    const dialog = screen.getByRole('dialog', { name: 'Palete de Comandos' });
    expect(dialog.className).not.toContain('translate-x');
    expect(dialog).toHaveClass('inset-x-0', 'mx-auto');
  });
});
