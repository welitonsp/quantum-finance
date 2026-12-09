import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';
import CopilotPage from './CopilotPage';

const state = vi.hoisted(() => ({
  privacy: false,
  data: vi.fn(),
  navigate: vi.fn(),
  month: 0,
  year: 0,
}));
vi.mock('../../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage: state.navigate, currentMonth: state.month, currentYear: state.year }) }));
vi.mock('../../contexts/PrivacyContext', () => ({ usePrivacy: () => ({ isPrivacyMode: state.privacy }) }));

function expense(id: string, cents: number, monthOffset: number): Transaction {
  const now = new Date();
  const day = new Date(now.getFullYear(), now.getMonth() + monthOffset, 1);
  const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-01`;
  return { id, date, value_cents: cents as Centavos, description: 'Despesa fictícia', category: 'Categoria fictícia', type: 'saida' };
}

function sample() {
  return [expense('this', 43210, 0), expense('last', 12345, -1)];
}
function view(aiGranted = false, aiLoading = false) {
  return <CopilotPage localData={state.data()} onOpenChat={vi.fn()} aiGranted={aiGranted} aiLoading={aiLoading} />;
}

describe('Quantum Intelligence', () => {
  beforeEach(() => {
    const now = new Date();
    state.month = now.getMonth() + 1;
    state.year = now.getFullYear();
    state.privacy = false;
    state.navigate.mockReset();
    state.data.mockReset().mockReturnValue({ transactions: sample(), loading: false, error: null, hasMore: false, filtered: false });
  });

  it('renderiza a análise local sem consentimento e identifica a fonte comparável', async () => {
    const user = userEvent.setup();
    render(view());
    expect(screen.getByRole('heading', { name: 'Quantum Intelligence' })).toBeInTheDocument();
    expect(screen.getByText(/Consentimento desativado/)).toBeInTheDocument();
    expect(screen.getByText(/432,10/)).toBeInTheDocument();
    expect(screen.getAllByText('Variação nos gastos')).toHaveLength(1);
    const source = within(screen.getAllByRole('listitem')[0]!).getByRole('button', { name: /Dados utilizados/ });
    expect(source).toHaveAttribute('aria-expanded', 'false');
    await user.click(source);
    expect(source).toHaveAttribute('aria-expanded', 'true');
    expect(screen.getByText('Lançamentos carregados até hoje e até o mesmo dia do mês anterior')).toBeVisible();
  });

  it('usa o período da navegação em vez de fixar o mês atual', () => {
    const previous = new Date(state.year, state.month - 2, 1);
    state.month = previous.getMonth() + 1;
    state.year = previous.getFullYear();
    render(view());
    expect(screen.queryByText(/432,10/)).not.toBeInTheDocument();
    expect(screen.getByText('Concentração de despesas')).toBeVisible();
  });

  it('remove valores, categorias e fontes do DOM no modo privacidade sem montar a análise', () => {
    state.privacy = true;
    render(view(true));
    expect(screen.getByText('Análises ocultas no modo privacidade.')).toBeVisible();
    expect(screen.queryByText(/432,10|Categoria fictícia/)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Dados utilizados/ })).not.toBeInTheDocument();
  });

  it('oferece o chat só no modo normal, independentemente do consentimento', () => {
    const { rerender } = render(view(false));
    const launch = () => screen.queryByRole('button', { name: 'Abrir assistente Quantum AI' });
    expect(launch()).toBeVisible();
    state.privacy = true;
    rerender(view(true));
    expect(launch()).not.toBeInTheDocument();
    expect(screen.getByText('Assistente oculto no modo privacidade.')).toBeVisible();
    state.privacy = false;
    rerender(view(true));
    expect(launch()).toBeVisible();
  });

  it('informa histórico parcial e diferencia falha de ausência de destaques', () => {
    state.data.mockReturnValue({ transactions: [], loading: false, error: null, hasMore: true, filtered: true });
    const { rerender } = render(view());
    expect(screen.getByText(/resultados podem estar incompletos/)).toBeVisible();
    expect(screen.getByText(/filtro de Movimentações limita/)).toBeVisible();
    expect(screen.getByText('Nenhum destaque neste período')).toBeVisible();
    state.data.mockReturnValue({ transactions: [], loading: false, error: new Error('falha fictícia') });
    rerender(view());
    expect(screen.getByRole('status')).toHaveTextContent('Não foi possível carregar');
    expect(screen.queryByText('Nenhum destaque neste período')).not.toBeInTheDocument();
  });

  it('diferencia consentimento em carregamento e navega para a ferramenta protegida', async () => {
    const user = userEvent.setup();
    render(view(false, true));
    expect(screen.getByText('Verificando o consentimento de IA…')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Ir para Quantum AI' }));
    expect(state.navigate).toHaveBeenCalledExactlyOnceWith('quantum');
  });

  it('o CTA apenas abre o planejamento depois de confirmar, e pode ser cancelado', async () => {
    const user = userEvent.setup();
    render(view());
    await user.click(screen.getByRole('button', { name: 'Revisar no Planejamento' }));
    expect(screen.getByText('Abrir o Planejamento? Isso não altera seus dados.')).toBeVisible();
    await user.click(screen.getByRole('button', { name: 'Cancelar' }));
    expect(state.navigate).not.toHaveBeenCalled();
    await user.click(screen.getByRole('button', { name: 'Revisar no Planejamento' }));
    await user.click(screen.getByRole('button', { name: 'Confirmar' }));
    expect(state.navigate).toHaveBeenCalledExactlyOnceWith('planning');
  });
});
