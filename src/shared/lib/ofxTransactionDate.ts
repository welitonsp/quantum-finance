export const OFX_INVALID_TRANSACTION_DATE = 'OFX_INVALID_TRANSACTION_DATE';
export const OFX_INVALID_TRANSACTION_DATE_MESSAGE =
  'O extrato OFX tem um lançamento sem data válida. Baixe um novo extrato no banco e tente novamente. Nenhum lançamento foi importado.';

export function requireOFXTransactionDate(raw: string | null): string {
  // Use the bank's civil date, not a date converted from the timestamp suffix.
  const parts = raw?.match(/^(\d{4})(\d{2})(\d{2})/);
  if (parts) {
    const iso = `${parts[1]}-${parts[2]}-${parts[3]}`;
    const date = new Date(`${iso}T12:00:00Z`);
    if (!Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === iso) return iso;
  }
  throw Object.assign(new Error(OFX_INVALID_TRANSACTION_DATE_MESSAGE), { code: OFX_INVALID_TRANSACTION_DATE });
}
