import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import VersionPanel from './VersionPanel';
import { RELEASE_NOTES } from './releaseNotes';
import { checkPublishedVersion, updateApp } from './publishedVersion';
import { compareVersions, follows, latestVersion, nextVersions } from './versionNumber';

const answer = (body: unknown, ok = true) => vi.fn().mockResolvedValue({ ok, json: async () => body }) as unknown as typeof fetch;

afterEach(() => vi.unstubAllGlobals());

describe('numeração', () => {
  it('ordena por número, não por texto', () => {
    expect(compareVersions('1.10.0', '1.9.0')).toBeGreaterThan(0);
    expect(latestVersion(['1.9.0', '1.10.0', '1.2.7'])).toBe('1.10.0');
  });

  it('aceita só o número seguinte', () => {
    expect(nextVersions('1.4.2')).toEqual({ fix: '1.4.3', feature: '1.5.0', major: '2.0.0' });
    expect(follows('1.4.2', '1.6.0')).toBe(false);
    expect(() => compareVersions('1.4', '1.4.0')).toThrow();
  });
});

describe('notas de versão', () => {
  it('têm números em sequência e datas em ordem', () => {
    const notes = [...RELEASE_NOTES].reverse();
    notes.slice(1).forEach((note, i) => {
      const previous = notes[i]!;
      expect(follows(previous.version, note.version), `${note.version} não vem depois de ${previous.version}`).toBe(true);
      expect(note.date >= previous.date, `data da ${note.version}`).toBe(true);
    });
  });

  it('a versão do app é a da nota mais nova', () => {
    expect(__APP_VERSION__).toBe(RELEASE_NOTES[0]!.version);
  });
});

describe('versão publicada', () => {
  const open = { version: '1.5.0', commit: 'abc1234' };

  it('reconhece a mais recente e a desatualizada', async () => {
    expect(await checkPublishedVersion(open, answer(open))).toBe('current');
    expect(await checkPublishedVersion(open, answer({ version: '1.6.0', commit: 'def5678' }))).toBe('outdated');
    expect(await checkPublishedVersion(open, answer({ version: '1.5.0', commit: 'def5678' }))).toBe('outdated');
  });

  it('não afirma nada quando a conferência falha', async () => {
    expect(await checkPublishedVersion(open, answer({}, false))).toBe('unknown');
    expect(await checkPublishedVersion(open, answer({ outra: 1 }))).toBe('unknown');
    expect(await checkPublishedVersion(open, vi.fn().mockRejectedValue(new Error('sem rede')))).toBe('unknown');
  });

  it('espera o service worker novo assumir antes de recarregar', async () => {
    const reload = vi.fn();
    let swap = () => {};
    const sw = {
      getRegistration: async () => ({ update: async () => undefined, installing: {}, waiting: null }),
      addEventListener: (_: string, listener: () => void) => { swap = listener; },
    } as unknown as ServiceWorkerContainer;
    const done = updateApp(sw, reload);
    await new Promise(resolve => setTimeout(resolve, 0));
    expect(reload).not.toHaveBeenCalled();
    swap();
    await done;
    expect(reload).toHaveBeenCalledOnce();
  });

  it('recarrega mesmo sem service worker', async () => {
    const reload = vi.fn();
    await updateApp(undefined, reload);
    expect(reload).toHaveBeenCalledOnce();
  });
});

describe('VersionPanel', () => {
  it('mostra a versão, quem fez cada mudança e as anteriores', async () => {
    vi.stubGlobal('fetch', answer({ version: __APP_VERSION__, commit: __APP_COMMIT__ }));
    render(<VersionPanel />);
    expect(screen.getByTestId('app-version')).toHaveTextContent(__APP_VERSION__);
    expect(await screen.findByText('É a mais recente')).toBeInTheDocument();
    expect(screen.queryByText(/Banco novo e gratuito/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /versões anteriores/ }));
    expect(screen.getByText(/Banco novo e gratuito/)).toBeInTheDocument();
  });

  it('oferece atualizar quando há versão mais nova', async () => {
    vi.stubGlobal('fetch', answer({ version: '99.0.0', commit: 'zzz' }));
    render(<VersionPanel />);
    expect(await screen.findByRole('button', { name: 'Atualizar agora' })).toBeInTheDocument();
  });
});
