import { act, renderHook } from '@testing-library/react';
import { useCallback, useState } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AUTO_LOAD_RETRY_MS, useAutoLoadFullHistory, type AutoLoadFullHistoryParams } from './useAutoLoadFullHistory';

const base = (over: Partial<AutoLoadFullHistoryParams> = {}): AutoLoadFullHistoryParams => ({
  uid: 'u1', enabled: true, hasMore: true, isLoadingMore: false, failures: 0,
  loadMore: vi.fn(() => Promise.resolve()), ...over,
});

describe('useAutoLoadFullHistory', () => {
  it('carrega a próxima página sozinho quando o histórico está parcial', () => {
    const p = base();
    renderHook(() => useAutoLoadFullHistory(p));
    expect(p.loadMore).toHaveBeenCalledTimes(1);
  });

  it('não carrega quando o histórico já está completo, desligado ou carregando', () => {
    for (const over of [{ hasMore: false }, { enabled: false }, { isLoadingMore: true }, { uid: '' }]) {
      const p = base(over);
      renderHook(() => useAutoLoadFullHistory(p));
      expect(p.loadMore).not.toHaveBeenCalled();
    }
  });

  it('segue página a página até acabar', () => {
    const loadMore = vi.fn(() => Promise.resolve());
    const { rerender } = renderHook((props: AutoLoadFullHistoryParams) => useAutoLoadFullHistory(props), {
      initialProps: base({ loadMore }),
    });
    rerender(base({ loadMore, isLoadingMore: true }));
    rerender(base({ loadMore, isLoadingMore: false }));
    expect(loadMore).toHaveBeenCalledTimes(2);
    rerender(base({ loadMore, isLoadingMore: true }));
    rerender(base({ loadMore, isLoadingMore: false, hasMore: false }));
    expect(loadMore).toHaveBeenCalledTimes(2);
  });

  it('para no teto de páginas', () => {
    const loadMore = vi.fn(() => Promise.resolve());
    const { rerender } = renderHook((props: AutoLoadFullHistoryParams) => useAutoLoadFullHistory(props), {
      initialProps: base({ loadMore, maxPages: 3 }),
    });
    for (let i = 0; i < 10; i++) {
      rerender(base({ loadMore, maxPages: 3, isLoadingMore: true }));
      rerender(base({ loadMore, maxPages: 3, isLoadingMore: false }));
    }
    expect(loadMore).toHaveBeenCalledTimes(3);
  });

  describe('página que falha', () => {
    afterEach(() => { vi.useRealTimers(); });

    /** Carga de verdade: `down` diz se a rede está fora. */
    function setup() {
      vi.useFakeTimers();
      const net = { down: true, calls: 0 };
      const hook = renderHook(() => {
        const [isLoadingMore, setLoading] = useState(false);
        const [failures, setFailures] = useState(0);
        const [left, setLeft] = useState(3);
        const loadMore = useCallback(async () => {
          net.calls += 1; setLoading(true);
          await Promise.resolve();
          if (net.down) setFailures(n => n + 1); else { setFailures(0); setLeft(n => n - 1); }
          setLoading(false);
        }, []);
        useAutoLoadFullHistory(base({ loadMore, isLoadingMore, failures, hasMore: left > 0 }));
        return left;
      });
      const pass = (ms: number) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
      return { net, hook, pass };
    }

    it('espera antes de pedir de novo, para depois de três vezes e volta com a conexão', async () => {
      const { net, hook, pass } = setup();
      await pass(100);
      expect(net.calls).toBe(1);
      for (const [i, wait] of AUTO_LOAD_RETRY_MS.entries()) {
        await pass(wait);
        expect(net.calls).toBe(i + 2);
      }
      await pass(600_000);
      expect(net.calls).toBe(4);
      net.down = false;
      await act(async () => { window.dispatchEvent(new Event('online')); });
      await pass(100);
      expect(hook.result.current).toBe(0);
      expect(net.calls).toBe(7);
    });
  });

  it('recomeça a contagem quando o usuário muda', () => {
    const loadMore = vi.fn(() => Promise.resolve());
    const { rerender } = renderHook((props: AutoLoadFullHistoryParams) => useAutoLoadFullHistory(props), {
      initialProps: base({ loadMore, maxPages: 1 }),
    });
    rerender(base({ loadMore, maxPages: 1, isLoadingMore: true }));
    rerender(base({ loadMore, maxPages: 1 }));
    expect(loadMore).toHaveBeenCalledTimes(1);
    rerender(base({ loadMore, maxPages: 1, uid: 'u2' }));
    expect(loadMore).toHaveBeenCalledTimes(2);
  });
});
