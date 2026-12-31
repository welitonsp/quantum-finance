/**
 * Preferências da fonte no aparelho: conta e dia do pagamento (D4). Sem valores nem dados pessoais.
 * A chave leva o usuário e um resumo do nome da fonte, nunca o nome em claro (auditoria 17/12).
 */
const LEGACY_PREFIX = 'quantum_payroll_pay:';

export type PayrollPref = { accountId?: string; day?: number };

export function payrollPrefKey(uid: string, label: string): string {
  let hash = 0x811c9dc5; // FNV-1a 32 bits: só separa fontes, não protege segredo.
  for (const ch of label.trim().toLowerCase()) {
    hash ^= ch.codePointAt(0) ?? 0;
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return `${LEGACY_PREFIX}${uid}:${hash.toString(16).padStart(8, '0')}`;
}

function parsePref(text: string | null): PayrollPref {
  try {
    const raw: unknown = JSON.parse(text ?? '{}');
    if (!raw || typeof raw !== 'object') return {};
    const { accountId, day } = raw as { accountId?: unknown; day?: unknown };
    return {
      ...(typeof accountId === 'string' ? { accountId } : {}),
      ...(Number.isInteger(day) && (day as number) >= 1 && (day as number) <= 31 ? { day: day as number } : {}),
    };
  } catch { return {}; }
}

export function readPayrollPref(uid: string, label: string, migrateLegacy = true): PayrollPref {
  try {
    const key = payrollPrefKey(uid, label);
    const current = localStorage.getItem(key);
    if (current !== null) return parsePref(current);
    if (!migrateLegacy) return {};
    // Chave antiga (nome da fonte em claro): move para a nova e apaga.
    const legacyKey = `${LEGACY_PREFIX}${label.toLowerCase()}`;
    const legacy = localStorage.getItem(legacyKey);
    if (legacy === null) return {};
    localStorage.removeItem(legacyKey);
    const pref = parsePref(legacy);
    if (pref.accountId && pref.day) localStorage.setItem(key, JSON.stringify(pref));
    return pref;
  } catch { return {}; }
}

export function savePayrollPref(uid: string, label: string, accountId: string, day: number): void {
  try { localStorage.setItem(payrollPrefKey(uid, label), JSON.stringify({ accountId, day })); } catch { /* preferência é opcional */ }
}

/** Há algum dia de pagamento guardado neste aparelho? Sem ele, nem Hoje nem Calendário têm data para mostrar. */
export function hasPayrollPref(): boolean {
  try {
    for (let i = 0; i < localStorage.length; i++) {
      if (localStorage.key(i)?.startsWith(LEGACY_PREFIX)) return true;
    }
  } catch { /* sem armazenamento, sem preferência */ }
  return false;
}

/** Pagamento no mês seguinte à competência, no dia lembrado (limitado ao fim do mês). */
export function suggestedPayDate(competence: string, day: number | undefined): string {
  if (!day) return '';
  const y = Number(competence.slice(0, 4)); const m = Number(competence.slice(5, 7));
  const ny = m === 12 ? y + 1 : y; const nm = m === 12 ? 1 : m + 1;
  const last = new Date(Date.UTC(ny, nm, 0)).getUTCDate();
  return `${ny}-${String(nm).padStart(2, '0')}-${String(Math.min(day, last)).padStart(2, '0')}`;
}
