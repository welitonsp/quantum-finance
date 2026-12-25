import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import toast from 'react-hot-toast';
import { beforeEach, expect, it, vi } from 'vitest';

const signOutOtherSessions = vi.hoisted(() => vi.fn());
vi.mock('../../shared/api/supabase/auth', () => ({ signOutOtherSessions, MFA_MAX_AGE_DAYS: 30 }));
vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

import OtherSessionsPanel from './OtherSessionsPanel';

beforeEach(() => vi.clearAllMocks());

it('encerra os outros aparelhos e confirma', async () => {
  signOutOtherSessions.mockResolvedValue(undefined);
  render(<OtherSessionsPanel />);
  fireEvent.click(screen.getByRole('button', { name: 'Sair dos outros aparelhos' }));
  await waitFor(() => expect(toast.success).toHaveBeenCalledOnce());
  expect(signOutOtherSessions).toHaveBeenCalledOnce();
});

it('avisa quando não consegue e libera nova tentativa', async () => {
  signOutOtherSessions.mockRejectedValue(new Error('sign_out_failed'));
  render(<OtherSessionsPanel />);
  fireEvent.click(screen.getByRole('button'));
  await waitFor(() => expect(toast.error).toHaveBeenCalledOnce());
  expect(screen.getByRole('button')).toBeEnabled();
});
