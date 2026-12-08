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
