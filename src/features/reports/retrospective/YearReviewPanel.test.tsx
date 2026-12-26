import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { Transaction } from '../../../shared/types/transaction';
import YearReviewPanel from './YearReviewPanel';

let seq = 0;
function tx(date: string, type: 'entrada' | 'saida', cents: number, category = 'Mercado', description?: string): Transaction {
  seq += 1;
  return {
    id: `p${seq}`, date, type, value_cents: cents as Centavos, category,
    description: description ?? `${category} ${seq}`, schemaVersion: 2,
  } as Transaction;
}

const TODAY = '2026-12-24';

const rows = [
  tx('2025-10-05', 'entrada', 1_000_000, 'Salário'),
  tx('2025-10-10', 'saida', 500_000, 'Mercado'),
  tx('2025-11-05', 'entrada', 1_000_000, 'Salário'),
  tx('2025-11-10', 'saida', 500_000, 'Mercado'),
  tx('2026-10-05', 'entrada', 1_000_000, 'Salário'),
  tx('2026-10-10', 'saida', 1_300_000, 'Mercado', 'ATACADAO DIA A DIA'),
  tx('2026-11-05', 'entrada', 1_200_000, 'Salário'),
  tx('2026-11-10', 'saida', 400_000, 'Mercado'),
  tx('2026-11-12', 'saida', 300_000, 'Pagamento de Fatura', 'ITAU BLACK'),
  tx('2026-12-03', 'saida', 80_000, 'Mercado'),
];

describe('YearReviewPanel', () => {
  it('mostra o ano com meses no vermelho, comparação e o mês em andamento fora da conta', () => {
    render(<YearReviewPanel transactions={rows} today={TODAY} />);
    expect(screen.getByRole('heading', { name: 'Saiu mais do que entrou em 1 de 2 meses.' })).toBeInTheDocument();
    expect(screen.getByText(/Conta de outubro a novembro de 2026/)).toHaveTextContent('Comparado com os mesmos meses de 2025.');
    expect(screen.getByRole('status')).toHaveTextContent('Os lançamentos vão até 03/12/2026.');
    expect(screen.getByRole('status')).toHaveTextContent('Dezembro fica fora da conta');

    const months = screen.getByRole('list', { name: 'Mês a mês' });
    expect(within(months).getByText('no vermelho')).toBeInTheDocument();
    expect(within(months).getByText('em andamento')).toBeInTheDocument();

    expect(screen.getByText('Fatura paga sem as compras do cartão lançadas.', { exact: false })).toBeInTheDocument();
    const biggest = screen.getByRole('heading', { name: 'Maiores gastos de uma vez' }).closest('section')!;
    expect(within(biggest).getByText('ATACADAO DIA A DIA')).toBeInTheDocument();
    expect(within(biggest).queryByText('ITAU BLACK')).not.toBeInTheDocument();
  });

  it('troca para o fechamento de um mês e compara com a média dos meses antes', () => {
    render(<YearReviewPanel transactions={rows} today={TODAY} />);
    fireEvent.change(screen.getByLabelText('Período'), { target: { value: '2026-11' } });
    expect(screen.getByRole('heading', { name: /Novembro fechou com/ })).toBeInTheDocument();
    expect(screen.getByText(/Fechamento de novembro de 2026/)).toHaveTextContent('Comparado com a média de outubro de 2026.');
    expect(screen.queryByRole('list', { name: 'Mês a mês' })).not.toBeInTheDocument();
  });

  it('troca de ano e volta para o ano inteiro', () => {
    render(<YearReviewPanel transactions={rows} today={TODAY} />);
    fireEvent.change(screen.getByLabelText('Ano'), { target: { value: '2025' } });
    expect(screen.getByRole('heading', { name: 'Entrou mais do que saiu em todos os 2 meses.' })).toBeInTheDocument();
    expect(screen.getByLabelText('Período')).toHaveValue('ano');
  });

  it('sem mês fechado mostra um aviso em vez dos números', () => {
    render(<YearReviewPanel transactions={[tx('2026-12-02', 'saida', 1_000)]} today={TODAY} />);
    expect(screen.getByText('Ainda não há um mês fechado para a retrospectiva.')).toBeInTheDocument();
  });
});
