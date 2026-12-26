// Nomes de pessoas em descrições de extrato (PIX por QR Code, TED, SISPAG…).
// CÓPIA IDÊNTICA em src/shared/lib e supabase/functions/quantum-ai: o app e a
// função de borda não compartilham código. statementNames.test.ts exige que os
// dois arquivos sejam iguais; altere sempre os dois.
//
// O extrato não diz se o favorecido é pessoa ou empresa. Na dúvida, oculta; só
// mantém quando há palavra típica de comércio ("PIX QRS SUPERMERCADO X").

const NAME = '[NOME]';
const L = 'A-Za-zÀ-ÖØ-öø-ÿ';
const SEP = String.raw`[ \t]*[-–:]?[ \t]*`;

/** Palavras da operação que podem vir entre o prefixo e o nome. */
const FILLER = [
  'pix', 'ted', 'doc', 'tef', 'para', 'de', 'do', 'da', 'pelo', 'pela', 'via', 'por',
  'enviad[oa]', 'recebid[oa]', 'efetuad[oa]', 'realizad[oa]', 'devolvid[oa]', 'agendad[oa]',
  'sal[aá]rio', 'proventos', 'aluguel', 'pagamento', 'cr[eé]dito', 'd[eé]bito', 'cart[aã]o',
  'transf(?:er[eê]ncia)?', 'banc[aá]ria', 'tarifa', 'estorno', 'devolu[cç][aã]o', 'mesma', 'titularidade',
  'autom[aá]tico', 'parcelado', 'qrs?', 'code', 'est[aá]tico', 'din[aâ]mico',
].join('|');
const FILLERS_RE = new RegExp(String.raw`(?:${SEP}(?:${FILLER})(?![${L}0-9]))*`, 'iy');

const WORD = String.raw`[${L}][${L}0-9'./&]*`;
const ANY_NAME_RE = new RegExp(String.raw`${SEP}${WORD}(?:[ \t]+${WORD}){0,6}`, 'y');
const UPPER = String.raw`[A-ZÀ-ÖØ-Þ][${L}0-9'./&]*`;
const CAPITAL_NAME_RE = new RegExp(
  String.raw`${SEP}${UPPER}(?:[ \t]+(?:(?:d[aeo]s?|e)[ \t]+)?${UPPER}){0,6}`, 'y',
);

const RULES: ReadonlyArray<{ prefix: RegExp; name: RegExp }> = [
  // Formatos que só aparecem em extrato: oculta o nome em qualquer caixa.
  {
    prefix: new RegExp(String.raw`\b(?:pix[ \t]+qr(?:s|[ \t]*code)?|sispag|(?:ted|doc|tef)[ \t]+\d[\d.\-/]*(?:[ \t]+\d[\d.\-/]*)*)(?![${L}0-9])`, 'gi'),
    name: ANY_NAME_RE,
  },
  // Podem aparecer numa pergunta do chat: exige nome com inicial maiúscula.
  {
    prefix: new RegExp(String.raw`\b(?:ted|tef|(?:pix|doc|transf(?:er[eê]ncia)?)[ \t]+(?:enviad[oa]|recebid[oa]|efetuad[oa]|realizad[oa]))(?![${L}0-9])`, 'gi'),
    name: CAPITAL_NAME_RE,
  },
  { prefix: new RegExp(String.raw`^[ \t]*(?:pix|doc)(?![${L}0-9])`, 'gim'), name: CAPITAL_NAME_RE },
];

const BUSINESS_RE = new RegExp(
  String.raw`\b(?:super ?merc|hiper ?merc|mercado(?! ?pago)|mercadinho|mercearia|atacad|hortifr|a[cç]ougue|padaria|panific|` +
  String.raw`restaur|lanch|pizza|burg|churrasc|sorvet|cafeteria|farmac|farm[aá]cia|droga(?:ria|sil)|auto ?posto|posto|combust|` +
  String.raw`estaciona|hospital|cl[ií]nica|laborat|escola|col[eé]gio|faculdade|universid|livraria|papelaria|loja|magazine|` +
  String.raw`com[eé]rcio|distrib|ind[uú]stria|servi[cç]os|condom[ií]nio|prefeitura|secretaria|minist[eé]rio|receita federal|` +
  String.raw`detran|ltda|eireli|ifood|uber|amazon|shopee|netflix|spotify)`, 'i',
);

function applyRule(text: string, prefix: RegExp, name: RegExp): string {
  let out = '';
  let last = 0;
  prefix.lastIndex = 0;
  for (let m = prefix.exec(text); m; m = prefix.exec(text)) {
    FILLERS_RE.lastIndex = m.index + m[0].length;
    const start = FILLERS_RE.lastIndex + (FILLERS_RE.exec(text)?.[0].length ?? 0);
    name.lastIndex = start;
    const found = name.exec(text)?.[0];
    if (!found) continue;
    if (!BUSINESS_RE.test(found)) {
      out += `${text.slice(last, start)} ${NAME}`;
      last = start + found.length;
    }
    prefix.lastIndex = start + found.length;
  }
  return out + text.slice(last);
}

export function maskStatementNames(text: string): string {
  return RULES.reduce((acc, { prefix, name }) => applyRule(acc, prefix, name), text);
}
