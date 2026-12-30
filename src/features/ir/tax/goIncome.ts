// Leia o leiaute do comprovante, não o ano no nome do arquivo nem a data de impressão.
const amount = /\*+\s*((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?=\s|\*|$)/g;
const cnpj = /\d{2}\.\d{3}\.\d{3}\/\d{4}-\d{2}/g;
function uniqueId(text: string, pattern: RegExp) {
  const ids = new Set(text.match(pattern) ?? []);
  check(ids.size === 1);
  return [...ids][0]!;
}
function check(condition: unknown): asserts condition {
  if (!condition) throw new Error('Informe incompatível, incompleto ou duplicado. Confira os PDFs originais do mesmo titular e fonte, um por ano.');
}
export class AmbiguousIncomeSignError extends Error {}

function values(section: string, count: number) {
  // Após a união das células, um hífen do rótulo e um sinal de menos podem ser idênticos.
  if (/[-−(] ?\*+ ?\d/.test(section)) throw new AmbiguousIncomeSignError('Sinal ambíguo antes do valor.');
  // Um campo extra malformado não pode desaparecer da contagem de valores.
  check((section.match(/\*+\s*\d/g) ?? []).length === count);
  const matches = Array.from(section.matchAll(amount), match => {
    // A extração une células com espaços. Preserve títulos numerados como "3. Diárias".
    const tail = section.slice(match.index + match[0].length);
    check(!/^\s+(?:[.,]\d|[%+−-](?=\s|$)|[-+−]?\d+(?:\.\d{3})*(?:,\d+)?(?=\s|\*|$))/.test(tail));
    return Number(match[1]?.replace(/[.,]/g, ''));
  });
  check(matches.length === count && matches.every(v => Number.isSafeInteger(v) && v <= 999_999_999_999));
  return matches;
}
function parse(raw: string) {
  check(raw.length < 100_000);
  const text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').toLowerCase();
  const years = [...text.matchAll(/exercicio de (20\d\d) \| ano-calendario de (20\d\d)/g)];
  const year = Number(years[0]?.[2]);
  check(years.length === 1 && year + 1 === Number(years[0]?.[1]));
  const titles = ['1. fonte pagadora', '2. pessoa fisica beneficiaria', '3. rendimentos tributaveis',
    '4. rendimentos isentos', '5. rendimentos sujeitos a tributacao exclusiva',
    '6. rendimentos recebidos acumuladamente', '7. informacoes complementares', '8. responsavel'];
  const starts = titles.map(t => text.indexOf(t));
  check(starts.every((n, i) => n > (starts[i - 1] ?? -1)));
  const section = (i: number) => text.slice(starts[i - 1], starts[i]);
  const source = uniqueId(section(1), cnpj);
  const holder = uniqueId(section(2), /\d{3}\.\d{3}\.\d{3}-\d{2}/g);
  const ordinary = values(section(3), 5);
  const exempt = values(section(4), 9);
  // Não confundir o item 4.3 com o vizinho se o layout do PDF mudar.
  const parts = section(4).split('3. diarias e ajudas de custo');
  check(parts.length === 2);
  // Uma coluna inteira zerada não muda de sentido se o leitor agrupou todos os valores.
  if (exempt.some(v => v !== 0)) {
    values(parts[0]!, 2);
    check(/^\s*\*+\s*\d/.test(parts[1]!));
  }
  const exclusive = values(section(5), 2);
  const rra = values(section(6), 6);
  const extra = section(7);
  const portal = extra.includes('portal do beneficiario') && extra.includes('ipasgo');
  const plans = portal ? [] : extra.split(/plano de saude\s*-\s*/).slice(1);
  const health = plans.map(part => {
    const id = uniqueId(part, cnpj);
    check(part.includes('ipasgo'));
    return { id, cents: values(part, 1)[0]! };
  });
  check(new Set(health.map(item => item.id)).size === health.length);
  check(portal || health.length > 0 || !extra.includes('ipasgo'));
  values(extra, health.length);
  return { holder, source, data: {
    year, exercise: year + 1, taxable: ordinary[0]!, official: ordinary[1]!, privatePension: ordinary[2]!,
    alimony: ordinary[3]!, withheld: ordinary[4]!, allowances: exempt[2]!,
    otherExempt: exempt.reduce((sum, v, i) => i === 2 ? sum : sum + v, 0),
    netBonus: exclusive[0]!, bonusWithheld: exclusive[1]!, hasRra: rra.some(v => v > 0),
    health, portal, healthTotal: health.length ? health.reduce((sum, item) => sum + item.cents, 0) : null,
  } };
}

// A identidade serve apenas para impedir a mistura de titulares e fontes no lote.
export function parseIncomeFiles(files: string[]) {
  check(files.length > 0 && files.length <= 5);
  const rows = files.map(parse);
  check(rows.every(row => row.holder === rows[0]?.holder && row.source === rows[0]?.source));
  check(new Set(rows.map(row => row.data.year)).size === rows.length);
  return rows.map(row => row.data).sort((a, b) => b.year - a.year);
}
