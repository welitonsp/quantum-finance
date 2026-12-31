import { fold } from './decisions';
import type { Centavos } from '../../shared/types/money';

/** Referência de uma única simulação. Não guarda a frase, saldos ou resultados. */
export interface PurchaseReference { amount: Centavos; cardId?: string }
export interface Continuation {
  reference: PurchaseReference;
  installments: number | null;
}

// Somente perguntas inequívocas herdam o preço anterior. Um novo valor, comando
// ou hipótese de juros exige interpretar a pergunta inteira desde o início.
export function continuation(text: string, reference: PurchaseReference | null): Continuation | null {
  if (!reference) return null;
  const query = fold(text).replace(/[?.!]+$/, '').trim();
  if (/^(?:e )?(?:se (?:eu )?pagar )?(?:a vista|no pix|no debito)$/.test(query))
    return { reference, installments:null };
  const match = /^(?:e )?(?:se (?:eu )?(?:parcelar|dividir|pagar) )?(?:em )?(\d{1,3})\s*(?:x|vezes|parcelas?)(?: sem juros)?$/.exec(query);
  return match ? { reference, installments:Number(match[1]) } : null;
}
