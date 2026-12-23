// Bloqueio por inatividade: quem deixa o app parado precisa do código do
// autenticador para voltar. O horário da última ação fica no aparelho e vale
// para todas as abas; recarregar a página não contorna o bloqueio.
import { useCallback, useEffect, useRef, useState } from 'react';

export const IDLE_LIMIT_MS = 30 * 60_000;
const KEY = 'qf:last-activity';
const CHECK_EVERY_MS = 15_000;
const WRITE_EVERY_MS = 5_000;

export function readLastActivity(): number | null {
  try {
    const value = Number(localStorage.getItem(KEY));
    return Number.isSafeInteger(value) && value > 0 ? value : null;
  } catch {
    return null;
  }
}

function writeLastActivity(now: number): void {
  try { localStorage.setItem(KEY, String(now)); } catch { /* armazenamento bloqueado: vale a memória da aba */ }
}

export function clearLastActivity(): void {
  try { localStorage.removeItem(KEY); } catch { /* nada a limpar */ }
}

/** Relógio que voltou no tempo não bloqueia. */
export function isIdle(last: number, now: number, limit = IDLE_LIMIT_MS): boolean {
  return now - last >= limit;
}

/** `freshLogin`: a pessoa acabou de entrar com senha e código nesta página. */
export function useIdleLock(freshLogin: boolean): { locked: boolean; unlock: () => void } {
  const lastRef = useRef(0);
  const [locked, setLocked] = useState(() => {
    const now = Date.now();
    const stored = freshLogin ? null : readLastActivity();
    lastRef.current = stored ?? now;
    if (stored === null) writeLastActivity(now);
    return isIdle(lastRef.current, now);
  });
  const lockedRef = useRef(locked);
  const setLock = useCallback((value: boolean) => {
    lockedRef.current = value;
    setLocked(value);
  }, []);

  useEffect(() => {
    /** Outra aba pode ter registrado uma ação mais recente. */
    const check = () => {
      lastRef.current = Math.max(lastRef.current, readLastActivity() ?? 0);
      const idle = isIdle(lastRef.current, Date.now());
      if (idle !== lockedRef.current) setLock(idle);
      return idle;
    };
    const onActivity = () => {
      // Confere antes de registrar: o primeiro toque na volta não pode renovar o prazo.
      if (lockedRef.current) return;
      const now = Date.now();
      if (now - lastRef.current < WRITE_EVERY_MS) return;
      if (check()) return;
      lastRef.current = now;
      writeLastActivity(now);
    };
    const events = ['pointerdown', 'keydown', 'wheel', 'touchmove'] as const;
    for (const name of events) window.addEventListener(name, onActivity, { capture: true, passive: true });
    window.addEventListener('focus', check);
    window.addEventListener('storage', check);
    document.addEventListener('visibilitychange', check);
    const timer = setInterval(check, CHECK_EVERY_MS);
    return () => {
      for (const name of events) window.removeEventListener(name, onActivity, { capture: true });
      window.removeEventListener('focus', check);
      window.removeEventListener('storage', check);
      document.removeEventListener('visibilitychange', check);
      clearInterval(timer);
    };
  }, [setLock]);

  const unlock = useCallback(() => {
    const now = Date.now();
    lastRef.current = now;
    writeLastActivity(now);
    setLock(false);
  }, [setLock]);

  return { locked, unlock };
}
