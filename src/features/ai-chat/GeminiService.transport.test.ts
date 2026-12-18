import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { RecurringTask, Transaction } from '../../shared/types/transaction';

const send = vi.hoisted(() => vi.fn());
vi.mock('firebase/functions', () => ({ httpsCallable: vi.fn() }));
vi.mock('../../shared/api/firebase/index', () => ({ functions: undefined }));
vi.mock('../../shared/config/backend', () => ({ DATA_BACKEND: 'supabase' }));
vi.mock('./quantumAiSupabase', () => ({ callQuantumAiSupabase: send }));
vi.mock('../../shared/lib/firebaseErrorHandling', () => ({
  getUserFriendlyErrorMessage: vi.fn(),
  logSanitizedFirebaseError: vi.fn(),
}));

import { FINANCIAL_CONTEXT_MAX_ROWS, GeminiService } from './GeminiService';

describe('transporte do contexto financeiro para a IA', () => {
  beforeEach(() => {
    send.mockReset();
    send.mockResolvedValue({ reply: 'Resposta fictícia' });
  });

  const purchase = {
    id: 'id-interno-ficticio', uid: 'usuario-ficticio', account: 'conta-ficticia',
    date: '2026-12-01', value_cents: 10001 as Centavos, type: 'saida',
    category: 'Alimentação', description: 'Compra teste@example.test',
  } as Transaction;
  const recurring = {
    id: 'recorrencia-ficticia', description: 'Mensalidade teste@example.test',
    dueDay: 5, active: true, type: 'saida', category: 'Moradia', value_cents: 245 as Centavos,
  } as RecurringTask;
  const context = {
    saldo: 301.97, entradas: 1000, saidas: 698.03, currentMonth: 12, currentYear: 2026,
    transactions: Array.from({ length: 51 }, (_, i) => ({ ...purchase, id: `interno-${i + 1}` })),
    recurringTasks: Array.from({ length: 51 }, (_, i) => ({
      ...recurring, description: `Mensalidade ${i + 1} teste@example.test`,
    })),
  };

  it.each(['chatWithQuantumAI', 'generateAuditReport'] as const)(
    'limita ao necessário antes de enviar %s',
    async op => {
      const reply = op === 'chatWithQuantumAI'
        ? await GeminiService.getFinancialAdvice('Pergunta fictícia', context)
        : await GeminiService.generateAuditReport(context);
      expect(reply).toBe('Resposta fictícia');
      expect(send).toHaveBeenCalledOnce();
      const [actualOp, body, timeout] = send.mock.calls[0]!;
      expect([actualOp, timeout]).toEqual([op, 60]);
      const sent = body.financialContext;
      expect(sent).toMatchObject({ saldo: 301.97, entradas: 1000, saidas: 698.03, currentMonth: 12, currentYear: 2026 });
      expect(sent.transactions).toHaveLength(FINANCIAL_CONTEXT_MAX_ROWS);
      expect(sent.transactions[0]).toEqual({
        date: '2026-12-01', value_cents: 10001, type: 'saida',
        category: 'Alimentação', description: 'Compra [EMAIL]',
      });
      expect(sent.recurringTasks).toHaveLength(FINANCIAL_CONTEXT_MAX_ROWS);
      expect(sent.recurringTasks[49]).toEqual({
        description: 'Mensalidade 50 [EMAIL]', value_cents: 245,
        type: 'saida', category: 'Moradia', dueDay: 5, active: true,
      });
      expect(JSON.stringify(sent)).not.toMatch(/interno-|usuario-ficticio|conta-ficticia|teste@example.test/);
    },
  );

  it('preserva o identificador de retorno só no fluxo de categorização', async () => {
    send.mockResolvedValue([{ id: purchase.id, category: 'Alimentação' }]);
    expect(await GeminiService.categorizeTransactionsBatch([purchase])).toEqual([
      { id: purchase.id, category: 'Alimentação' },
    ]);
    expect(send).toHaveBeenCalledWith('categorizeTransactionsBatch', {
      transactions: [expect.objectContaining({ id: purchase.id, description: 'Compra [EMAIL]' })],
    }, 30);
  });

  it('envia as categorias da pessoa só quando existem, sem repetir nem vazias', async () => {
    send.mockResolvedValue([{ id: purchase.id, category: 'Igreja' }]);
    await GeminiService.categorizeTransactionsBatch([purchase], [' Igreja ', 'Igreja', '', 'Cachorro']);
    expect(send).toHaveBeenLastCalledWith('categorizeTransactionsBatch', {
      transactions: [expect.objectContaining({ id: purchase.id })],
      categories: ['Igreja', 'Cachorro'],
    }, 30);
  });
});
