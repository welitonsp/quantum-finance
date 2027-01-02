// src/features/transactions/ImportButton.tsx
// Fluxo de estados: idle → parsing → [col_mapping] → account_selection → ai_processing → preview → importing → success | error | reconciliation
import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { createPortal } from 'react-dom';
import { motion, AnimatePresence } from 'framer-motion';
import { UploadCloud, X, FileUp } from 'lucide-react';
import toast from 'react-hot-toast';
import { useOptionalNavigation } from '../../contexts/NavigationContext';
import { familyReview } from '../ir/tax/familyReview';
import { DEFAULT_IR_CALENDAR_YEAR } from '../ir/tax/rules2026';

import { MAX_BATCH_FILES } from '../../shared/lib/importLimits';
import { useParserWorker } from '../../shared/lib/useParserWorker';
import { ALLOWED_CATEGORIES } from '../../shared/schemas/financialSchemas';
import { useCategories } from '../../hooks/useCategories';
import ReconciliationEngine from './ReconciliationEngine';
import type { Transaction } from '../../shared/types/transaction';
import { categoryTypeLookup } from '../../utils/categoryDirection';
import { isSmsPurchase } from '../../utils/transactionUtils';
import { findImportCandidateTransactions } from './importCandidateSearch';
import { useAccounts } from '../../hooks/useAccounts';
import { useCreditCards } from '../../hooks/useCreditCards';
import {
  detectInvoicePayments, listImportInvoiceTargets, applyConfirmedInvoiceTarget, autoInvoiceLink,
  looksLikeInvoicePayment, mentionsCard, type AutoInvoiceLink, type ImportInvoiceTarget,
} from './import/invoicePaymentMatch';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import { applyStatementBalanceSupabase } from '../../shared/services/supabase/reconciliationSupabase';
import { listTransactionsInPeriodForDedupe } from '../../shared/services/supabase/transactionRepoSupabase';
import {
  NEW_IMPORT_ACCOUNT, bankAccountsForImport, defaultImportAccount, earliestDate,
  type OFXStatementBalance,
} from '../../shared/lib/ofxStatementBalance';

import type { ImportStatus, CrossPageStatus, ParsedTransaction, ColMapState, ImportStats, LoadingStatus, ParseError } from './import/importTypes';
import {
  EMPTY_IMPORT_STATS, CROSS_PAGE_CANDIDATE_TIMEOUT_MS,
  buildImportStats, buildImportDedupeFingerprint, scopeImportHistory,
} from './import/importConstants';
import { hasConflictingOFXHistory, prepareStatementRows, reviewStatementWithDeleted } from './import/prepareStatementRows';
import { hasRepeatedReconciliation, processResolvedImportBatch } from './import/processResolvedImportBatch';
import {
  cardIdFromTarget, cardTarget, competenciaForDueDate, guessInvoiceCompetencia, invoiceOptions, looksLikeCardStatement,
  prepareCardStatementRows, type CardStatementPrepared,
} from './import/cardStatementImport';
import { invoiceCompetenciaForDate } from '../../lib/cardProjection';
import { paymentForImportedInvoice } from '../../lib/invoicePaymentLink';
import { calculatePreviewTotals } from './import/importHelpers';
import { StepBar } from './import/StepBar';
import { DropZone } from './import/DropZone';
import { LoadingPanel } from './import/LoadingPanel';
import { ColumnMapper } from './import/ColumnMapper';
import { PreviewPanel } from './import/PreviewPanel';
import { SuccessPanel } from './import/SuccessPanel';
import { ErrorPanel } from './import/ErrorPanel';
import { PasswordPanel } from './import/PasswordPanel';
import { AccountSelectionPanel } from './import/AccountSelectionPanel';
import { TargetSummary } from './import/TargetSummary';
import { StatementOverlaps } from './import/StatementOverlaps';
import { InvoicePaymentLinks } from './import/InvoicePaymentLinks';
import { categorizeImportRows } from './import/categorizeImportRows';
import { earlierInstallmentPeriod } from './import/installmentCategory';
import { blockedFileMessage } from './import/parseErrorMessage';
import { BatchInvoicePanel } from './import/BatchInvoicePanel';
import { historyPeriod } from './import/batchInvoices';
import type { CardInvoiceSummary } from '../../shared/lib/itauCardInvoice';
import {
  getUserFriendlyErrorMessage,
  logSanitizedFirebaseError,
} from '../../shared/lib/firebaseErrorHandling';

// Re-export so existing test imports remain valid
export { processResolvedImportBatch, calculatePreviewTotals };

// ─── Props ────────────────────────────────────────────────────────────────────

interface ImportResult {
  added?:      number;
  duplicates?: number;
}

interface Props {
  onImportTransactions: (txs: ParsedTransaction[], options?: { quiet?: boolean }) => Promise<ImportResult | void>;
  uid?:                 string | undefined;
  existingTransactions?: Transaction[];
  userRules?:           import('../../hooks/useCategoryRules').UserCategoryRule[] | undefined;
  /** Mostra o nome do botão também no celular (fora da barra do topo). */
  showLabel?:           boolean;
}

// ─── Componente Principal ─────────────────────────────────────────────────────

export default function ImportButton({ onImportTransactions, uid, existingTransactions = [], userRules, showLabel = false }: Props) {
  const navigation = useOptionalNavigation();
  const [showTaxReview, setShowTaxReview] = useState(false);
  const [isOpen,              setIsOpen]              = useState(false);
  const [status,              setStatus]              = useState<ImportStatus>('idle');
  const [errorMessage,        setErrorMessage]        = useState('');
  const [preview,             setPreview]             = useState<ParsedTransaction[]>([]);
  const [stats,               setStats]               = useState<ImportStats>(EMPTY_IMPORT_STATS);
  const [colMapState,         setColMapState]         = useState<ColMapState | null>(null);
  const [statementOverlaps, setStatementOverlaps] = useState<ParsedTransaction[]>([]);
  /** Itens do arquivo que a pessoa já excluiu: espera a escolha antes de seguir. */
  const [deletedBefore, setDeletedBefore] = useState<ParsedTransaction[]>([]);
  const [repeatedForPreview, setRepeatedForPreview] = useState<ParsedTransaction[]>([]);
  const [reconciliationQueue, setReconciliationQueue] = useState<ParsedTransaction[]>([]);
  const [crossPageStatus,              setCrossPageStatus]              = useState<CrossPageStatus>('idle');
  const [crossPageMatchCount,          setCrossPageMatchCount]          = useState(0);
  const [crossPageMatchedFingerprints, setCrossPageMatchedFingerprints] = useState<Set<string>>(new Set());
  const [pdfPasswordFile,              setPdfPasswordFile]              = useState<File | null>(null);
  const [pdfPasswordWrong,             setPdfPasswordWrong]             = useState(false);

  // Saldo final do extrato (OFX) e conta onde os lançamentos caem: sem isso o
  // app começa a conta do zero e mostra negativo com saldo positivo no banco.
  const [statementBalance, setStatementBalance] = useState<OFXStatementBalance | null>(null);
  const [balanceHasActiveCoverage, setBalanceHasActiveCoverage] = useState(false);
  const [confirmBalance, setConfirmBalance] = useState(false);
  const [fileFirstDate,    setFileFirstDate]    = useState<string | null>(null);
  const [targetAccount,    setTargetAccount]    = useState('');
  // Fatura do cartão (competência YYYY-MM) quando o destino é um cartão.
  const [cardInvoice,      setCardInvoice]      = useState('');
  const [cardImportNote,   setCardImportNote]   = useState<CardStatementPrepared | null>(null);
  const [parsedStatement, setParsedStatement] = useState<{
    rows: ParsedTransaction[];
    file: File;
    balance: OFXStatementBalance | null;
    /** Resumo da fatura do cartão quando o leitor do banco reconheceu o arquivo (Itaú). */
    cardInvoice: CardInvoiceSummary | null;
  } | null>(null);

  // Várias faturas de uma vez.
  const [batchFiles, setBatchFiles] = useState<File[]>([]);
  const [batchBusy, setBatchBusy] = useState(false);

  const fileInputRef   = useRef<HTMLInputElement>(null);
  const triggerRef     = useRef<HTMLButtonElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);
  const modalRef       = useRef<HTMLDivElement>(null);
  const importGeneration = useRef(0);

  const { categories: userCategories } = useCategories(uid ?? '');
  const { accounts, loadingAccounts, addAccount } = useAccounts(uid ?? '');
  const bankAccounts = bankAccountsForImport(accounts);
  const accountHistory = useMemo(
    () => scopeImportHistory(existingTransactions, targetAccount),
    [existingTransactions, targetAccount],
  );
  const canApplyBalance = statementBalance !== null && fileFirstDate !== null;
  const balancePredatesStatement = statementBalance !== null && fileFirstDate !== null && statementBalance.date < fileFirstDate;
  const balanceInFuture = statementBalance !== null && statementBalance.date > todayLocalISO();
  const targetCardId = cardIdFromTarget(targetAccount);
  const canOfferBalance = canApplyBalance && !balancePredatesStatement && !balanceInFuture && !!targetAccount && !targetCardId && balanceHasActiveCoverage &&
    statementOverlaps.length === 0 && preview.length === stats.importable && !preview.some(tx => tx._importOccurrence);
  const { parseFile, parseFileWithMapping } = useParserWorker();

  // Pagamento de fatura no extrato: liga ao cartão para não contar o gasto
  // duas vezes. A sugestão não grava vínculo; a pessoa escolhe cartão e ciclo.
  const { cards, linkInvoicePayment } = useCreditCards(uid ?? '', existingTransactions);
  const activeCards = useMemo(() => cards.filter(card => card.active !== false), [cards]);
  const targetCard = targetCardId ? activeCards.find(card => card.id === targetCardId) : undefined;
  // Fatura importada no cartão não tem pagamento de fatura a ligar.
  const invoiceSuggestions = useMemo(
    () => (status === 'preview' && !targetCardId ? detectInvoicePayments(preview, cards, existingTransactions) : []),
    [status, preview, cards, existingTransactions, targetCardId],
  );
  const cardInvoiceOptions = useMemo(
    () => (targetCard && cardInvoice
      ? invoiceOptions(targetCard, cardInvoice, parsedStatement?.rows ?? [], todayLocalISO())
      : []),
    // As opções andam em volta da fatura sugerida quando o cartão muda, não a cada escolha.
    [targetCard],
  );
  /** Escolhe o destino; para cartão, já sugere a fatura do arquivo. */
  const chooseTarget = useCallback((target: string, rows: readonly ParsedTransaction[]) => {
    setTargetAccount(target);
    setDeletedBefore([]);
    setCardImportNote(null);
    const cardId = cardIdFromTarget(target);
    const card = cardId ? activeCards.find(c => c.id === cardId) : undefined;
    // O vencimento impresso na fatura decide; sem ele, a data da maioria das compras.
    const dueDateISO = (rows as { cardInvoice?: CardInvoiceSummary | null }).cardInvoice?.dueDateISO ?? null;
    setCardInvoice(card
      ? (dueDateISO ? competenciaForDueDate(card, dueDateISO) : null)
        ?? guessInvoiceCompetencia(rows, card.closingDay) ?? invoiceCompetenciaForDate(todayLocalISO(), card.closingDay)
      : '');
  }, [activeCards]);
  const [invoiceLinks, setInvoiceLinks] = useState<Record<string, string>>({});
  const invoiceTargetsByDate = useMemo(() => {
    const suggestedIds = new Set(invoiceSuggestions.map(suggestion => suggestion.txId));
    const byDate = new Map<string, ImportInvoiceTarget[]>();
    for (const tx of preview) {
      if (!suggestedIds.has(tx.id)) continue;
      const date = String(tx.date).slice(0, 10);
      if (!byDate.has(date)) byDate.set(date, listImportInvoiceTargets(date, cards, existingTransactions));
    }
    return byDate;
  }, [preview, cards, existingTransactions, invoiceSuggestions]);
  // Valor igual ao da fatura (ou cartão certo e uma fatura fechada só): já vem
  // ligado. A escolha da pessoa na tela vale sobre a automática ("" = não ligar).
  const autoInvoiceLinks = useMemo(() => {
    const out: Record<string, AutoInvoiceLink> = {};
    for (const suggestion of invoiceSuggestions) {
      const tx = preview.find(row => row.id === suggestion.txId);
      if (!tx) continue;
      const auto = autoInvoiceLink(tx, suggestion, invoiceTargetsByDate.get(String(tx.date).slice(0, 10)) ?? [], activeCards);
      if (auto) out[suggestion.txId] = auto;
    }
    // Dois pagamentos do mesmo extrato disputando a mesma fatura: nenhum liga sozinho.
    const uses = new Map<string, number>();
    for (const auto of Object.values(out)) uses.set(auto.key, (uses.get(auto.key) ?? 0) + 1);
    for (const [txId, auto] of Object.entries(out)) if ((uses.get(auto.key) ?? 0) > 1) delete out[txId];
    return out;
  }, [invoiceSuggestions, preview, invoiceTargetsByDate, activeCards]);
  const effectiveInvoiceLinks = useMemo(() => {
    const out: Record<string, string> = {};
    for (const [txId, auto] of Object.entries(autoInvoiceLinks)) out[txId] = auto.key;
    return { ...out, ...invoiceLinks };
  }, [autoInvoiceLinks, invoiceLinks]);

  const categorizeRows = async (rows: readonly ParsedTransaction[]) => {
    // Parcela nova segue a categoria da anterior, que está na fatura do mês passado.
    // Sem o histórico do banco, vale o que já está na tela.
    const period = uid ? earlierInstallmentPeriod(rows) : null;
    const earlier = period
      ? await listTransactionsInPeriodForDedupe(period.start, period.end, null, period.cardId)
      : null;
    await categorizeImportRows(
      rows, userRules ?? [], userCategories.filter(c => c.isActive).map(c => c.name),
      categoryTypeLookup(userCategories),
      earlier?.status === 'complete' ? earlier.rows : existingTransactions,
    );
  };

  const loadCardHistory = async (cardId: string, rows: readonly ParsedTransaction[]): Promise<Transaction[] | null> => {
    const period = historyPeriod(rows);
    if (!uid || !period) return null;
    const history = await listTransactionsInPeriodForDedupe(period.start, period.end, null, cardId);
    return history.status === 'complete' ? history.rows : null;
  };

  const closeModal = () => {
    if (status === 'parsing' || status === 'ai_processing' || status === 'importing' || batchBusy) return;
    importGeneration.current++;
    setIsOpen(false);
    setStatus('idle');
    setPreview([]);
    setReconciliationQueue([]);
    setRepeatedForPreview([]);
    setStatementOverlaps([]);
    setDeletedBefore([]);
    setColMapState(null);
    setStats(EMPTY_IMPORT_STATS);
    setShowTaxReview(false);
    setErrorMessage('');
    setCrossPageStatus('idle');
    setCrossPageMatchCount(0);
    setCrossPageMatchedFingerprints(new Set());
    setPdfPasswordFile(null);
    setPdfPasswordWrong(false);
    setStatementBalance(null);
    setBalanceHasActiveCoverage(false);
    setConfirmBalance(false);
    setFileFirstDate(null);
    setTargetAccount('');
    setCardInvoice('');
    setCardImportNote(null);
    setParsedStatement(null);
    setInvoiceLinks({});
    setBatchFiles([]);
    if (fileInputRef.current) fileInputRef.current.value = '';
    setTimeout(() => triggerRef.current?.focus(), 0);
  };

  useEffect(() => {
    if (isOpen) {
      const id = setTimeout(() => { (closeButtonRef.current ?? modalRef.current)?.focus(); }, 0);
      return () => clearTimeout(id);
    }
  }, [isOpen]);

  const handleModalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.key === 'Escape') {
      if (status === 'password_required') {
        setPdfPasswordFile(null);
        setPdfPasswordWrong(false);
        setStatus('idle');
        return;
      }
      closeModal();
      return;
    }
    if (e.key === 'Tab' && modalRef.current) {
      const focusable = modalRef.current.querySelectorAll<HTMLElement>(
        'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      );
      const els   = Array.from(focusable).filter(el => !el.closest('[aria-hidden="true"]'));
      if (els.length === 0) return;
      const first = els[0]!;
      const last  = els[els.length - 1]!;
      if (e.shiftKey) {
        if (document.activeElement === first) { e.preventDefault(); last.focus(); }
      } else {
        if (document.activeElement === last)  { e.preventDefault(); first.focus(); }
      }
    }
  };

  const processFile = useCallback(async (file: File, customMapping: { dateIdx: number; descIdx: number; valueIdx: number } | null = null, pdfPassword: string | null = null): Promise<void> => {
    importGeneration.current++;
    setStatus('parsing');
    setErrorMessage('');
    setInvoiceLinks({});
    setParsedStatement(null);
    setStatementBalance(null);
    setFileFirstDate(null);
    setTargetAccount('');
    setCardInvoice('');
    setCardImportNote(null);

    try {
      type ParsedWithBalance = ParsedTransaction[] & {
        statementBalance?: OFXStatementBalance | null;
        cardInvoice?: CardInvoiceSummary | null;
      };
      let parsed: ParsedWithBalance;
      try {
        parsed = customMapping
          ? await parseFileWithMapping(file, customMapping) as ParsedWithBalance
          : await parseFile(file, pdfPassword ? { password: pdfPassword } : {}) as ParsedWithBalance;
      } catch (rawErr) {
        const err = rawErr as ParseError;
        const blocked = blockedFileMessage(err.code);
        if (blocked) {
          setErrorMessage(blocked);
          setStatus('error');
          return;
        }
        if (err.code === 'COLUMNS_NOT_FOUND') {
          setColMapState({
            headers:     err.headers     ?? [],
            previewRows: err.previewRows ?? [],
            autoMap:     err.autoMap     ?? { dateIdx: -1, descIdx: -1, valueIdx: -1 },
            file,
          });
          setStatus('col_mapping');
          return;
        }
        if (err.message === 'PASSWORD_REQUIRED') {
          setPdfPasswordFile(file);
          setPdfPasswordWrong(pdfPassword !== null);
          setStatus('password_required');
          return;
        }
        throw err;
      }

      if (!parsed || parsed.length === 0) throw new Error('Nenhuma transação válida encontrada no arquivo.');

      // O ajuste pelo saldo do banco existe só no Supabase (RPC apply_statement_balance).
      const balance = (parsed.statementBalance ?? null);
      setStatementBalance(balance);
      setFileFirstDate(earliestDate(parsed));
      // Fatura de cartão (PDF) com um cartão só: já sugere o cartão.
      const onlyCard = activeCards.length === 1 ? activeCards[0] : undefined;
      chooseTarget(looksLikeCardStatement(parsed) && onlyCard
        ? cardTarget(onlyCard.id)
        : defaultImportAccount(accounts, balance !== null), parsed);

      setParsedStatement({ rows: parsed, file, balance, cardInvoice: parsed.cardInvoice ?? null });
      setStatus('account_selection');
    } catch (rawErr) {
      logSanitizedFirebaseError('import_parse', rawErr);
      setErrorMessage(getUserFriendlyErrorMessage(rawErr, 'import_parse'));
      setStatus('error');
    }
  }, [parseFile, parseFileWithMapping, accounts, activeCards, chooseTarget]);

  const prepareImport = useCallback(async (deletedChoice?: 'leave' | 'restore') => {
    if (!parsedStatement || loadingAccounts) return;
    const { rows: statementRows, file } = parsedStatement;
    const accountId = targetAccount;
    const cardId = cardIdFromTarget(accountId);
    // Fatura no cartão: sem saldo de conta para ajustar.
    const balance = cardId ? null : parsedStatement.balance;
    let parsed = statementRows;
    if (cardId) {
      const card = activeCards.find(c => c.id === cardId);
      if (!card || !/^\d{4}-\d{2}$/.test(cardInvoice)) {
        toast.error('Escolha o cartão e a fatura para conferir.');
        return;
      }
      const prepared = prepareCardStatementRows(statementRows, card, cardInvoice);
      setCardImportNote(prepared);
      if (prepared.rows.length === 0) {
        setErrorMessage('Este arquivo só tem o pagamento da fatura, que já está no extrato da conta. Nada para importar.');
        return;
      }
      parsed = prepared.rows;
    } else if (accountId && accountId !== NEW_IMPORT_ACCOUNT && !bankAccountsForImport(accounts).some(account => account.id === accountId)) {
      toast.error('A conta não está mais disponível. Escolha outra para conferir o extrato.');
      return;
    }
    setBalanceHasActiveCoverage(false);
    setStatementOverlaps([]);
    setDeletedBefore([]);
    setConfirmBalance(false);
    setErrorMessage('');
    setStatus('parsing');
    try {
      // A lista da tela só tem os 500 lançamentos mais recentes: compara também
      // com tudo o que já está gravado no período do arquivo.
      const dates = parsed.map(tx => (tx.date ?? '').substring(0, 10)).filter(Boolean).sort();
      let storedInPeriod: Transaction[] = [];
      if (accountId !== NEW_IMPORT_ACCOUNT) {
        const history = uid && dates.length
          ? await (cardId
            ? listTransactionsInPeriodForDedupe(dates[0]!, dates[dates.length - 1]!, null, cardId)
            : listTransactionsInPeriodForDedupe(dates[0]!, dates[dates.length - 1]!, accountId || null))
          : { status: 'unavailable' as const };
        if (history.status !== 'complete') {
          setErrorMessage(history.status === 'too_many'
            ? 'O período tem lançamentos demais para conferir de uma vez. Exporte arquivos de períodos menores. Nada foi importado.'
            : `Não foi possível conferir o histórico ${cardId ? 'deste cartão' : 'desta conta'}. Tente conferir novamente. Nada foi importado.`);
          setStatus('account_selection');
          return;
        }
        storedInPeriod = history.rows;
      }
      const knownHistory = [...existingTransactions, ...storedInPeriod];
      // Um excluído não bloqueia o arquivo: ele entra na pergunta logo abaixo.
      const activeHistory = knownHistory.filter(tx => tx.isDeleted !== true && !tx.deletedAt);
      if (hasConflictingOFXHistory(parsed, activeHistory, accountId)) {
        setErrorMessage('Um lançamento deste OFX já existe nesta conta com outra data ou valor. Confira em Movimentações ou baixe um extrato corrigido. Nada foi importado nem ajustado.');
        setStatus('account_selection');
        return;
      }
      const review = reviewStatementWithDeleted(parsed, knownHistory, accountId);
      if (review.deletedBefore.length > 0 && !deletedChoice) {
        setDeletedBefore(review.deletedBefore);
        setStatus('account_selection');
        return;
      }
      const { fresh, duplicates, repeatedIds, overlaps } = deletedChoice === 'restore' ? review.restoring : review.without;
      if (balance && accountId) {
        // O histórico do Supabase é a referência; linhas apagadas continuam
        // deduplicadas, mas não contam como cobertura para ajustar o saldo.
        const active = scopeImportHistory(storedInPeriod, accountId);
        const activeReview = duplicates > 0
          ? prepareStatementRows(parsed, active, accountId)
          : null;
        setBalanceHasActiveCoverage(!activeReview || activeReview.duplicates === duplicates);
      }
      setStatementOverlaps(overlaps);
      const parsedStats = { ...buildImportStats(parsed, file, duplicates, fresh.length), overlaps: overlaps.length };
      if (fresh.length === 0 && (balance !== null || overlaps.length > 0)) {
        // Reimportar o mesmo extrato: nada novo, mas ainda dá para ligar os
        // lançamentos à conta e ajustar o saldo pelo saldo do banco.
        setStats(parsedStats);
        setPreview([]);
        setStatus('preview');
        return;
      }
      if (fresh.length === 0) {
        toast('Todos os registros já existem no Cofre.', { icon: '🛡️' });
        setStats(parsedStats);
        setStatus('success');
        setTimeout(() => closeModal(), 3000);
        return;
      }

      // Busca cross-page em background — não bloqueia o fluxo de importação
      setCrossPageStatus('loading');
      const generation = importGeneration.current;
      if (uid && parsedStats.periodStart && parsedStats.periodEnd && accountId !== NEW_IMPORT_ACCOUNT) {
        const _uid   = uid;
        const _start = parsedStats.periodStart;
        const _end   = parsedStats.periodEnd;
        void (async () => {
          try {
            const timeoutProm = new Promise<null>(resolve =>
              setTimeout(() => resolve(null), CROSS_PAGE_CANDIDATE_TIMEOUT_MS)
            );
            const result = await Promise.race([
              findImportCandidateTransactions({ uid: _uid, periodStart: _start, periodEnd: _end }),
              timeoutProm,
            ]);
            if (generation !== importGeneration.current) return;
            if (result === null) { setCrossPageStatus('skipped'); return; }
            const candidateFps = new Set(scopeImportHistory(result, accountId).map(buildImportDedupeFingerprint));
            const matched = new Set<string>();
            fresh.forEach(tx => {
              const fp = buildImportDedupeFingerprint(tx);
              if (candidateFps.has(fp)) matched.add(fp);
            });
            setCrossPageMatchedFingerprints(matched);
            setCrossPageMatchCount(matched.size);
            setCrossPageStatus('success');
          } catch {
            if (generation === importGeneration.current) setCrossPageStatus('failed');
          }
        })();
      } else {
        setCrossPageStatus('skipped');
      }

      setStatus('ai_processing');
      await categorizeRows(fresh);

      const repeated = fresh.filter(tx => repeatedIds.has(tx.id));
      const queue = fresh.filter(tx => !repeatedIds.has(tx.id));
      setRepeatedForPreview(repeated);
      setReconciliationQueue(queue);
      setStats(parsedStats);
      if (queue.length) setStatus('reconciliation');
      else { setPreview(repeated); setStatus('preview'); }

    } catch (rawErr) {
      logSanitizedFirebaseError('import_parse', rawErr);
      setErrorMessage(getUserFriendlyErrorMessage(rawErr, 'import_parse'));
      setStatus('error');
    }
  }, [parsedStatement, loadingAccounts, targetAccount, accounts, uid, existingTransactions, activeCards, cardInvoice]);

  /** Conta escolhida no seletor; cria a conta corrente nova quando pedido. */
  const resolveTargetAccount = useCallback(async (): Promise<string | null> => {
    if (!targetAccount) return null;
    // Fatura no cartão: as linhas já levam o cartão e não têm conta.
    if (cardIdFromTarget(targetAccount)) return null;
    if (targetAccount !== NEW_IMPORT_ACCOUNT) {
      if (!bankAccountsForImport(accounts).some(account => account.id === targetAccount)) {
        throw new Error('A conta escolhida não está mais disponível.');
      }
      return targetAccount;
    }
    const id = await addAccount({ name: 'Conta corrente', type: 'corrente', balance: 0 });
    return id;
  }, [targetAccount, accounts, addAccount]);

  /** Ajusta o saldo da conta pelo saldo do extrato. Falha aqui não desfaz a importação. */
  const applyBalance = useCallback(async (accountId: string | null): Promise<boolean> => {
    if (!accountId || !statementBalance || !fileFirstDate || balancePredatesStatement) return false;
    if (statementBalance.date > todayLocalISO()) {
      toast.error('Saldo mantido: a data do saldo do extrato está no futuro.');
      return false;
    }
    try {
      await applyStatementBalanceSupabase(accountId, statementBalance.date, statementBalance.cents, fileFirstDate);
      toast.success(`Ajuste aplicado com base no saldo de ${formatBRL(statementBalance.cents)} em ${statementBalance.date.split('-').reverse().join('/')}.`);
      return true;
    } catch (err) {
      toast.error(err instanceof Error ? err.message : 'Não foi possível ajustar o saldo da conta agora.');
      return false;
    }
  }, [statementBalance, fileFirstDate, balancePredatesStatement]);

  const handleApplyBalanceOnly = useCallback(async () => {
    if (!canOfferBalance || preview.length !== 0) return;
    setStatus('importing');
    try {
      if (!await applyBalance(await resolveTargetAccount())) { setStatus('preview'); return; }
      setStatus('success');
      setTimeout(() => closeModal(), 3000);
    } catch (rawErr) {
      logSanitizedFirebaseError('account_statement_balance', rawErr);
      setErrorMessage('Não foi possível ajustar o saldo da conta agora.');
      setStatus('error');
    }
  }, [applyBalance, resolveTargetAccount, canOfferBalance, preview.length]);

  const handleConfirmImport = useCallback(async (selectedTxs: ParsedTransaction[]) => {
    setStatus('importing');
    try {
      // Um lançamento pode ter sido movido ou excluído após a reconciliação.
      const currentIds = new Set(accountHistory.map(tx => tx.id));
      if (selectedTxs.some(tx => tx._reconciled && !currentIds.has(tx.id))) {
        toast.error('Um lançamento conciliado mudou de conta ou foi excluído. Refaça a importação.');
        setStatus('preview');
        return;
      }
      if (hasRepeatedReconciliation(selectedTxs)) {
        toast.error('Duas linhas foram conciliadas com o mesmo lançamento. Refaça a importação.');
        setStatus('preview');
        return;
      }
      let linked: ParsedTransaction[];
      try {
        linked = selectedTxs.map(tx => applyConfirmedInvoiceTarget(
          tx,
          effectiveInvoiceLinks[tx.id] ?? '',
          invoiceTargetsByDate.get(String(tx.date).slice(0, 10)) ?? [],
        ));
      } catch {
        toast.error('A fatura selecionada mudou. Confira a escolha antes de importar.');
        setStatus('preview');
        return;
      }
      const paidInvoices = linked.filter((tx, i) => tx.paidInvoiceMonth !== undefined
        && selectedTxs[i]?.paidInvoiceMonth === undefined);
      const accountId = await resolveTargetAccount();
      const txs = accountId ? linked.map(tx => ({ ...tx, accountId })) : linked;
      const { added, reconciledCount, invalidCount, duplicates } =
        await processResolvedImportBatch(uid, txs, onImportTransactions, existingTransactions);
      if (confirmBalance && canOfferBalance) {
        const committed = selectedTxs.length === preview.length &&
          invalidCount === 0 && added + reconciledCount === selectedTxs.length;
        if (committed) await applyBalance(accountId);
        else toast('Saldo mantido: nem todos os lançamentos do extrato foram confirmados.');
      }

      if (invalidCount > 0) {
        toast.error(invalidCount === 1 ? '1 linha não foi gravada: os dados não passaram na conferência.' : `${invalidCount} linhas não foram gravadas: os dados não passaram na conferência.`);
      }
      const savedPaidInvoices = paidInvoices.length > 0 && invalidCount === 0 && added + reconciledCount === selectedTxs.length;
      if (savedPaidInvoices) {
        // "Paga" só quando o pagamento cobre o que faltava; senão, o valor foi abatido.
        const settles = (tx: ParsedTransaction) => {
          const target = (invoiceTargetsByDate.get(String(tx.date).slice(0, 10)) ?? [])
            .find(option => option.key === effectiveInvoiceLinks[tx.id]);
          return target !== undefined && Math.abs(tx.value_cents ?? 0) >= target.netCents;
        };
        const cardName = paidInvoices.length === 1 ? cards.find(card => card.id === paidInvoices[0]!.cardId)?.name : undefined;
        const allSettled = paidInvoices.every(settles);
        toast.success(cardName
          ? (allSettled ? `Fatura do ${cardName} dada como paga pelo extrato.` : `Pagamento abatido da fatura do ${cardName}; ainda falta uma parte.`)
          : (allSettled ? `${paidInvoices.length} faturas dadas como pagas pelo extrato.` : `${paidInvoices.length} pagamentos abatidos das faturas do cartão.`));
      }
      // Fatura importada depois do extrato: o pagamento dela já está na conta.
      // Com o valor exato e um candidato só, dá baixa na fatura sozinho.
      if (targetCard && selectedTxs.length === preview.length && invalidCount === 0 && reconciledCount === 0 && !duplicates && added === txs.length) {
        const payment = paymentForImportedInvoice({
          cardId: targetCard.id, closingDay: targetCard.closingDay, dueDay: targetCard.dueDay,
          competencia: cardInvoice, existing: existingTransactions, imported: txs as Transaction[],
          todayISO: todayLocalISO(),
          // Só "FATURA…"/"PAGTO CARTAO…", e nunca uma que também caiba em outro cartão.
          // Com mais de um cartão, a descrição tem de nomear este (um "PAGAMENTO FATURA"
          // genérico pode ser de outro cartão com o mesmo valor).
          paysThisCard: description => looksLikeInvoicePayment(description)
            && (activeCards.length === 1 || mentionsCard(description, targetCard.name))
            && !activeCards.some(card => card.id !== targetCard.id && mentionsCard(description, card.name)),
        });
        if (payment) {
          try {
            await linkInvoicePayment(targetCard.id, payment, cardInvoice);
            toast.success(`Fatura do ${targetCard.name} dada como paga: o pagamento de ${String(payment.date).slice(0, 10).split('-').reverse().join('/')} no extrato da conta tem o mesmo valor.`);
          } catch (linkErr) {
            logSanitizedFirebaseError('transaction_update', linkErr);
          }
        }
      }

      setStats(prev => ({
        ...prev,
        added,
        reconciled: reconciledCount,
        invalid:    invalidCount,
        duplicates: prev.duplicates + (duplicates ?? 0),
      }));
      // This is only a shortcut. The IR loads persisted transactions again.
      const completeBatch = invalidCount === 0 && added + reconciledCount === txs.length;
      const hasSuggestedExpenses = Boolean(navigation && uid && completeBatch && (added + reconciledCount > 0) &&
        familyReview(txs, uid, DEFAULT_IR_CALENDAR_YEAR).some(row =>
          row.kind && !row.reversal && !row.duplicate && row.amount !== null));
      setShowTaxReview(hasSuggestedExpenses);
      setStatus('success');
      const needsReview = !completeBatch || selectedTxs.length !== preview.length || reconciledCount > 0 || stats.overlaps > 0 || stats.duplicates > 0;
      if (!hasSuggestedExpenses && !needsReview) setTimeout(() => closeModal(), 3000);
    } catch (rawErr) {
      logSanitizedFirebaseError('import_reconcile', rawErr);
      setErrorMessage(getUserFriendlyErrorMessage(rawErr, 'import_reconcile'));
      setStatus('error');
    }
  }, [uid, onImportTransactions, existingTransactions, resolveTargetAccount, applyBalance, invoiceTargetsByDate, effectiveInvoiceLinks, cards, targetCard, cardInvoice, linkInvoicePayment, activeCards, accountHistory, preview.length, canOfferBalance, confirmBalance, navigation, stats.overlaps, stats.duplicates]);

  const handleApplyMapping = useCallback((mapping: { dateIdx: number; descIdx: number; valueIdx: number }) => {
    if (colMapState?.file) void processFile(colMapState.file, mapping);
  }, [colMapState, processFile]);

  const showStepBar = (['parsing','ai_processing','col_mapping','account_selection','preview','importing'] as ImportStatus[]).includes(status);

  // suppress unused warning for ALLOWED_CATEGORIES (used in PreviewPanel via import)
  void ALLOWED_CATEGORIES;

  return (
    <>
      <button ref={triggerRef} onClick={() => setIsOpen(true)} aria-label="Importar arquivo de extrato" className="btn-quantum-secondary flex items-center gap-2">
        <FileUp className="w-4 h-4" aria-hidden="true" />
        <span className={showLabel ? undefined : 'hidden sm:inline'}>Importar<span className="max-sm:sr-only"> Arquivo</span></span>
      </button>

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {status === 'reconciliation' && (
            <ReconciliationEngine
              queue={reconciliationQueue}
              // A compra do SMS não se concilia à mão: o banco põe a linha da fatura no lugar dela.
              existingTransactions={targetCardId ? accountHistory.filter(tx => !isSmsPurchase(tx)) : accountHistory}
              onComplete={(resolvedTxs: Transaction[]) => {
                setPreview([...resolvedTxs as ParsedTransaction[], ...repeatedForPreview]);
                setStatus('preview');
              }}
              onCancel={() => {
                importGeneration.current++;
                setReconciliationQueue([]);
                setStatus('idle');
                setIsOpen(false);
              }}
            />
          )}
        </AnimatePresence>,
        document.body
      )}

      {typeof document !== 'undefined' && createPortal(
        <AnimatePresence>
          {isOpen && status !== 'reconciliation' && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/80 backdrop-blur-md">
              <motion.div
                ref={modalRef}
                role="dialog"
                aria-modal="true"
                aria-labelledby="import-dialog-title"
                tabIndex={-1}
                onKeyDown={handleModalKeyDown}
                initial={{ opacity: 0, scale: 0.95, y: 20 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.95, y: 20 }}
                transition={{ type: 'spring', stiffness: 380, damping: 30 }}
                className={`bg-quantum-card w-full max-h-[90vh] rounded-3xl border border-quantum-border flex flex-col ${
                  status === 'preview' || status === 'batch' ? 'max-w-2xl' : 'max-w-lg'
                }`}
              >
                <div className="p-4 border-b border-quantum-border flex items-center justify-between bg-quantum-bg/60">
                  <div className="flex items-center gap-3">
                    <div className="p-2 bg-quantum-accent/10 rounded-xl border border-quantum-accent/20">
                      <UploadCloud className="w-5 h-5 text-quantum-accent" />
                    </div>
                    <div>
                      <h3 id="import-dialog-title" className="font-semibold text-quantum-fg text-sm">Importar extrato</h3>
                      <p className="text-xs text-quantum-fgMuted">CSV, OFX ou PDF, com sugestão de categoria</p>
                    </div>
                  </div>
                  {!batchBusy && !(['parsing','ai_processing','importing'] as ImportStatus[]).includes(status) && (
                    <button ref={closeButtonRef} onClick={closeModal} aria-label="Fechar diálogo de importação" className="p-2 text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary rounded-xl transition-colors">
                      <X className="w-5 h-5" />
                    </button>
                  )}
                </div>

                {showStepBar && <StepBar current={status} />}

                <div className="p-6 overflow-y-auto custom-scrollbar flex-1 min-h-0">
                  <AnimatePresence mode="wait">
                    {status === 'idle' && (
                      <motion.div key="idle" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <DropZone
                          onFiles={files => {
                            if (files.length === 1) { void processFile(files[0]!); return; }
                            if (files.length > MAX_BATCH_FILES) {
                              toast.error(`Escolha até ${MAX_BATCH_FILES} arquivos por vez.`);
                              return;
                            }
                            setBatchFiles(files);
                            setStatus('batch');
                          }}
                          fileInputRef={fileInputRef}
                        />
                      </motion.div>
                    )}

                    {status === 'batch' && (
                      <motion.div key="batch" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <BatchInvoicePanel
                          files={batchFiles}
                          uid={uid}
                          cards={activeCards}
                          parseFile={parseFile as unknown as React.ComponentProps<typeof BatchInvoicePanel>['parseFile']}
                          loadHistory={loadCardHistory}
                          categorize={categorizeRows}
                          onSave={rows => onImportTransactions(rows, { quiet: true })}
                          onBusyChange={setBatchBusy}
                          onOpenSingle={file => void processFile(file)}
                          onRestart={() => { setBatchFiles([]); setStatus('idle'); }}
                          onClose={closeModal}
                        />
                      </motion.div>
                    )}

                    {(['parsing','ai_processing','importing'] as ImportStatus[]).includes(status) && (
                      <motion.div key="loading" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <LoadingPanel status={status as LoadingStatus} />
                      </motion.div>
                    )}

                    {status === 'col_mapping' && colMapState && (
                      <motion.div key="col_mapping" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <ColumnMapper
                          headers={colMapState.headers}
                          previewRows={colMapState.previewRows}
                          autoMap={colMapState.autoMap}
                          onApply={handleApplyMapping}
                          onCancel={closeModal}
                        />
                      </motion.div>
                    )}

                    {status === 'password_required' && pdfPasswordFile && (
                      <motion.div key="password_required" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <PasswordPanel
                          file={pdfPasswordFile}
                          wrongPassword={pdfPasswordWrong}
                          onSubmit={pwd => void processFile(pdfPasswordFile, null, pwd)}
                          onCancel={() => {
                            setPdfPasswordFile(null);
                            setPdfPasswordWrong(false);
                            setStatus('idle');
                          }}
                        />
                      </motion.div>
                    )}

                    {status === 'account_selection' && (
                      <motion.div key="account-selection" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <AccountSelectionPanel
                          targetAccount={targetAccount}
                          bankAccounts={bankAccounts}
                          cards={activeCards}
                          canCreateAccount={canApplyBalance}
                          cardSummary={parsedStatement?.cardInvoice ?? null}
                          targetCard={targetCard}
                          cardInvoice={cardInvoice}
                          cardInvoiceOptions={cardInvoiceOptions}
                          errorMessage={errorMessage}
                          deletedBefore={deletedBefore}
                          loadingAccounts={loadingAccounts}
                          onTargetChange={target => { chooseTarget(target, parsedStatement?.rows ?? []); setErrorMessage(''); }}
                          onCardInvoiceChange={competencia => { setCardInvoice(competencia); setErrorMessage(''); }}
                          onReview={choice => void prepareImport(choice)}
                        />
                      </motion.div>
                    )}

                    {status === 'preview' && (
                      <motion.div key="preview" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <TargetSummary
                          targetName={targetCard
                            ? `${targetCard.name} · ${cardInvoiceOptions.find(o => o.competencia === cardInvoice)?.label ?? cardInvoice}`
                            : targetAccount === NEW_IMPORT_ACCOUNT ? 'Nova conta corrente'
                              : bankAccounts.find(account => account.id === targetAccount)?.name ?? 'Sem conta'}
                          isCard={targetCard !== undefined}
                          skippedPayments={cardImportNote?.skippedPayments ?? 0}
                          balance={canApplyBalance && targetAccount ? statementBalance : null}
                          balanceState={balancePredatesStatement ? 'before' : balanceInFuture ? 'future' : canOfferBalance ? 'offer' : 'incomplete'}
                          hasRows={preview.length > 0}
                          confirmBalance={confirmBalance}
                          onConfirmBalanceChange={setConfirmBalance}
                        />
                        {statementOverlaps.length > 0 && <StatementOverlaps rows={statementOverlaps} />}
                        {invoiceSuggestions.length > 0 && (
                          <InvoicePaymentLinks
                            suggestions={invoiceSuggestions}
                            rows={preview}
                            cards={cards}
                            targetsByDate={invoiceTargetsByDate}
                            links={effectiveInvoiceLinks}
                            auto={autoInvoiceLinks}
                            touched={invoiceLinks}
                            onLinkChange={(txId, key) => setInvoiceLinks(prev => ({ ...prev, [txId]: key }))}
                          />
                        )}
                        {preview.length === 0 ? (
                          <div className="space-y-4">
                            <p className="text-sm text-quantum-fg">{canOfferBalance
                              ? 'Não há lançamentos novos para importar.'
                              : 'Não há lançamentos selecionados para importar.'}</p>
                            <div className="flex gap-3 justify-end">
                              <button type="button" onClick={closeModal} className="btn-quantum-secondary">Cancelar</button>
                              {canOfferBalance && (
                                <button type="button" onClick={() => void handleApplyBalanceOnly()} className="btn-quantum-primary">
                                  Ajustar saldo
                                </button>
                              )}
                            </div>
                          </div>
                        ) : (
                        <PreviewPanel
                          transactions={preview}
                          onConfirm={txs => void handleConfirmImport(txs)}
                          onCancel={() => setStatus('idle')}
                          crossPageStatus={crossPageStatus}
                          crossPageMatchedFingerprints={crossPageMatchedFingerprints}
                          crossPageMatchCount={crossPageMatchCount}
                          categories={userCategories}
                          repeatedConfirmed={parsedStatement?.cardInvoice?.matchesTotal === true}
                        />
                        )}
                      </motion.div>
                    )}

                    {status === 'success' && (
                      <motion.div key="success" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <SuccessPanel stats={stats} />
                        {!showTaxReview && <button type="button" className="btn-quantum-secondary min-h-11 w-full" onClick={closeModal}>Concluir conferência</button>}
                        {showTaxReview && navigation && <div className="my-3 space-y-2 rounded-lg border border-quantum-border p-3">
                          <p>Encontramos possíveis despesas para revisar no Imposto de Renda. Nada foi incluído na simulação.</p>
                          <div className="flex flex-wrap gap-4">
                            <button type="button" className="min-h-11 font-medium text-quantum-accent" onClick={() => {
                              closeModal();
                              navigation.setCurrentPage('ir');
                            }}>Ver no IR</button>
                            <button type="button" className="min-h-11 text-quantum-fg" onClick={closeModal}>Agora não</button>
                          </div>
                        </div>}
                      </motion.div>
                    )}

                    {status === 'error' && (
                      <motion.div key="error" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <ErrorPanel message={errorMessage} onRetry={() => setStatus('idle')} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </motion.div>
            </div>
          )}
        </AnimatePresence>,
        document.body
      )}
    </>
  );
}
