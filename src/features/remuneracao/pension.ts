import { decimoNames, foldRubric } from './annualEarningsComposition';

export type PensionKind = 'officialPension' | 'privatePension';
export type PayrollContribution = { month: number; kind: PensionKind; amount: number };

// A conta debitada não identifica o contribuinte. Nunca usar a guia do MEI
// para preencher a previdência do titular, nem se o banco a rotular como INSS.
export function isMeiGuide(text: string) {
  const name = foldRubric(text);
  return /\b(?:PG[ .-]*MEI|SI[ .-]*MEI|D[. -]*A[. -]*S[. -]*MEI|M[. -]*E[. -]*I|MICROEMPREENDEDOR INDIVIDUAL|SIMPLES NACIONAL)\b/.test(name)
    || /^(?:PAG(?:AMENTO|TO)?[ .-]+|GUIA[ .-]+)?D\.?A\.?S\b/.test(name)
    || /\bD\.?A\.?S\b(?:\.|$|[ /-]+(?:INSS|\d))/.test(name);
}

const privatePlan = /\b(?:P[. -]*G[. -]*B[. -]*L|F[. -]*A[. -]*P[. -]*I|FUNPRESP|PREVCOM|PREV(?:ID(?:ENCIA)?)?[. -]+(?:COMPL(?:EMENTAR)?|PRIV(?:ADA)?)|PLANO GERADOR DE BENEFICIOS? LIVRES?|FUNDO DE APOSENTADORIA PROGRAMADA INDIVIDUAL)\b/;
const publicPlan = /\b(?:GOIAS[. -]*PREV|S[. -]*P[. -]*S[. -]*M(?:GO)?|R[. -]*P[. -]*P[. -]*S|RGPS|I[. -]*N[. -]*S[. -]*S|PROT(?:ECAO)?[. -]+SOC(?:IAL)?[. -]+(?:DOS )?MIL(?:ITAR|ITARES)?|PREVIDENCIA (?:OFICIAL|SOCIAL)|CONTR(?:IB(?:UICAO)?)?[. -]+PREVID(?:ENCIARIA)?)\b/;
const excluded = /\b(?:V[. -]*G[. -]*B[. -]*L|VIDA GERADOR DE BENEFICIOS? LIVRES?|PATROCINADOR(?:A|ES|AS)?|PATRONAL|PATRONAIS|EMPREGADOR(?:A|ES|AS)?|DAS(?:MEI)?|MEI|SIMEI|CONSIGNAD[OA]S?|EMPRESTIMOS?|RESGATES?|PORTABILIDADE|RENDIMENTOS?|JUROS|MULTAS?|TARIFAS?|DEFICIT|EXTRAORDINARIAS?)\b/;

// No RHNet a contribuição pode aparecer sem a sigla SPSM. Exigir os dois
// termos para não confundir pensão alimentícia ou um benefício isolado.
function pensionAndInactivity(name: string) {
  const words = name.replace(/[./&–—_-]+/g, ' ').replace(/\s+/g, ' ');
  return /\b(?:PENS(?:AO|OES)? (?:E )?INATIV(?:IDADES?)?|INATIV(?:IDADES?)? (?:E )?PENS(?:AO|OES)?)\b/.test(words);
}

export function isMilitaryPension(description: string) {
  const name = foldRubric(description);
  return /\bS[. -]*P[. -]*S[. -]*M(?:GO)?\b|\bPROTECAO SOCIAL\b/.test(name) || pensionAndInactivity(name);
}

// Uma contribuição em extrato é candidata a conferência. A descrição, por si
// só, não comprova o pagamento nem autoriza usar o limite do PGBL.
export function pensionSignal(description: string): PensionKind | 'blocked' | null {
  const name = foldRubric(description);
  const personal = privatePlan.test(name);
  const official = publicPlan.test(name) || pensionAndInactivity(name);
  if (isMeiGuide(name) || excluded.test(name) || decimoNames.test(name) || (personal && official)) return 'blocked';
  if (personal) return 'privatePension';
  if (official) return 'officialPension';
  return null;
}
