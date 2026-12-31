import { describe, expect, it } from 'vitest';
import type { Transaction } from '../shared/types/transaction';
import { applyTransactionFilters, type TransactionFilterCriteria } from '../features/transactions/hooks/useTransactionFilters';
import { generateTransactionImportHash, normalizeImportTransaction } from '../shared/services/LedgerService';
import { cardPeople, payWayOf, whoAndHow } from './cardPeople';

const tx = (id: string, extra: Partial<Transaction>): Transaction => ({
  id, description: `Compra ${id}`, type: 'saida', category: 'Outros', date: '2026-11-10', cardId: 'c1', ...extra,
});
const ana = tx('1', { cardHolder: 'ANA LÚCIA TESTE', cardFinal: '1111', cardChannel: 'carteira_digital' });
const bia = tx('2', { cardHolder: 'BIA TESTE', cardFinal: '2222', cardChannel: 'virtual' });
const semSimbolo = tx('3', { cardHolder: 'BIA TESTE', cardFinal: '3333' });
const sms = tx('4', { cardFinal: '1111' });
const manual = tx('5', {});
const all = [bia, ana, semSimbolo, sms, manual];

describe('quem usou o cartão', () => {
  const people = cardPeople(all);

  it('lista as pessoas com os finais de cada uma', () => {
    expect(people.people).toEqual([
      { id: 'ana lucia teste', label: 'Ana', finals: ['1111'] },
      { id: 'bia teste', label: 'Bia', finals: ['2222', '3333'] },
    ]);
  });

  it('acha o nome da compra do SMS pelo final, só no mesmo cartão', () => {
    expect(people.personOf(sms)?.label).toBe('Ana');
    expect(people.personOf({ ...sms, cardId: 'c2' })).toBeNull();
    expect(people.personOf(manual)).toBeNull();
  });

  it('escreve o nome inteiro quando o primeiro nome se repete', () => {
    const two = cardPeople([ana, tx('6', { cardHolder: 'ANA PAULA TESTE' })]);
    expect(two.people.map(p => p.label)).toEqual(['Ana Lucia Teste', 'Ana Paula Teste']);
  });

  it('diz como foi pago só quando a fatura informa', () => {
    expect(whoAndHow(ana, people)?.label).toBe('Ana · Celular');
    expect(whoAndHow(semSimbolo, people)?.label).toBe('Bia');
    expect(whoAndHow(manual, people)).toBeNull();
    expect([ana, bia, semSimbolo, manual].map(payWayOf)).toEqual(['carteira_digital', 'virtual', 'sem_simbolo', null]);
  });

  it('filtra as movimentações por pessoa e por forma de pagamento', () => {
    const base: TransactionFilterCriteria = {
      search: '', filterType: 'all', filterCat: '', dateFrom: '', dateTo: '', minCents: null, maxCents: null,
      filterOrigin: '', filterReconciliationStatus: 'all', filterRisk: 'all', sortBy: 'date_desc', people,
    };
    const ids = (extra: Partial<TransactionFilterCriteria>) => applyTransactionFilters(all, { ...base, ...extra }).map(t => t.id).sort();
    expect(ids({ filterPerson: 'ana lucia teste' })).toEqual(['1', '4']);
    expect(ids({ filterPerson: 'bia teste', filterPayWay: 'virtual' })).toEqual(['2']);
    expect(ids({ filterPayWay: 'sem_simbolo' })).toEqual(['3']);
    expect(ids({ search: 'lúcia' })).toEqual(['1']);
  });

  it('não muda a identidade da importação: reimportar não duplica', async () => {
    const row = { description: 'Loja', value_cents: 1000, type: 'saida', category: 'Outros', date: '2026-11-10', source: 'pdf' as const, cardId: 'c1' };
    const before = normalizeImportTransaction(row)!;
    const after = normalizeImportTransaction({ ...row, cardHolder: 'ANA TESTE', cardFinal: '1111', cardChannel: 'virtual' })!;
    expect(after).toMatchObject({ cardHolder: 'ANA TESTE', cardFinal: '1111', cardChannel: 'virtual' });
    expect(await generateTransactionImportHash('u', after)).toBe(await generateTransactionImportHash('u', before));
  });
});
