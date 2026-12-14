// Saldo informado pelo banco no arquivo OFX (<LEDGERBAL>: <BALAMT> + <DTASOF>).
//
// O extrato traz só os lançamentos do período; o saldo que existia antes do
// primeiro lançamento não aparece como linha. Sem esse número o app começa a
// conta do zero e, se no período saiu mais do que entrou, mostra saldo
// negativo mesmo com dinheiro na conta. O OFX informa o saldo final: com ele o
// servidor ajusta o saldo de abertura da conta para bater com o banco.
import { toCentavos, type Centavos } from '../types/money';

export const OFX_MULTIPLE_STATEMENTS = 'OFX_MULTIPLE_STATEMENTS';
export const OFX_MULTIPLE_STATEMENTS_MESSAGE =
  'Este OFX tem mais de uma seção de extrato. Exporte um arquivo separado por conta e importe um de cada vez. Nenhum lançamento foi importado.';

/**
 * A revisão do Quantum aponta para uma única conta. Mais de um bloco de
 * extrato, origem ou lista de movimentações torna o destino ambíguo, mesmo
 * quando só um dos blocos traz saldo ou os identificadores foram omitidos.
 */
export function hasMultipleOFXStatements(text: string): boolean {
  // Ignora comentários e CDATA; aceita os marcadores de abertura em SGML/XML.
  // IDs e outros campos do banco não saem do parser.
  const markers = /<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>|<(?:[\w.-]+:)?(STMTRS|CCSTMTRS|INVSTMTRS|BANKACCTFROM|CCACCTFROM|INVACCTFROM|BANKTRANLIST|INVTRANLIST|LEDGERBAL)(?=[\s/>])/gi;
  let statements = 0;
  let origins = 0;
  let lists = 0;
  let balances = 0;
  for (const match of text.matchAll(markers)) {
    switch (match[1]?.toUpperCase()) {
      case 'STMTRS': case 'CCSTMTRS': case 'INVSTMTRS': statements++; break;
      case 'BANKACCTFROM': case 'CCACCTFROM': case 'INVACCTFROM': origins++; break;
      case 'BANKTRANLIST': case 'INVTRANLIST': lists++; break;
      case 'LEDGERBAL': balances++; break;
    }
    if (statements > 1 || origins > 1 || lists > 1 || balances > 1) return true;
  }
  return false;
}

export function assertSingleOFXStatement(text: string): void {
  if (hasMultipleOFXStatements(text)) {
    throw Object.assign(new Error(OFX_MULTIPLE_STATEMENTS_MESSAGE), { code: OFX_MULTIPLE_STATEMENTS });
  }
}

export interface OFXStatementBalance {
  /** Saldo da conta em `date`, em centavos (pode ser negativo: cheque especial). */
  cents: Centavos;
  /** Data do saldo (YYYY-MM-DD). */
  date: string;
}

function uniqueTagValue(block: string, tag: string): string | null {
  const matches = [...block.matchAll(new RegExp('<' + tag + '>([^<\\r\\n]*)', 'gi'))];
  return matches.length === 1 ? matches[0]?.[1]?.trim() || null : null;
}

function ofxDate(raw: string | null): string | null {
  // OFX Banking 2.3 §3.2.8.2: data civil e, opcionalmente, hora/fração/fuso.
  // O horário é validado, mas não desloca a data que consta no extrato.
  const parts = raw?.match(/^(\d{4})(\d{2})(\d{2})(?:(?:[01]\d|2[0-3])[0-5]\d(?:[0-5]\d|60)(?:\.\d{1,3})?)?(?: *\[[+-]?\d{1,2}(?:\.\d+)?(?::[A-Za-z][A-Za-z0-9_+/-]*)?\])?$/);
  if (!parts) return null;
  const iso = [parts[1], parts[2], parts[3]].join('-');
  const dt = new Date(iso + 'T12:00:00Z');
  return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 10) === iso ? iso : null;
}

/** Só remove separadores de milhar quando todas as posições são verificáveis. */
function ofxAmountCents(raw: string | null): Centavos | null {
  if (!raw) return null;
  let decimal: string;
  if (/^[+-]?\d+(?:[.,]\d+)?$/.test(raw)) {
    decimal = raw.replace(',', '.');
  } else if (/^[+-]?\d{1,3}(?:\.\d{3})+,\d+$/.test(raw)) {
    decimal = raw.replace(/\./g, '').replace(',', '.');
  } else if (/^[+-]?\d{1,3}(?:,\d{3})+\.\d+$/.test(raw)) {
    decimal = raw.replace(/,/g, '');
  } else {
    return null;
  }
  const fraction = decimal.split('.')[1] ?? '';
  if (/[1-9]/.test(fraction.slice(2))) return null;
  try {
    return toCentavos(decimal);
  } catch {
    return null;
  }
}

/**
 * Lê o saldo final do extrato. Devolve null quando o arquivo não traz o saldo,
 * traz valor ou data inválidos, ou tem mais de uma conta (não dá para saber a
 * qual conta o saldo pertence).
 */
export function extractOFXStatementBalance(text: string): OFXStatementBalance | null {
  if (hasMultipleOFXStatements(text)) return null;
  const markup = text.replace(/<!--[\s\S]*?-->|<!\[CDATA\[[\s\S]*?\]\]>/g, '');
  const blocks = markup.match(/<LEDGERBAL>[\s\S]*?(?:<\/LEDGERBAL>|(?=<AVAILBAL>)|(?=<\/STMTRS>)|$)/gi);
  if (!blocks || blocks.length !== 1) return null;
  const block = blocks[0] ?? '';
  const cents = ofxAmountCents(uniqueTagValue(block, 'BALAMT'));
  const date = ofxDate(uniqueTagValue(block, 'DTASOF'));
  if (cents === null || date === null) return null;
  return { cents, date };
}

/** Valor do seletor de conta da importação que cria uma conta corrente nova. */
export const NEW_IMPORT_ACCOUNT = '__nova_conta__';

/** Contas onde um extrato bancário pode cair (não cartão nem dívida). */
export function bankAccountsForImport<A extends { type: string }>(accounts: readonly A[]): A[] {
  return accounts.filter(a => a.type === 'corrente' || a.type === 'poupanca' || a.type === 'investimento');
}

/**
 * Conta sugerida para a importação: a única conta bancária, se houver uma só;
 * sem conta bancária e com saldo no extrato, criar uma nova; senão, nenhuma
 * (o usuário escolhe).
 */
export function defaultImportAccount(
  accounts: ReadonlyArray<{ id: string; type: string }>,
  hasStatementBalance: boolean,
): string {
  const banks = bankAccountsForImport(accounts);
  if (banks.length === 1) return banks[0]!.id;
  if (banks.length === 0 && hasStatementBalance) return NEW_IMPORT_ACCOUNT;
  return '';
}

/** Data do primeiro lançamento (YYYY-MM-DD) ou null sem datas válidas. */
export function earliestDate(txs: ReadonlyArray<{ date?: string | null }>): string | null {
  let min: string | null = null;
  for (const t of txs) {
    const d = (t.date ?? '').slice(0, 10);
    if (/^\d{4}-\d{2}-\d{2}$/.test(d) && (min === null || d < min)) min = d;
  }
  return min;
}
