import { describe, expect, it } from 'vitest';
import { classifyGateError } from '../../../supabase/functions/quantum-ai/gateError';

describe('Quantum AI — contrato do gate de segurança', () => {
  it('distingue MFA da recusa de consentimento', () => {
    expect(classifyGateError({ code: '42501', details: 'mfa_required' })).toMatchObject({ code: 'permission-denied', reason: 'mfa_required' });
    expect(classifyGateError({ code: '42501', details: 'ai_consent_required' })).toMatchObject({ code: 'permission-denied', reason: 'ai_consent_required' });
  });
  it('reconhece o gateway legado sem detalhe', () => {
    expect(classifyGateError({ code: '42501', details: null, message: 'verificação em duas etapas necessária' }).reason).toBe('mfa_required');
  });
  it('não confunde recusa genérica com consentimento nem expõe dados internos', () => {
    expect(classifyGateError({ code: '42501', details: 'fixture-private' })).toEqual({ code: 'permission-denied', message: 'Acesso negado.' });
    expect(JSON.stringify(classifyGateError({ code: 'XX000', message: 'fixture-private' }))).not.toContain('fixture-private');
  });
  it('AI01: sessão vencida na barreira pede novo login em vez de erro interno', () => {
    for (const code of ['PGRST301', 'PGRST302', 'PGRST303']) {
      expect(classifyGateError({ code, message: 'JWT expired' })).toEqual({
        code: 'unauthenticated', message: 'Sua sessão expirou. Entre novamente para usar a IA.',
      });
    }
  });
  it('preserva os códigos de autenticação e limite', () => {
    expect(classifyGateError({ code: 'QF401' }).code).toBe('unauthenticated');
    expect(classifyGateError({ code: 'QF429' }).code).toBe('resource-exhausted');
  });
});
