// Lançamentos que a pessoa mandou ignorar nas sugestões de Dívidas. Ficam só neste aparelho.
const MAX_DISMISSED = 500;

function dismissedKey(uid: string): string {
  return `qf:dividas:sugestoes-ignoradas:${uid}`;
}

export function readDismissed(uid: string): Set<string> {
  try {
    const raw = window.localStorage.getItem(dismissedKey(uid));
    const list: unknown = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(list) ? list.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

export function saveDismissed(uid: string, ids: Set<string>): void {
  try {
    const list = Array.from(ids).slice(-MAX_DISMISSED);
    window.localStorage.setItem(dismissedKey(uid), JSON.stringify(list));
  } catch {
    // sem armazenamento local: a sugestão volta na próxima visita, sem perda de dados
  }
}
