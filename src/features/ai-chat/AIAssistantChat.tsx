import { useState, useEffect, useLayoutEffect, useRef, useMemo, useCallback } from 'react';
import { X, Send, BrainCircuit, User, ChevronDown, AlertTriangle, Mic, MicOff } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import Markdown, { type Components } from 'react-markdown';
import { CHAT_PANEL_POSITION, CHAT_PANEL_TOP } from './chatPanelLayout';
import { GeminiService } from './GeminiService';
import { ConversationMemory } from './ConversationMemory';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { PAYROLL_SAVE_ENABLED } from '../remuneracao/payrollSaveEnabled';
import { isPayrollQuestion, payrollChatAnswer } from '../remuneracao/payrollChat';
import { spendingQuestionKind, spendingPowerAnswer, type SpendingPowerSnapshot } from './spendingPowerAnswer';
import { fromCentavos, toCentavos, type Centavos } from '../../shared/types/money';
import { getTransactionAbsCentavos } from '../../utils/transactionUtils';
import type { Transaction, ModuleBalances, RecurringTask } from '../../shared/types/transaction';
import { geminiIntentClassifier } from '../ai-agent/geminiIntentClassifier';
import { routeIntent } from '../ai-agent/intentRouter';
import { presentProposal, proposalImpact, formatMissingInfoMessage, type PresentationHints } from '../ai-agent/proposalPresentation';
import { ActionConfirmationSheet } from '../ai-agent/ActionConfirmationSheet';
import { interpretMutationCommand, parseConfirmationReply } from '../ai-agent/mutationCommandGuard';
import type { AccountRef } from '../ai-agent/accountResolution';
import { useAgentAction, type AgentActionResult } from '../../hooks/useAgentAction';
import type { ActionProposal, AgentIntent } from '../../shared/schemas/agentSchemas';
import { INTENT_REGISTRY, type AgentTool } from '../ai-agent/intentRegistry';
import { useSpeechRecognition } from '../../shared/hooks/useSpeechRecognition';
import { buildTaxChatAnswer, isTaxQuestion, lastTaxSimulation } from '../ir/tax/taxChat';

// ─── Types ─────────────────────────────────────────────────────────────────────

interface CitationTransaction {
  id:          string;
  description: string;
  category:    string;
  date:        string;
  valueBRL:    string;
  type:        string;
}

interface Message {
  role:       'ai' | 'user';
  text:       string;
  citations?: CitationTransaction[];
  sampleLimited?: boolean;
  localSpending?: boolean;
}

const HISTORY_NOTICES = {
  loading: 'O histórico financeiro ainda está carregando. Aguarde e tente novamente.',
  unavailable: 'O histórico financeiro está indisponível. Recarregue a página e tente novamente.',
  filtered: 'O histórico financeiro está filtrado. Remova a busca ou o filtro em Movimentações antes de pedir uma análise.',
  partial: 'O histórico financeiro está incompleto. Carregue as movimentações restantes antes de pedir uma análise.',
} as const;

type HistoryCoverage = 'complete' | keyof typeof HISTORY_NOTICES;

/** Enquanto as páginas restantes chegam sozinhas, o aviso é "carregando", não "incompleto". */
function historyNoticeKey(coverage: Exclude<HistoryCoverage, 'complete'>, loadingMore: boolean): keyof typeof HISTORY_NOTICES {
  return coverage === 'partial' && loadingMore ? 'loading' : coverage;
}
const ADVICE_ROW_LIMIT = 50;

interface Props {
  uid?:         string;
  transactions: Transaction[];
  balances:     Partial<ModuleBalances> | null;
  historyCoverage: HistoryCoverage;
  loadingMore?: boolean;
  onLoadMore?: () => Promise<void>;
  period?:      { month: number; year: number };
  /** Contas do usuário — usadas para resolver nomes → IDs em transferências (read-only). */
  accounts?:       AccountRef[];
  /** Tarefas recorrentes — enriquece o contexto enviado ao Gemini. */
  recurringTasks?: RecurringTask[];
  spendingPower?: SpendingPowerSnapshot | null;
  isOpen:       boolean;
  onClose:      () => void;
  /**
   * Notificação após uma ação do agente ser executada com sucesso (o servidor respondeu).
   * A lista de Movimentações e o Dashboard já refletem a escrita via listener realtime
   * (`onSnapshot`), mas este hook permite invalidação/refresh explícito por consumidores
   * que não sejam realtime.
   */
  onActionExecuted?: (result: AgentActionResult) => void;
  /** Pré-preenche o formulário de transação (ex.: compra parcelada detectada pelo agente). */
  onRegisterPurchase?: (prefill: Partial<Transaction>) => void;
}

// ─── Helpers ───────────────────────────────────────────────────────────────────

function fmtBRL(cents: number): string {
  return (cents / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

/** Log de auditoria do fluxo do agente — somente DEV, sem PII/secrets (apenas ids/paths). */
function agentLog(event: string, data?: Record<string, unknown>): void {
  if (import.meta.env.DEV) {
    console.info(`[agent] ${event}`, data ?? {});
  }
}

function isExpenseTx(tx: Transaction): boolean {
  return tx.type === 'saida' || tx.type === 'despesa';
}

/**
 * Picks the top transactions that are most relevant to the user's query.
 * Priority: matches any word from the query in description or category,
 * then fallback to most recent.
 */
function pickCitations(
  userText: string,
  txs: Transaction[],
  limit = 5
): CitationTransaction[] {
  const words = userText
    .toLowerCase()
    .split(/\s+/)
    .filter(w => w.length >= 3);

  const scored = txs.map(tx => {
    const hay = `${tx.description ?? ''} ${tx.category ?? ''}`.toLowerCase();
    const score = words.filter(w => hay.includes(w)).length;
    return { tx, score };
  });

  const sorted = scored
    .sort((a, b) => b.score - a.score || (a.tx.date ?? '') < (b.tx.date ?? '') ? 1 : -1)
    .slice(0, limit)
    .map(({ tx }) => ({
      id:          tx.id ?? '',
      description: tx.description ?? '—',
      category:    tx.category ?? 'Outros',
      date:        tx.date ?? '',
      valueBRL:    fmtBRL(getTransactionAbsCentavos(tx)),
      type:        tx.type ?? 'saida',
    }));

  return sorted;
}

/** Returns context-aware suggested questions. */
function getSuggestedQuestions(
  transactions: Transaction[],
  balances: Partial<ModuleBalances> | null
): string[] {
  const suggestions: string[] = [];

  // Check if spending is up (expenses > income in current context)
  const saldo    = balances?.geral?.saldo    ?? 0;
  const receitas = balances?.geral?.receitas ?? 0;
  const despesas = balances?.geral?.despesas ?? 0;

  const hasDebts = transactions.some(tx =>
    tx.category?.toLowerCase().includes('dívida') ||
    tx.category?.toLowerCase().includes('emprestimo') ||
    tx.category?.toLowerCase().includes('financiamento')
  );

  const spendingUp = despesas > receitas * 0.8;
  const lowBalance = saldo < fromCentavos(
    transactions.filter(isExpenseTx).reduce((s, tx) => s + getTransactionAbsCentavos(tx), 0) / Math.max(transactions.length, 1) * 10
  );

  if (hasDebts) {
    suggestions.push('Como quitar minhas dívidas mais rápido?');
  }
  if (spendingUp) {
    suggestions.push('Por que meus gastos aumentaram?');
  }
  if (lowBalance && !spendingUp) {
    suggestions.push('Como aumentar minha reserva de emergência?');
  }

  suggestions.push('Qual minha saúde financeira?');
  suggestions.push('Onde posso economizar?');

  return suggestions.slice(0, 4);
}

// ─── Citation disclosure component ────────────────────────────────────────────

function CitationDisclosure({ citations }: { citations: CitationTransaction[] }) {
  const [open, setOpen] = useState(false);

  return (
    <details
      open={open}
      onToggle={e => setOpen((e.currentTarget as HTMLDetailsElement).open)}
      className="mt-2 text-xs"
    >
      <summary className="cursor-pointer select-none flex items-center gap-1.5 text-quantum-fgMuted hover:text-quantum-accent transition-colors list-none">
        <span className="text-base leading-none">📊</span>
        <span>Baseado em {citations.length} transaç{citations.length === 1 ? 'ão' : 'ões'}</span>
        <ChevronDown
          className={`w-3 h-3 transition-transform ${open ? 'rotate-180' : ''}`}
        />
      </summary>
      <div className="mt-2 space-y-1 pl-1 border-l-2 border-quantum-accent/20 ml-1">
        {citations.map((c, i) => (
          <div key={`${c.id}-${i}`} className="flex items-start gap-2 text-quantum-fgMuted">
            <span className={`mt-0.5 w-1.5 h-1.5 rounded-full shrink-0 ${c.type === 'entrada' || c.type === 'receita' ? 'bg-quantum-accent' : 'bg-red-400'}`} />
            <div className="min-w-0">
              <span className="text-quantum-fg font-medium truncate block">{c.description}</span>
              <span>{c.category} · {c.date} · {c.valueBRL}</span>
            </div>
          </div>
        ))}
      </div>
    </details>
  );
}

// ─── Markdown das respostas da IA ─────────────────────────────────────────────
// Segurança: react-markdown ignora HTML cru por padrão (NÃO adicionar rehype-raw)
// e o `urlTransform` padrão neutraliza esquemas perigosos (javascript:, data:…).
// Links NÃO são clicáveis: descrições de transações podem carregar prompt
// injection e induzir o modelo a emitir links de exfiltração/phishing — o texto
// e a URL aparecem como texto puro. Imagens são descartadas pelo mesmo motivo
// (`![](https://…?dados)` vazaria contexto via request automático).

const FENCE_RE = /^ {0,3}(`{3,}|~{3,})/;

/**
 * Preserva quebras de linha simples (o Gemini usa "linha\nlinha" como layout):
 * converte cada `\n` simples em hard break Markdown (dois espaços no fim da
 * linha) quando a próxima linha não é vazia. Blocos cercados (``` / ~~~) e
 * linhas em branco ficam intactos; itens de lista continuam sendo listas.
 */
export function preserveLineBreaks(text: string): string {
  const lines = text.split('\n');
  let fence: string | null = null;
  return lines
    .map((line, i) => {
      const marker = FENCE_RE.exec(line)?.[1];
      if (fence !== null) {
        if (marker !== undefined && marker[0] === fence[0] && marker.length >= fence.length) fence = null;
        return line;
      }
      if (marker !== undefined) {
        fence = marker;
        return line;
      }
      const next = lines[i + 1];
      if (line.trim() === '' || next === undefined || next.trim() === '') return line;
      if (/ {2}$/.test(line) || line.endsWith('\\')) return line;
      return `${line}  `;
    })
    .join('\n');
}

function linkLabel(children: React.ReactNode): string | null {
  if (typeof children === 'string') return children;
  if (Array.isArray(children) && children.every(c => typeof c === 'string')) return children.join('');
  return null;
}

const CHAT_MARKDOWN_COMPONENTS: Components = {
  p:      ({ children }) => <p className="my-2 first:mt-0 last:mb-0">{children}</p>,
  ul:     ({ children }) => <ul className="my-2 list-disc pl-5 space-y-1">{children}</ul>,
  ol:     ({ children }) => <ol className="my-2 list-decimal pl-5 space-y-1">{children}</ol>,
  li:     ({ children }) => <li className="pl-0.5">{children}</li>,
  strong: ({ children }) => <strong className="font-semibold text-quantum-fg">{children}</strong>,
  em:     ({ children }) => <em className="italic">{children}</em>,
  h1:     ({ children }) => <p className="my-2 font-semibold text-base">{children}</p>,
  h2:     ({ children }) => <p className="my-2 font-semibold text-base">{children}</p>,
  h3:     ({ children }) => <p className="my-2 font-semibold">{children}</p>,
  h4:     ({ children }) => <p className="my-2 font-semibold">{children}</p>,
  h5:     ({ children }) => <p className="my-2 font-semibold">{children}</p>,
  h6:     ({ children }) => <p className="my-2 font-semibold">{children}</p>,
  blockquote: ({ children }) => (
    <blockquote className="my-2 border-l-2 border-quantum-accent/40 pl-3 text-quantum-fgMuted">{children}</blockquote>
  ),
  code:   ({ children }) => (
    <code className="px-1 py-0.5 rounded bg-quantum-card border border-quantum-border font-mono text-[0.85em]">{children}</code>
  ),
  pre:    ({ children }) => (
    <pre className="my-2 p-2 rounded-lg bg-quantum-card border border-quantum-border overflow-x-auto whitespace-pre text-xs [&>code]:p-0 [&>code]:border-0 [&>code]:bg-transparent">{children}</pre>
  ),
  a:      ({ href, children }) => {
    const label = linkLabel(children);
    const url = href ?? '';
    const showUrl = url !== '' && url !== label && url.replace(/^mailto:/i, '') !== label;
    return (
      <span className="text-quantum-accent">
        {children}
        {showUrl && <span className="text-quantum-fgMuted break-all"> ({url})</span>}
      </span>
    );
  },
  hr:     () => <hr className="my-3 border-quantum-border" />,
};

function ChatMarkdown({ text }: { text: string }) {
  return (
    <div className="break-words">
      <Markdown components={CHAT_MARKDOWN_COMPONENTS} disallowedElements={['img']} skipHtml>
        {preserveLineBreaks(text)}
      </Markdown>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────

export const AIAssistantChat = ({ uid = '', transactions, balances, historyCoverage, loadingMore = false, onLoadMore, period, accounts = [], recurringTasks = [], spendingPower, isOpen, onClose, onActionExecuted, onRegisterPurchase }: Props) => {
  const memory = useMemo(() => new ConversationMemory(uid), [uid]);

  const [messages, setMessages] = useState<Message[]>([
    {
      role: 'ai',
      text: 'Olá! Sou sua assistente financeira. Como posso ajudar hoje?',
    },
  ]);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (isOpen) closeButtonRef.current?.focus({ preventScroll: true });
  }, [isOpen]);
  const [inputMessage, setInputMessage] = useState('');
  const { isListening, isSupported: isVoiceSupported, startListening, stopListening } = useSpeechRecognition(
    useCallback((transcript: string) => setInputMessage(transcript), []),
  );
  const [isLoading,    setIsLoading]    = useState(false);
  const requestScope = useRef(0);
  const localSpendingFollowUp = useRef(false);
  // Limpa o estado antes de pintar o novo recorte, e invalida respostas em
  // trânsito ao fechar/desmontar o chat, trocar de conta ou perder cobertura.
  useLayoutEffect(() => {
    setIsLoading(false);
    return () => { requestScope.current++; };
  }, [uid, period?.month, period?.year, historyCoverage, isOpen]);

  // Uma estimativa antiga não deve permanecer visível após mudança de fonte/escopo.
  useLayoutEffect(() => {
    localSpendingFollowUp.current = false;
    setMessages(prev => prev.some(m => m.localSpending) ? prev.filter(m => !m.localSpending) : prev);
  }, [uid, period?.month, period?.year, historyCoverage, isOpen, spendingPower?.availableCents,
    spendingPower?.saldoCents, spendingPower?.pendingCommitmentsCents, spendingPower?.cardInvoiceCents]);

  const [callCount,    setCallCount]    = useState(0);

  // ── Intent router → confirmação humana de ação (FASE H, atrás de flag) ─────────
  interface PendingAction {
    proposal: ActionProposal;
    intent:   AgentIntent;
    tools:    AgentTool[];
    question: string;
    /** Dicas de exibição fora do payload (ex.: nomes de conta de uma transferência). */
    displayHints?: PresentationHints;
  }
  const [pendingAction, setPendingAction] = useState<PendingAction | null>(null);
  const [confirmOpen,   setConfirmOpen]   = useState(false);
  const { status: agentStatus, error: agentError, runAction, reset: resetAgent } = useAgentAction();

  const RATE_LIMIT_MAX  = 20;
  const RATE_LIMIT_WARN = 18;
  const RATE_LIMIT_KEY  = `qf_rate_${uid}`;
  const RATE_WINDOW_MS  = 60 * 60 * 1000; // 1 hour

  // Sync callCount from localStorage on mount
  useEffect(() => {
    try {
      const raw = localStorage.getItem(RATE_LIMIT_KEY);
      if (!raw) return;
      const calls: number[] = JSON.parse(raw);
      const now = Date.now();
      const recent = calls.filter(t => now - t < RATE_WINDOW_MS);
      localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(recent));
      setCallCount(recent.length);
    } catch {
      // ignore
    }
  }, [uid]);

  const recordCall = () => {
    try {
      const raw = localStorage.getItem(RATE_LIMIT_KEY);
      const calls: number[] = raw ? (JSON.parse(raw) as number[]) : [];
      const now = Date.now();
      const recent = [...calls.filter(t => now - t < RATE_WINDOW_MS), now];
      localStorage.setItem(RATE_LIMIT_KEY, JSON.stringify(recent));
      setCallCount(recent.length);
    } catch {
      // ignore
    }
  };

  const rateLimitReached = callCount >= RATE_LIMIT_MAX;
  const rateLimitWarning = callCount >= RATE_LIMIT_WARN && !rateLimitReached;
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  const suggestedQuestions = useMemo(
    () => historyCoverage === 'complete' ? getSuggestedQuestions(transactions, balances) : [],
    [transactions, balances, historyCoverage]
  );

  /**
   * Saldo disponível atual em centavos inteiros — fonte do preview "Impacto no saldo"
   * na ActionConfirmationSheet. `balances.geral.saldo` é o saldo consolidado (reais);
   * a conversão para centavos usa `toCentavos` (Decimal, sem heurística float). Sem
   * saldo disponível (balances nulo), o preview simplesmente não renderiza.
   */
  const currentBalanceCents = useMemo<Centavos | undefined>(() => {
    if (historyCoverage !== 'complete') return undefined;
    const saldo = balances?.geral?.saldo;
    if (saldo === undefined || !Number.isFinite(saldo)) return undefined;
    return toCentavos(saldo);
  }, [balances, historyCoverage]);

  // Acrescenta uma fala do assistente ao chat e à memória de conversa.
  const pushAiMessage = useCallback((text: string) => {
    memory.append({ role: 'assistant', content: text, timestamp: new Date().toISOString() });
    setMessages(prev => [...prev, { role: 'ai', text }]);
  }, [memory]);

  // Confirmação humana: só aqui a ação proposta vira escrita server-trusted.
  const confirmAgentAction = useCallback(async () => {
    if (!pendingAction) return;
    agentLog('action confirmed', { kind: pendingAction.proposal.kind, intent: pendingAction.intent });
    try {
      const result = await runAction(pendingAction.proposal, {
        intent:    pendingAction.intent,
        question:  pendingAction.question,
        toolsUsed: pendingAction.tools,
      });
      setConfirmOpen(false);
      // Path com UID mascarado (sem PII): registra que a escrita foi materializada no
      // caminho canônico lido por Movimentações/Dashboard.
      agentLog('action executed', {
        kind:       pendingAction.proposal.kind,
        txId:       result.id,
        path:       `users/<uid>/transactions/${result.id}`,
        decisionId: result.decisionId,
      });
      // A UI já reflete a escrita via onSnapshot; notifica consumidores para refresh explícito.
      onActionExecuted?.(result);
      agentLog('data refetch requested', { txId: result.id });
      // Só após sucesso real do servidor o chat confirma o registro.
      pushAiMessage(presentProposal(pendingAction.proposal).successMessage);
      setPendingAction(null);
    } catch {
      // Erro fica visível no sheet (com rota alternativa quando aplicável).
      // O chat NÃO afirma "registrada" quando o servidor falha.
    }
  }, [pendingAction, runAction, pushAiMessage, onActionExecuted]);

  const dismissProposal = useCallback(() => {
    setConfirmOpen(false);
    setPendingAction(null);
  }, []);

  // Cancelamento explícito por texto: descarta a proposta sem qualquer escrita.
  const cancelPendingAction = useCallback(() => {
    if (!pendingAction) return;
    agentLog('action cancelled', { kind: pendingAction.proposal.kind });
    setConfirmOpen(false);
    setPendingAction(null);
    pushAiMessage('Ok, cancelei. Nada foi registrado.');
  }, [pendingAction, pushAiMessage]);

  // Rota para o `reason` server-trusted `use_installment_form` (compra parcelada).
  const handleInstallmentRoute = useCallback(() => {
    if (pendingAction?.proposal.kind === 'register_purchase' && onRegisterPurchase) {
      const { description, amountCents, date, category, installments, cardId } = pendingAction.proposal.payload;
      setConfirmOpen(false);
      setPendingAction(null);
      onRegisterPurchase({
        description,
        value_cents: amountCents,
        type: 'saida',
        category: category ?? 'Outros',
        date,
        source: 'manual',
        ...(installments && installments > 1 ? { installmentCount: installments } : {}),
        ...(cardId ? { cardId } : {}),
      });
    } else {
      setConfirmOpen(false);
      setPendingAction(null);
      pushAiMessage('Compras parceladas são registradas pelo formulário de transações.');
    }
  }, [pendingAction, onRegisterPurchase, pushAiMessage]);

  const submitMessage = async (text: string) => {
    const userText = text.trim();
    if (!isOpen || !userText || isLoading || rateLimitReached) return;
    const scopeVersion = requestScope.current;
    const purgeVersion = ConversationMemory.purgeVersion;
    const isCurrent = () => scopeVersion === requestScope.current
      && purgeVersion === ConversationMemory.purgeVersion;

    const spendingKind = spendingQuestionKind(userText, localSpendingFollowUp.current);
    // Folha salva: valores pessoais ficam no aparelho, fora da memória enviada à IA.
    const payrollQuestion = PAYROLL_SAVE_ENABLED && isPayrollQuestion(userText);
    const staysLocal = spendingKind !== null || payrollQuestion;
    localSpendingFollowUp.current = false;
    setInputMessage('');
    const newMessages: Message[] = [...messages, { role: 'user', text: userText, ...(staysLocal ? { localSpending: true } : {}) }];
    setMessages(newMessages);
    setIsLoading(true);

    // Persist user turn to memory
    if (!staysLocal) memory.append({ role: 'user', content: userText, timestamp: new Date().toISOString() });

    const routerEnabled = import.meta.env.VITE_ENABLE_AGENT_ROUTER === 'true';

    // ── (1) Confirmação humana POR TEXTO de uma ação pendente ────────────────────
    // Enquanto houver uma proposta aguardando confirmação, a próxima mensagem é
    // interpretada como confirmar/cancelar. NUNCA cai no chat normal nem executa
    // sem um "confirmar" explícito.
    if (routerEnabled && pendingAction) {
      const reply = parseConfirmationReply(userText);
      if (reply === 'confirm') {
        setIsLoading(false);
        await confirmAgentAction();
        return;
      }
      if (reply === 'cancel') {
        cancelPendingAction();
        setIsLoading(false);
        return;
      }
      pushAiMessage('Só para confirmar: responda "confirmar" para registrar ou "cancelar" para descartar.');
      setIsLoading(false);
      return;
    }

    // ── (2) Guarda determinística de comando de mutação imperativo ───────────────
    // "Registre uma despesa…" vira uma PROPOSTA pendente (confirmação obrigatória),
    // jamais uma escrita imediata e jamais um texto alucinado do chat freeform.
    const guard = routerEnabled ? interpretMutationCommand(userText, new Date(), accounts) : null;
    if (guard) {
      if (guard.type === 'expense_proposal' || guard.type === 'income_proposal') {
        // Despesa e receita compartilham a mesma cadeia segura: proposta pendente →
        // confirmação humana → função validada. O intent só muda a auditoria/rotulagem.
        const intent: AgentIntent =
          guard.type === 'income_proposal' ? 'register_income_proposal' : 'simulate_purchase';
        setPendingAction({
          proposal: guard.proposal,
          intent,
          tools:    INTENT_REGISTRY[intent].tools,
          question: guard.question,
        });
        resetAgent();
        setConfirmOpen(true);
        agentLog('action proposed', { kind: guard.proposal.kind });
        agentLog('action confirmation required', { kind: guard.proposal.kind });
        pushAiMessage(guard.question);
        setIsLoading(false);
        return;
      }
      if (guard.type === 'transfer_proposal') {
        // Transferência: mesma cadeia segura. Os nomes de conta resolvidos viram
        // display hints (a sheet mostra "Poupança"/"Corrente", não os IDs crus).
        const intent: AgentIntent = 'register_transfer_proposal';
        setPendingAction({
          proposal: guard.proposal,
          intent,
          tools:    INTENT_REGISTRY[intent].tools,
          question: guard.question,
          displayHints: { fromAccountName: guard.fromAccountName, toAccountName: guard.toAccountName },
        });
        resetAgent();
        setConfirmOpen(true);
        agentLog('action proposed', { kind: guard.proposal.kind });
        agentLog('action confirmation required', { kind: guard.proposal.kind });
        pushAiMessage(guard.question);
        setIsLoading(false);
        return;
      }
      if (guard.type === 'needs_details') {
        pushAiMessage(guard.message);
        setIsLoading(false);
        return;
      }
      // Só a intenção ainda não reconhecida passa pelo classificador de ações.
    }

    // ── (2a) Folha salva: resposta local a partir do histórico conferido ────────
    // Lê só a última folha e a anterior da mesma fonte. Nada vai ao provedor de IA.
    if (payrollQuestion) {
      const text = await payrollChatAnswer(uid, userText);
      if (!isCurrent()) {
        if (scopeVersion === requestScope.current) setIsLoading(false);
        return;
      }
      setMessages(prev => [...prev, { role: 'ai', localSpending: true, text }]);
      setIsLoading(false);
      return;
    }

    // ── (2b) Imposto de renda: resposta local do motor de regras ────────────────
    // A IA não calcula imposto. A resposta vem da última simulação da aba Imposto
    // de Renda, montada no dispositivo, e não entra na memória enviada ao provedor.
    if (isTaxQuestion(userText)) {
      setMessages(prev => [...prev, { role: 'ai', text: buildTaxChatAnswer(lastTaxSimulation(uid)) }]);
      setIsLoading(false);
      return;
    }

    // Disponível hoje é uma estimativa local, não um saldo inferido pelo provedor.
    // Não persista a resposta financeira na memória enviada à IA.
    if (spendingKind) {
      localSpendingFollowUp.current = true;
      setMessages(prev => [...prev, { role: 'ai', localSpending: true, text: spendingPowerAnswer(historyCoverage === 'complete' ? spendingPower : null, spendingKind) }]);
      setIsLoading(false);
      return;
    }

    // Não envie uma análise financeira, nem peça classificação externa, se a
    // consulta local ainda não tem cobertura. Comandos explícitos acima
    // continuam disponíveis apenas com confirmação.
    if (historyCoverage !== 'complete') {
      setMessages(prev => [...prev, { role: 'ai', text: HISTORY_NOTICES[historyNoticeKey(historyCoverage, loadingMore)] }]);
      setIsLoading(false);
      return;
    }

    // ── (3) Intent router LLM (atrás de flag; OFF por padrão) ────────────────────
    // Mesmo com a flag ON, NADA é gravado sem confirmação humana — o pior caso de uma
    // classificação ruim é uma proposta recusada. Read-only / baixa confiança /
    // intenção desconhecida caem no chat normal abaixo.
    if (routerEnabled && guard?.type !== 'income_query') {
      try {
        const classification = await geminiIntentClassifier({ message: userText });
        if (!isCurrent()) {
          if (scopeVersion === requestScope.current) setIsLoading(false);
          return;
        }
        const route = routeIntent(classification);

        if (route.type === 'proposal') {
          setPendingAction({
            proposal: route.proposal,
            intent:   route.intent,
            tools:    route.tools,
            question: route.question,
          });
          resetAgent();
          setConfirmOpen(true);
          agentLog('action proposed', { kind: route.proposal.kind });
          agentLog('action confirmation required', { kind: route.proposal.kind });
          pushAiMessage(route.question);
          setIsLoading(false);
          return;
        }

        if (route.type === 'need_more_info') {
          pushAiMessage(formatMissingInfoMessage(route.missing));
          setIsLoading(false);
          return;
        }

        // Consultas seguem com os agregados do mês selecionado. Não derive
        // fluxo de três meses ou fatura de um recorte de um mês.
      } catch {
        // Falha de classificação degrada com segurança para o chat normal.
      }
    }

    if (!isCurrent()) {
      if (scopeVersion === requestScope.current) setIsLoading(false);
      return;
    }

    // Build history context string from memory
    const history = memory.getHistory().slice(-6); // last 3 pairs
    const historyPrefix = history.length >= 2
      ? history
          .slice(0, -1) // exclude the turn we just added
          .map(t => `${t.role === 'user' ? 'Usuário' : 'Assistente'}: ${t.content}`)
          .join('\n') + '\n\n'
      : '';

    const basePrompt = historyPrefix
      ? `[CONTEXTO ANTERIOR DA CONVERSA]\n${historyPrefix}[NOVA PERGUNTA]\n${userText}`
      : userText;
    const contextTxs = transactions.slice(0, ADVICE_ROW_LIMIT);
    const sampleLimited = transactions.length > contextTxs.length;
    const scope = period ? `${String(period.month).padStart(2, '0')}/${period.year}` : 'mês selecionado';
    const contextualPrompt = [
      `[ESCOPO FINANCEIRO] Receitas e despesas referem-se apenas ao recorte selecionado (${scope}); saldo não é fechamento histórico desse mês. Não afirme totais ou tendências de outros meses e não infira o saldo de fatura pelo recorte. Não deduza quanto se pode gastar hoje a partir do saldo bruto ou de projeções; para isso, encaminhe à estimativa local do painel Hoje.`,
      ...(sampleLimited ? [
        `As ${contextTxs.length} linhas são uma amostra de ${transactions.length} no recorte. Não tire conclusões de gasto por categoria, ritmo de gastos, projeções ou ausência de operações a partir dessa amostra. Para os totais de receitas e despesas use apenas os agregados fornecidos.`,
      ] : []),
      basePrompt,
    ].join('\n');

    try {
      const aiResponse = await GeminiService.getFinancialAdvice(contextualPrompt, {
        saldo:          balances?.geral?.saldo    ?? 0,
        entradas:       balances?.geral?.receitas ?? 0,
        saidas:         balances?.geral?.despesas ?? 0,
        transactions:   contextTxs,
        recurringTasks,
        ...(period ? { currentMonth: period.month, currentYear: period.year } : {}),
      });

      if (!isCurrent()) return;

      // Derive citations from the top transactions relevant to the query
      const citations = pickCitations(userText, contextTxs);

      recordCall();
      memory.append({ role: 'assistant', content: aiResponse, timestamp: new Date().toISOString() });

      const aiMessage: Message = {
        role: 'ai', text: aiResponse, sampleLimited,
        ...(citations.length ? { citations } : {}),
      };
      setMessages(prev => [...prev, aiMessage]);
    } catch (error) {
      if (!isCurrent()) return;
      logSanitizedFirebaseError('ai_chat_advice', error);
      setMessages(prev => [
        ...prev,
        { role: 'ai', text: '🚨 Não foi possível conectar ao assistente. Verifique as configurações da API e tente novamente.' },
      ]);
    } finally {
      if (scopeVersion === requestScope.current) setIsLoading(false);
    }
  };

  const handleSendMessage = (e: React.FormEvent) => {
    e.preventDefault();
    void submitMessage(inputMessage);
  };

  const handleChipClick = (question: string) => {
    void submitMessage(question);
  };

  return (
    <>
    <AnimatePresence>
      {isOpen && (
        <motion.div
          key="ai-chat"
          initial={{ opacity: 0, y: 24, scale: 0.96 }}
          animate={{ opacity: 1, y: 0,  scale: 1    }}
          exit={{   opacity: 0, y: 24,  scale: 0.96 }}
          transition={{ type: 'spring', stiffness: 380, damping: 30 }}
          role="dialog"
          aria-label="Assistente Quantum AI"
          onKeyDown={event => {
            if (event.key === 'Escape' && !confirmOpen) {
              event.stopPropagation();
              onClose();
            }
          }}
          className={`${CHAT_PANEL_POSITION} ${CHAT_PANEL_TOP} flex min-w-0 flex-col overflow-hidden rounded-2xl border border-quantum-accent/20 bg-quantum-card shadow-2xl`}
        >
          {/* Header */}
          <div className="shrink-0 p-2 sm:p-4 bg-quantum-bg/80 border-b border-quantum-border flex items-center justify-between relative z-10">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-quantum-accent/15 rounded-xl border border-quantum-accent/20">
                <BrainCircuit className="w-5 h-5 text-quantum-accent" />
              </div>
              <div>
                <h3 className="font-semibold text-quantum-fg leading-none">Quantum AI</h3>
                <div className="flex items-center gap-1.5 mt-0.5">
                  <span className="w-1.5 h-1.5 rounded-full bg-quantum-accent animate-pulse" />
                  <span className="text-xs text-quantum-accent font-medium">Auditora Ativa</span>
                </div>
              </div>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              aria-label="Fechar assistente"
              onClick={onClose}
              className="grid h-11 w-11 shrink-0 place-items-center rounded-xl text-quantum-fgMuted hover:bg-quantum-bgSecondary hover:text-quantum-fg focus-visible:outline focus-visible:outline-2 focus-visible:outline-quantum-accent"
            >
              <X className="w-5 h-5" />
            </button>
          </div>

          {historyCoverage !== 'complete' && (
            <div className="shrink-0 border-b border-quantum-border px-3 py-2 text-xs text-quantum-fgMuted">
              <p role="status">{HISTORY_NOTICES[historyNoticeKey(historyCoverage, loadingMore)]}</p>
              {historyCoverage === 'partial' && onLoadMore && (
                <button type="button" disabled={loadingMore} onClick={() => { void onLoadMore(); }}
                  className="min-h-8 font-medium text-quantum-accent underline disabled:opacity-60">
                  {loadingMore ? 'Carregando movimentações…' : 'Carregar mais movimentações'}
                </button>
              )}
            </div>
          )}

          {/* Messages */}
          <div className="min-h-0 min-w-0 flex-1 overflow-y-auto overscroll-contain p-3 space-y-4 custom-scrollbar relative z-10">
            <AnimatePresence initial={false}>
              {messages.map((msg, idx) => (
                <motion.div
                  key={idx}
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ duration: 0.2 }}
                  className={`flex gap-3 ${msg.role === 'user' ? 'flex-row-reverse' : 'flex-row'}`}
                >
                  <div
                    className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 shadow-lg ${
                      msg.role === 'user'
                        ? 'bg-quantum-accent'
                        : 'bg-quantum-accent/20 border border-quantum-accent/30'
                    }`}
                  >
                    {msg.role === 'user'
                      ? <User className="w-4 h-4 text-quantum-fg" />
                      : <BrainCircuit className="w-4 h-4 text-quantum-accent" />
                    }
                  </div>
                  <div
                    className={`p-3 rounded-2xl max-w-[78%] text-sm leading-relaxed ${
                      msg.role === 'user'
                        ? 'bg-quantum-accent text-[var(--q-on-accent)] rounded-tr-none whitespace-pre-wrap'
                        : 'bg-quantum-bgSecondary text-quantum-fg rounded-tl-none border border-quantum-border'
                    }`}
                  >
                    {msg.sampleLimited && (
                      <p className="mb-2 text-xs text-quantum-gold">
                        Detalhes baseados em até 50 lançamentos, não no histórico inteiro.
                      </p>
                    )}
                    {msg.role === 'ai' ? <ChatMarkdown text={msg.text} /> : msg.text}
                    {msg.role === 'ai' && msg.citations && msg.citations.length > 0 && (
                      <CitationDisclosure citations={msg.citations} />
                    )}
                  </div>
                </motion.div>
              ))}
            </AnimatePresence>

            {isLoading && (
              <motion.div
                initial={{ opacity: 0, y: 8 }}
                animate={{ opacity: 1, y: 0 }}
                className="flex gap-3"
              >
                <div className="w-8 h-8 rounded-full bg-quantum-accent/20 border border-quantum-accent/30 flex items-center justify-center shrink-0">
                  <BrainCircuit className="w-4 h-4 text-quantum-accent" />
                </div>
                <div className="p-4 bg-quantum-bgSecondary rounded-2xl rounded-tl-none border border-quantum-border flex items-center gap-2">
                  <span className="w-1.5 h-1.5 bg-quantum-accent rounded-full animate-bounce [animation-delay:0ms]" />
                  <span className="w-1.5 h-1.5 bg-quantum-accent rounded-full animate-bounce [animation-delay:150ms]" />
                  <span className="w-1.5 h-1.5 bg-quantum-accent rounded-full animate-bounce [animation-delay:300ms]" />
                </div>
              </motion.div>
            )}
            <div ref={messagesEndRef} />
          </div>

          {/* Suggested question chips */}
          {!isLoading && messages.length <= 2 && (
            <div className="relative z-10 flex max-h-24 shrink-0 flex-wrap gap-2 overflow-y-auto overscroll-contain px-3 pb-2 [@media(max-height:520px)]:hidden">
              {suggestedQuestions.map(q => (
                <button
                  key={q}
                  onClick={() => handleChipClick(q)}
                  className="text-xs px-3 py-1.5 rounded-full bg-quantum-bgSecondary border border-quantum-border text-quantum-fgMuted hover:text-quantum-accent hover:border-quantum-accent/40 transition-colors truncate max-w-[200px]"
                  title={q}
                >
                  {q}
                </button>
              ))}
            </div>
          )}

          {/* Input */}
          <form
            onSubmit={handleSendMessage}
            className="shrink-0 p-2 sm:p-4 bg-quantum-bg/80 border-t border-quantum-border flex flex-col gap-2 relative z-10"
          >
            <div className="flex gap-2">
              <input
                type="text"
                aria-label="Mensagem para o assistente"
                value={inputMessage}
                onChange={e => setInputMessage(e.target.value)}
                placeholder={rateLimitReached ? 'Limite atingido. Tente novamente em breve.' : 'Pergunte sobre seu saldo, gastos, metas...'}
                disabled={isLoading || rateLimitReached}
                className="min-h-11 min-w-0 flex-1 bg-quantum-bgSecondary border border-quantum-border rounded-xl px-3 py-2 text-base lg:text-sm text-quantum-fg placeholder:text-quantum-fgMuted focus:outline-none focus:border-quantum-accent/50 transition-colors disabled:opacity-50"
              />
              {isVoiceSupported && (
                <button
                  type="button"
                  onClick={isListening ? stopListening : startListening}
                  aria-label={isListening ? 'Parar gravação' : 'Gravar mensagem por voz'}
                  title={isListening ? 'Parar' : 'Gravar por voz (Chrome)'}
                  className={`grid h-11 w-11 shrink-0 place-items-center rounded-xl border transition-colors ${
                    isListening
                      ? 'bg-red-500/20 border-red-500/40 text-red-400 animate-pulse'
                      : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted hover:text-quantum-fg hover:border-quantum-accent/40'
                  }`}
                >
                  {isListening ? <MicOff className="w-5 h-5" /> : <Mic className="w-5 h-5" />}
                </button>
              )}
              <button
                type="submit"
                aria-label="Enviar mensagem"
                disabled={isLoading || !inputMessage.trim() || rateLimitReached}
                className="grid h-11 w-11 shrink-0 place-items-center bg-quantum-accent/90 hover:bg-quantum-accent text-quantum-bg rounded-xl transition-colors disabled:opacity-50 disabled:cursor-not-allowed active:scale-95"
              >
                <Send className="w-5 h-5" />
              </button>
            </div>
            <div className="flex items-center gap-1.5 text-xs">
              <span className={rateLimitWarning ? 'text-amber-400' : rateLimitReached ? 'text-red-400 font-medium' : 'text-quantum-fgMuted'}>
                {callCount}/{RATE_LIMIT_MAX} chamadas usadas neste período
              </span>
              {(rateLimitWarning || rateLimitReached) && (
                <AlertTriangle className={`w-3.5 h-3.5 ${rateLimitReached ? 'text-red-400' : 'text-amber-400'}`} />
              )}
            </div>
          </form>
        </motion.div>
      )}
    </AnimatePresence>

    {/* Confirmação humana de ação proposta pelo Agente (FASE H) */}
    {pendingAction && (
      <ActionConfirmationSheet
        open={confirmOpen}
        onClose={dismissProposal}
        onConfirm={() => void confirmAgentAction()}
        question={pendingAction.question}
        status={agentStatus}
        error={agentError}
        route={{
          reason: 'use_installment_form',
          label: 'Abrir formulário de transações',
          onClick: handleInstallmentRoute,
        }}
        {...(currentBalanceCents !== undefined
          ? {
              currentBalanceCents,
              impactAmountCents: proposalImpact(pendingAction.proposal).amountCents,
              impactDirection: proposalImpact(pendingAction.proposal).direction,
            }
          : {})}
        {...presentProposal(pendingAction.proposal, pendingAction.displayHints)}
      />
    )}
    </>
  );
};

export default AIAssistantChat;
