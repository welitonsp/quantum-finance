import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it, vi, beforeEach } from 'vitest';
import QuantumAIPage from '../QuantumAIPage';
import { FINANCIAL_CONTEXT_MAX_ROWS, GeminiService } from '../../features/ai-chat/GeminiService';
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';

vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../shared/api/firebase/index', () => ({ functions: undefined }));
vi.mock('../../features/ai-chat/quantumAiSupabase', () => ({ callQuantumAiSupabase: vi.fn() }));
vi.mock('../../features/ai-chat/GeminiService', async importOriginal => ({
  ...await importOriginal<typeof import('../../features/ai-chat/GeminiService')>(),
  GeminiService: { generateAuditReport: vi.fn() },
}));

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

  it('não mostra relatório de outro período quando a resposta chega por último', async () => {
    let finish!: (answer: string) => void;
    report.mockImplementationOnce(() => new Promise<string>(resolve => { finish = resolve; }));
    const { rerender } = render(<QuantumAIPage coverage="complete" transactions={[active]}
      allTransactions={[active, old]} currentMonth={8} currentYear={2026} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Auditoria' }));
    expect(report).toHaveBeenCalledTimes(1);
    rerender(<QuantumAIPage coverage="complete" transactions={[old]}
      allTransactions={[active, old]} currentMonth={7} currentYear={2026} />);
    fireEvent.click(screen.getByRole('button', { name: 'Gerar Auditoria' }));
    expect(await screen.findByText('Resultado sintético.')).toBeInTheDocument();
    await act(async () => finish('Resultado antigo de agosto.'));
    expect(screen.queryByText('Resultado antigo de agosto.')).not.toBeInTheDocument();
    expect(screen.getByText('Resultado sintético.')).toBeInTheDocument();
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

const recurring = (props: Partial<RecurringTask> = {}): RecurringTask => ({
  id: 'mensal', category: 'Moradia', description: 'Recorrência fictícia', dueDay: 1,
  active: true, value: 900, value_cents: 30_000 as Centavos, ...props,
});
const balancesFor = (receitas: number) => ({
  geral: { receitas, despesas: 2_350, saldo: 0, patrimonio: 0, dividas: 0 },
});
const fixedCard = () => within(screen.getByRole('region', { name: 'Comprometimento com despesas fixas' }));

describe('Central Quantum AI — despesas fixas', () => {
  it('usa centavos e o equivalente anual, sem gastos avulsos, pausados, entradas ou transferências', () => {
    render(<QuantumAIPage coverage="complete" recurringCoverage="complete" balances={balancesFor(1_000)}
      transactions={[active]} recurringTasks={[
        recurring(),
        recurring({ id: 'anual', frequency: 'anual', value_cents: 120_000 as Centavos, dueMonth: 11 }),
        { id: 'legado', type: 'despesa', value: 10.15, description: 'Legada', category: 'Moradia', dueDay: 1, active: true },
        recurring({ id: 'pausado', active: false }),
        recurring({ id: 'salario', type: 'receita' }),
        recurring({ id: 'transferencia', type: 'transferencia' }),
      ]} />);
    expect(fixedCard().getByText(/R\$\s*410,15/)).toBeInTheDocument();
    expect(fixedCard().getByText('41,0%')).toBeInTheDocument();
    expect(fixedCard().getByText('Atenção')).toBeInTheDocument();
  });

  it('mostra comprometimento acima de 100% quando recorrências excedem a receita', () => {
    render(<QuantumAIPage coverage="complete" recurringCoverage="complete" balances={balancesFor(200)}
      recurringTasks={[recurring()]} />);
    expect(fixedCard().getByText('150,0%')).toBeInTheDocument();
    expect(fixedCard().getByText('Crítico')).toBeInTheDocument();
  });

  it('sem receita positiva, exibe a base de despesas mas não classifica risco', () => {
    render(<QuantumAIPage coverage="complete" recurringCoverage="complete" balances={balancesFor(0)}
      recurringTasks={[recurring()]} />);
    expect(fixedCard().getByRole('status')).toHaveTextContent('Sem receita positiva');
    expect(fixedCard().getByText(/R\$\s*300,00/)).toBeInTheDocument();
    expect(fixedCard().queryByText('Comprometimento estimado')).not.toBeInTheDocument();
  });

  it.each([
    ['loading', [recurring()], 'Carregando despesas recorrentes'],
    ['unavailable', [recurring()], 'Despesas recorrentes indisponíveis'],
    ['complete', [recurring({ active: false })], 'Nenhuma despesa recorrente ativa'],
  ] as const)('não exibe percentual quando as recorrências estão %s sem base válida', (recurringCoverage, recurringTasks, notice) => {
    render(<QuantumAIPage coverage="complete" recurringCoverage={recurringCoverage} balances={balancesFor(1_000)}
      recurringTasks={recurringTasks} />);
    expect(fixedCard().getByRole('status')).toHaveTextContent(notice);
    expect(fixedCard().queryByText('Comprometimento estimado')).not.toBeInTheDocument();
    expect(fixedCard().queryByText(/R\$\s*300,00/)).not.toBeInTheDocument();
  });
});
