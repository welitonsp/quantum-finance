import type { familyReview } from './familyReview';

export type PaymentRow = ReturnType<typeof familyReview>[number];
export const paymentStatusIssue = 'Confira a situação do pagamento e eventuais devoluções.';
export type ReceiptCheck = {
  ocr?: boolean;
  screening?: string;
  needsItemization?: boolean;
  name: string | null;
  amount: number | null;
  date: string | null;
  issues: string[];
};

function unique<T>(values: T[]): T | null {
  return new Set(values).size === 1 ? values[0]! : null;
}

// Apenas campos rotulados. Não inferir valor pago pelo maior número do documento,
// nem tomar vencimento, emissão, pagador ou favorecido bancário pelo beneficiário.
export function checkReceipt(raw: string, row: PaymentRow): ReceiptCheck {
  if (raw.length > 100_000) throw new Error('receipt_too_long');
  const text = raw.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase().replace(/\s+/g, ' ').trim();
  const amounts = Array.from(text.matchAll(/\b(?:VALOR (?:TOTAL )?(?:PAGO|RECEBIDO|DO PAGAMENTO)|TOTAL PAGO)\s*[:-]?\s*(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+),\d{2})(?![\d.,])/g),
    m => Number(m[1]!.replace(/[.,]/g, '')));
  const dates = Array.from(text.matchAll(/\b(?:DATA (?:DO |DE )?PAGAMENTO|PAGO EM)\s*[:-]?\s*(\d\d)\/(\d\d)\/(\d{4})\b/g),
    m => [m[3], m[2], m[1]].join('-'));
  const names = [...text.matchAll(/\b(PACIENTE|ALUNO|ALUNA|ESTUDANTE)\s*:\s*([A-Z '-]{3,100}?)(?=\s+(?:CPF|CNPJ|DATA|VALOR|TOTAL|PAGO EM|PACIENTE|ALUNO|ALUNA|ESTUDANTE|MATRICULA|NASCIMENTO|SERVICO|DESCRICAO)\b|$)/g)];
  const name = unique(names.map(m => m[2]!.trim()));
  const amount = unique(amounts);
  const date = unique(dates);
  const issues: string[] = [];
  if (!Number.isSafeInteger(amount) || !amount || amount < 0) issues.push('Valor pago ausente ou ambíguo.');
  else if (amount !== row.amount) issues.push('Valor diferente do lançamento.');
  if (!date || !Number.isFinite(Date.parse(date)) || new Date(date).toISOString().slice(0, 10) !== date) issues.push('Data de pagamento ausente ou ambígua.');
  else if (date !== row.date) issues.push('Data diferente do lançamento.');
  const identified = name && /^[A-Z][A-Z'-]+(?: [A-Z][A-Z'-]*)+$/.test(name) ? name : null;
  if (!identified || names.length !== 1) issues.push('Confirme quem recebeu o serviço.');
  if (names.some(m => (m[1] === 'PACIENTE' ? 'health' : 'education') !== row.kind)) issues.push('Confira a categoria do serviço.');
  if (/\b(?:CANCELAD[OA]S?|CANCELAMENTOS?|ESTORNOS?|REEMBOLSOS?|DEVOLU(?:CAO|COES)|AGENDAMENTO|AGENDADO|NAO PAGO|PENDENTE)\b/.test(text))
    issues.push(paymentStatusIssue);
  const screening = screenService(text, row.kind);
  if (screening?.review) issues.push('Revise a natureza da despesa antes de usar o valor.');
  return { ...(screening ? { screening: screening.message, needsItemization: screening.review } : {}),
    name: identified, date, amount: Number.isSafeInteger(amount) ? amount : null, issues };
}

// A descrição apenas orienta a revisão. Nenhuma classificação gera dedução.
function screenService(text: string, kind: PaymentRow['kind']) {
  // A indicação explícita de falta de detalhamento prevalece sobre o nome do serviço.
  const missingDetail = /\bSEM (?:DISCRIMINACAO|DETALHAMENTO)(?: (?:DE |DOS? |DAS? )?(?:ITENS|SERVICOS?|DESPESAS?|VALOR(?:ES)?)\b|(?=[.;,]|$))/;
  const notDetailed = /\b(?:ITENS|SERVICOS?|DESPESAS?|VALOR(?:ES)?) NAO (?:DISCRIMINAD[OA]S?|DETALHAD[OA]S?)\b/;
  if (missingDetail.test(text) || notDetailed.test(text))
    return { review: true, message: 'Solicite o detalhamento dos itens antes de considerar o valor integral.' };
  if (kind === 'education') {
    if (/\b(MATERIAL ESCOLAR|MATERIAIS ESCOLARES|TRANSPORTE ESCOLAR|TRANSPORTES ESCOLARES|UNIFORMES?|CURSOS? DE (?:IDIOMAS?|INGLES)|AULA PARTICULAR|AULAS PARTICULARES)\b/.test(text))
      return { review: true, message: 'Separe material, transporte, uniforme e cursos livres da mensalidade escolar.' };
    if (/\b(CRECHE|PRE-ESCOLA|EDUCACAO INFANTIL|ENSINO (?:FUNDAMENTAL|MEDIO|SUPERIOR)|GRADUACAO)\b/.test(text))
      return { review: false, message: 'Ensino possivelmente elegível. Confira instituição, aluno e limite anual por pessoa.' };
  }
  if (kind === 'health') {
    if (/\b(FARMACIAS?|MEDICAMENTOS?|OCULOS|REEMBOLSOS?)\b/.test(text))
      return { review: true, message: 'Confira a discriminação dos itens, eventual conta hospitalar e reembolsos.' };
    if (/\b(CONSULTA MEDICA|ODONTOLOGIA|PSICOLOGIA|FISIOTERAPIA|PLANO DE SAUDE|IPASGO)\b/.test(text))
      return { review: false, message: 'Saúde possivelmente elegível. Confira o prestador, o beneficiário e a parcela paga por você.' };
  }
  return null;
}

export function suggestPeople(checks: ReadonlyMap<string, ReceiptCheck>, choices: ReadonlyMap<string, string>, people: string[]) {
  const known = new Map<string, Set<string>>();
  for (const [id, check] of checks) {
    const person = choices.get(id);
    if (!check.name || check.issues.length || !person || !people.includes(person)) continue;
    const matches = known.get(check.name) ?? new Set<string>();
    matches.add(person);
    known.set(check.name, matches);
  }
  const suggestions = new Map<string, string>();
  for (const [id, check] of checks) {
    const matches = check.name && known.get(check.name);
    if (matches && matches.size === 1 && !choices.has(id) && !check.issues.length) suggestions.set(id, [...matches][0]!);
  }
  return suggestions;
}
