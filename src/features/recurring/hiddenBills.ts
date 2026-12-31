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
