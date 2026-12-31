import { useEffect, useRef, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from 'react';
import { Loader2 } from 'lucide-react';
import { modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { useDialogFocus } from '../../shared/lib/useDialogFocus';

const WIDTH = { small: 'max-w-sm', medium: 'max-w-lg', wide: 'max-w-5xl' } as const;

/**
 * Janela padrão de Dívidas: o Tab circula dentro dela, Esc fecha e o foco volta
 * ao botão que abriu. Enquanto grava (busy), Esc não fecha: o erro precisa de onde aparecer.
 */
export function DebtDialog({ label, size = 'small', busy = false, onClose, children }: {
  label: string;
  size?: keyof typeof WIDTH;
  busy?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const panel = useRef<HTMLDivElement>(null);
  useDialogFocus(panel);
  useEffect(() => { panel.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !busy) onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [busy, onClose]);

  return (
    // !m-0: o espaçamento entre os cartões da tela empurrava a janela para baixo.
    <div ref={panel} tabIndex={-1} role="dialog" aria-modal="true" aria-label={label}
      className="fixed inset-0 z-[100] !m-0 flex items-center justify-center bg-quantum-bg/80 p-3 backdrop-blur-sm outline-none sm:p-6">
      <div className={`max-h-[92vh] w-full ${WIDTH[size]} space-y-4 overflow-y-auto rounded-xl border border-quantum-border bg-quantum-card p-4 text-sm text-quantum-fg sm:p-6`}>
        {children}
      </div>
    </div>
  );
}

const controlClass =
  'w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg placeholder-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50';
const labelClass = 'block text-xs font-semibold text-quantum-fgMuted mb-1';

export function DebtField({ id, label, error, ...input }: { id: string; label: string; error?: string | undefined } & InputHTMLAttributes<HTMLInputElement>) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <input id={id} {...input} className={controlClass}
        aria-invalid={error ? true : undefined} aria-describedby={error ? `${id}-error` : undefined} />
      {error && <p id={`${id}-error`} className="text-xs text-red-400 mt-1">{error}</p>}
    </div>
  );
}

export function DebtSelect({ id, label, children, ...select }: { id: string; label: string } & SelectHTMLAttributes<HTMLSelectElement>) {
  return (
    <div>
      <label htmlFor={id} className={labelClass}>{label}</label>
      <select id={id} {...select} className={controlClass}>{children}</select>
    </div>
  );
}

export function DialogActions({ onCancel, submitLabel, saving, disabled = false }: { onCancel: () => void; submitLabel: string; saving: boolean; disabled?: boolean }) {
  return (
    <div className="flex justify-end gap-3 pt-2">
      <button type="button" onClick={onCancel} disabled={saving} className={moduleSecondaryButton}>Cancelar</button>
      <button type="submit" disabled={saving || disabled} className={modulePrimaryButton}>
        {saving && <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />}
        {submitLabel}
      </button>
    </div>
  );
}
