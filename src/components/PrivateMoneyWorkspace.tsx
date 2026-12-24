import { EyeOff } from 'lucide-react';
import { PAGE_NAMES } from '../shared/config/pageNames';
import { FinanceWorkspaceHeader } from '../features/transactions/components/FinanceWorkspaceHeader';

/**
 * H0.1c · Com os valores escondidos, as telas continuam abertas e a máscara
 * (`shared/lib/valueMask.ts`) troca o dinheiro por «••••». Fica fechada só a tela
 * de texto livre da IA: a resposta pode citar um valor num formato que a máscara
 * não reconhece. O assistente em janela segue a mesma regra, em App.tsx.
 */
const CLOSED_PAGES: ReadonlySet<string> = new Set(['quantum']);

export function privateMoneyWorkspaceTitle(page: string): string | undefined {
  return CLOSED_PAGES.has(page) ? (PAGE_NAMES as Readonly<Record<string, string>>)[page] : undefined;
}

export function PrivateMoneyWorkspace({ title }: { title: string }) {
  return (
    <div className="mx-auto w-full max-w-6xl p-3 sm:p-6">
      <FinanceWorkspaceHeader
        icon={EyeOff}
        title={title}
        description="Indisponível com os valores escondidos. Para usar, toque no olho no topo."
      />
    </div>
  );
}
