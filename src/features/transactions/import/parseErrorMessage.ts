import { FILE_TOO_LARGE, FILE_TOO_LARGE_MESSAGE } from '../../../shared/lib/importLimits';
import { OFX_MULTIPLE_STATEMENTS, OFX_MULTIPLE_STATEMENTS_MESSAGE } from '../../../shared/lib/ofxStatementBalance';
import { OFX_UNSUPPORTED_CURRENCY, OFX_UNSUPPORTED_CURRENCY_MESSAGE } from '../../../shared/lib/ofxCurrency';
import { OFX_INVALID_TRANSACTION_DATE, OFX_INVALID_TRANSACTION_DATE_MESSAGE } from '../../../shared/lib/ofxTransactionDate';
import { OFX_INVALID_TRANSACTION_AMOUNT, OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE } from '../../../shared/lib/ofxTransactionAmount';
import { OFX_CONFLICTING_FITID, OFX_CONFLICTING_FITID_MESSAGE } from '../../../shared/lib/ofxFitId';

const MESSAGES = new Map<string, string>([
  [FILE_TOO_LARGE, FILE_TOO_LARGE_MESSAGE],
  [OFX_MULTIPLE_STATEMENTS, OFX_MULTIPLE_STATEMENTS_MESSAGE],
  [OFX_UNSUPPORTED_CURRENCY, OFX_UNSUPPORTED_CURRENCY_MESSAGE],
  [OFX_CONFLICTING_FITID, OFX_CONFLICTING_FITID_MESSAGE],
  [OFX_INVALID_TRANSACTION_DATE, OFX_INVALID_TRANSACTION_DATE_MESSAGE],
  [OFX_INVALID_TRANSACTION_AMOUNT, OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE],
]);

/** Texto para o arquivo que o leitor recusa de vez; nulo para os demais erros. */
export function blockedFileMessage(code: string | undefined): string | null {
  return (code !== undefined && MESSAGES.get(code)) || null;
}
