import { act, renderHook, waitFor } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useRhnetReader } from './useRhnetReader';
import { useAnnualSheet } from '../ir/useAnnualSheet';

const read = vi.hoisted(() => vi.fn());
vi.mock('./readRhnetPayslip', () => ({ readRhnetDocument: read, RhnetReadError: class extends Error {} }));

const file = new File(['teste'], 'ficticio.pdf');
const annual = { kind: 'annual', preview: { year: '2026' } };

describe('Leitura local de folhas do RHNet', () => {
  it('ignora uma leitura antiga que termina depois da nova', async () => {
    let finish!: (value: unknown) => void;
    const pending = new Promise(resolve => { finish = resolve; });
    read.mockReturnValueOnce(pending).mockResolvedValueOnce(annual);
    const { result } = renderHook(useRhnetReader);
    let first!: Promise<void>;
    act(() => { first = result.current.readFile(file); });
    await waitFor(() => expect(read).toHaveBeenCalledWith(file));
    await act(async () => { await result.current.readFile(file); });
    await act(async () => { finish({ kind: 'monthly' }); await first; });
    expect(result.current.state).toEqual({ type: 'ready', document: annual });
  });

  it('mantém o estado limpo quando a leitura cancelada falha', async () => {
    let fail!: (error: Error) => void;
    read.mockClear().mockReturnValueOnce(new Promise((_, reject) => { fail = reject; }));
    const { result } = renderHook(useRhnetReader);
    let pending!: Promise<void>;
    act(() => { pending = result.current.readFile(file); });
    await waitFor(() => expect(read).toHaveBeenCalledOnce());
    act(() => result.current.clear());
    await act(async () => { fail(new Error('falha tardia')); await pending; });
    expect(result.current.state.type).toBe('idle');
  });

  it('aceita para revisão no IR apenas a ficha do ano solicitado', async () => {
    read.mockResolvedValueOnce({ kind: 'monthly' }).mockResolvedValueOnce(annual).mockResolvedValueOnce(annual);
    const { result } = renderHook(useAnnualSheet);
    act(() => result.current.importSheet(file, 2026));
    await waitFor(() => expect(result.current.sheet).toMatchObject({ type: 'error', message: expect.stringContaining('mensal') }));
    act(() => result.current.importSheet(file, 2025));
    await waitFor(() => expect(result.current.sheet).toMatchObject({ type: 'error', message: expect.stringContaining('2025') }));
    act(() => result.current.importSheet(file, 2026));
    await waitFor(() => expect(result.current.sheet).toEqual({ type: 'review', payroll: annual.preview }));
  });
});
