// Patrimônio usa as faturas já calculadas e nunca soma passivo sem confirmação. Dados fictícios.
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { UseAssetsReturn } from '../../hooks/useAssets';
import { todayLocalISO } from '../../shared/lib/txDate';

const store = vi.hoisted(() => ({ current: null as unknown }));
vi.mock('../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('../../hooks/useAssets', () => ({
  useAssets: () => store.current,
  sumAssetsCents: (assets: { valueCents: number }[]) => assets.reduce((sum, a) => sum + a.valueCents, 0),
}));

vi.mock('../../contexts/NavigationContext', () => ({ useNavigation: () => ({ setCurrentPage: vi.fn() }) }));
vi.mock('../../hooks/useAccounts', () => ({ useAccounts: () => ({ accounts: [{ id: 'a', name: 'Conta', type: 'corrente', balance: 500_000 }], loadingAccounts: false }) }));
vi.mock('../../hooks/useCreditCards', () => ({ useCreditCards: () => ({ cards: [{ id: 'c1' }, { id: 'c2' }], totalFaturaCents: 0, loading: false }) }));
vi.mock('../../hooks/useDebts', () => ({ useDebts: () => ({ debts: [{ id: 'd', active: true, remainingCents: 100_000 }], loading: false }) }));
vi.mock('../../hooks/useGoals', () => ({ useGoals: () => ({ goals: [], loading: false }) }));

import PatrimonioPage from './PatrimonioPage';

const house = { id: 'h', name: 'Casa fictícia', kind: 'imovel' as const, valueCents: 20_000_000 as Centavos, valuedOn: '2026-01-10' };
const assetStore = (over: Partial<UseAssetsReturn> = {}): UseAssetsReturn => ({
  assets: [], status: 'ready',
  addAsset: vi.fn(() => Promise.resolve()), updateAsset: vi.fn(() => Promise.resolve()), removeAsset: vi.fn(() => Promise.resolve()),
  ...over,
});
beforeEach(() => { store.current = assetStore(); });

const invoice = 63_630 as Centavos;

describe('PatrimonioPage', () => {
  it('desconta as faturas dos cartões do patrimônio', () => {
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="complete" />);
    expect(screen.getByText(/1\.636,30/)).toBeInTheDocument();
    expect(screen.getByText(/3\.363,70/)).toBeInTheDocument();
    expect(screen.getByText('2 cartões')).toBeInTheDocument();
  });

  it('sem confirmação das faturas não mostra passivo nem patrimônio', () => {
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="history" />);
    expect(screen.getAllByText('—')).toHaveLength(2);
    expect(screen.queryByText(/636,30/)).not.toBeInTheDocument();
  });

  it('soma o bem ao patrimônio, sem mexer no saldo das contas', () => {
    store.current = assetStore({ assets: [house] });
    render(<PatrimonioPage uid="u1" cardInvoiceCents={0 as Centavos} liabilitiesCoverage="complete" />);
    expect(screen.getByText(/205\.000,00/)).toBeInTheDocument();
    expect(screen.getByText(/204\.000,00/)).toBeInTheDocument();
    expect(screen.getByText('1 conta + 1 bem')).toBeInTheDocument();
    expect(screen.getByText(/Saldo total: R\$\s*5\.000,00/)).toBeInTheDocument();
    expect(screen.getByText('Imóvel, valor de 10/01/2026')).toBeInTheDocument();
  });

  it('cadastra um bem com o valor digitado', async () => {
    const current = assetStore();
    store.current = current;
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Adicionar bem' }));
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bem' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Escreva o nome do bem.');
    fireEvent.change(screen.getByLabelText('Nome do bem'), { target: { value: ' Casa fictícia ' } });
    fireEvent.change(screen.getByLabelText('Quanto vale hoje (R$)'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bem' }));
    expect(screen.getByRole('alert')).toHaveTextContent('maior que zero');
    fireEvent.change(screen.getByLabelText('Quanto vale hoje (R$)'), { target: { value: '200.000,50' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bem' }));
    await waitFor(() => expect(current.addAsset).toHaveBeenCalledWith({
      name: 'Casa fictícia', kind: 'imovel', valueCents: 20_000_050, valuedOn: todayLocalISO(),
    }));
  });

  it('edita o valor, e trocar só o nome mantém a data do valor', async () => {
    const current = assetStore({ assets: [house] });
    store.current = current;
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Editar Casa fictícia' }));
    fireEvent.change(screen.getByLabelText('Nome do bem'), { target: { value: 'Sobrado fictício' } });
    fireEvent.click(screen.getByRole('button', { name: 'Salvar bem' }));
    await waitFor(() => expect(current.updateAsset).toHaveBeenCalledWith('h', expect.objectContaining({ valueCents: 20_000_000, valuedOn: '2026-01-10' })));
  });

  it('só exclui depois de confirmar', async () => {
    const current = assetStore({ assets: [house] });
    store.current = current;
    render(<PatrimonioPage uid="u1" cardInvoiceCents={invoice} liabilitiesCoverage="complete" />);
    fireEvent.click(screen.getByRole('button', { name: 'Excluir Casa fictícia' }));
    expect(current.removeAsset).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Excluir bem' }));
    await waitFor(() => expect(current.removeAsset).toHaveBeenCalledWith('h'));
  });
});
