import { EyeOff } from 'lucide-react';
import { FinanceWorkspaceHeader } from '../features/transactions/components/FinanceWorkspaceHeader';

export function privateMoneyWorkspaceTitle(page: string): string | undefined {
  switch (page) {
    case 'history': return 'Movimentações';
    case 'accounts': return 'Contas';
    case 'cards': return 'Cartões';
    case 'reports': return 'Análises';
    default: return undefined;
  }
}

// Do not render the original workspace: its dialogs, labels and charts can
// expose financial details even if the visible currency text is masked.
export function PrivateMoneyWorkspace({ title }: { title: string }) {
  return (
    <div className="mx-auto w-full max-w-6xl p-3 sm:p-6">
      <FinanceWorkspaceHeader
        icon={EyeOff}
        title={title}
        description="Dados ocultos pelo modo privacidade. Para consultar ou editar, desative o modo no topo."
      />
    </div>
  );
}
