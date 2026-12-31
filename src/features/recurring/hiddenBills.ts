// Contas achadas no extrato que a pessoa disse que não são conta (só neste aparelho).
const HIDDEN_KEY = 'quantum_hidden_bills';

export function readHidden(): string[] {
  try {
    const raw = localStorage.getItem(HIDDEN_KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter((k): k is string => typeof k === 'string') : [];
  } catch {
    return [];
  }
}

export function writeHidden(keys: string[]): void {
  try { localStorage.setItem(HIDDEN_KEY, JSON.stringify(keys)); } catch { /* sem espaço: só não lembra */ }
}

// "Agora não" na pergunta de cadastro: a conta volta a ser perguntada depois de 30 dias.
const LATER_KEY = 'quantum_bills_ask_later';
export const ASK_AGAIN_DAYS = 30;

/** Chave da conta → dia (AAAA-MM-DD) a partir do qual pode perguntar de novo. */
export function readAskLater(): Record<string, string> {
  try {
    const raw: unknown = JSON.parse(localStorage.getItem(LATER_KEY) ?? '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter((e): e is [string, string] => typeof e[1] === 'string'));
  } catch {
    return {};
  }
}

export function writeAskLater(value: Record<string, string>): void {
  try { localStorage.setItem(LATER_KEY, JSON.stringify(value)); } catch { /* sem espaço: só não lembra */ }
}
