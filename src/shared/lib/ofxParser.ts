import type { ParsedTransaction } from '../types/transaction';
import { fromCentavos, type Centavos } from '../types/money';
import { assertSingleOFXStatement } from './ofxStatementBalance';
import { requireOFXTransactionDate } from './ofxTransactionDate';
import { requireOFXTransactionAmount } from './ofxTransactionAmount';
import { requireBrlOFX } from './ofxCurrency';
import { createOFXFitIdTracker } from './ofxFitId';

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result as string);
    reader.onerror = () => reject(new Error(`Falha ao ler o arquivo: ${file.name}`));
    reader.readAsText(file, 'windows-1252');
  });
}

function extractTag(block: string, tag: string): string | null {
  const match = block.match(new RegExp(`<${tag}>([^<\\r\\n]+)`));
  return match?.[1]?.trim() ?? null;
}

export async function parseOFX(file: File): Promise<ParsedTransaction[]> {
  if (!file) throw new Error('Nenhum arquivo fornecido.');
  const text = await readFileAsText(file);

  if (!text.includes('OFXHEADER') && !text.includes('<OFX>')) {
    throw new Error('Formato inválido. O arquivo não é um OFX reconhecido.');
  }

  assertSingleOFXStatement(text);
  requireBrlOFX(text);

  const trnRegex = /<STMTTRN>([\s\S]*?)<\/STMTTRN>/gi;
  const transactions: ParsedTransaction[] = [];
  const isRepeatedFitId = createOFXFitIdTracker();
  let match: RegExpExecArray | null;

  while ((match = trnRegex.exec(text)) !== null) {
    const block = match[1] ?? '';

    const amount = requireOFXTransactionAmount(extractTag(block, 'TRNAMT'));
    const fitId = extractTag(block, 'FITID');
    const date = amount === 0 ? null : requireOFXTransactionDate(extractTag(block, 'DTPOSTED'));
    if (isRepeatedFitId(fitId, amount, date) || date === null) continue;

    const memo = extractTag(block, 'MEMO') ?? extractTag(block, 'NAME') ?? 'Transação OFX';
    const type = amount > 0 ? 'entrada' : 'saida';
    const amountCents = Math.abs(amount) as Centavos;

    transactions.push({
      id:          fitId || `ofx:${transactions.length}:${date}:${amountCents}`,
      fitId:       fitId || null,
      description: (memo as string).replace(/\s+/g, ' ').trim(),
      value:       fromCentavos(amountCents),
      value_cents: amountCents,
      schemaVersion: 2,
      type,
      date,
      category:    'Diversos',
      source:      'ofx',
    });
  }

  return transactions;
}
