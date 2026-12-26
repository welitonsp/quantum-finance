// src/features/transactions/components/amountTone.ts
// Cor, sinal e leitura do valor de cada lançamento na Movimentação.
// Saída em vermelho, entrada em verde e transferência em azul, sempre com o
// sinal na frente: a cor ajuda a bater o olho, mas não é a única pista
// (daltonismo, impressão em preto e branco). Só aparência: nada aqui soma,
// arredonda ou muda valores.
import { isIncome, isTransfer } from '../../../utils/transactionUtils';

export type AmountKind = 'entrada' | 'saida' | 'transferencia';

export interface AmountTone {
  /** Sinal antes do valor. */
  sign: string;
  /** Classe de texto, sempre um token do tema (contraste ≥ 4,5:1 no claro e no escuro). */
  className: string;
  /** Leitores de tela costumam pular o sinal de menos: o tipo vai por extenso. */
  srLabel: string;
}

export const AMOUNT_TONES: Record<AmountKind, AmountTone> = {
  entrada:       { sign: '+',  className: 'text-quantum-accent', srLabel: 'Entrada de' },
  saida:         { sign: '-',  className: 'text-quantum-red',    srLabel: 'Saída de' },
  transferencia: { sign: '⇄ ', className: 'text-blue-400',       srLabel: 'Transferência de' },
};

export function amountKind(type: string): AmountKind {
  if (isTransfer(type)) return 'transferencia';
  return isIncome(type) ? 'entrada' : 'saida';
}

export function amountTone(type: string): AmountTone {
  return AMOUNT_TONES[amountKind(type)];
}
