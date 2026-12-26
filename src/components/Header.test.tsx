import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('../contexts/PrivacyContext', () => ({ usePrivacy: () => ({ isPrivacyMode: false, togglePrivacy: vi.fn() }) }));
vi.mock('../features/transactions/ImportButton', () => ({ default: () => null }));

import Header from './Header';

const renderHeader = (currentPage: string) => render(
  <Header
    currentPage={currentPage} currentMonth={12} currentYear={2026} handlePrevMonth={vi.fn()} handleNextMonth={vi.fn()}
    nomeMeses={['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez']}
    theme="light" resolvedTheme="light" toggleTheme={vi.fn()} isSidebarCollapsed={false} setIsSidebarCollapsed={vi.fn()}
    isMobileMenuOpen={false} setIsMobileMenuOpen={vi.fn()} isFormOpen={false} setIsFormOpen={vi.fn()}
    user={{ uid: 'u1' }} transactions={[]} handleImport={vi.fn()}
  />,
);

describe('Header — seletor de mês', () => {
  it.each(['dashboard', 'history', 'reports', 'copilot'])('aparece em %s', page => {
    renderHeader(page);
    expect(screen.getByRole('button', { name: 'Mês anterior' })).toBeInTheDocument();
    expect(screen.getByText('Dez')).toBeInTheDocument();
  });

  it.each(['accounts', 'cards', 'debts', 'gemelo', 'simulation', 'purchase-simulator', 'ir', 'shopping', 'calendar', 'cofre'])('não aparece em %s, que não usa o mês', page => {
    renderHeader(page);
    expect(screen.queryByRole('button', { name: 'Mês anterior' })).not.toBeInTheDocument();
  });
});
