import { describe, expect, it, vi } from 'vitest';
import { installChunkReloadHandler, installServiceWorkerUpdateReload, installUpdateCheck, isChunkLoadError, reloadOnceForChunkError } from './chunkReload';

function fakeWindow() {
  const store = new Map<string, string>();
  return {
    location: { reload: vi.fn() } as unknown as Location,
    sessionStorage: {
      getItem: (k: string) => store.get(k) ?? null,
      setItem: (k: string, v: string) => void store.set(k, v),
    } as unknown as Storage,
  };
}

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: https://x/assets/Page-abc.js',
    'error loading dynamically imported module',
    'Importing a module script failed.',
    'Unable to preload CSS for /assets/a.css',
  ])('reconhece "%s"', (msg) => {
    expect(isChunkLoadError(new TypeError(msg))).toBe(true);
  });

  it('reconhece ChunkLoadError pelo nome', () => {
    const e = new Error('x');
    e.name = 'ChunkLoadError';
    expect(isChunkLoadError(e)).toBe(true);
  });

  it('não confunde erro comum com erro de chunk', () => {
    expect(isChunkLoadError(new Error('kaboom'))).toBe(false);
    expect(isChunkLoadError(null)).toBe(false);
  });
});

describe('reloadOnceForChunkError', () => {
  it('recarrega na primeira vez e não repete dentro de 30 s', () => {
    const win = fakeWindow();
    expect(reloadOnceForChunkError(win, 1_000_000)).toBe(true);
    expect(reloadOnceForChunkError(win, 1_010_000)).toBe(false);
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('volta a recarregar depois da janela de 30 s', () => {
    const win = fakeWindow();
    reloadOnceForChunkError(win, 1_000_000);
    expect(reloadOnceForChunkError(win, 1_031_000)).toBe(true);
    expect(win.location.reload).toHaveBeenCalledTimes(2);
  });
});

describe('installChunkReloadHandler', () => {
  it('trata vite:preloadError recarregando e impedindo o erro de subir', () => {
    const reload = vi.fn();
    const target = new EventTarget();
    const win = Object.assign(target, {
      location: { reload },
      sessionStorage: fakeWindow().sessionStorage,
    }) as unknown as Window;
    installChunkReloadHandler(win);
    const event = new Event('vite:preloadError', { cancelable: true });
    win.dispatchEvent(event);
    expect(reload).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });
});

describe('installServiceWorkerUpdateReload', () => {
  function swWindow(controller: unknown) {
    const listeners: Record<string, () => void> = {};
    const win = {
      ...fakeWindow(),
      navigator: {
        serviceWorker: {
          controller,
          addEventListener: (type: string, fn: () => void) => { listeners[type] = fn; },
        },
      },
    };
    return { win, listeners };
  }

  it('versão nova assume a página: recarrega uma vez só', () => {
    const { win, listeners } = swWindow({});
    installServiceWorkerUpdateReload(vi.fn(), win as never);
    listeners.controllerchange!();
    listeners.controllerchange!();
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('com o app em uso, avisa em vez de recarregar', () => {
    const { win, listeners } = swWindow({});
    const onReady = vi.fn();
    let time = 0;
    installServiceWorkerUpdateReload(onReady, win as never, () => time);
    time = 60_000;
    listeners.controllerchange!();
    expect(win.location.reload).not.toHaveBeenCalled();
    (onReady.mock.calls[0]![0] as () => void)();
    expect(win.location.reload).toHaveBeenCalledTimes(1);
  });

  it('primeira instalação (sem controlador) não recarrega', () => {
    const { win, listeners } = swWindow(null);
    installServiceWorkerUpdateReload(vi.fn(), win as never);
    expect(listeners.controllerchange).toBeUndefined();
    expect(win.location.reload).not.toHaveBeenCalled();
  });

  it('navegador sem service worker não quebra', () => {
    const win = { ...fakeWindow(), navigator: {} };
    expect(() => installServiceWorkerUpdateReload(vi.fn(), win as never)).not.toThrow();
  });
});

describe('installUpdateCheck', () => {
  it('procura versão nova ao voltar o foco para a janela', async () => {
    const update = vi.fn().mockResolvedValue(undefined);
    const view = new EventTarget();
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible', defaultView: view });
    installUpdateCheck(doc as never, { getRegistration: () => Promise.resolve({ update }) } as never);
    view.dispatchEvent(new Event('focus'));
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
  });

  it('procura versão nova ao voltar para o app e a cada 30 minutos', async () => {
    vi.useFakeTimers();
    const update = vi.fn().mockResolvedValue(undefined);
    const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
    installUpdateCheck(doc as never, { getRegistration: () => Promise.resolve({ update }) } as never);
    doc.dispatchEvent(new Event('visibilitychange'));
    await vi.advanceTimersByTimeAsync(0);
    expect(update).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'hidden';
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(update).toHaveBeenCalledTimes(1);
    doc.visibilityState = 'visible';
    await vi.advanceTimersByTimeAsync(30 * 60_000);
    expect(update).toHaveBeenCalledTimes(2);
    vi.useRealTimers();
  });
});
