import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { DailyBriefingCard } from './DailyBriefingCard';
import type { Centavos } from '../../shared/types/money';
import type { Transaction } from '../../shared/types/transaction';

function tx(id: string, type: 'entrada' | 'saida', cents: number, date: string): Transaction {
  return { id, description: 'Lançamento', value_cents: cents as Centavos, schemaVersion: 2, type, category: 'Diversos', date } as Transaction;
}

function month(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

function renderCard(transactions: Transaction[]) {
  return render(
    <DailyBriefingCard
      transactions={transactions}
      accounts={[]}
      cardOpenInvoicesCents={0 as Centavos}
      currentMonth={month()}
      forecastStatus="ready"
      budgets={[]}
    />,
  );
}

describe('DailyBriefingCard — poupança do mês', () => {
  it('gasto acima da receita mostra o déficit em reais, não um percentual absurdo', () => {
    renderCard([tx('a', 'entrada', 8, `${month()}-01`), tx('b', 'saida', 7250, `${month()}-01`)]);
    expect(screen.getByText('Gasto acima da receita do mês')).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?72,42/)).toBeInTheDocument();
    expect(screen.queryByText(/90\.525/)).not.toBeInTheDocument();
  });

  it('com sobra mostra a taxa de poupança em percentual', () => {
    renderCard([tx('a', 'entrada', 100000, `${month()}-01`), tx('b', 'saida', 75000, `${month()}-01`)]);
    expect(screen.getByText('Taxa de poupança do mês')).toBeInTheDocument();
    expect(screen.getByText('25,0%')).toBeInTheDocument();
  });
});

describe('DailyBriefingCard — lançamentos realizados até hoje', () => {
  afterEach(() => vi.useRealTimers());

  function fixDate() {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 10, 23, 30));
  }

  it('inclui o próprio dia e não conta receita ou despesa futura na poupança realizada', () => {
    fixDate();
    renderCard([
      tx('receita-realizada', 'entrada', 100000, '2026-01-10'),
      tx('despesa-realizada', 'saida', 75000, '2026-01-10'),
      tx('receita-futura', 'entrada', 90000, '2026-01-11'),
      tx('despesa-futura', 'saida', 15000, '2026-01-11'),
    ]);
    expect(screen.getByText('25,0%')).toBeInTheDocument();
    expect(screen.getByText(/Resultado previsto do mês/)).toBeInTheDocument();
    // A receita agendada entra na projeção; só o gasto realizado define o ritmo.
    expect(screen.getByText(/R\$\s?425,00/)).toBeInTheDocument();
  });

  it('não cria cartão de poupança ou de previsão quando só há lançamentos futuros', () => {
    fixDate();
    renderCard([tx('receita-futura', 'entrada', 100000, '2026-01-11')]);
    expect(screen.queryByText('Briefing de Hoje')).not.toBeInTheDocument();
  });

  it('não alerta sobre gasto acima da média com base numa despesa de amanhã', () => {
    fixDate();
    renderCard([
      ...Array.from({ length: 5 }, (_, i) => tx('historico-' + i, 'saida', 2000, '2025-12-20')),
      tx('despesa-hoje', 'saida', 10000, '2026-01-10'),
      tx('despesa-amanha', 'saida', 15000, '2026-01-11'),
    ]);
    expect(screen.queryByText(/Diversos.* acima da média/)).not.toBeInTheDocument();
  });
});

describe('DailyBriefingCard — resultado do mês', () => {
  afterEach(() => vi.useRealTimers());

  it('mostra resultado mensal, não saldo de conta, e recalcula quando muda a receita prevista', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 10, 12));
    const props = {
      transactions: [tx('despesa', 'saida', 10000, '2026-01-01')],
      accounts: [], cardOpenInvoicesCents: 0 as Centavos, currentMonth: '2026-01', budgets: [], forecastStatus: 'ready' as const,
    };
    const { rerender } = render(<DailyBriefingCard {...props} />);
    expect(screen.getByText(/Resultado previsto do mês/)).toBeInTheDocument();
    expect(screen.getByText(/R\$\s?310,00/)).toBeInTheDocument();
    rerender(<DailyBriefingCard {...props} pendingRecurringIncomeCents={50000 as Centavos} />);
    expect(screen.getByText(/R\$\s?190,00/)).toBeInTheDocument();
    expect(screen.queryByText(/R\$\s?310,00/)).not.toBeInTheDocument();
  });

  it.each(['loading', 'unavailable'] as const)(
    'mostra poupança realizada, mas não projeta com receitas recorrentes %s',
    (forecastStatus) => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date(2026, 0, 10, 12));
      const props = {
        transactions: [tx('receita', 'entrada', 100000, '2026-01-01'), tx('despesa', 'saida', 10000, '2026-01-01')],
        accounts: [], cardOpenInvoicesCents: 0 as Centavos, currentMonth: '2026-01', budgets: [],
      };
      const { rerender } = render(<DailyBriefingCard {...props} forecastStatus="ready" pendingRecurringIncomeCents={50000 as Centavos} />);
      expect(screen.getByText(/R\$\s?1\.190,00/)).toBeInTheDocument();

      rerender(<DailyBriefingCard {...props} forecastStatus={forecastStatus} pendingRecurringIncomeCents={50000 as Centavos} />);
      expect(screen.getByText('Taxa de poupança do mês')).toBeInTheDocument();
      expect(screen.getByText('90,0%')).toBeInTheDocument();
      expect(screen.getByRole('status')).toHaveTextContent(/receitas recorrentes/i);
      expect(screen.queryByText(/Resultado previsto do mês|1\.190,00/)).not.toBeInTheDocument();

      rerender(<DailyBriefingCard {...props} forecastStatus="ready" pendingRecurringIncomeCents={0 as Centavos} />);
      expect(screen.getByText(/R\$\s?690,00/)).toBeInTheDocument();
      expect(screen.queryByRole('status')).not.toBeInTheDocument();
    },
  );

  it('distingue previsão pausada de histórico vazio quando só há despesas', () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(2026, 0, 10, 12));
    const { rerender } = render(<DailyBriefingCard transactions={[tx('despesa', 'saida', 10000, '2026-01-01')]}
      accounts={[]} cardOpenInvoicesCents={0 as Centavos} currentMonth="2026-01" budgets={[]} forecastStatus="unavailable" />);
    expect(screen.getByText('Briefing de Hoje')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Receitas recorrentes não confirmadas');
    rerender(<DailyBriefingCard transactions={[]} accounts={[]} cardOpenInvoicesCents={0 as Centavos}
      currentMonth="2026-01" budgets={[]} forecastStatus="unavailable" />);
    expect(screen.queryByText('Briefing de Hoje')).not.toBeInTheDocument();
  });

  it('não mostra projeção a partir de histórico vazio', () => {
    renderCard([]);
    expect(screen.queryByText('Briefing de Hoje')).not.toBeInTheDocument();
  });
});

it('prioriza a revisão do contrato sem ocultar o déficit nem criar uma quarta linha', () => {
  vi.useFakeTimers({toFake:['Date']});
  try {
    vi.setSystemTime(new Date(2026,11,15,12));
    const {container} = render(<DailyBriefingCard currentMonth="2026-12" forecastStatus="ready"
      transactions={[tx('a','entrada',500,'2026-12-01'),tx('b','saida',2000,'2026-12-02')]}
      accounts={[]} budgets={[]} cardOpenInvoicesCents={0 as Centavos}
      tasks={[{id:'a',active:true,description:'Seguro',dueDay:4,category:'Casa',value:130,endDate:'2026-12-25'}]} />);
    expect(screen.getByText('Revisar Seguro')).toBeVisible();
    expect(screen.getByText('Gasto acima da receita do mês')).toBeVisible();
    expect(container.querySelectorAll('.border-l-2').length).toBeLessThanOrEqual(3);
  } finally { vi.useRealTimers(); }
});
