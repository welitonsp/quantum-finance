import type { Cell } from '../../remuneracao/readRhnetPayslip';
import type { PayerTotals } from './payers';

/**
 * Leitura do Comprovante de Rendimentos no modelo da Receita (quadros 1 a 8), de qualquer
 * fonte pagadora. Só linhas numeradas e com um único valor: na dúvida, recusa e a pessoa digita.
 */
export interface IncomeStatement {
  /** Documento da fonte e do titular: só para achar repetição e mistura, sem gravar. */
  payerId: string;
  holderId: string;
  year: number;
  values: PayerTotals;
  /** Linhas 3 e 4 do quadro 3: valem para o titular, não para a fonte. */
  privatePensionCents: number;
  alimonyCents: number;
}

export class IncomeStatementError extends Error {}

const MONEY = /(?<![\d.,])(?:\d{1,3}(?:\.\d{3})+|\d+),\d{2}(?![\d.,])/g;
const ID = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}|\d{3}\.\d{3}\.\d{3}-\d{2}/;
const fold = (text: string) => text.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();

function fail(message = 'Não reconheci o modelo deste informe. Digite os valores dele nos campos da fonte.'): never {
  throw new IncomeStatementError(message);
}

/** Junta as células na ordem de leitura: de cima para baixo, da esquerda para a direita. */
function linesOf(pages: Cell[][]): string[] {
  return pages.flatMap(page => {
    const rows: Cell[][] = [];
    for (const cell of [...page].sort((a, b) => b.y - a.y || a.x - b.x)) {
      const row = rows[rows.length - 1];
      if (row && Math.abs(row[0]!.y - cell.y) <= 3) row.push(cell); else rows.push([cell]);
    }
    return rows.map(row => fold(row.sort((a, b) => a.x - b.x).map(c => c.text).join(' ')));
  });
}

/** Valor de cada linha numerada do quadro; o rótulo precisa ser o esperado. */
function numbered(lines: string[], labels: readonly RegExp[]): number[] {
  const starts = labels.map((label, i) => lines.findIndex(line => new RegExp(`^0?${i + 1} ?[.)-]`).test(line) && label.test(line)));
  if (starts.some((at, i) => at < 0 || at <= (starts[i - 1] ?? -1))) fail();
  return starts.map((at, i) => {
    // A última linha esperada termina na próxima numerada (no quadro 5, «3. Outros»).
    const next = starts[i + 1] ?? lines.findIndex((line, j) => j > at && /^0?\d ?[.)-]/.test(line));
    const found = lines.slice(at, next < 0 ? undefined : next).join(' ').match(MONEY) ?? [];
    if (found.length !== 1) fail();
    const cents = Number(found[0]!.replace(/[.,]/g, ''));
    return Number.isSafeInteger(cents) && cents <= 999_999_999_999 ? cents : fail();
  });
}

export function parseIncomeStatement(pages: Cell[][]): IncomeStatement {
  const lines = linesOf(pages);
  const headers = [/fonte pagadora/, /beneficiaria/, /^3 ?[.)-]? ?rendimentos tributaveis/, /rendimentos isentos/, /tributacao exclusiva/, /recebidos acumuladamente/];
  const starts: number[] = [];
  for (const header of headers) starts.push(lines.findIndex((line, i) => i > (starts[starts.length - 1] ?? -1) && header.test(line)));
  if (starts.some(at => at < 0)) fail();
  const section = (i: number) => lines.slice(starts[i - 1], starts[i]);
  // O quadro seguinte ao 3 só pode começar uma vez: dois informes no mesmo PDF são recusados.
  if (lines.filter(line => headers[2]!.test(line)).length !== 1) fail('Este PDF tem mais de um informe. Separe um por arquivo.');

  const years = new Set([...lines.join(' ').matchAll(/ano[- ]calendario(?: de)?:? ?(20\d\d)/g)].map(m => Number(m[1])));
  const payerId = section(1).join(' ').match(ID)?.[0];
  const holderId = section(2).join(' ').match(/\d{3}\.\d{3}\.\d{3}-\d{2}/)?.[0];
  if (years.size !== 1 || !payerId || !holderId) fail();

  const [taxable, official, pension, alimony, withheld] = numbered(section(3).slice(1), [
    /total dos rendimentos/, /previdenciaria oficial/, /previdencia complementar|fapi/, /pensao alimenticia/, /retido/]);
  const [decimo, decimoWithheld] = numbered(section(5).slice(1), [/decimo terceiro/, /retido.*(?:decimo terceiro|13)/]);
  return {
    payerId, holderId, year: [...years][0]!,
    values: { taxableCents: taxable!, officialPensionCents: official!, withholdingCents: withheld!, decimoCents: decimo!, decimoWithholdingCents: decimoWithheld! },
    privatePensionCents: pension!, alimonyCents: alimony!,
  };
}

/** Recusa informe de outro ano, de outra pessoa ou repetido, comparando com os já lidos. */
export function addStatement(list: readonly IncomeStatement[], next: IncomeStatement, year: number): IncomeStatement[] {
  if (next.year !== year) fail(`Este informe é de ${next.year}. Troque o ano dos rendimentos para usá-lo.`);
  if (list.some(item => item.holderId !== next.holderId)) fail('Este informe é de outra pessoa. Cada declaração soma só os informes do titular; os de dependentes entram à parte.');
  if (list.some(item => item.payerId === next.payerId)) fail('Já há um informe desta fonte. Se ela emitiu dois, use o mais recente ou digite os valores.');
  return [...list, next];
}

export const STATEMENT_FIELDS: ReadonlyArray<readonly [keyof PayerTotals, string]> = [
  ['taxableCents', 'Rendimentos tributáveis'], ['withholdingCents', 'Imposto retido'], ['officialPensionCents', 'Previdência oficial'],
  ['decimoCents', '13º salário'], ['decimoWithholdingCents', 'Imposto retido sobre o 13º'],
];

/** O que o informe tem de diferente do que está na tela para a mesma fonte (informe − tela). */
export function compareStatement(statement: IncomeStatement, screen: PayerTotals) {
  return STATEMENT_FIELDS.map(([field, label]) => ({
    field, label, document: statement.values[field], screen: screen[field], difference: statement.values[field] - screen[field],
  }));
}

/** Fonte da tela que mais parece ser a do informe: valores iguais, depois a primeira vazia; -1 = fonte nova. */
export function suggestTarget(statement: IncomeStatement, sources: readonly PayerTotals[], taken: ReadonlySet<number>): number {
  const free = sources.map((source, i) => ({ source, i })).filter(({ i }) => !taken.has(i));
  const v = statement.values;
  const same = free.find(({ source }) => source.taxableCents > 0 && (source.taxableCents === v.taxableCents ||
    (source.withholdingCents > 0 && source.withholdingCents === v.withholdingCents)));
  const empty = free.find(({ source }) => STATEMENT_FIELDS.every(([field]) => source[field] === 0));
  return (same ?? empty)?.i ?? -1;
}
