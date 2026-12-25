/** localStorage que nunca derruba a tela: leitura ruim vira o padrão, falha ao gravar é ignorada. */
export function safeStorageGet<T>(key: string, defaultVal: T): T {
  try {
    const item = localStorage.getItem(key);
    return item !== null ? (JSON.parse(item) as T) : defaultVal;
  } catch { return defaultVal; }
}
export function safeStorageSet(key: string, value: unknown) {
  try { localStorage.setItem(key, JSON.stringify(value)); } catch { /* silently fail */ }
}
