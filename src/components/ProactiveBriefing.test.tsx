import { act, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProactiveBriefing from './ProactiveBriefing';
import { GeminiService } from '../features/ai-chat/GeminiService';

vi.mock('../features/ai-chat/GeminiService', () => ({
  GeminiService: { generateProactiveBriefing: vi.fn() },
}));

const generate = vi.mocked(GeminiService.generateProactiveBriefing);
const base = { uid: 'ficticio', categoryData: [], timeRange: '30d' as const, dataLoading: false };
const kpis = { totalBalance: 0, totalIncome: 100, totalExpense: 100 };

beforeEach(() => generate.mockReset());

describe('Briefing IA', () => {
  it('mantém o resumo sem atestar estabilidade quando falta a projeção', async () => {
    generate.mockResolvedValue('Resumo histórico fictício');
    const { rerender } = render(<ProactiveBriefing {...base} kpis={kpis} />);
    expect(await screen.findByText('Resumo histórico fictício')).toBeInTheDocument();
    expect(screen.queryByText('Finanças Estáveis')).not.toBeInTheDocument();
    expect(screen.getByText('Projeção indisponível')).toBeInTheDocument();
    expect(generate.mock.calls[0]?.[3]).toBeUndefined();

    const forecast = { points: [], finalBalance: 120, minBalance: 100, health: 'good' as const };
    rerender(<ProactiveBriefing {...base} kpis={kpis} forecast={forecast} />);
    expect(await screen.findByText('Finanças Estáveis')).toBeInTheDocument();
    expect(screen.queryByText('Projeção indisponível')).not.toBeInTheDocument();
    expect(generate.mock.calls[1]?.[3]).toEqual({ projectedBalance: 120, minBalance: 100, health: 'good' });
  });

  it('não usa risco probabilístico fictício quando o worker falha', async () => {
    generate.mockResolvedValue('Resumo histórico fictício');
    render(<ProactiveBriefing {...base} kpis={kpis} monteCarloData={{
      survivalRate: 50, ruinProbability: 50, riskLevel: 'attention',
      insight: 'Resultado antigo', mcLoading: false, mcError: true,
    }} />);
    expect(await screen.findByText('Simulação probabilística indisponível.')).toBeInTheDocument();
    expect(screen.getByText('Projeção indisponível')).toBeInTheDocument();
    expect(screen.queryByText('Resultado antigo')).not.toBeInTheDocument();
    expect(screen.queryByText('50%')).not.toBeInTheDocument();
  });

  it('explicita que o risco probabilístico inclui saldo zero', async () => {
    generate.mockResolvedValue('Resumo histórico fictício');
    render(<ProactiveBriefing {...base} kpis={kpis} monteCarloData={{
      survivalRate: 0, ruinProbability: 100, riskLevel: 'critical',
      insight: 'Estimativa fictícia', mcLoading: false,
    }} />);
    expect(await screen.findByText('Risco de saldo zero ou negativo:')).toBeInTheDocument();
    expect(screen.getByText('Saldo positivo todos os dias:')).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(screen.queryByText('Risco de negativo:')).not.toBeInTheDocument();
  });

  it('descarta a resposta antiga quando duas solicitações terminam fora de ordem', async () => {
    let resolveOld!: (text: string) => void;
    generate.mockImplementationOnce(() => new Promise(resolve => { resolveOld = resolve; }));
    generate.mockResolvedValueOnce('Resumo atual');
    const { rerender } = render(<ProactiveBriefing {...base} kpis={kpis} />);
    // Entradas e saídas mudaram, mas o saldo líquido continuou igual.
    rerender(<ProactiveBriefing {...base} kpis={{ ...kpis, totalIncome: 200, totalExpense: 200 }} />);
    expect(await screen.findByText('Resumo atual')).toBeInTheDocument();
    await act(async () => { resolveOld('Resumo antigo'); });
    expect(screen.queryByText('Resumo antigo')).not.toBeInTheDocument();
    expect(screen.getByText('Resumo atual')).toBeInTheDocument();
  });

  it('se o recorte fica vazio durante a geração, limpa o resultado e o estado de carregamento', async () => {
    let finish!: (text: string) => void;
    generate.mockImplementationOnce(() => new Promise(resolve => { finish = resolve; }));
    const { rerender } = render(<ProactiveBriefing {...base} kpis={kpis} />);
    rerender(<ProactiveBriefing {...base} kpis={{ ...kpis, totalIncome: 0, totalExpense: 0 }} />);
    await act(async () => { finish('Resumo descartado'); });
    expect(generate).toHaveBeenCalledOnce();
    expect(screen.queryByText('Resumo descartado')).not.toBeInTheDocument();
    expect(screen.queryByText(/analisar padrões/)).not.toBeInTheDocument();
  });
});
