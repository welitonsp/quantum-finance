import { renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useAutoLoadFullHistory, type AutoLoadFullHistoryParams } from './useAutoLoadFullHistory';

const base = (over: Partial<AutoLoadFullHistoryParams> = {}): AutoLoadFullHistoryParams => ({
  uid: 'u1', enabled: true, hasMore: true, isLoadingMore: false,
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

  it('para no teto de páginas se a carga falhar sempre', () => {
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
