import { decimoNames, foldRubric } from './annualEarningsComposition';

export type PensionKind = 'officialPension' | 'privatePension';
export type PayrollContribution = { month: number; kind: PensionKind; amount: number };

const privatePlan = /\b(?:P[. -]*G[. -]*B[. -]*L|F[. -]*A[. -]*P[. -]*I|FUNPRESP|PREVCOM|PREV(?:ID(?:ENCIA)?)?[. -]+(?:COMPL(?:EMENTAR)?|PRIV(?:ADA)?)|PLANO GERADOR DE BENEFICIOS? LIVRES?|FUNDO DE APOSENTADORIA PROGRAMADA INDIVIDUAL)\b/;
const publicPlan = /\b(?:GOIAS[. -]*PREV|S[. -]*P[. -]*S[. -]*M(?:GO)?|R[. -]*P[. -]*P[. -]*S|RGPS|I[. -]*N[. -]*S[. -]*S|PROT(?:ECAO)?[. -]+SOC(?:IAL)?[. -]+(?:DOS )?MIL(?:ITAR|ITARES)?|PREVIDENCIA (?:OFICIAL|SOCIAL)|CONTR(?:IB(?:UICAO)?)?[. -]+PREVID(?:ENCIARIA)?)\b/;
const excluded = /\b(?:V[. -]*G[. -]*B[. -]*L|VIDA GERADOR DE BENEFICIOS? LIVRES?|PATROCINADOR(?:A|ES|AS)?|PATRONAL|PATRONAIS|EMPREGADOR(?:A|ES|AS)?|DAS(?:MEI)?|MEI|SIMEI|CONSIGNAD[OA]S?|EMPRESTIMOS?|RESGATES?|PORTABILIDADE|RENDIMENTOS?|JUROS|MULTAS?|TARIFAS?|DEFICIT|EXTRAORDINARIAS?)\b/;

// Uma contribuição em extrato é candidata a conferência. A descrição, por si
// só, não comprova o pagamento nem autoriza usar o limite do PGBL.
export function pensionSignal(description: string): PensionKind | 'blocked' | null {
  const name = foldRubric(description);
  const personal = privatePlan.test(name);
  const official = publicPlan.test(name);
  if (excluded.test(name) || decimoNames.test(name) || (personal && official)) return 'blocked';
  if (personal) return 'privatePension';
  if (official) return 'officialPension';
  return null;
}
