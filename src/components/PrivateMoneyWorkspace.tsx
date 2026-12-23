import { EyeOff } from 'lucide-react';
import { FinanceWorkspaceHeader } from '../features/transactions/components/FinanceWorkspaceHeader';

/**
 * H0.1b · Privacidade negada por padrão. Só estas telas continuam montadas com
 * o modo privacidade ligado, porque comprovadamente não expõem valores:
 * - dashboard e hoje-*: a própria Home devolve a versão privada (H0.1, teste com varredura);
 * - copilot: remove cartões e detalhes no modo privacidade (P6, E2E 10);
 * - remuneracao / remuneracao-anual: o painel não monta o leitor do contracheque;
 * - cofre e cofre-*: governança e LGPD, sem montantes.
 * Qualquer outra tela, inclusive uma nova, vira o aviso de dados ocultos.
 */
export const PRIVACY_SAFE_PAGES: ReadonlySet<string> = new Set([
  'dashboard', 'hoje-metas', 'hoje-saude', 'hoje-projecoes',
  'copilot', 'remuneracao', 'remuneracao-anual', 'cofre', 'cofre-ia', 'cofre-privacidade',
]);

export const PRIVATE_PAGE_TITLES: Readonly<Record<string, string>> = {
  history: 'Movimentações',
  accounts: 'Contas',
  cards: 'Cartões',
  reports: 'Análises',
  recurring: 'Recorrências',
  timeline: 'Linha do tempo',
  calendar: 'Calendário',
  planning: 'Planejamento',
  debts: 'Dívidas',
  gemelo: 'Gêmeo financeiro',
  simulation: 'Simulações',
  'purchase-simulator': 'Simulador de compra',
  quantum: 'Quantum AI',
  'anti-tarifa': 'Anti-tarifa',
  shopping: 'Compras',
  ir: 'Imposto de Renda',
  patrimonio: 'Patrimônio',
  'shared-finance': 'Finanças compartilhadas',
};

export function privateMoneyWorkspaceTitle(page: string): string | undefined {
  if (PRIVACY_SAFE_PAGES.has(page)) return undefined;
  return PRIVATE_PAGE_TITLES[page] ?? 'Esta tela';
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
