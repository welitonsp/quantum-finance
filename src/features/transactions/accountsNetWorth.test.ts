import { describe, it, expect } from 'vitest';
import type { Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { computeAccountsNetWorth, getAccountsLiabilitiesCoverage } from './accountsNetWorth';

const acc = (type: Account['type'], balance: number) => ({ type, balance: balance as Centavos });

describe('computeAccountsNetWorth', () => {
  it('soma os bens ao patrimônio e mantém a dívida descontada', () => {
    const r = computeAccountsNetWorth([acc('corrente', 100000)], 0, 4000000, 20000000);
    expect(r).toMatchObject({ totalAtivos: 201000, totalPassivos: 40000, patrimonioLiquido: 161000 });
  });

  it('não confirma o patrimônio sem a lista de bens', () => {
    const ok = { cardsLoading: false, cardsReady: true, debtsLoading: false, debtsReady: true, hasCards: false, historyCoverage: 'complete' as const };
    expect(getAccountsLiabilitiesCoverage({ ...ok, assetsStatus: 'loading' })).toBe('loading');
    expect(getAccountsLiabilitiesCoverage({ ...ok, assetsStatus: 'unavailable' })).toBe('unavailable');
    expect(getAccountsLiabilitiesCoverage({ ...ok, assetsStatus: 'ready' })).toBe('complete');
  });

  it('soma faturas e dívidas ao passivo e reduz o patrimônio', () => {
    const r = computeAccountsNetWorth([acc('corrente', 250000), acc('poupanca', 1000000)], 50000, 800000);
    expect(r.totalAtivos).toBe(12500);
    expect(r.totalPassivos).toBe(8500);
    expect(r.patrimonioLiquido).toBe(4000);
    expect(r.passivosExtrasCents).toBe(850000);
  });

  it('conta do tipo cartão/dívida entra pelo valor absoluto', () => {
    const r = computeAccountsNetWorth([acc('corrente', 10000), acc('divida', -3000)]);
    expect(r.totalPassivos).toBe(30);
    expect(r.patrimonioLiquido).toBe(70);
  });

  it('valor negativo de fatura/dívida não reduz o passivo', () => {
    const r = computeAccountsNetWorth([acc('corrente', 10000)], -500, -100);
    expect(r.totalPassivos).toBe(0);
    expect(r.passivosExtrasCents).toBe(0);
  });

  it('sem contas e sem passivos: tudo zero', () => {
    expect(computeAccountsNetWorth([])).toEqual({ totalAtivos: 0, totalPassivos: 0, patrimonioLiquido: 0, passivosExtrasCents: 0 });
  });
});


describe('getAccountsLiabilitiesCoverage', () => {
  const confirmed = {
    cardsLoading: false, cardsReady: true, debtsLoading: false, debtsReady: true, hasCards: true,
    historyCoverage: 'complete' as const,
  };

  it.each([
    [{ cardsLoading: true }, 'loading'],
    [{ debtsLoading: true }, 'loading'],
    [{ cardsReady: false }, 'unavailable'],
    [{ debtsReady: false }, 'unavailable'],
    [{ historyCoverage: 'loading' }, 'loading'],
    [{ historyCoverage: 'partial' }, 'history'],
    [{ historyCoverage: 'filtered' }, 'history'],
    [{ historyCoverage: 'unavailable' }, 'history'],
    [{ hasCards: false, historyCoverage: 'unavailable' }, 'complete'],
    [{}, 'complete'],
    [{ cardInvoiceDateUnconfirmed: true }, 'payment-date'],
    [{ cardInvoiceDateUnconfirmed: true, historyCoverage: 'partial' }, 'history'],
  ] as const)('checks sources %j → %s', (override, expected) => {
    expect(getAccountsLiabilitiesCoverage({ ...confirmed, ...override })).toBe(expected);
  });
});
