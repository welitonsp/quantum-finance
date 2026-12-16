// Stable, sanitized error contract. No raw database details leave the server.
export function classifyGateError(error: { code?: string; details?: string | null; message?: string }): {
  code: 'unauthenticated' | 'permission-denied' | 'resource-exhausted' | 'internal';
  message: string;
  reason?: 'mfa_required' | 'ai_consent_required';
} {
  if (error.code === 'QF401') return { code: 'unauthenticated', message: 'Acesso negado.' };
  // Token vencido, ausente ou inválido no PostgREST: pedir novo login, não "tente de novo".
  if (error.code === 'PGRST301' || error.code === 'PGRST302' || error.code === 'PGRST303') {
    return { code: 'unauthenticated', message: 'Sua sessão expirou. Entre novamente para usar a IA.' };
  }
  if (error.code === 'QF429') return { code: 'resource-exhausted', message: 'Limite diário de 50 chamadas de IA atingido.' };
  if (error.code === '42501') {
    // Legacy gateway emits the fixed message without a detail field.
    if (error.details === 'mfa_required' || (!error.details && error.message === 'verificação em duas etapas necessária')) {
      return { code: 'permission-denied', message: 'Conclua a verificação em duas etapas para usar a IA.', reason: 'mfa_required' };
    }
    if (error.details === 'ai_consent_required') {
      return { code: 'permission-denied', message: 'Consentimento de uso de IA não concedido. Ative-o em Configurações › Privacidade.', reason: 'ai_consent_required' };
    }
    return { code: 'permission-denied', message: 'Acesso negado.' };
  }
  return { code: 'internal', message: 'Não foi possível validar o limite de uso da IA. Tente novamente em instantes.' };
}
