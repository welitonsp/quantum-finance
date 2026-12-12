import { toCentavos, type Centavos } from '../types/money';

export const OFX_INVALID_TRANSACTION_AMOUNT = 'OFX_INVALID_TRANSACTION_AMOUNT';
export const OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE =
  'O extrato OFX tem um lançamento sem valor válido. Baixe um novo extrato no banco e tente novamente. Nenhum lançamento foi importado.';

export function requireOFXTransactionAmount(raw: string | null): Centavos {
  const amount = raw?.trim().replace(/^"([^"]*)"$/, '$1').trim();
  // Aceita ponto ou vírgula decimal, sem agrupamento ou arredondamento subcentavo.
  if (amount && /^[+-]?(?:\d+(?:[.,]\d+)?|[.,]\d+)$/.test(amount)) {
    const decimal = amount.replace(',', '.');
    const fraction = decimal.split('.')[1] ?? '';
    if (!/[1-9]/.test(fraction.slice(2))) {
      try {
        return toCentavos(decimal);
      } catch {
        // Valores fora do intervalo seguro também invalidam o extrato.
      }
    }
  }
  throw Object.assign(new Error(OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE), { code: OFX_INVALID_TRANSACTION_AMOUNT });
}
