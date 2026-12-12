import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePriceObservations } from './usePriceObservations';
import { usePriceObservationsSupabase } from './usePriceObservationsSupabase';

const listeners = vi.hoisted(() => ({
  next: undefined as ((snapshot: { docs: never[] }) => void) | undefined,
  error: undefined as ((error: Error) => void) | undefined,
  stop: vi.fn(),
  table: vi.fn(),
}));
vi.mock('../../../shared/config/backend', () => ({ DATA_BACKEND: 'firebase' }));
vi.mock('../../../shared/api/firebase/index', () => ({ db: {}, functions: {} }));
vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => { throw new Error('Sem acesso real'); } }));
vi.mock('../../../shared/lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));
vi.mock('../../../hooks/supabase/useAccountsSupabase', () => ({ centsFromBigint: vi.fn() }));
vi.mock('../../../hooks/supabase/useSupabaseTable', () => ({ useSupabaseTable: listeners.table }));
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('firebase/firestore', () => ({
  collection: vi.fn(), orderBy: vi.fn(), limit: vi.fn(), query: vi.fn(),
  onSnapshot: (_query: unknown, next: NonNullable<typeof listeners.next>, error: NonNullable<typeof listeners.error>) => {
    listeners.next = next;
    listeners.error = error;
    return listeners.stop;
  },
}));

describe('disponibilidade de referência do histórico de preços', () => {
  it('ignora sessão antiga e retira disponibilidade quando o snapshot atual falha', () => {
    const { result, rerender } = renderHook(({ uid }) => usePriceObservations(uid), { initialProps: { uid: 'ficticio-a' } });
    expect(result.current.referenceReady).toBe(false);
    const first = listeners.next!;
    act(() => first({ docs: [] }));
    expect(result.current.referenceReady).toBe(true);
    rerender({ uid: 'ficticio-b' });
    expect(result.current.referenceReady).toBe(false);
    act(() => first({ docs: [] }));
    expect(result.current.referenceReady).toBe(false);
    act(() => listeners.next!({ docs: [] }));
    expect(result.current.referenceReady).toBe(true);
    act(() => listeners.error!(new Error('falha fictícia de leitura')));
    expect(result.current.referenceReady).toBe(false);
  });

  it('não usa histórico do Supabase enquanto carrega ou se a leitura falhou', () => {
    const fixture = { items: [], loading: false, error: null, refresh: vi.fn() };
    listeners.table.mockReturnValue({ ...fixture, loading: true });
    const { result, rerender } = renderHook(() => usePriceObservationsSupabase('ficticio'));
    expect(result.current.referenceReady).toBe(false);
    listeners.table.mockReturnValue({ ...fixture, error: new Error('falha fictícia de leitura') });
    rerender();
    expect(result.current.referenceReady).toBe(false);
    listeners.table.mockReturnValue(fixture);
    rerender();
    expect(result.current.referenceReady).toBe(true);
  });
});
