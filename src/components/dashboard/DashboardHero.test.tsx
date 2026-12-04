import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { Activity } from 'lucide-react';

vi.mock('react-countup', () => ({ default: ({ end }: { end: number }) => <span>{String(end)}</span> }));
vi.mock('../SparkLine', () => ({ SparkLine: () => null }));
vi.mock('../HealthGauge', () => ({ HealthGauge: () => <div data-testid="gauge" /> }));

import { DashboardHero } from './DashboardHero';

function renderHero(incomeDelta: number, score: number | null = 70, receitas = 100, despesas = 100 - incomeDelta) {
  return render(
    <DashboardHero
      saldo={0}
      receitas={receitas}
      despesas={despesas}
      incomeDelta={incomeDelta}
      score={score}
      color="emerald"
      status="Saudável"
      rec="ok"
      glowColor=""
      badgeColor=""
      StatusIcon={Activity}
      txSet={[]}
      onNewTransaction={() => {}}
    />,
  );
}

it('preserva a ação principal de nova movimentação', () => {
  const onNewTransaction = vi.fn();
  render(<DashboardHero saldo={0} receitas={0} despesas={0} incomeDelta={0} score={null}
    color="emerald" status="" rec="" glowColor="" badgeColor="" StatusIcon={Activity}
    txSet={[]} onNewTransaction={onNewTransaction} />);
  fireEvent.click(screen.getByRole('button', { name: 'Nova transação' }));
  expect(onNewTransaction).toHaveBeenCalledTimes(1);
});

const badge = () => screen.getByText(/retidos/);

describe('DashboardHero — retenção arredondada', () => {
  it('−0,04% aparece como 0,0% e não fica vermelho', () => {
    renderHero(-0.04);
    expect(badge().textContent).toContain('0,0%');
    expect(badge().className).toContain('text-emerald-400');
    expect(badge().className).not.toContain('text-red-400');
  });

  it('gasto acima da receita mostra o déficit em reais, vermelho', () => {
    renderHero(-12.34);
    const el = screen.getByText(/a mais do que entrou/);
    expect(el.textContent).toMatch(/Gastou R\$\s?12,34 a mais do que entrou/);
    expect(el.className).toContain('text-red-400');
    expect(screen.queryByText(/retidos/)).not.toBeInTheDocument();
  });

  it('receita quase zero não vira percentual absurdo (90.525%)', () => {
    renderHero(-90525, 70, 0.08, 72.5);
    expect(screen.queryByText(/%/)).not.toBeInTheDocument();
    expect(screen.getByText(/a mais do que entrou/).textContent).toMatch(/R\$\s?72,42/);
  });

  it('sem receita e sem despesa não mostra o selo', () => {
    renderHero(0, 70, 0, 0);
    expect(screen.queryByText(/retidos|a mais do que entrou/)).not.toBeInTheDocument();
  });

  it('99,96% aparece como 100,0%', () => {
    renderHero(99.96);
    expect(badge().textContent).toContain('100,0%');
    expect(badge().className).toContain('text-emerald-400');
  });

  it('sem score não mostra a retenção', () => {
    renderHero(10, null);
    expect(screen.queryByText(/retidos/)).not.toBeInTheDocument();
    expect(screen.getByText('Sem dados ainda:')).toBeInTheDocument();
  });

  it('mostra o investido do mês à parte quando houver aplicação', () => {
    render(
      <DashboardHero saldo={0} receitas={11000} despesas={3000} investido={4500} incomeDelta={72.7} score={70}
        color="emerald" status="Saudável" rec="ok" glowColor="" badgeColor="" StatusIcon={Activity}
        txSet={[]} onNewTransaction={() => {}} />,
    );
    expect(screen.getByText('Investido (Mês)')).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?4\.500,00/)).toBeInTheDocument();
  });

  it('sem aplicação não mostra a linha de investido', () => {
    renderHero(10);
    expect(screen.queryByText('Investido (Mês)')).not.toBeInTheDocument();
  });
});
