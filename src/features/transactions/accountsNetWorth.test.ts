import { describe, it, expect } from 'vitest';
import type { Account } from '../../shared/types/transaction';
import type { Centavos } from '../../shared/types/money';
import { computeAccountsNetWorth } from './accountsNetWorth';

const acc = (type: Account['type'], balance: number) => ({ type, balance: balance as Centavos });

describe('computeAccountsNetWorth', () => {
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
