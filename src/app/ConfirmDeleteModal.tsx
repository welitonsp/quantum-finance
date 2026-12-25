import { useEffect, useRef } from 'react';
import { AlertTriangle } from 'lucide-react';
import { useDialogFocus } from '../shared/lib/useDialogFocus';
import type { Transaction } from '../shared/types/transaction';

interface Props {
  transaction: Transaction | null;
  onCancel:    () => void;
  onConfirm:   () => void;
}

export function ConfirmDeleteModal({ transaction, onCancel, onConfirm }: Props) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  useDialogFocus(panelRef, transaction !== null);
  useEffect(() => { if (transaction) cancelRef.current?.focus(); }, [transaction]);
  useEffect(() => {
    if (!transaction) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') onCancel(); };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [transaction, onCancel]);
  if (!transaction) return null;
  return (
    <div ref={panelRef} role="alertdialog" aria-modal="true" aria-labelledby="confirm-delete-title" aria-describedby="confirm-delete-text" className="fixed inset-0 z-[100] flex items-center justify-center bg-quantum-bg/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-quantum-card w-full max-w-md rounded-3xl p-6 shadow-2xl border border-quantum-border zoom-in-95">
        <div className="flex items-center gap-4 mb-4">
          <div className="p-3 bg-red-500/20 text-red-500 rounded-2xl"><AlertTriangle /></div>
          <div>
            <h2 id="confirm-delete-title" className="text-lg font-semibold text-quantum-fg">Apagar registro?</h2>
            <p className="text-sm text-quantum-fgMuted">Esta ação não pode ser desfeita.</p>
          </div>
        </div>
        <div id="confirm-delete-text" className="bg-quantum-bg p-3 rounded-xl mb-6 border border-quantum-border">
          <p className="text-sm font-semibold truncate text-quantum-fg">"{transaction.description}"</p>
        </div>
        <div className="flex justify-end gap-3">
          <button ref={cancelRef} onClick={onCancel} className="px-5 py-2.5 rounded-xl font-semibold text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary transition-colors">Cancelar</button>
          <button onClick={onConfirm} className="px-5 py-2.5 rounded-xl font-semibold bg-red-600 text-white hover:bg-red-700 transition-colors shadow-lg shadow-red-500/20">Apagar</button>
        </div>
      </div>
    </div>
  );
}
