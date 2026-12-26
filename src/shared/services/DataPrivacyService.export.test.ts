import { describe, expect, it, vi } from 'vitest';
vi.mock('../lib/firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

import { buildUserExportPayload, downloadUserExport, EXPORTABLE_SUBCOLLECTIONS } from './DataPrivacyService';

describe('F-04 — inventário de export LGPD', () => {
  it('cobre todas as subcoleções de dados do usuário (não só as 10 originais)', () => {
    const list = EXPORTABLE_SUBCOLLECTIONS as readonly string[];
    // Coleções que estavam OMITIDAS antes do F-04 e agora devem constar.
    for (const c of [
      'debts', 'goals', 'scoreHistory', 'challenges', 'consents',
      'dataProcessingLog', 'shoppingLists', 'priceObservations', 'fcmTokens', 'decisions',
    ]) {
      expect(list).toContain(c);
    }
  });

  it('mantém as coleções originais', () => {
    const list = EXPORTABLE_SUBCOLLECTIONS as readonly string[];
    for (const c of ['transactions', 'accounts', 'budgets', 'creditCards', 'recurringTasks']) {
      expect(list).toContain(c);
    }
  });

  it('não duplica entradas', () => {
    const list = EXPORTABLE_SUBCOLLECTIONS as readonly string[];
    expect(new Set(list).size).toBe(list.length);
  });
});

describe('JSON de portabilidade', () => {
  it('preserva vínculos e centavos e declara quais coleções não puderam ser lidas', () => {
    const fixture = {
      accounts: [{ id: 'conta-teste', balance: 123457 }],
      creditCards: [{ id: 'cartao-teste', limit: 765432 }],
      transactions: [{ id: 'tx-1', accountId: 'conta-teste', cardId: 'cartao-teste', value_cents: 43209 }],
      audit_logs: [],
      goals: [],
    };
    const expected = buildUserExportPayload('a123b456', fixture, ['audit_logs'], new Date('2026-01-01T12:00:00Z'));
    const decoded: typeof expected = JSON.parse(JSON.stringify(expected));
    expect(decoded.formatVersion).toBe(1);
    expect(decoded.purpose).toBe('data_portability');
    expect(decoded.unavailableCollections).toEqual(['audit_logs']);
    expect(decoded.collections).toEqual(fixture);
  });
});

describe('arquivo baixado', () => {
  it('identifica a conta só pelo hash curto, nunca pelo identificador', async () => {
    let file: Blob | null = null;
    vi.stubGlobal('URL', {
      createObjectURL: (blob: Blob) => { file = blob; return 'blob:teste'; },
      revokeObjectURL: vi.fn(),
    });
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    try {
      await downloadUserExport('identificador-ficticio', { goals: [] }, []);
    } finally {
      vi.unstubAllGlobals();
    }
    const text = await file!.text();
    expect(click).toHaveBeenCalledOnce();
    expect(text).not.toContain('identificador-ficticio');
    expect(JSON.parse(text)).toMatchObject({ uid_hash: expect.stringMatching(/^[0-9a-f]{8}$/) });
  });
});
