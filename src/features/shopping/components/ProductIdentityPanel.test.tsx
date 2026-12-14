import { fireEvent, render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import ProductIdentityPanel from './ProductIdentityPanel';

function observation(name: string, id: string): PriceObservation {
  return { id, uid: 'ficticio', productName: name, store: 'LOJA FICTICIA',
    unitPriceCents: 100 as Centavos, quantity: '1', unit: 'un',
    observedAt: '2026-07-04', createdAt: '2026-07-04T12:00:00Z', schemaVersion: 1 };
}

describe('ProductIdentityPanel', () => {
  it('mostra uma família Arroz sem somar preços ou perder descrições', () => {
    render(<ProductIdentityPanel observations={[
      observation('ARROZ TIPO 1 C 5KG', '1'),
      observation('ARROZ TIPO 1 D 5KG', '2'),
      observation('ARROZ INTEGRAL 1KG', '3'),
      observation('PRODUTO XYZ', '4'),
    ]} />);
    const panel = screen.getByRole('region', { name: 'Identidade dos produtos' });
    expect(within(panel).getByText('Mercearia · 3 observações')).toBeInTheDocument();
    expect(within(panel).getByText('ARROZ TIPO 1 C 5KG')).toBeInTheDocument();
    expect(within(panel).getByText('ARROZ TIPO 1 D 5KG')).toBeInTheDocument();
    expect(within(panel).getByText('ARROZ INTEGRAL 1KG')).toBeInTheDocument();
    expect(within(panel).getByText(/classificação pendente/i)).toBeInTheDocument();
    expect(within(panel).queryByText(/R\$/)).not.toBeInTheDocument();
  });

  it('busca descrições e categorias sem alterar registros', () => {
    render(<ProductIdentityPanel observations={[
      observation('ARROZ TIPO 1 C', '1'),
      observation('DETERGENTE 500ML', '2'),
    ]} />);
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'limpeza' } });
    expect(screen.getByText('Limpeza · 1 observação')).toBeInTheDocument();
    expect(screen.queryByText('Mercearia · 1 observação')).not.toBeInTheDocument();
  });

  it('não cria catálogo com histórico vazio', () => {
    render(<ProductIdentityPanel observations={[]} />);
    expect(screen.queryByRole('region', { name: 'Identidade dos produtos' })).not.toBeInTheDocument();
  });
});
