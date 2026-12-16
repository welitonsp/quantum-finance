/**
 * Passagem da ficha anual da Remuneração para o Módulo IR.
 * Só em memória, de uso único e presa ao titular: nada vai para o navegador
 * (localStorage/sessionStorage), banco ou logs.
 */
import type { PayrollTaxPrefill } from './fromPayrollSummary';

let pending: { uid: string; prefill: PayrollTaxPrefill } | null = null;

export function offerPayrollPrefill(uid: string, prefill: PayrollTaxPrefill): void {
  pending = { uid, prefill };
}

/** Lê sem apagar (seguro para o inicializador do React em modo estrito). Outro titular não recebe nada. */
export function peekPayrollPrefill(uid: string): PayrollTaxPrefill | undefined {
  return pending && pending.uid === uid ? pending.prefill : undefined;
}

/** Apaga depois que a tela de destino montou. */
export function clearPayrollPrefill(): void {
  pending = null;
}
