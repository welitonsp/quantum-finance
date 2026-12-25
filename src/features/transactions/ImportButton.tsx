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

import { FILE_TOO_LARGE, FILE_TOO_LARGE_MESSAGE, MAX_BATCH_FILES } from '../../shared/lib/importLimits';
import { useParserWorker } from '../../shared/lib/useParserWorker';
import { batchCategorizeDescriptions } from '../../utils/aiCategorize';
import { categoryFromUserRules } from '../../utils/userCategoryRules';
import { ALLOWED_CATEGORIES } from '../../shared/schemas/financialSchemas';
import { CATEGORY_KEYWORDS } from '../../shared/data/categoryKeywords';
import { useCategories } from '../../hooks/useCategories';
import ReconciliationEngine from './ReconciliationEngine';
import type { Transaction } from '../../shared/types/transaction';
import type { AllowedCategory } from '../../shared/schemas/financialSchemas';
import { getTransactionAbsCentavos, isExpense, isSmsPurchase } from '../../utils/transactionUtils';
import { findImportCandidateTransactions } from './importCandidateSearch';
import { useAccounts } from '../../hooks/useAccounts';
import { useCreditCards } from '../../hooks/useCreditCards';
import { detectInvoicePayments, listImportInvoiceTargets, applyConfirmedInvoiceTarget, type ImportInvoiceTarget } from './import/invoicePaymentMatch';
import { DATA_BACKEND } from '../../shared/config/backend';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL } from '../../shared/types/money';
import { applyStatementBalanceSupabase } from '../../shared/services/supabase/reconciliationSupabase';
import { listTransactionsInPeriodForDedupe } from '../../shared/services/supabase/transactionRepoSupabase';
import {
  NEW_IMPORT_ACCOUNT, bankAccountsForImport, defaultImportAccount, earliestDate,
  OFX_MULTIPLE_STATEMENTS, OFX_MULTIPLE_STATEMENTS_MESSAGE,
  type OFXStatementBalance,
} from '../../shared/lib/ofxStatementBalance';
import { OFX_UNSUPPORTED_CURRENCY, OFX_UNSUPPORTED_CURRENCY_MESSAGE } from '../../shared/lib/ofxCurrency';
import { OFX_INVALID_TRANSACTION_DATE, OFX_INVALID_TRANSACTION_DATE_MESSAGE } from '../../shared/lib/ofxTransactionDate';
import { OFX_INVALID_TRANSACTION_AMOUNT, OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE } from '../../shared/lib/ofxTransactionAmount';
import { OFX_CONFLICTING_FITID, OFX_CONFLICTING_FITID_MESSAGE } from '../../shared/lib/ofxFitId';

import type { ImportStatus, CrossPageStatus, ParsedTransaction, ColMapState, ImportStats, LoadingStatus, ParseError } from './import/importTypes';
import {
  EMPTY_IMPORT_STATS, CROSS_PAGE_CANDIDATE_TIMEOUT_MS,
  buildImportStats, buildImportDedupeFingerprint, scopeImportHistory,
} from './import/importConstants';
import { hasConflictingOFXHistory, prepareStatementRows, reviewStatementWithDeleted } from './import/prepareStatementRows';
import { processResolvedImportBatch } from './import/processResolvedImportBatch';
import {
  cardIdFromTarget, cardTarget, competenciaForDueDate, guessInvoiceCompetencia, invoiceOptions, looksLikeCardStatement,
  prepareCardStatementRows, type CardStatementPrepared,
} from './import/cardStatementImport';
import { invoiceCompetenciaForDate } from '../../lib/cardProjection';
import { calculatePreviewTotals } from './import/importHelpers';
import { StepBar }      from './import/StepBar';
import { DropZone }     from './import/DropZone';
import { LoadingPanel } from './import/LoadingPanel';
import { ColumnMapper } from './import/ColumnMapper';
import { PreviewPanel } from './import/PreviewPanel';
import { SuccessPanel } from './import/SuccessPanel';
import { ErrorPanel }   from './import/ErrorPanel';
import { PasswordPanel } from './import/PasswordPanel';
import { CardInvoiceCheck } from './import/CardInvoiceCheck';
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

/** Teto de descrições que a função de IA aceita por pedido. */
const AI_CATEGORY_BATCH = 100;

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
  const { cards } = useCreditCards(uid ?? '', existingTransactions);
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

  const localCategorize = (txs: ParsedTransaction[]): ParsedTransaction[] => {
    const forAI: ParsedTransaction[] = [];
    txs.forEach(tx => {
      const upper = tx.description.toUpperCase();
      // FIX P0.1: regras do usuário têm prioridade sobre dicionário
      const byRule = categoryFromUserRules(tx.description, tx.type, userRules ?? []);
      let found = byRule !== undefined;
      if (byRule) tx.category = byRule as AllowedCategory;
      if (!found) {
        for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
          for (const kw of keywords) {
            if (upper.includes(kw.toUpperCase())) {
              tx.category = category as AllowedCategory; found = true; break;
            }
          }
          if (found) break;
        }
      }
      // Categoria impressa pelo banco na fatura (Itaú): depois das regras e do dicionário.
      if (!found && tx._bankCategory) { tx.category = tx._bankCategory as AllowedCategory; found = true; }
      if (!found && isExpense(tx.type)) forAI.push(tx);
    });
    return forAI;
  };

  /** Regras e dicionário primeiro; a IA só recebe o que sobrou, sem repetir descrição. */
  const categorizeRows = async (rows: readonly ParsedTransaction[]): Promise<void> => {
    const forAI = localCategorize([...rows]);
    const uniqueDescs = [...new Set(forAI.map(tx => tx.description).filter(Boolean))];
    if (uniqueDescs.length === 0) return;
    const ownCategoryNames = userCategories.filter(c => c.isActive).map(c => c.name);
    const categoryMap: Record<string, string> = {};
    for (let i = 0; i < uniqueDescs.length; i += AI_CATEGORY_BATCH) {
      Object.assign(categoryMap, await batchCategorizeDescriptions(uniqueDescs.slice(i, i + AI_CATEGORY_BATCH), ownCategoryNames));
    }
    forAI.forEach(tx => {
      const aiCat = categoryMap[tx.description];
      if (aiCat) { tx.category = aiCat; tx._aiCategorized = true; }
    });
  };

  const loadCardHistory = async (cardId: string, rows: readonly ParsedTransaction[]): Promise<Transaction[] | null> => {
    if (DATA_BACKEND !== 'supabase') return existingTransactions;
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
        if (err.code === FILE_TOO_LARGE) {
          setErrorMessage(FILE_TOO_LARGE_MESSAGE);
          setStatus('error');
          return;
        }
        if (err.code === OFX_MULTIPLE_STATEMENTS) {
          setErrorMessage(OFX_MULTIPLE_STATEMENTS_MESSAGE);
          setStatus('error');
          return;
        }
        if (err.code === OFX_UNSUPPORTED_CURRENCY) {
          setErrorMessage(OFX_UNSUPPORTED_CURRENCY_MESSAGE);
          setStatus('error');
          return;
        }
        if (err.code === OFX_CONFLICTING_FITID) {
          setErrorMessage(OFX_CONFLICTING_FITID_MESSAGE);
          setStatus('error');
          return;
        }
        if (err.code === OFX_INVALID_TRANSACTION_DATE || err.code === OFX_INVALID_TRANSACTION_AMOUNT) {
          setErrorMessage(err.code === OFX_INVALID_TRANSACTION_DATE
            ? OFX_INVALID_TRANSACTION_DATE_MESSAGE : OFX_INVALID_TRANSACTION_AMOUNT_MESSAGE);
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
      const balance = DATA_BACKEND === 'supabase' ? (parsed.statementBalance ?? null) : null;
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
      if (DATA_BACKEND === 'supabase' && accountId !== NEW_IMPORT_ACCOUNT) {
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
      let linked: ParsedTransaction[];
      try {
        linked = selectedTxs.map(tx => applyConfirmedInvoiceTarget(
          tx,
          invoiceLinks[tx.id] ?? '',
          invoiceTargetsByDate.get(String(tx.date).slice(0, 10)) ?? [],
        ));
      } catch {
        toast.error('A fatura selecionada mudou. Confira a escolha antes de importar.');
        setStatus('preview');
        return;
      }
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
        toast.error(`${invalidCount} transação(ões) inválida(s) ignorada(s).`);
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
      if (!hasSuggestedExpenses) setTimeout(() => closeModal(), 3000);
    } catch (rawErr) {
      logSanitizedFirebaseError('import_reconcile', rawErr);
      setErrorMessage(getUserFriendlyErrorMessage(rawErr, 'import_reconcile'));
      setStatus('error');
    }
  }, [uid, onImportTransactions, existingTransactions, resolveTargetAccount, applyBalance, invoiceTargetsByDate, invoiceLinks, accountHistory, preview.length, canOfferBalance, confirmBalance, navigation]);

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
        <span className={showLabel ? undefined : 'hidden sm:inline'}>Importar Arquivo</span>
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
                        <div className="p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
                            <label htmlFor="import-target-account" className="block text-xs font-semibold text-quantum-fgMuted">
                              Onde lançar
                            </label>
                            <select
                              id="import-target-account"
                              value={targetAccount}
                              onChange={e => { chooseTarget(e.target.value, parsedStatement?.rows ?? []); setErrorMessage(''); }}
                              className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
                            >
                              <option value="">Sem conta</option>
                              <optgroup label="Contas">
                                {bankAccounts.map(a => <option key={a.id} value={a.id}>{a.name}</option>)}
                                {canApplyBalance && <option value={NEW_IMPORT_ACCOUNT}>Criar conta corrente nova</option>}
                              </optgroup>
                              {activeCards.length > 0 && (
                                <optgroup label="Cartões (fatura)">
                                  {activeCards.map(c => <option key={c.id} value={cardTarget(c.id)}>{c.name}</option>)}
                                </optgroup>
                              )}
                            </select>
                          {parsedStatement?.cardInvoice && (
                            <CardInvoiceCheck summary={parsedStatement.cardInvoice} />
                          )}
                          {targetCard && (
                            <>
                              <label htmlFor="import-card-invoice" className="block text-xs font-semibold text-quantum-fgMuted">
                                De qual fatura é o arquivo
                              </label>
                              <select
                                id="import-card-invoice"
                                value={cardInvoice}
                                onChange={e => { setCardInvoice(e.target.value); setErrorMessage(''); }}
                                className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
                              >
                                {cardInvoiceOptions.map(o => <option key={o.competencia} value={o.competencia}>{o.label}</option>)}
                              </select>
                              <p className="text-xs text-quantum-fgMuted">
                                As compras entram no cartão, nesta fatura. Parcelas de compras antigas entram nesta fatura com o mesmo dia da compra. O pagamento da fatura fica de fora, porque já está no extrato da conta.
                              </p>
                            </>
                          )}
                          <p className="text-xs text-quantum-fgMuted">
                            A conferência procura repetições só {targetCard ? 'no cartão escolhido' : 'na conta escolhida'}.
                          </p>
                          {errorMessage && (
                            <p role="alert" className="text-xs text-quantum-red">{errorMessage}</p>
                          )}
                          {deletedBefore.length > 0 ? (
                            <section aria-label="Lançamentos que você já excluiu" className="space-y-2 rounded-xl border border-quantum-border p-3">
                              <p role="status" className="text-sm font-semibold text-quantum-fg">
                                {deletedBefore.length === 1
                                  ? 'Você já excluiu 1 lançamento deste arquivo.'
                                  : `Você já excluiu ${deletedBefore.length} lançamentos deste arquivo.`}
                              </p>
                              <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-quantum-fgMuted">
                                {deletedBefore.slice(0, 50).map(tx => (
                                  <li key={tx.id} className="break-words">
                                    {String(tx.date).slice(0, 10).split('-').reverse().join('/')} · {tx.description} · {formatBRL(getTransactionAbsCentavos(tx))}
                                  </li>
                                ))}
                              </ul>
                              {deletedBefore.length > 50 && (
                                <p className="text-xs text-quantum-fgMuted">Mostrando os 50 primeiros.</p>
                              )}
                              <div className="flex flex-wrap gap-2">
                                <button type="button" className="btn-quantum-primary" onClick={() => void prepareImport('leave')}>
                                  Deixar de fora
                                </button>
                                <button type="button" className="btn-quantum-secondary" onClick={() => void prepareImport('restore')}>
                                  Importar de novo
                                </button>
                              </div>
                            </section>
                          ) : (
                          <button type="button" className="btn-quantum-primary" disabled={loadingAccounts} onClick={() => void prepareImport()}>
                            Conferir extrato
                          </button>
                          )}
                        </div>
                      </motion.div>
                    )}

                    {status === 'preview' && (
                      <motion.div key="preview" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <div className="mb-4 p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
                          <p className="text-xs text-quantum-fgMuted">
                            {targetCard ? 'Cartão' : 'Conta do extrato'}: <strong className="text-quantum-fg">
                              {targetCard
                                ? `${targetCard.name} · ${cardInvoiceOptions.find(o => o.competencia === cardInvoice)?.label ?? cardInvoice}`
                                : targetAccount === NEW_IMPORT_ACCOUNT ? 'Nova conta corrente'
                                  : bankAccounts.find(account => account.id === targetAccount)?.name ?? 'Sem conta'}
                            </strong>
                          </p>
                          {targetCard && cardImportNote && cardImportNote.skippedPayments > 0 && (
                            <p className="text-xs text-quantum-fgMuted">
                              {cardImportNote.skippedPayments === 1
                                ? '1 pagamento da fatura ficou de fora, porque já está no extrato da conta.'
                                : `${cardImportNote.skippedPayments} pagamentos da fatura ficaram de fora, porque já estão no extrato da conta.`}
                            </p>
                          )}
                          {canApplyBalance && statementBalance && targetAccount && !targetCard && (
                            balancePredatesStatement ? (
                              <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque a data do saldo é anterior ao primeiro lançamento do arquivo.</p>
                            ) : balanceInFuture ? (
                              <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque a data do saldo do extrato está no futuro.</p>
                            ) : canOfferBalance ? (
                              <div className="space-y-1 text-xs text-quantum-fgMuted">
                                {preview.length > 0 ? (
                                  <label className="flex items-start gap-2">
                                    <input type="checkbox" checked={confirmBalance} onChange={e => setConfirmBalance(e.target.checked)} />
                                    <span>Ajustar saldo para {formatBRL(statementBalance.cents)} em {statementBalance.date.split('-').reverse().join('/')}, se todos os lançamentos forem confirmados.</span>
                                  </label>
                                ) : (
                                  <p>Saldo no extrato: {formatBRL(statementBalance.cents)} em {statementBalance.date.split('-').reverse().join('/')}.</p>
                                )}
                                <p>O ajuste também pode vincular à conta lançamentos OFX sem conta no mesmo período.</p>
                              </div>
                            ) : (
                              <p className="text-xs text-quantum-fgMuted">O saldo não será ajustado porque nem todos os lançamentos do extrato estão confirmados.</p>
                            )
                          )}
                        </div>
                        {statementOverlaps.length > 0 && (
                          <section aria-label="Possíveis duplicatas para revisão" className="mb-4 space-y-2 rounded-2xl border border-quantum-border bg-quantum-bg/60 p-3">
                            <p className="text-xs font-semibold text-quantum-gold">
                              {statementOverlaps.length} {statementOverlaps.length === 1 ? 'linha para revisar' : 'linhas para revisar'}
                            </p>
                            <p className="text-xs text-quantum-fgMuted">
                              Há lançamentos parecidos no histórico desta conta, mas falta um identificador para confirmar.
                              Estas linhas não serão importadas. Se alguma for uma operação diferente, registre-a manualmente após conferir.
                            </p>
                            <ul className="max-h-36 space-y-1 overflow-y-auto text-xs text-quantum-fg">
                              {statementOverlaps.slice(0, 50).map(tx => (
                                <li key={tx.id} className="break-words">
                                  {String(tx.date).slice(0, 10).split('-').reverse().join('/')} · {tx.description} · {isExpense(tx.type) ? 'Saída' : 'Entrada'} de {formatBRL(getTransactionAbsCentavos(tx))}
                                </li>
                              ))}
                            </ul>
                            {statementOverlaps.length > 50 && (
                              <p className="text-xs text-quantum-fgMuted">Mostrando 50 linhas. Use extratos de períodos menores para conferir as demais.</p>
                            )}
                          </section>
                        )}
                        {invoiceSuggestions.length > 0 && (
                          <div className="mb-4 p-3 rounded-2xl border border-quantum-border bg-quantum-bg/60 space-y-2">
                            <p className="text-xs font-semibold text-quantum-fgMuted">
                              Pagamento de fatura ({invoiceSuggestions.length})
                            </p>
                            <p className="text-xs text-quantum-fgMuted">
                              Confira no emissor qual fatura foi paga. Sem confirmação, o lançamento fica sem vínculo com cartão.
                            </p>
                            {invoiceSuggestions.map(sug => {
                              const tx = preview.find(p => p.id === sug.txId);
                              if (!tx) return null;
                              const selectId = `invoice-link-${sug.txId}`;
                              const targets = invoiceTargetsByDate.get(String(tx.date).slice(0, 10)) ?? [];
                              const cardSuggestion = cards.find(card => card.id === sug.cardId)?.name;
                              return (
                                <div key={sug.txId} className="flex flex-col gap-1.5">
                                  <label htmlFor={selectId} className="flex-1 text-sm text-quantum-fg truncate">
                                    {tx.description} · {String(tx.date).split('-').reverse().join('/')} · {formatBRL(tx.value_cents ?? 0)}
                                    {cardSuggestion ? ` · cartão sugerido: ${cardSuggestion}` : ''}
                                  </label>
                                  <select
                                    id={selectId}
                                    value={invoiceLinks[sug.txId] ?? ''}
                                    onChange={e => setInvoiceLinks(prev => ({ ...prev, [sug.txId]: e.target.value }))}
                                    className="bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2 text-sm text-quantum-fg"
                                  >
                                    <option value="">Sem vínculo com fatura</option>
                                    {targets.map(target => (
                                      <option key={target.key} value={target.key}>
                                        {target.cardName} · fechamento {target.closingDateISO.split('-').reverse().join('/')}
                                        {target.dueDateISO ? ` · venc. ${target.dueDateISO.split('-').reverse().join('/')}` : ''}
                                      </option>
                                    ))}
                                  </select>
                                </div>
                              );
                            })}
                          </div>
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
