import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { CardInvoiceCheck } from './CardInvoiceCheck';
import type { CardInvoiceSummary } from '../../../shared/lib/itauCardInvoice';

const base: CardInvoiceSummary = {
  bank: 'itau', dueDateISO: '2026-11-05', totalCents: 150000, sumCents: 150000, matchesTotal: true,
  checkedAgainstCents: 150000, rowCount: 78, futureInstallmentsSkipped: 10,
};

describe('CardInvoiceCheck', () => {
  it('diz que a soma confere com o total da fatura', () => {
    render(<CardInvoiceCheck summary={base} />);
    expect(screen.getByText('Fatura Itaú com vencimento em 05/11/2026')).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('78 lançamentos somam');
    expect(screen.getByRole('status')).toHaveTextContent('igual ao total da fatura');
    expect(screen.getByRole('status')).toHaveTextContent('10 parcelas de faturas futuras ficaram de fora');
  });

  it('avisa quando a soma não bate', () => {
    render(<CardInvoiceCheck summary={{ ...base, sumCents: 140000, matchesTotal: false, futureInstallmentsSkipped: 0 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('mas a fatura diz');
    expect(screen.getByRole('status')).toHaveTextContent('Confira as linhas antes de importar');
    expect(screen.queryByText(/faturas futuras/)).not.toBeInTheDocument();
  });

  it('uma parcela futura no singular', () => {
    render(<CardInvoiceCheck summary={{ ...base, futureInstallmentsSkipped: 1 }} />);
    expect(screen.getByRole('status')).toHaveTextContent('1 parcela de fatura futura ficou de fora');
  });
});
