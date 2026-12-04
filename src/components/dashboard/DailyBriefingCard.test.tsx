import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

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
