import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import QuantumAIPage from '../QuantumAIPage';
import { FINANCIAL_CONTEXT_MAX_ROWS, GeminiService } from '../../features/ai-chat/GeminiService';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

vi.mock('../../features/ai-chat/GeminiService', async importOriginal => {
  const original = await importOriginal<typeof import('../../features/ai-chat/GeminiService')>();
  return {
    ...original,
    GeminiService: { generateAuditReport: vi.fn() },
  };
});

const report = vi.mocked(GeminiService.generateAuditReport);
const tx = (id: string, date = '2026-08-01', amount = 1000): Transaction => ({
  id, date, description: 'Conta fictícia', category: 'Moradia', type: 'saida',
  value_cents: amount as Centavos, schemaVersion: 2,
});
const active = tx('mes-atual');
const old = tx('mes-anterior', '2026-07-01');

beforeEach(() => { report.mockReset().mockResolvedValue('Resultado sintético.'); });

describe('Central Quantum AI — cobertura da auditoria', () => {
  it.each([
    ['loading', 'Carregando histórico financeiro'],
    ['unavailable', 'Histórico financeiro indisponível'],
    ['filtered', 'histórico financeiro está filtrado'],
    ['partial', 'Histórico financeiro incompleto'],
  ] as const)('não exibe indicadores nem envia a auditoria se a cobertura é %s', (coverage, notice) => {
    const loadMore = vi.fn().mockResolvedValue(undefined);
    render(<QuantumAIPage coverage={coverage} transactions={[active]} allTransactions={[active, old]}
      currentMonth={8} currentYear={2026} onLoadMore={loadMore} />);
    expect(screen.getByRole('status')).toHaveTextContent(notice);
    expect(screen.queryByText('Projeção Fim do Mês')).not.toBeInTheDocument();
    expect(screen.queryByText('Anomalias Detectadas')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Gerar Auditoria' })).not.toBeInTheDocument();
    if (coverage === 'partial') {
      fireEvent.click(screen.getByRole('button', { name: 'Carregar mais movimentações' }));
      expect(loadMore).toHaveBeenCalledOnce();
    }
    expect(report).not.toHaveBeenCalled();
  });

  it('envia só o período selecionado e esconde resultado anterior com cobertura parcial', async () => {
    const { rerender } = render(<QuantumAIPage coverage="complete" transactions={[active]} allTransactions={[active, old]}
      currentMonth={8} currentYear={2026} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Auditoria' }));
    expect(await screen.findByText('Resultado sintético.')).toBeInTheDocument();
    expect(report).toHaveBeenCalledWith(expect.objectContaining({
      currentMonth: 8, currentYear: 2026, transactions: [active],
    }));
    rerender(<QuantumAIPage coverage="partial" transactions={[active]} allTransactions={[active, old]}
      currentMonth={8} currentYear={2026} />);
    await waitFor(() => expect(screen.queryByText('Resultado sintético.')).not.toBeInTheDocument());
  });

  it('não gera relatório vazio ou com lançamentos que excedem o limite do contexto', () => {
    const { rerender } = render(<QuantumAIPage coverage="complete" transactions={[]} currentMonth={8} currentYear={2026} />);
    expect(screen.getByText(/Não há lançamentos no recorte/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gerar Auditoria' })).toBeDisabled();
    const transactions = Array.from({ length: FINANCIAL_CONTEXT_MAX_ROWS + 1 }, (_, i) => tx(String(i)));
    rerender(<QuantumAIPage coverage="complete" transactions={transactions} allTransactions={transactions}
      currentMonth={8} currentYear={2026} />);
    expect(screen.getByText(/o relatório não será gerado com uma parte dos dados/)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Gerar Auditoria' })).toBeDisabled();
    expect(report).not.toHaveBeenCalled();
  });

  it('não confunde ausência de base de comparação com ausência de desvios', () => {
    const { rerender } = render(<QuantumAIPage coverage="complete" transactions={[active]} allTransactions={[active, old]}
      currentMonth={8} currentYear={2026} />);
    expect(screen.getByText(/Sem base suficiente/)).toBeInTheDocument();
    expect(screen.queryByText(/Nenhum aumento acima/)).not.toBeInTheDocument();
    rerender(<QuantumAIPage coverage="complete" transactions={[active]} allTransactions={[
      active, old, tx('junho', '2026-06-01'), tx('maio', '2026-05-01'),
    ]} currentMonth={8} currentYear={2026} />);
    expect(screen.getByText(/Nenhum aumento acima do limite/)).toBeInTheDocument();
  });
});
