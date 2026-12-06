import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const useSupabaseAuth = vi.hoisted(() => vi.fn());

vi.mock('../useSupabaseAuth', () => ({ useSupabaseAuth }));
vi.mock('../../../features/settings/MfaPanelSupabase', () => ({
  default: () => <div>painel MFA</div>,
}));
vi.mock('react-hot-toast', () => ({
  default: { success: vi.fn(), error: vi.fn() },
  Toaster: () => <div data-testid="toast-region" />,
}));

import SupabaseAuthGate from '../SupabaseAuthGate';

describe('SupabaseAuthGate', () => {
  it('mantém a região de avisos montada durante a inscrição MFA obrigatória', () => {
    useSupabaseAuth.mockReturnValue({
      ready: true,
      stage: 'needs_enrollment',
      appUser: null,
      login: vi.fn(),
      loginWithEmail: vi.fn(),
      signUpWithEmail: vi.fn(),
      submitMfaCode: vi.fn(),
      cancelMfa: vi.fn(),
      logout: vi.fn(),
    });

    render(<SupabaseAuthGate>{() => <div>aplicativo</div>}</SupabaseAuthGate>);

    expect(screen.getByText('painel MFA')).toBeInTheDocument();
    expect(screen.getByTestId('toast-region')).toBeInTheDocument();
    expect(screen.queryByText('aplicativo')).not.toBeInTheDocument();
  });
});
