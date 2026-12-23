import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import MobileDisclosure from './MobileDisclosure';

describe('MobileDisclosure', () => {
  it('começa fechado no celular, abre pelo cabeçalho e segue visível em telas maiores', () => {
    render(<MobileDisclosure title="Auditoria" summary="Quem mudou o quê"><p>Conteúdo</p></MobileDisclosure>);
    const toggle = screen.getByRole('button', { name: 'Mostrar Auditoria' });
    const content = document.getElementById(toggle.getAttribute('aria-controls')!)!;
    expect(toggle).toHaveAttribute('aria-expanded', 'false');
    expect(content).toHaveClass('hidden', 'sm:block');
    expect(screen.getByText('Quem mudou o quê')).toBeInTheDocument();

    fireEvent.click(toggle);
    expect(screen.getByRole('button', { name: 'Ocultar Auditoria' })).toHaveAttribute('aria-expanded', 'true');
    expect(content).not.toHaveClass('hidden');
    expect(screen.queryByText('Quem mudou o quê')).not.toBeInTheDocument();
  });
});
