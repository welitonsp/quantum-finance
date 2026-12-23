import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import FinancialHealthScore from './FinancialHealthScore';
import type { FinancialMetrics } from '../hooks/useFinancialMetrics';
import type { ScoreHistoryEntry } from '../hooks/useScoreHistory';

vi.mock('react-hot-toast', () => ({ default: { success: vi.fn(), error: vi.fn() } }));

const metrics: FinancialMetrics = {
  receita: 100, despesa: 60, ativos: 1000, ativosCents: 100000, passivos: 273,
  patrimonioLiquido: 727, custoFixoMensal: 22, taxaPoupanca: 40,
  endividamento: 27.3, comprometimento: 21.6, reservaMeses: 19,
};
const entry = (month: string, score: number) => ({ month, score }) as ScoreHistoryEntry;

describe('FinancialHealthScore', () => {
  it('compara com o último mês gravado antes do mês exibido, não com o próprio mês', () => {
    render(<FinancialHealthScore metrics={metrics} loading={false} selectedMonth="2026-12"
      history={[entry('2026-10', 66), entry('2026-11', 70), entry('2026-12', 88)]} />);
    const card = within(screen.getByRole('region', { name: 'Score de Saúde' }));
    expect(card.getByText('88')).toBeInTheDocument();
    expect(card.getByText('18 pontos acima do mês anterior')).toBeInTheDocument();
  });

  it('sem mês anterior não inventa variação', () => {
    render(<FinancialHealthScore metrics={metrics} loading={false} selectedMonth="2026-12" history={[entry('2026-12', 88)]} />);
    expect(screen.queryByText(/mês anterior/)).not.toBeInTheDocument();
  });

  it('o próximo passo fala do item em pior situação e lista os quatro itens', () => {
    render(<FinancialHealthScore metrics={metrics} loading={false} selectedMonth="2026-12" savingsGoal={{ percent: 20, progress: 100 }} />);
    expect(screen.getByText('Endividamento: Dívida moderada. Evite assumir novos compromissos.')).toBeInTheDocument();
    expect(within(screen.getByRole('list', { name: 'Itens do score' })).getAllByRole('listitem')).toHaveLength(4);
    expect(screen.getByText('Meta de guardar 20% da renda: 100% alcançada neste mês.')).toBeInTheDocument();
  });

  it('com todos os itens em ótimo nível, não recomenda corte já cumprido', () => {
    render(<FinancialHealthScore metrics={{ ...metrics, endividamento: 5 }} loading={false} selectedMonth="2026-12" />);
    expect(screen.getByText('Todos os itens estão em ótimo nível.')).toBeInTheDocument();
  });
});
