import { beforeEach, describe, expect, it, vi } from 'vitest';

const { askAi } = vi.hoisted(() => ({ askAi: vi.fn() }));
vi.mock('../../../utils/aiCategorize', () => ({ batchCategorizeDescriptions: askAi }));

import type { UserCategoryRule } from '../../../hooks/useCategoryRules';
import type { ParsedTransaction } from './importTypes';
import { categorizeImportRows } from './categorizeImportRows';
import { categoryTypeLookup } from '../../../utils/categoryDirection';
import { blockedFileMessage } from './parseErrorMessage';
import { FILE_TOO_LARGE, FILE_TOO_LARGE_MESSAGE } from '../../../shared/lib/importLimits';

const row = (description: string, extra: Partial<ParsedTransaction> = {}): ParsedTransaction => ({
  id: description, description, type: 'saida', category: 'Diversos', date: '2026-01-10', ...extra,
} as ParsedTransaction);

const RULES = [{ id: 'r1', category: 'Lazer', keywords: ['uber'] }] as unknown as UserCategoryRule[];

beforeEach(() => {
  askAi.mockReset();
  askAi.mockResolvedValue({});
});

describe('categorizeImportRows', () => {
  it('a regra da pessoa vence o dicionário, e a categoria do banco vem depois dos dois', async () => {
    const byRule = row('UBER VIAGEM');
    const byBank = row('ZZQX LOJA FICTICIA', { _bankCategory: 'Vestuário' });
    await categorizeImportRows([byRule, byBank], RULES, []);
    expect(byRule.category).toBe('Lazer');
    expect(byBank.category).toBe('Vestuário');
    expect(askAi).not.toHaveBeenCalled();
  });

  it('a IA recebe só gastos sem categoria, sem repetir descrição, e marca o que sugeriu', async () => {
    askAi.mockResolvedValue({ 'ZZQX UM': 'Moradia' });
    const rows = [row('ZZQX UM'), row('ZZQX UM', { id: 'b' }), row('ZZQX DOIS'), row('ZZQX RECEBIDO', { type: 'entrada' })];
    await categorizeImportRows(rows, [], ['Casa']);
    expect(askAi).toHaveBeenCalledExactlyOnceWith(['ZZQX UM', 'ZZQX DOIS'], ['Casa']);
    expect(rows.map(tx => [tx.category, tx._aiCategorized ?? false])).toEqual([
      ['Moradia', true], ['Moradia', true], ['Diversos', false], ['Diversos', false],
    ]);
  });

  it('nenhuma fonte põe categoria do outro lado: entrada sem despesa, saída sem receita', async () => {
    const types = categoryTypeLookup([{ name: 'PAGAMENTO CARTÃO C6 BANK', type: 'saida' }]);
    const rules = [{ category: 'PAGAMENTO CARTÃO C6 BANK', keywords: ['pix transf'] }];
    askAi.mockResolvedValue({ 'ZZQX QWERT': 'Salário' });
    const pixIn = row('PIX TRANSF WELITON', { type: 'entrada' });
    const pixOut = row('PIX TRANSF WELITON', { id: 'out' });
    const bankIn = row('ZZQX LOJA DEVOLVE', { type: 'entrada', _bankCategory: 'Alimentação' });
    const semNada = row('ZZQX QWERT');
    await categorizeImportRows([pixIn, pixOut, bankIn, semNada], rules, [], types);
    expect(pixIn.category).toBe('Diversos');
    expect(pixOut.category).toBe('PAGAMENTO CARTÃO C6 BANK');
    expect(bankIn.category).toBe('Diversos');
    expect(semNada.category).toBe('Diversos');
    expect(semNada._aiCategorized).toBeUndefined();
  });

  it('estorno de loja que está no dicionário de gastos vira Estorno de compra', async () => {
    const estorno = row('ESTORNO Google One', { type: 'entrada', category: 'Importado' });
    const compra = row('Google One');
    await categorizeImportRows([estorno, compra], [], []);
    expect(estorno.category).toBe('Estorno de compra');
    expect(compra.category).toBe('Apps e nuvem');
  });

  it('a parcela nova segue a parcela anterior, antes da regra e da categoria do banco', async () => {
    const saved = [{ ...row('LOJA FICTICIA 03/10', { cardId: 'c1', value_cents: 5000 as never }), category: 'Eletrônicos' }] as never[];
    const parcela = row('LOJA FICTICIA 04/10', { cardId: 'c1', value_cents: 5000 as never, _bankCategory: 'Vestuário' });
    await categorizeImportRows([parcela], [{ category: 'Lazer', keywords: ['loja'] }] as unknown as UserCategoryRule[], [], undefined, saved);
    expect(parcela.category).toBe('Eletrônicos');
  });

  it('pede à IA no máximo 100 descrições por vez', async () => {
    await categorizeImportRows(Array.from({ length: 101 }, (_, i) => row(`ZZQX ${'A'.repeat(i + 1)}Q`)), [], []);
    expect(askAi.mock.calls.map(call => (call[0] as string[]).length)).toEqual([100, 1]);
  });
});

describe('blockedFileMessage', () => {
  it('explica o arquivo recusado e deixa os outros erros seguirem', () => {
    expect(blockedFileMessage(FILE_TOO_LARGE)).toBe(FILE_TOO_LARGE_MESSAGE);
    expect(blockedFileMessage('COLUMNS_NOT_FOUND')).toBeNull();
    expect(blockedFileMessage(undefined)).toBeNull();
  });
});
