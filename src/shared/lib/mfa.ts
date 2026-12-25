/** Código de 6 dígitos, tolerante a espaços de colagem. */
export function normalizeTotpCode(raw: string): string | null {
  const digits = raw.replace(/\s+/g, '');
  return /^\d{6}$/.test(digits) ? digits : null;
}
