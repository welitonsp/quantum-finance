// Aviso de extrato atrasado na tela Hoje. Dados fictícios.
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it } from 'vitest';
import type { Transaction } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { StaleStatementsNotice } from './StaleStatementsNotice';

const txs = [
  { id: '1', date: '2026-12-03', type: 'saida', value_cents: 100 as Centavos, accountId: 'a1' },
  { id: '2', date: '2026-11-26', type: 'saida', value_cents: 100 as Centavos, cardId: 'c1' },
] as unknown as Transaction[];
const sources = [
  { kind: 'account' as const, id: 'a1', name: 'Itaú' },
  { kind: 'card' as const, id: 'c1', name: 'Personalite' },
];

beforeEach(() => localStorage.clear());

describe('StaleStatementsNotice', () => {
  it('mostra cada conta e cartão atrasado com a data e os dias, e o botão de importar', () => {
    render(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-24" ready
      importAction={<button type="button">Importar extrato</button>} />);
    expect(screen.getByRole('heading', { name: 'Extratos atrasados' })).toBeInTheDocument();
    const rows = screen.getAllByTestId('stale-statement-row');
    expect(rows[0]).toHaveTextContent('Personalite');
    expect(rows[0]).toHaveTextContent('Cartão · última compra em 26/11');
    expect(rows[0]).toHaveTextContent('há 28 dias');
    expect(rows[1]).toHaveTextContent('Conta · último lançamento em 03/12');
    expect(screen.getByRole('button', { name: 'Importar extrato' })).toBeInTheDocument();
  });

  it('"Agora não" esconde até o dia seguinte', () => {
    const { unmount } = render(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-24" ready />);
    fireEvent.click(screen.getByRole('button', { name: 'Agora não' }));
    expect(screen.queryByTestId('stale-statements')).not.toBeInTheDocument();
    unmount();

    render(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-24" ready />);
    expect(screen.queryByTestId('stale-statements')).not.toBeInTheDocument();
  });

  it('volta no dia seguinte', () => {
    localStorage.setItem('qf:extrato-atrasado:adiado-ate', '2026-12-24');
    render(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-25" ready />);
    expect(screen.getByTestId('stale-statements')).toBeInTheDocument();
  });

  it('não avisa enquanto o histórico não está completo, nem quando está tudo em dia', () => {
    const { container, rerender } = render(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-24" ready={false} />);
    expect(container).toBeEmptyDOMElement();
    rerender(<StaleStatementsNotice transactions={txs} sources={sources} todayISO="2026-12-03" ready />);
    expect(container).toBeEmptyDOMElement();
  });

  it('com uma fonte só, o título fica no singular', () => {
    render(<StaleStatementsNotice transactions={txs} sources={[sources[0]!]} todayISO="2026-12-24" ready />);
    expect(screen.getByRole('heading', { name: 'Extrato atrasado' })).toBeInTheDocument();
  });
});
