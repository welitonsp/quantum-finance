import { act, render, renderHook, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import VersionNewsCard from './VersionNewsCard';
import { useVersionNews } from './useVersionNews';
import { RELEASE_NOTES } from './releaseNotes';

beforeEach(() => localStorage.clear());

describe('useVersionNews', () => {
  it('avisa quem já usava o app e para depois de visto', () => {
    localStorage.setItem('quantum_sidebar_collapsed', 'false');
    const { result } = renderHook(() => useVersionNews());
    expect(result.current.news).toEqual({ since: null });
    act(() => result.current.markSeen());
    expect(result.current.news).toBeNull();
    expect(renderHook(() => useVersionNews()).result.current.news).toBeNull();
  });

  it('avisa de novo quando a versão muda', () => {
    localStorage.setItem('qf:versao:vista', JSON.stringify('1.0.0'));
    expect(renderHook(() => useVersionNews()).result.current.news).toEqual({ since: '1.0.0' });
  });

  it('não avisa em aparelho novo', () => {
    expect(renderHook(() => useVersionNews()).result.current.news).toBeNull();
    expect(JSON.parse(localStorage.getItem('qf:versao:vista')!)).toBe(__APP_VERSION__);
  });
});

describe('VersionNewsCard', () => {
  it('lista só o que mudou desde a última versão vista', () => {
    const [latest, previous] = RELEASE_NOTES;
    const onOpen = vi.fn();
    render(<VersionNewsCard since={previous!.version} onOpen={onOpen} onDismiss={vi.fn()} />);
    expect(screen.getByRole('heading')).toHaveTextContent(__APP_VERSION__);
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(screen.getByRole('listitem')).toHaveTextContent(latest!.title);
    screen.getByRole('button', { name: 'Ver novidades' }).click();
    expect(onOpen).toHaveBeenCalledOnce();
  });
});
