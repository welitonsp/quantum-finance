import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Lock } from 'lucide-react';
import { useIdleLock } from './useIdleLock';

interface Props {
  freshLogin: boolean;
  /** Confere o código do autenticador; lança se for inválido. */
  onVerify: (code: string) => Promise<void>;
  onLogout: () => Promise<void>;
  children: ReactNode;
}

/**
 * Cobre o app quando ele fica parado. O conteúdo continua montado (um
 * formulário aberto não se perde), mas o <dialog> modal deixa todo o resto da
 * página inerte, inclusive janelas abertas em portal.
 */
export function IdleLock({ freshLogin, onVerify, onLogout, children }: Props) {
  const { locked, unlock } = useIdleLock(freshLogin);
  return (
    <>
      <div className="contents" style={locked ? { visibility: 'hidden' } : undefined}>{children}</div>
      {locked && <LockDialog onVerify={onVerify} onUnlock={unlock} onLogout={onLogout} />}
    </>
  );
}

function LockDialog({ onVerify, onUnlock, onLogout }: Pick<Props, 'onVerify' | 'onLogout'> & { onUnlock: () => void }) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const codeId = useId();
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return undefined;
    const open = () => {
      if (dialog.open) return;
      if (typeof dialog.showModal === 'function') dialog.showModal();
      else dialog.setAttribute('open', '');
    };
    open();
    // Alguns navegadores fecham no segundo Esc mesmo com o cancelamento barrado.
    const reopen = () => { if (dialog.isConnected) open(); };
    const block = (event: Event) => event.preventDefault();
    dialog.addEventListener('close', reopen);
    dialog.addEventListener('cancel', block);
    return () => {
      dialog.removeEventListener('close', reopen);
      dialog.removeEventListener('cancel', block);
    };
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    if (!/^\d{6}$/.test(code)) { setError('Digite os 6 números do código.'); return; }
    setBusy(true);
    setError('');
    try {
      await onVerify(code);
      onUnlock();
    } catch {
      setCode('');
      setError(navigator.onLine === false
        ? 'Sem internet. Conecte-se para conferir o código.'
        : 'Código inválido ou expirado. Tente novamente.');
      setBusy(false);
    }
  };

  const leave = async () => {
    setBusy(true);
    try {
      await onLogout();
    } catch {
      setError('Não foi possível sair agora. Tente novamente.');
      setBusy(false);
    }
  };

  return (
    <dialog
      ref={dialogRef}
      aria-labelledby={titleId}
      className="fixed inset-0 z-[9999] m-0 h-dvh max-h-none w-screen max-w-none border-0 bg-quantum-bg p-4 text-quantum-fg backdrop:bg-quantum-bg"
    >
      <div className="grid min-h-full place-items-center">
        <form onSubmit={event => void submit(event)} className="w-full max-w-sm space-y-4 rounded-2xl border border-quantum-border bg-quantum-bgSecondary p-6">
          <Lock className="h-6 w-6 text-quantum-accent" aria-hidden="true" />
          <h1 id={titleId} className="text-lg font-semibold">Tela bloqueada</h1>
          <p className="text-sm text-quantum-fgMuted">
            O app ficou 30 minutos sem uso. Digite o código do autenticador para continuar de onde parou.
          </p>
          <div className="space-y-1">
            <label htmlFor={codeId} className="block text-sm font-medium">Código de 6 números</label>
            <input
              id={codeId}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              value={code}
              onChange={event => { setCode(event.target.value.replace(/\D/g, '')); setError(''); }}
              aria-invalid={error !== ''}
              aria-describedby={error ? `${codeId}-error` : undefined}
              className="min-h-11 w-full rounded-xl border border-quantum-border bg-quantum-bg px-3 text-base text-quantum-fg"
            />
          </div>
          {error && <p id={`${codeId}-error`} role="alert" className="text-sm text-quantum-red">{error}</p>}
          <button type="submit" disabled={busy} className="btn-quantum-primary min-h-11 w-full">
            {busy ? 'Conferindo…' : 'Desbloquear'}
          </button>
          <button type="button" disabled={busy} onClick={() => void leave()} className="min-h-11 w-full text-sm text-quantum-fgMuted underline hover:text-quantum-fg">
            Sair da conta
          </button>
        </form>
      </div>
    </dialog>
  );
}
