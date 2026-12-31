import type { ReactNode } from 'react';
import { AlertTriangle, Check } from 'lucide-react';

/** Aviso com um botão. O texto quebra linha: nada importante fica cortado no celular. */
export function ToastWithAction({ text, action, onAction, warning = false }: { text: ReactNode; action?: string; onAction?: () => void; warning?: boolean }) {
  return (
    <div className="flex min-w-0 items-center gap-3">
      {warning
        ? <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" aria-hidden="true" />
        : <Check className="h-4 w-4 shrink-0 text-quantum-accent" aria-hidden="true" />}
      <span className="min-w-0 flex-1 text-sm text-quantum-fg">{text}</span>
      {action && (
        <button
          type="button"
          onClick={onAction}
          className="min-h-11 shrink-0 rounded-lg border border-quantum-accent/30 bg-quantum-accent/15 px-2.5 text-xs font-semibold text-quantum-accent transition-colors hover:bg-quantum-accent/25"
        >
          {action}
        </button>
      )}
    </div>
  );
}
