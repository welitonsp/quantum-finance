import { useState, useEffect, useCallback, useId } from 'react';
import { Download, Trash2, Loader2, ShieldCheck, Clock } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  exportAllUserData,
  deleteUserAccount,
  type ExportIncompleteError,
} from '../../shared/services/DataPrivacyService';
import { DATA_BACKEND } from '../../shared/config/backend';
import DeleteTransactionsSection from './DeleteTransactionsSection';
import RestoreCopySection from './RestoreCopySection';
import { getUserConsents, saveUserConsents, type UserConsents } from '../../shared/services/UserConsentsService';
import {
  getDataProcessingLog,
  logDataProcessingEvent,
  type DataProcessingLogEntry,
} from '../../shared/services/DataProcessingLog';

/**
 * Parte do painel a mostrar. Configurações divide em dois submódulos
 * (privacidade e dados); Governança mostra tudo.
 */
export type DataPrivacyPart = 'all' | 'privacy' | 'data';

interface Props {
  uid: string;
  part?: DataPrivacyPart;
}

function formatTs(entry: DataProcessingLogEntry): string {
  if (!entry.createdAt) return '—';
  const d = entry.createdAt.toDate();
  return d.toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' });
}

const EVENT_LABELS: Record<string, string> = {
  consent_granted:   'Consentimento atualizado',
  export_requested:  'Exportação solicitada',
  deletion_requested:'Exclusão de conta solicitada',
  portability:       'Portabilidade de dados',
};

/** Finalidade de cada consentimento, como o banco grava em `details`. */
const CONSENT_PURPOSE_LABELS: Record<string, string> = {
  ai:        'processamento por IA',
  analytics: 'análise de uso',
};

/** Nome legível das coleções exportadas; tabelas novas caem no nome técnico. */
const COLLECTION_LABELS: Record<string, string> = {
  transactions: 'Movimentações',
  transaction_history: 'Histórico das movimentações',
  accounts: 'Contas',
  account_history: 'Histórico das contas',
  credit_cards: 'Cartões',
  categories: 'Categorias',
  category_rules: 'Regras de categoria',
  budgets: 'Orçamentos',
  goals: 'Metas',
  debts: 'Dívidas',
  assets: 'Bens',
  recurring_tasks: 'Recorrências',
  recurring_execution_links: 'Execuções de recorrências',
  planning_history: 'Histórico de planejamento',
  ir_dependent_counts: 'Dependentes no Imposto de Renda',
  score_history: 'Histórico do score',
  challenges: 'Desafios',
  user_consents: 'Consentimentos',
  data_processing_log: 'Registro de tratamento de dados',
  shopping_lists: 'Listas de compras',
  price_observations: 'Histórico de preços',
  push_tokens: 'Notificações',
  ai_decisions: 'Decisões do assistente',
  account_reconciliations: 'Conferências de saldo',
  nfce_tributos: 'Tributos das notas',
  nfce_notas: 'Notas fiscais guardadas',
  shopping_product_alias_events: 'Memória de classificação de produtos',
  ai_usage: 'Uso da IA no dia',
  debt_payments: 'Pagamentos de dívidas',
  transaction_purges: 'Registro de exclusões por período',
  payroll_sources: 'Fontes da folha',
  payroll_monthly_records: 'Contracheques',
  payroll_rubric_entries: 'Itens dos contracheques',
  groups: 'Grupos',
  group_members: 'Sua participação nos grupos',
  group_expenses: 'Despesas de grupo pagas por você',
  group_expense_shares: 'Suas cotas nas despesas de grupo',
};

export function collectionLabel(table: string): string {
  const label = COLLECTION_LABELS[table];
  return label ? `${label} (${table})` : table;
}

/** Só o nome legível, para textos corridos. */
function collectionName(table: string): string {
  return COLLECTION_LABELS[table] ?? table;
}

interface ProcessingLogRow {
  id:    string;
  label: string;
  entry: DataProcessingLogEntry;
}

function sameInstant(a: DataProcessingLogEntry, b: DataProcessingLogEntry): boolean {
  if (!a.createdAt || !b.createdAt) return false;
  return a.createdAt.toDate().getTime() === b.createdAt.toDate().getTime();
}

/**
 * Um único "Salvar preferências" pode gerar um registro por finalidade (IA e
 * análise de uso) no mesmo instante. Exibe esses registros como uma linha só,
 * nomeando as finalidades, em vez de repetir "Consentimento atualizado".
 */
function buildProcessingLogRows(log: DataProcessingLogEntry[]): ProcessingLogRow[] {
  const rows: Array<ProcessingLogRow & { purposes: string[] }> = [];
  for (const entry of log) {
    const purpose = entry.eventType === 'consent_granted' && entry.details
      ? CONSENT_PURPOSE_LABELS[entry.details]
      : undefined;
    const prev = rows[rows.length - 1];
    if (entry.eventType === 'consent_granted' && prev?.entry.eventType === 'consent_granted' && sameInstant(prev.entry, entry)) {
      if (purpose && !prev.purposes.includes(purpose)) prev.purposes.push(purpose);
      continue;
    }
    rows.push({ id: entry.id, label: EVENT_LABELS[entry.eventType] ?? entry.eventType, entry, purposes: purpose ? [purpose] : [] });
  }
  return rows.map(({ purposes, ...row }) => (
    purposes.length > 0
      ? { ...row, label: `Consentimento concedido: ${purposes.join(' e ')}` }
      : row
  ));
}

export default function DataPrivacyPanel({ uid, part = 'all' }: Props) {
  const showPrivacy = part !== 'data';
  const showData = part !== 'privacy';
  const fieldId = useId();
  // ── Export / Delete state ──────────────────────────────────────────────────
  const [isExporting,       setIsExporting]       = useState(false);
  const [isDeleting,        setIsDeleting]         = useState(false);
  const [showDeleteConfirm, setShowDeleteConfirm]  = useState(false);
  const [confirmText,       setConfirmText]        = useState('');
  const [deleteError,       setDeleteError]        = useState<string | null>(null);
  // EX01: coleções que faltaram na cópia (exportação avulsa e pré-exclusão).
  const [exportMissing,     setExportMissing]      = useState<string[] | null>(null);
  const [deleteMissing,     setDeleteMissing]      = useState<string[] | null>(null);
  const [acceptMissing,     setAcceptMissing]      = useState(false);

  // ── Consent state ──────────────────────────────────────────────────────────
  const [consents,        setConsents]        = useState<UserConsents | null>(null);
  const [savingConsents,  setSavingConsents]  = useState(false);
  const [localAnalytics,  setLocalAnalytics]  = useState(false);
  const [localAi,         setLocalAi]         = useState(false);

  // ── Processing log state ───────────────────────────────────────────────────
  const [processingLog,    setProcessingLog]    = useState<DataProcessingLogEntry[]>([]);
  const [loadingLog,       setLoadingLog]       = useState(true);

  // ── Initial data load ──────────────────────────────────────────────────────
  const loadData = useCallback(async () => {
    const [c, log] = await Promise.all([
      getUserConsents(uid),
      getDataProcessingLog(uid, 10),
    ]);
    setConsents(c);
    setLocalAnalytics(c.analytics);
    setLocalAi(c.ai);
    setProcessingLog(log);
    setLoadingLog(false);
  }, [uid]);

  useEffect(() => { void loadData(); }, [loadData]);

  // ── Handlers ──────────────────────────────────────────────────────────────

  const handleSaveConsents = async () => {
    if (savingConsents) return;
    setSavingConsents(true);
    try {
      await saveUserConsents(uid, { analytics: localAnalytics, ai: localAi });
      await logDataProcessingEvent(uid, 'consent_granted', 'analytics + ai preferences updated');
      toast.success('Preferências de consentimento salvas.');
      await loadData();
    } catch {
      toast.error('Não foi possível salvar as preferências. Tente novamente.');
    } finally {
      setSavingConsents(false);
    }
  };

  const handleExport = async () => {
    if (isExporting) return;
    setIsExporting(true);
    try {
      const { unavailableCollections } = await exportAllUserData(uid);
      await logDataProcessingEvent(uid, 'export_requested');
      setExportMissing(unavailableCollections.length > 0 ? unavailableCollections : null);
      if (unavailableCollections.length > 0) {
        toast.error('Download iniciado, mas a cópia ficou incompleta. Veja as coleções que faltaram.');
      } else {
        toast.success('Download do arquivo de portabilidade iniciado. Confirme se ele foi salvo.');
      }
      await loadData();
    } catch {
      toast.error('Não foi possível exportar seus dados. Tente novamente.');
    } finally {
      setIsExporting(false);
    }
  };

  const resetDeleteState = () => {
    setConfirmText('');
    setDeleteError(null);
    setDeleteMissing(null);
    setAcceptMissing(false);
  };

  const handleDeleteRequest = () => {
    resetDeleteState();
    setShowDeleteConfirm(true);
  };

  const handleDeleteCancel = () => {
    setShowDeleteConfirm(false);
    resetDeleteState();
  };

  /**
   * `acceptedMissing` só é passado pelo botão de prosseguir, depois que o
   * usuário marcou ter revisado a lista. "Tentar novamente" repete a cópia
   * inteira sem aceitar nada.
   */
  const handleDeleteConfirm = async (acceptedMissing?: readonly string[]) => {
    if (confirmText !== 'EXCLUIR' || isDeleting) return;
    setIsDeleting(true);
    setDeleteError(null);
    try {
      await logDataProcessingEvent(uid, 'deletion_requested');
      await deleteUserAccount(
        uid,
        acceptedMissing ? { acceptMissingCollections: acceptedMissing } : undefined,
      );
      setShowDeleteConfirm(false);
      resetDeleteState();
      setIsDeleting(false);
      toast.success('A conta confirmada foi excluída. Se a sessão ainda aparecer aberta, use Sair.');
    } catch (err) {
      // Mesmo contrato por mensagem do REQUIRES_RECENT_LOGIN (sem depender da classe).
      if (err instanceof Error && err.message === 'EXPORT_INCOMPLETE') {
        setDeleteMissing([...((err as ExportIncompleteError).unavailableCollections ?? [])]);
        setAcceptMissing(false);
        setDeleteError('A conta não foi excluída: a cópia dos seus dados ficou incompleta.');
      } else if (err instanceof Error && (err.message === 'PAYROLL_COPY_OUTDATED' || err.message === 'PAYROLL_COPY_UNAVAILABLE')) {
        setDeleteMissing(null);
        setAcceptMissing(false);
        setDeleteError(err.message === 'PAYROLL_COPY_OUTDATED'
          ? 'A conta não foi excluída: a cópia da folha precisa ser refeita. Confirme novamente para gerar uma nova cópia.'
          : 'A conta não foi excluída: não foi possível conferir a cópia da folha. Tente novamente.');
      } else if (err instanceof Error && err.message === 'GROUP_OBLIGATIONS_OPEN') {
        setDeleteMissing(null);
        setDeleteError('A conta não foi excluída: há valores em aberto em grupos compartilhados. Quite suas cotas e receba as dos outros membros antes de excluir.');
      } else if (err instanceof Error && err.message === 'REQUIRES_RECENT_LOGIN') {
        setDeleteMissing(null);
        setDeleteError('Por segurança, faça login novamente antes de excluir sua conta.');
      } else if (err instanceof Error && err.message === 'RECEIPTS_NOT_DELETED') {
        setDeleteMissing(null);
        setDeleteError('A conta não foi excluída: não foi possível apagar os comprovantes. Tente novamente.');
      } else if (err instanceof Error && err.message === 'RECEIPTS_NOT_RESTORED') {
        setDeleteMissing(null);
        setDeleteError('A conta não foi excluída, mas parte dos comprovantes já tinha sido apagada e não voltou. Confira os anexos dos seus lançamentos.');
      } else {
        setDeleteError('Não foi possível excluir a conta. Tente novamente.');
      }
      setIsDeleting(false);
    }
  };

  // Escape durante a confirmação de exclusão: cancela o passo de confirmação
  // (ou é ignorado enquanto a exclusão está em andamento). Capture-phase em
  // `window` + preventDefault para que o modal pai (CategorySettings) não feche.
  useEffect(() => {
    if (!showDeleteConfirm && !isDeleting) return undefined;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      if (isDeleting) return;
      setShowDeleteConfirm(false);
      setConfirmText('');
      setDeleteError(null);
      setDeleteMissing(null);
      setAcceptMissing(false);
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => window.removeEventListener('keydown', handleKeyDown, true);
  }, [showDeleteConfirm, isDeleting]);

  // ── Render ─────────────────────────────────────────────────────────────────

  return (
    <div className="space-y-6">

      {showPrivacy && (<>
      {/* ── Consentimentos ────────────────────────────────────────────────── */}
      <section className="bg-quantum-card border border-quantum-border rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <ShieldCheck className="w-5 h-5 text-quantum-accent" />
          <h2 className="text-lg font-semibold text-quantum-fg">Consentimentos</h2>
        </div>
        <p className="text-sm text-quantum-fgMuted">
          Gerencie como seus dados são utilizados pela plataforma. Você pode revogar a qualquer momento.
        </p>

        {consents === null ? (
          <div className="flex items-center gap-2 text-quantum-fgMuted text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando preferências…
          </div>
        ) : (
          <div className="space-y-3">
            {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- o label associa o checkbox via htmlFor/id e tem texto visível; falso-positivo de profundidade (texto em div>span) */}
            <label htmlFor={`${fieldId}-analytics`} className="flex items-start gap-3 cursor-pointer group">
              <input
                id={`${fieldId}-analytics`}
                type="checkbox"
                checked={localAnalytics}
                onChange={e => setLocalAnalytics(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-quantum-accent cursor-pointer"
              />
              <div>
                <span className="text-sm font-medium text-quantum-fg">Análise de uso</span>
                <p className="text-xs text-quantum-fgMuted mt-0.5">
                  Permite o uso dos seus dados para melhorias do produto (anonimizados).
                </p>
              </div>
            </label>

            {/* eslint-disable-next-line jsx-a11y/label-has-associated-control -- o label associa o checkbox via htmlFor/id e tem texto visível; falso-positivo de profundidade (texto em div>span) */}
            <label htmlFor={`${fieldId}-ai`} className="flex items-start gap-3 cursor-pointer group">
              <input
                id={`${fieldId}-ai`}
                type="checkbox"
                checked={localAi}
                onChange={e => setLocalAi(e.target.checked)}
                className="mt-0.5 w-4 h-4 rounded accent-quantum-accent cursor-pointer"
              />
              <div>
                <span className="text-sm font-medium text-quantum-fg">Processamento por IA</span>
                <p className="text-xs text-quantum-fgMuted mt-0.5">
                  Permite enviar suas perguntas, totais e lançamentos ao provedor de IA (Google Gemini ou, se ele não estiver configurado, OpenRouter) para o chat, os relatórios e a sugestão de categorias. Em planos gratuitos, o provedor pode usar esse conteúdo para melhorar os próprios serviços.
                </p>
              </div>
            </label>

            {consents.updatedAt && (
              <p className="text-xs text-quantum-fgMuted">
                Última atualização: {consents.updatedAt.toDate().toLocaleString('pt-BR', { dateStyle: 'short', timeStyle: 'short' })}
              </p>
            )}

            <button
              onClick={() => void handleSaveConsents()}
              disabled={savingConsents}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-quantum-accent/90 hover:bg-quantum-accent disabled:opacity-60 disabled:cursor-not-allowed text-quantum-bg text-sm font-medium transition-colors"
            >
              {savingConsents ? <Loader2 className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              {savingConsents ? 'Salvando…' : 'Salvar preferências'}
            </button>
          </div>
        )}
      </section>

      {/* ── Histórico de Processamento ────────────────────────────────────── */}
      <section className="bg-quantum-card border border-quantum-border rounded-2xl p-6 space-y-4">
        <div className="flex items-center gap-2">
          <Clock className="w-5 h-5 text-quantum-fgMuted" />
          <h2 className="text-lg font-semibold text-quantum-fg">Histórico de Processamento</h2>
        </div>
        <p className="text-sm text-quantum-fgMuted">
          Registro dos últimos eventos relacionados ao tratamento dos seus dados (LGPD Art. 9°).
        </p>

        {loadingLog ? (
          <div className="flex items-center gap-2 text-quantum-fgMuted text-sm">
            <Loader2 className="w-4 h-4 animate-spin" />
            Carregando histórico…
          </div>
        ) : processingLog.length === 0 ? (
          <p className="text-sm text-quantum-fgMuted italic">Nenhum evento registrado ainda.</p>
        ) : (
          <ul className="space-y-2">
            {buildProcessingLogRows(processingLog).map(row => (
              <li
                key={row.id}
                className="flex items-start justify-between gap-3 text-sm py-2 border-b border-quantum-border/40 last:border-0"
              >
                <span className="text-quantum-fg font-medium">
                  {row.label}
                </span>
                <span className="text-quantum-fgMuted shrink-0 text-xs mt-0.5">
                  {formatTs(row.entry)}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      </>)}

      {showData && (<>
      {/* ── Portabilidade de Dados ────────────────────────────────────────── */}
      <section className="bg-quantum-card border border-quantum-border rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-semibold text-quantum-fg">Meus Dados (LGPD)</h2>
        <p className="text-sm text-quantum-fgMuted">
          Pela Lei Geral de Proteção de Dados (LGPD), você tem direito à portabilidade dos seus dados.
          Baixe em JSON os dados que o aplicativo conseguiu ler. O arquivo identifica as coleções que ficaram indisponíveis.
          Ele contém dados financeiros: guarde-o em local seguro. Não inclui os comprovantes anexados.
        </p>
        <button
          onClick={() => void handleExport()}
          disabled={isExporting}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-quantum-accent hover:bg-quantum-accent disabled:opacity-60 disabled:cursor-not-allowed text-[var(--q-on-accent)] text-sm font-medium transition-colors"
        >
          {isExporting
            ? <Loader2 className="w-4 h-4 animate-spin" />
            : <Download className="w-4 h-4" />}
          {isExporting ? 'Exportando…' : 'Baixar meus dados'}
        </button>
        {exportMissing && (
          <div role="status" className="rounded-xl border border-amber-700/60 bg-amber-900/20 p-3 space-y-2 text-sm">
            <p className="text-amber-200">
              A cópia baixada não inclui {exportMissing.length === 1 ? 'esta coleção' : 'estas coleções'}, que não puderam ser lidas:
            </p>
            <ul className="list-disc pl-5 text-quantum-fg">
              {exportMissing.map(table => <li key={table}>{collectionLabel(table)}</li>)}
            </ul>
            <button
              onClick={() => void handleExport()}
              disabled={isExporting}
              className="px-3 py-1.5 rounded-lg border border-quantum-border hover:bg-quantum-bgSecondary text-quantum-fg text-sm font-medium disabled:opacity-60"
            >
              Tentar exportar novamente
            </button>
          </div>
        )}
      </section>

      {DATA_BACKEND === 'supabase' && <RestoreCopySection uid={uid} labelFor={collectionName} />}

      {/* ── Zona de Perigo ───────────────────────────────────────────────── */}
      <section className="bg-quantum-card border border-red-800/60 rounded-2xl p-6 space-y-3">
        <h2 className="text-lg font-semibold text-red-400">Zona de Perigo</h2>
        <p className="text-sm text-quantum-fgMuted">
          Esta ação é irreversível. O acesso à sua conta será encerrado e os dados de configuração
          (orçamentos, regras de categoria, cartões e simulações) serão removidos imediatamente.
        </p>
        <p className="text-xs text-quantum-fgMuted/70 leading-relaxed">
          Movimentações financeiras, histórico de auditoria e registros de importação são preservados
          conforme a política de retenção de dados e tornam-se inacessíveis. A remoção completa
          desses registros será concluída via processo administrativo em até 30 dias.
        </p>

        {!showDeleteConfirm && (
          <button
            onClick={handleDeleteRequest}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-700 hover:bg-red-900/40 text-red-400 text-sm font-medium transition-colors"
          >
            <Trash2 className="w-4 h-4" />
            Excluir minha conta
          </button>
        )}

        {showDeleteConfirm && (
          <div className="space-y-3 pt-1">
            <p className="text-sm text-red-300">
              Para confirmar, digite <span className="font-mono font-semibold">EXCLUIR</span> no campo abaixo:
            </p>
            <input
              type="text"
              value={confirmText}
              onChange={e => setConfirmText(e.target.value)}
              disabled={isDeleting}
              placeholder="EXCLUIR"
              className="w-full sm:w-64 px-3 py-2 rounded-xl bg-quantum-bgSecondary border border-quantum-border text-quantum-fg text-sm placeholder-quantum-fgMuted focus:outline-none focus:ring-1 focus:ring-red-600 disabled:opacity-60"
            />
            <p className="text-xs text-quantum-fgMuted">
              Antes de excluir, o aplicativo baixa uma cópia dos seus dados. Confirme que o arquivo foi salvo.
              Se alguma coleção não puder ser lida, nada é excluído até você decidir.
            </p>
            <p className="text-xs text-quantum-fgMuted">
              Nos grupos, as despesas já quitadas continuam para os outros membros, com “Conta excluída” no lugar do seu nome.
              A descrição escrita em cada despesa não muda.
            </p>
            <p className="text-xs text-quantum-fgMuted">
              Os comprovantes anexados também são apagados e não entram na cópia. Abra e salve antes os que quiser guardar.
            </p>
            {deleteError && (
              <p role="alert" className="text-sm text-red-400">{deleteError}</p>
            )}
            {deleteMissing && (
              <div className="rounded-xl border border-red-800/60 bg-red-950/30 p-3 space-y-2 text-sm">
                <p className="text-red-200">Coleções que ficaram fora da cópia:</p>
                <ul className="list-disc pl-5 text-quantum-fg">
                  {deleteMissing.map(table => <li key={table}>{collectionLabel(table)}</li>)}
                </ul>
                <p className="text-xs text-quantum-fgMuted">
                  Tente novamente para gerar uma cópia completa. Se continuar faltando, você pode excluir a conta
                  mesmo assim: os dados dessas coleções serão apagados sem cópia.
                </p>
                <label className="flex items-start gap-2 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={acceptMissing}
                    onChange={e => setAcceptMissing(e.target.checked)}
                    disabled={isDeleting}
                    className="mt-0.5 w-4 h-4 accent-red-600"
                  />
                  <span className="text-quantum-fg">
                    Revisei a lista e aceito excluir a conta sem cópia dessas coleções.
                  </span>
                </label>
              </div>
            )}
            <div className="flex flex-wrap items-center gap-3">
              <button
                onClick={() => void handleDeleteConfirm()}
                disabled={confirmText !== 'EXCLUIR' || isDeleting}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
              >
                {isDeleting
                  ? <Loader2 className="w-4 h-4 animate-spin" />
                  : <Trash2 className="w-4 h-4" />}
                {isDeleting ? 'Excluindo…' : deleteMissing ? 'Tentar novamente' : 'Confirmar exclusão'}
              </button>
              {deleteMissing && (
                <button
                  onClick={() => void handleDeleteConfirm(deleteMissing)}
                  disabled={!acceptMissing || confirmText !== 'EXCLUIR' || isDeleting}
                  className="px-4 py-2 rounded-xl border border-red-700 hover:bg-red-900/40 text-red-300 text-sm font-medium disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  Excluir sem essas coleções
                </button>
              )}
              <button
                onClick={handleDeleteCancel}
                disabled={isDeleting}
                className="px-4 py-2 rounded-xl border border-quantum-border hover:bg-quantum-bgSecondary text-quantum-fgMuted text-sm font-medium transition-colors disabled:opacity-60"
              >
                Cancelar
              </button>
            </div>
          </div>
        )}
        {DATA_BACKEND === 'supabase' && !showDeleteConfirm && <DeleteTransactionsSection uid={uid} />}
      </section>
      </>)}

    </div>
  );
}
