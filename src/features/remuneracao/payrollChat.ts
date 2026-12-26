/**
 * P15 · R13 — perguntas sobre contracheque no chat, respondidas neste aparelho.
 *
 * Dados usados: a folha salva da pergunta e a anterior da mesma fonte. Ação: nenhuma,
 * só leitura. Nada é enviado ao provedor de IA nem guardado na memória do chat.
 */
import { formatBRL, type Centavos } from '../../shared/types/money';
import { explainNetChange } from './explainNetChange';
import { latestPayrolls } from './payrollReference';
import type { SavedMonth } from './savedPayroll';

const MONTHS = ['janeiro', 'fevereiro', 'marco', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

const PAYROLL_QUESTION = /\b(?:contracheques?|holerites?|folha (?:de pagamento|salva)|ficha financeira|salario (?:liquido|bruto)|liquido (?:do |da )?(?:salario|folha|mudou|caiu|subiu|diminuiu|aumentou)|(?:salario|pagamento) (?:mudou|caiu|subiu|diminuiu|aumentou|veio (?:menor|maior|menos|mais))|descontos? (?:do|no) (?:salario|contracheque|holerite))\b/;

export function isPayrollQuestion(text: string): boolean {
  return PAYROLL_QUESTION.test(fold(text ?? ''));
}

/** Competência citada na pergunta: "contracheque de março", "holerite de março de 2025", "03/2025". */
export function askedMonth(text: string, index: readonly SavedMonth[]): string | null {
  const query = fold(text);
  const numeric = /\b(0?[1-9]|1[0-2])\/(20\d{2})\b/.exec(query);
  if (numeric) return `${numeric[2]}-${numeric[1]!.padStart(2, '0')}`;
  const month = MONTHS.findIndex(name => new RegExp(`\\b${name}\\b`).test(query));
  if (month < 0) return null;
  const suffix = `-${String(month + 1).padStart(2, '0')}`;
  const year = /\b(20\d{2})\b/.exec(query)?.[1];
  if (year) return year + suffix;
  return index.find(row => row.reference.endsWith(suffix))?.reference ?? `sem-ano${suffix}`;
}

const monthLabel = (reference: string) => reference.split('-').reverse().join('/');
const signed = (cents: Centavos) => (cents > 0 ? `+${formatBRL(cents)}` : formatBRL(cents));
const FOOTER = 'Consulta feita neste aparelho, nas folhas que você salvou. Nada foi enviado à IA. Valor da folha não comprova depósito na conta.';

export async function payrollChatAnswer(uid: string, question: string): Promise<string> {
  try {
    const { loadMonthIndex, loadSavedMonths } = await import('./savedPayroll');
    const { signal } = new AbortController();
    const index = await loadMonthIndex(uid, signal);
    if (!index.length) return 'Você ainda não tem folha salva. Abra **Remuneração**, importe o contracheque em PDF e salve. Depois eu respondo com os valores conferidos.';
    const month = askedMonth(question, index);
    const wanted = month
      ? index.filter(row => row.reference === month)
      : index.filter(row => latestPayrolls(index).some(p => p.source === row.source && p.reference === row.reference));
    if (!wanted.length) {
      const label = month && !month.startsWith('sem-ano') ? ` de ${monthLabel(month)}` : ' desse mês';
      return `Não há folha salva${label}. A mais recente é de ${monthLabel(index[0]!.reference)}.`;
    }
    const parts: string[] = [];
    for (const row of wanted) {
      parts.push(`**${row.label}, ${monthLabel(row.reference)}**: bruto ${formatBRL(row.gross)}, descontos ${formatBRL(row.discounts)}, líquido ${formatBRL(row.net)}.`);
      const previous = index.find(other => other.source === row.source && other.reference < row.reference);
      if (!previous) continue;
      const [current, before] = await loadSavedMonths(uid, [row, previous], signal);
      const change = current && before ? explainNetChange(before, current) : null;
      if (!change) continue;
      if (change.delta === 0) { parts.push(`O líquido não mudou em relação a ${monthLabel(previous.reference)}.`); continue; }
      const top = change.impacts.slice(0, 4).map(item => `${item.description} (${signed(item.impact)})`).join(', ');
      parts.push(`Em relação a ${monthLabel(previous.reference)}, o líquido ${change.delta > 0 ? 'subiu' : 'caiu'} ${formatBRL(Math.abs(change.delta) as Centavos)}. O que mais pesou: ${top}.`);
      if (change.goneDeductions.length) parts.push(`Deixou de ser descontado: ${change.goneDeductions.join(', ')}. Isso não confirma quitação.`);
    }
    return [...parts, FOOTER].join('\n\n');
  } catch {
    return 'Não consegui consultar suas folhas salvas agora. Elas estão preservadas. Tente de novo ou abra **Remuneração**.';
  }
}
