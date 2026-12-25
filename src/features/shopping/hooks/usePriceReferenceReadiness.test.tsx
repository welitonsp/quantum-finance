import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { usePriceObservations } from './usePriceObservations';

const { table } = vi.hoisted(() => ({ table: vi.fn() }));
vi.mock('../../../hooks/supabase/useSupabaseTable', () => ({ useSupabaseTable: table }));

describe('disponibilidade de referência do histórico de preços', () => {
  it('não usa histórico enquanto carrega ou se a leitura falhou', () => {
    const fixture = { items: [], loading: false, error: null, refresh: vi.fn() };
    table.mockReturnValue({ ...fixture, loading: true });
    const { result, rerender } = renderHook(() => usePriceObservations('ficticio'));
    expect(result.current.referenceReady).toBe(false);
    table.mockReturnValue({ ...fixture, error: new Error('falha fictícia de leitura') });
    rerender();
    expect(result.current.referenceReady).toBe(false);
    table.mockReturnValue(fixture);
    rerender();
    expect(result.current.referenceReady).toBe(true);
  });
});
