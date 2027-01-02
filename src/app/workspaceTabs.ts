import type { DashboardView } from '../components/DashboardContent';
import type { GovernanceView } from '../features/governance/GovernancePage';
import { PAGE_NAMES } from '../shared/config/pageNames';

// Keep navigation outside the lazy content boundary so loading another tab
// does not hide the focused tab or prevent switching again.
const tab = (id: keyof typeof PAGE_NAMES) => ({ id: id as string, label: PAGE_NAMES[id] as string });
export const WORKSPACE_TABS = [
  // Hoje em páginas (pedido do owner, 22/12/2026): cada parte é uma tela com endereço próprio.
  [
    { id: 'dashboard', label: 'Resumo' },
    { id: 'hoje-metas', label: 'Metas' },
    { id: 'hoje-saude', label: 'Saúde' },
    { id: 'hoje-projecoes', label: 'Projeções' },
  ],
  [
    tab('history'),    tab('accounts'), tab('cards'),
    // Uma tela só para contas e despesas fixas (decisão do owner, 23/12/2026).
    tab('contas-a-pagar'),
  ],
  [
    tab('reports'), tab('calendar'), tab('anti-tarifa'),
  ],
  [
    tab('patrimonio'), tab('investimentos'),
  ],
  // Imposto de Renda vive dentro de Remuneração (decisão do owner, 16/12/2026).
  [
    tab('remuneracao'), tab('remuneracao-anual'), tab('ir'),
  ],
  [
    tab('planning'), tab('debts'), tab('gemelo'), tab('purchase-simulator'),
  ],
  [
    { id: 'cofre', label: 'Proteção' },
    { id: 'cofre-ia', label: 'Inteligência artificial' },
    { id: 'cofre-privacidade', label: 'Privacidade e meus dados' },
  ],
];

export const HOJE_VIEWS: Partial<Record<string, DashboardView>> = {
  dashboard: 'resumo', 'hoje-metas': 'metas', 'hoje-saude': 'saude', 'hoje-projecoes': 'projecoes',
};
export const GOVERNANCE_VIEWS: Partial<Record<string, GovernanceView>> = {
  cofre: 'protecao', 'cofre-ia': 'ia', 'cofre-privacidade': 'privacidade',
};

// Cada página herda o rótulo do seu grupo de navegação; usado no fallback do
// ErrorBoundary de conteúdo ("Anomalia em {label}").
const PAGE_GROUP_LABELS: Record<string, string> = {
  history: 'Movimentações', accounts: 'Movimentações', cards: 'Movimentações', recurring: 'Movimentações', 'contas-a-pagar': 'Movimentações',
  copilot: 'Hoje', quantum: 'Hoje', 'anti-tarifa': 'Análises',
  reports: 'Análises', timeline: 'Hoje', calendar: 'Análises',
  planning: 'Planejamento', debts: 'Planejamento', simulation: 'Planejamento', gemelo: 'Planejamento', 'purchase-simulator': 'Planejamento',
  cofre: 'Governança', 'cofre-ia': 'Governança', 'cofre-privacidade': 'Governança', 'shared-finance': 'Planejamento',
  shopping: 'Compras',
  patrimonio: 'Patrimônio', investimentos: 'Patrimônio',
  remuneracao: 'Remuneração', 'remuneracao-anual': 'Remuneração', ir: 'Remuneração',
};
export function pageGroupLabel(page: string): string {
  return PAGE_GROUP_LABELS[page] ?? 'Hoje';
}

/** Endereços antigos abrem o detalhe dentro da área correspondente. */
export function workspaceFor(page: string): string {
  switch (page) {
    case 'copilot':
    case 'quantum': return 'dashboard';
    case 'timeline': return 'hoje-projecoes';
    case 'shared-finance': return 'planning';
    default: return page;
  }
}
