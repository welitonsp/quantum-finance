import toast from 'react-hot-toast';

// Só a última mudança em lote pode ser desfeita. Quando outra começa, o aviso
// anterior sai da tela: o «Desfazer» dele agiria sobre a mudança errada.
let current: string | null = null;

export function trackBulkUndoToast(id: string): void {
  current = id;
}

export function dismissBulkUndoToast(): void {
  if (current !== null) toast.dismiss(current);
  current = null;
}
