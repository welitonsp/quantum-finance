import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Account, Transaction } from '../../../shared/types/transaction';
import ReportsContent from '../ReportsContent';
import * as reportEngine from '../../../utils/reportEngine';

const cents = (value: number): Centavos => value as Centavos;

function expense(overrides: Partial<Transaction> = {}): Transaction {
  return {
    id: 'tx',
    type: 'saida',
    category: 'Mercado',
    date: localKey(new Date()),
    value_cents: cents(10000),
    schemaVersion: 2,
    ...overrides,
  } as Transaction;
}

describe('ReportsContent — filtro temporal do Pareto', () => {
  it('descarta transações sem data válida na janela de 30 dias (NaN guard)', () => {
    // Duas despesas datadas, com "Mercado" dominante (entra no top 80%).
    const dominante = expense({ id: 'tx-merc', category: 'Mercado', value_cents: cents(80000) });
    const menor     = expense({ id: 'tx-lazer', category: 'Lazer', value_cents: cents(20000) });
    // Transação órfã: sem `date` nem `createdAt` → new Date('') = Invalid Date → NaN.
    const orfa = expense({
      id: 'tx-orfa',
      category: 'Fantasma',
      date: undefined as unknown as string,
      value_cents: cents(500000),
    });

    render(<ReportsContent accountBalancesConfirmed transactions={[dominante, menor, orfa]} />);

    // Filtro padrão '30d': a categoria órfã (valor enorme) NÃO pode poluir o
    // relatório datado; a despesa datada dominante deve aparecer no top 80%.
    expect(screen.queryByText(/Fantasma/)).toBeNull();
    expect(screen.getAllByText(/Mercado/).length).toBeGreaterThan(0);
  });
});

function localKey(d: Date): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

describe('ReportsContent — datas não confirmadas', () => {
  it('separa uma despesa de data impossível no recorte datado, mas a preserva em Todo o Histórico com aviso', () => {
    vi.setSystemTime(new Date(2026, 4, 12, 12));
    try {
      const rows = [
        expense({ id: 'known', date: '2026-05-02', value_cents: cents(20000) }),
        expense({ id: 'invalid-date', category: 'Despesa sem competência', date: '2026-04-31', value_cents: cents(80000) }),
      ];
      render(<ReportsContent accountBalancesConfirmed transactions={rows} />);
      expect(screen.getByRole('status')).toHaveTextContent('Despesas sem data válida ficaram fora deste período');
      expect(screen.queryByText(/Despesa sem competência/)).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: 'Ver Dicas da IA' })).not.toBeInTheDocument();

      fireEvent.change(screen.getByRole('combobox', { name: 'Período das despesas' }), { target: { value: 'all' } });
      expect(screen.getByRole('status')).toHaveTextContent('Todo o Histórico inclui despesas sem data válida');
      expect(screen.getByText(/Despesa sem competência/)).toBeVisible();
      expect(screen.queryByRole('button', { name: 'Ver Dicas da IA' })).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('não mostra evolução dos saldos com receita sem data válida e retoma ao corrigi-la', () => {
    vi.setSystemTime(new Date(2026, 4, 12, 12));
    try {
      const income = expense({ id: 'income', type: 'entrada', date: 'not-a-date' });
      const known = expense({ id: 'known', date: '2026-05-03' });
      const { rerender } = render(<ReportsContent accountBalancesConfirmed transactions={[known, income]} />);
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
      fireEvent.click(screen.getByRole('tab', { name: 'Tendências' }));
      expect(screen.getByText('Evolução indisponível: há lançamentos sem data válida para a análise mensal.')).toBeVisible();

      rerender(<ReportsContent accountBalancesConfirmed transactions={[known, { ...income, date: '2026-05-04' }]} />);
      expect(screen.queryByText(/Evolução indisponível/)).not.toBeInTheDocument();
    } finally {
      vi.useRealTimers();
    }
  });

  it('não pausa tendências devido a datas inválidas de transferências ou quitações fora dos cálculos existentes', () => {
    const valid = expense({ id: 'known', date: localKey(new Date()) });
    const transfer = expense({ id: 'transfer', type: 'transferencia', date: 'not-a-date' });
    const invoice = expense({ id: 'invoice', paidInvoiceMonth: '2026-04', date: 'not-a-date' });
    render(<ReportsContent accountBalancesConfirmed transactions={[valid, transfer, invoice]} />);
    fireEvent.click(screen.getByRole('tab', { name: 'Tendências' }));
    expect(screen.queryByText(/Evolução indisponível/)).not.toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('ReportsContent — parcelas futuras fora do período', () => {
  it('não conta lançamentos com data depois de hoje, mas conta os de hoje', () => {
    const hoje = new Date();
    const emDuasSemanas = new Date(hoje.getFullYear(), hoje.getMonth(), hoje.getDate() + 14);
    const deHoje  = expense({ id: 'tx-hoje', category: 'Mercado', date: localKey(hoje), value_cents: cents(80000) });
    const lazer   = expense({ id: 'tx-lazer', category: 'Lazer', date: localKey(hoje), value_cents: cents(20000) });
    const parcela = expense({
      id: 'tx-parcela',
      category: 'Eletrônicos',
      date: localKey(emDuasSemanas),
      value_cents: cents(900000),
      installmentIndex: 3,
      installmentCount: 10,
    });

    render(<ReportsContent accountBalancesConfirmed transactions={[deHoje, lazer, parcela]} />);

    expect(screen.queryByText(/Eletrônicos/)).toBeNull();
    expect(screen.getAllByText(/Mercado/).length).toBeGreaterThan(0);
  });
});

describe('ReportsContent — cobertura do histórico', () => {
  it.each(['loading', 'unavailable', 'filtered'] as const)('não apresenta gráficos nem estado vazio se a cobertura estiver %s', coverage => {
    render(<ReportsContent accountBalancesConfirmed transactions={[expense()]} coverage={coverage} />);
    expect(screen.getByRole('status')).toBeVisible();
    expect(screen.queryByRole('tabpanel')).not.toBeInTheDocument();
    expect(screen.queryByText('Sem dados para este filtro')).not.toBeInTheDocument();
  });

  it('sinaliza dados parciais, oferece carregar mais e omite recomendações e série histórica', () => {
    const load = vi.fn();
    const rows = [
      expense({ id: 'a', date: localKey(new Date()), category: 'Mercado', value_cents: cents(7500) }),
      expense({ id: 'b', date: localKey(new Date()), category: 'Lazer', value_cents: cents(2500) }),
    ];
    const { rerender } = render(<ReportsContent accountBalancesConfirmed transactions={rows} coverage="partial" onLoadMore={load} />);
    expect(screen.getByRole('status')).toHaveTextContent('Histórico parcial');
    expect(screen.getAllByText(/Mercado/).length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: 'Ver Dicas da IA' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Carregar mais lançamentos' }));
    expect(load).toHaveBeenCalledOnce();
    fireEvent.click(screen.getByRole('tab', { name: 'Tendências' }));
    expect(screen.getByText('Evolução indisponível enquanto o histórico estiver parcial.')).toBeVisible();
    rerender(<ReportsContent accountBalancesConfirmed transactions={rows} coverage="complete" />);
    expect(screen.queryByText(/Histórico parcial/)).not.toBeInTheDocument();
    expect(screen.queryByText(/Evolução indisponível/)).not.toBeInTheDocument();
  });
});

describe('ReportsContent — categorias que concentram 80% das despesas', () => {
  it.each([
    { amounts: [90000, 10000], count: 1, total: '900,00' },
    { amounts: [60000, 25000, 15000], count: 2, total: '850,00' },
    { amounts: [60000, 20000, 20000], count: 2, total: '800,00' },
  ])('destaca $count categorias quando os gastos somam R$ $total até o corte', ({ amounts, count, total }) => {
    const date = localKey(new Date());
    const rows = amounts.map((amount, index) => expense({
      id: String(index), date, category: `Categoria ${index + 1}`, value_cents: cents(amount),
    }));
    render(<ReportsContent accountBalancesConfirmed transactions={rows} />);
    expect(screen.getByRole('heading', { name: /Principais despesas/ }))
      .toHaveTextContent(`(${count} ${count === 1 ? 'categoria' : 'categorias'} = R$ ${total})`);
    expect(screen.getByText(`#${count} Categoria ${count}`)).toBeVisible();
    expect(screen.queryByText(`#${count + 1} Categoria ${count + 1}`)).not.toBeInTheDocument();
  });
});

describe('ReportsContent — consumo e investimentos', () => {
  it('destaca o gasto de consumo sem recomendar cortar aplicações', () => {
    const date = localKey(new Date());
    render(<ReportsContent accountBalancesConfirmed transactions={[
      expense({ id: 'gasto', date, category: 'Mercado', value_cents: cents(10000) }),
      expense({ id: 'aporte', date, category: 'Investimento', value_cents: cents(90000) }),
      expense({ id: 'aplicacao', date, category: 'Outros', description: 'Aplicação automática', value_cents: cents(50000) }),
    ]} />);

    expect(screen.getByRole('heading', { name: /Principais despesas/ }))
      .toHaveTextContent('(1 categoria = R$ 100,00)');
    expect(screen.getByText('#1 Mercado')).toBeVisible();
    expect(screen.queryByText(/#\d Investimento/)).not.toBeInTheDocument();
  });

  it('distingue um aporte sem data da despesa de consumo sem data', () => {
    const date = localKey(new Date());
    render(<ReportsContent accountBalancesConfirmed transactions={[
      expense({ id: 'gasto', date }),
      expense({ id: 'aporte', date: 'not-a-date', category: 'Investimento' }),
    ]} />);

    expect(screen.queryByText(/Despesas sem data válida ficaram fora/)).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('tab', { name: 'Tendências' }));
    expect(screen.queryByText(/O gráfico exclui despesas sem data válida/)).not.toBeInTheDocument();
    expect(screen.getByText('Evolução indisponível: há lançamentos sem data válida para a análise mensal.')).toBeVisible();
  });
});

describe('ReportsContent — saldo de referência para Tendências', () => {
  it('mantém o Pareto e não calcula a série com abertura não confirmada; aceita zero confirmado e pausa se a fonte voltar a falhar', () => {
    const spy = vi.spyOn(reportEngine, 'calcPatrimonyEvolution');
    const accounts: Account[] = [{
      id: 'a1', name: 'Conta fictícia', type: 'corrente', balance: cents(300000), openingBalance: cents(300000),
    }];
    const rows = [expense({ date: localKey(new Date()) })];
    const unavailable = 'Evolução indisponível: o saldo atual das contas ainda não foi confirmado.';

    try {
      const { rerender } = render(<ReportsContent transactions={rows} accounts={accounts} accountBalancesConfirmed={false} />);
      expect(screen.getByText('#1 Mercado')).toBeVisible();
      fireEvent.click(screen.getByRole('tab', { name: 'Tendências' }));
      expect(screen.getByRole('heading', { name: 'Pareto 80/20 — Despesas' })).toBeVisible();
      expect(screen.getByText(unavailable)).toBeVisible();
      expect(spy).not.toHaveBeenCalled();

      const confirmed = [{ ...accounts[0]!, balance: cents(0) }];
      rerender(<ReportsContent transactions={rows} accounts={confirmed} accountBalancesConfirmed />);
      expect(screen.queryByText(unavailable)).not.toBeInTheDocument();
      expect(spy).toHaveBeenLastCalledWith(rows, confirmed, expect.any(Date));
      const lastResult = spy.mock.results[spy.mock.results.length - 1];
      const points = lastResult?.type === 'return' ? lastResult.value : undefined;
      expect(points?.[points.length - 1]?.patrimonio).toBe(0);

      spy.mockClear();
      rerender(<ReportsContent transactions={rows} accounts={confirmed} accountBalancesConfirmed={false} />);
      expect(screen.getByText(unavailable)).toBeVisible();
      expect(spy).not.toHaveBeenCalled();
    } finally {
      spy.mockRestore();
    }
  });
});

describe('Leitura dos gráficos sem depender do cursor', () => {
  it('mostra a participação e o acumulado e mantém acessíveis as categorias fora do corte', () => {
    render(<ReportsContent accountBalancesConfirmed transactions={[
      expense({ id: 'a', category: 'Moradia', value_cents: cents(8050) }),
      expense({ id: 'b', category: 'Livros', value_cents: cents(1950) }),
    ]} />);
    expect(screen.getByText('80,5% do total')).toBeVisible();
    expect(screen.getByText('Livros')).not.toBeVisible();
    fireEvent.click(screen.getByText('Outras categorias (1)'));
    expect(screen.getByText('Livros')).toBeVisible();
    expect(screen.getByText('100% acumulado')).toBeVisible();
  });
});
