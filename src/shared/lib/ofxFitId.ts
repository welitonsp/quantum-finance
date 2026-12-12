import type { Centavos } from '../types/money';

export const OFX_CONFLICTING_FITID = 'OFX_CONFLICTING_FITID';
export const OFX_CONFLICTING_FITID_MESSAGE =
  'O extrato OFX repete o mesmo identificador com datas ou valores diferentes. Baixe um novo extrato no banco e tente novamente. Nenhum lançamento foi importado.';

/** Um FITID repetido só é deduplicado no arquivo se data civil e valor assinado coincidirem. */
export function createOFXFitIdTracker() {
  const rows = new Map<string, { amount: Centavos; date: string | null }>();
  return (fitId: string | null, amount: Centavos, date: string | null): boolean => {
    if (!fitId) return false;
    const first = rows.get(fitId);
    if (!first) {
      rows.set(fitId, { amount, date });
      return false;
    }
    if (first.amount !== amount || first.date !== date) {
      throw Object.assign(new Error(OFX_CONFLICTING_FITID_MESSAGE), { code: OFX_CONFLICTING_FITID });
    }
    return true;
  };
}
