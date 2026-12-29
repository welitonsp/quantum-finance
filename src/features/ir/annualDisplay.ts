import { formatBRL } from '../../shared/types/money';
import type { AnnualOption } from './tax/taxEngine';

export const toText = (cents: number | undefined) =>
  cents ? formatBRL(cents).replace(/^R\$\s?/, '').replace(/\s/g, '') : '';

/** Como toText, mas zero aparece: no informe, 0,00 é um valor conferido. */
export const toField = (cents: number) => toText(cents) || '0,00';

/** Ajuste mais o complemento do imposto mínimo, quando houver. */
export const totalTax = (option: AnnualOption) => option.assessedTaxCents + (option.minimumTax?.additionalCents ?? 0);
