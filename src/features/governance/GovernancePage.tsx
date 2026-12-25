import { PageHeader } from '../../shared/components/ui/PageHeader';
import { useState } from 'react';
import {
  ShieldCheck, ScrollText, Clock, BrainCircuit, Tag, ChevronRight,
  CheckCircle2, AlertTriangle, Lock, Bell, BellOff,
  Award, TrendingUp, ShieldCheck as ShieldFull, History,
} from 'lucide-react';
import { useAuditLogs } from '../../hooks/useAuditLogs';
import { useDecisions } from '../../hooks/useDecisions';
import type { AIDecision } from '../../hooks/useDecisions';
import AuditTimeline from '../../components/AuditTimeline';
import AIJournalDrawer from './AIJournalDrawer';
import IntegrityCheck from './IntegrityCheck';
import { DATA_BACKEND } from '../../shared/config/backend';
import { getOutcomeCfg, getKindLabel } from './decisionHelpers';
import DataPrivacyPanel from '../settings/DataPrivacyPanel';
import { LoadingPage, Spinner } from '../../shared/components/ui';
import { usePushNotifications } from '../../shared/hooks/usePushNotifications';
import { moduleCard } from '../../shared/components/ui/ModuleLayout';

/** Partes da Governança. Cada uma é uma página com aba e endereço próprios. */
export type GovernanceView = 'protecao' | 'ia' | 'privacidade';

interface Props {
  view?: GovernanceView;
  uid: string;
  /** Abre o painel de Configurações (categorias e regras). Sem ele, o card só informa onde fica. */
  onOpenCategories?: () => void;
}

function DecisionRow({ decision }: { decision: AIDecision }) {
  const label = getKindLabel(decision.proposedAction.kind, decision.intent);
  const cfg = getOutcomeCfg(decision.outcomeStatus);
  const Icon = cfg.icon;
  const dateStr = decision.createdAt
    ? decision.createdAt.toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })
    : '—';

  return (
    <div className="flex items-center gap-3 py-2 border-t border-quantum-border/30">
      <Icon className={`w-4 h-4 shrink-0 ${cfg.cls}`} />
      <div className="flex-1 min-w-0">
        <p className="text-xs font-semibold text-quantum-fg truncate">{label}</p>
        <p className="text-xs text-quantum-fgMuted truncate">{decision.question || decision.intent}</p>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <span className={`text-xs font-semibold px-2 py-0.5 rounded-full border ${
          decision.outcomeStatus === 'applied'
            ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-400'
            : decision.outcomeStatus === 'reverted'
              ? 'border-amber-500/25 bg-amber-500/10 text-amber-400'
              : 'border-quantum-border bg-quantum-bg/60 text-quantum-fgMuted'
        }`}>{cfg.label}</span>
        <span className="text-xs text-quantum-fgMuted font-mono">{dateStr}</span>
      </div>
    </div>
  );
}

const AI_PERMISSIONS = [
  { label: 'Leitura de transações do período selecionado',    allowed: true  },
  { label: 'Escrita direta em transações',                    allowed: false },
  { label: 'Leitura de saldos de contas',                     allowed: true  },
  { label: 'Acesso a dados de terceiros (Open Finance)',       allowed: false },
  { label: 'Execução de transferências ou pagamentos',        allowed: false },
  { label: 'Armazenamento de histórico de conversas',         allowed: false },
  { label: 'Envio de dados ao provedor de IA, com o seu consentimento', allowed: true },
  { label: 'Uso da IA sem o seu consentimento',               allowed: false },
];

export default function GovernancePage({ view = 'protecao', uid, onOpenCategories }: Props) {
  const { logs, loading: loadingLogs } = useAuditLogs(uid);
  const { decisions, loading: loadingDecisions, stats } = useDecisions(uid);
  const [showAuditTimeline, setShowAuditTimeline] = useState(false);
  const [showJournal, setShowJournal] = useState(false);
  const {
    permission: pushPermission,
    loading:    pushLoading,
    error:      pushError,
    isSupported: pushSupported,
    active:     pushActive,
    needsInstall: pushNeedsInstall,
    requestPermission: requestPush,
    revokePermission:  revokePush,
  } = usePushNotifications(uid);

  if (loadingLogs) return <LoadingPage label="Carregando governança..." />;

  const recentCount = logs.length;

  return (
    <div className="space-y-6">
      <PageHeader
        icon={ShieldCheck}
        title="Governança"
        subtitle="Privacidade (LGPD), auditoria, histórico de alterações e permissões da IA"
      />

      {view === 'protecao' && (<>
      {DATA_BACKEND === 'supabase' && <IntegrityCheck uid={uid} />}

      {/* Proteção dos seus dados */}
      <section aria-labelledby="integrity-heading">
        <div className="flex items-center gap-2 mb-4">
          <Award className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="integrity-heading" className="text-sm font-semibold text-quantum-fgMuted">Proteção dos seus dados</h2>
        </div>
        <div className={`${moduleCard} p-5`}>
          <div className="flex items-center gap-3 mb-5">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-center">
              <ShieldFull className="w-5 h-5 text-emerald-400" />
            </div>
            <div>
              <p className="text-sm font-semibold text-quantum-fg">Seus dados protegidos e verificáveis</p>
              <p className="text-xs text-quantum-fgMuted mt-0.5">4 proteções sempre ligadas</p>
            </div>
            <span className="ml-auto text-xs font-semibold px-3 py-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
              Ativo
            </span>
          </div>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {/* Pilar 1: Rastreabilidade */}
            <div className="bg-quantum-bg/60 border border-quantum-border rounded-xl p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-quantum-fg">Rastreabilidade</span>
              </div>
              <p className="text-xs text-quantum-fgMuted leading-relaxed">Toda alteração nas suas transações fica registrada em um histórico que não pode ser editado (ele só é apagado se você excluir sua conta)</p>
            </div>
            {/* Pilar 2: IA Verificável */}
            <div className="bg-quantum-bg/60 border border-quantum-border rounded-xl p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-quantum-fg">IA Verificável</span>
              </div>
              {loadingDecisions ? (
                <p className="text-xs text-quantum-fgMuted">Carregando…</p>
              ) : (
                <p className="text-xs text-quantum-fgMuted leading-relaxed">
                  {stats.total === 0
                    ? 'Nenhuma decisão registrada ainda'
                    : `${stats.confirmed} confirmada${stats.confirmed !== 1 ? 's' : ''} · ${stats.reverted > 0 ? `${stats.reverted} revertida${stats.reverted !== 1 ? 's' : ''}` : '0 revertidas'}`
                  }
                </p>
              )}
            </div>
            {/* Pilar 3: LGPD */}
            <div className="bg-quantum-bg/60 border border-quantum-border rounded-xl p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-quantum-fg">LGPD Ativo</span>
              </div>
              <p className="text-xs text-quantum-fgMuted leading-relaxed">Você pode baixar seus dados ou excluir sua conta a qualquer momento, conforme a LGPD</p>
            </div>
            {/* Pilar 4: Idempotência */}
            <div className="bg-quantum-bg/60 border border-quantum-border rounded-xl p-3.5">
              <div className="flex items-center gap-2 mb-1.5">
                <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                <span className="text-xs font-semibold text-quantum-fg">Sem Duplicidade</span>
              </div>
              <p className="text-xs text-quantum-fgMuted leading-relaxed">Transações e transferências são gravadas uma única vez, mesmo se você tocar duas vezes ou a conexão cair</p>
            </div>
          </div>
        </div>
      </section>

      {/* Auditoria */}
      <section aria-labelledby="audit-heading">
        <div className="flex items-center gap-2 mb-4">
          <ScrollText className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="audit-heading" className="text-sm font-semibold text-quantum-fgMuted">Auditoria</h2>
        </div>
        <div className={`${moduleCard} p-5 space-y-4`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-quantum-fg">Histórico de Auditoria</p>
              <p className="text-xs text-quantum-fgMuted mt-0.5">
                {recentCount} registro{recentCount !== 1 ? 's' : ''} recentes · Histórico protegido contra alterações
              </p>
            </div>
            <button
              onClick={() => setShowAuditTimeline(true)}
              className="flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-xs font-semibold text-quantum-fg hover:border-quantum-accent/40 transition-colors"
            >
              <Clock className="w-3.5 h-3.5" />
              Ver histórico
              <ChevronRight className="w-3.5 h-3.5 text-quantum-fgMuted" />
            </button>
          </div>

          {/* Últimos 3 registros */}
          {logs.slice(0, 3).map(log => (
            <div key={log.id} className="flex items-start gap-3 py-2 border-t border-quantum-border/30">
              <div className="w-1.5 h-1.5 rounded-full bg-quantum-accent/60 mt-1.5 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="text-xs font-semibold text-quantum-fg truncate">{log.title}</p>
                <p className="text-xs text-quantum-fgMuted mt-0.5">{log.subtitle}</p>
              </div>
              <span className="text-xs text-quantum-fgMuted shrink-0 font-mono">
                {new Date(log.timestamp).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit' })}
              </span>
            </div>
          ))}

          {logs.length === 0 && (
            <p className="text-xs text-quantum-fgMuted">Nenhum registro de auditoria ainda.</p>
          )}
        </div>
      </section>
      </>)}

      {view === 'ia' && (<>
      {/* Permissões de IA */}
      <section aria-labelledby="ai-perms-heading">
        <div className="flex items-center gap-2 mb-4">
          <BrainCircuit className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="ai-perms-heading" className="text-sm font-semibold text-quantum-fgMuted">Permissões de IA</h2>
        </div>
        <div className={`${moduleCard} p-5`}>
          <div className="flex items-center gap-2 mb-4">
            <Lock className="w-4 h-4 text-amber-400" />
            <p className="text-sm font-semibold text-quantum-fg">O que o Copilot IA pode acessar</p>
          </div>
          <div className="space-y-2.5">
            {AI_PERMISSIONS.map(({ label, allowed }) => (
              <div key={label} className="flex items-center gap-3">
                {allowed ? (
                  <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
                ) : (
                  <AlertTriangle className="w-4 h-4 text-red-400/70 shrink-0" />
                )}
                <span className={`text-xs ${allowed ? 'text-quantum-fg' : 'text-quantum-fgMuted line-through'}`}>
                  {label}
                </span>
                <span className={`ml-auto text-xs font-semibold px-2 py-0.5 rounded-full border shrink-0 ${
                  allowed
                    ? 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10'
                    : 'text-red-400 border-red-500/25 bg-red-500/8'
                }`}>
                  {allowed ? 'Permitido' : 'Bloqueado'}
                </span>
              </div>
            ))}
          </div>
          <p className="text-xs text-quantum-fgMuted mt-4 leading-relaxed border-t border-quantum-border/30 pt-3">
            A IA nunca altera seus dados sozinha: toda ação sugerida precisa da sua confirmação e fica registrada na auditoria.
          </p>
          <p className="text-xs text-quantum-fgMuted mt-3 leading-relaxed">
            Quando você usa o chat, os relatórios ou a categorização por IA, o app envia ao Google Gemini (ou ao OpenRouter, se ele for o provedor configurado) a sua pergunta, os totais do mês e os lançamentos necessários: data, valor, categoria e uma descrição reduzida. No chat e nos relatórios, da descrição só saem palavras comuns de comércio e de contas. Na categorização, vai o nome da loja, sem CPF, telefone, e-mail, chave Pix e nomes de pessoas; saúde, religião e família viram um rótulo geral. Um nome raro, ou o que você mesmo escrever na pergunta, ainda pode passar. Em planos gratuitos, o provedor pode usar esse conteúdo para melhorar os próprios serviços. Para interromper o envio, desmarque "Processamento por IA" em Consentimentos, na aba "Privacidade e meus dados".
          </p>
        </div>
      </section>

      {/* Diário de Decisões IA */}
      <section aria-labelledby="decisions-heading">
        <div className="flex items-center gap-2 mb-4">
          <TrendingUp className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="decisions-heading" className="text-sm font-semibold text-quantum-fgMuted">Diário de decisões da IA</h2>
        </div>
        <div className={`${moduleCard} p-5 space-y-4`}>
          {/* Stats header */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-quantum-fg">Histórico do Copiloto</p>
              {loadingDecisions ? (
                <p className="text-xs text-quantum-fgMuted mt-0.5">Carregando…</p>
              ) : (
                <p className="text-xs text-quantum-fgMuted mt-0.5">
                  {stats.total === 0
                    ? 'Nenhuma ação do Copiloto ainda'
                    : `${stats.total} decisão${stats.total !== 1 ? 'ões' : ''} · ${stats.total > 0 ? Math.round((stats.confirmed / stats.total) * 100) : 0}% confirmadas`
                  }
                </p>
              )}
            </div>
            <div className="flex items-center gap-2 shrink-0">
              {stats.total > 0 && (
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-400">
                    {stats.confirmed} aplicadas
                  </span>
                  {stats.reverted > 0 && (
                    <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-amber-500/10 border border-amber-500/25 text-amber-400">
                      {stats.reverted} revertidas
                    </span>
                  )}
                </div>
              )}
              <button
                onClick={() => setShowJournal(true)}
                className="flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-xs font-semibold text-quantum-fg hover:border-quantum-accent/40 transition-colors"
              >
                <History className="w-3.5 h-3.5" />
                Ver Diário Completo
                <ChevronRight className="w-3.5 h-3.5 text-quantum-fgMuted" />
              </button>
            </div>
          </div>

          {/* Recent decisions list */}
          {!loadingDecisions && decisions.slice(0, 5).map(dec => (
            <DecisionRow key={dec.id} decision={dec} />
          ))}

          {!loadingDecisions && decisions.length === 0 && (
            <p className="text-xs text-quantum-fgMuted border-t border-quantum-border/30 pt-3">
              Quando o Copiloto registrar uma ação confirmada, ela aparecerá aqui.
            </p>
          )}
        </div>
      </section>
      </>)}

      {view === 'protecao' && (<>
      {/* Categorias */}
      <section aria-labelledby="categories-heading">
        <div className="flex items-center gap-2 mb-4">
          <Tag className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="categories-heading" className="text-sm font-semibold text-quantum-fgMuted">Categorias</h2>
        </div>
        <div className={`${moduleCard} p-5`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold text-quantum-fg">Gerenciar Categorias</p>
              <p className="text-xs text-quantum-fgMuted mt-0.5">Categorias personalizadas e regras de categorização automática</p>
            </div>
            {onOpenCategories ? (
              <button
                type="button"
                onClick={onOpenCategories}
                className="flex min-h-11 shrink-0 items-center gap-2 whitespace-nowrap px-4 py-2 bg-quantum-bgSecondary border border-quantum-border rounded-xl text-xs font-semibold text-quantum-fg hover:border-quantum-accent/40 transition-colors shrink-0"
              >
                Abrir Configurações
                <ChevronRight className="w-3.5 h-3.5 text-quantum-fgMuted" />
              </button>
            ) : (
              <span className="text-xs text-quantum-fgMuted px-3 py-1.5 border border-quantum-border rounded-xl">
                Em Configurações (⚙️)
              </span>
            )}
          </div>
        </div>
      </section>

      {/* Notificações Push */}
      <section aria-labelledby="push-heading">
        <div className="flex items-center gap-2 mb-4">
          <Bell className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="push-heading" className="text-sm font-semibold text-quantum-fgMuted">Notificações Push</h2>
        </div>
        <div className={`${moduleCard} p-5`}>
          <div className="flex items-center justify-between gap-4">
            <div className="min-w-0">
              <p className="text-sm font-semibold text-quantum-fg">Notificações no Dispositivo</p>
              <p className="text-xs text-quantum-fgMuted mt-0.5">
                {!pushSupported
                  ? 'Não disponível neste navegador ou ambiente'
                  : pushActive
                    ? 'Ativas: contas que vencem hoje ou amanhã e contas atrasadas'
                    : pushPermission === 'denied'
                      ? 'Bloqueadas pelo navegador'
                      : 'Receba aviso de contas que vencem hoje ou amanhã e de contas atrasadas'
                }
              </p>
            </div>
            {pushSupported && pushPermission !== 'denied' && (
              <button
                onClick={() => { void (pushActive ? revokePush() : requestPush()); }}
                disabled={pushLoading}
                className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-semibold transition-colors shrink-0 ${
                  pushActive
                    ? 'bg-red-500/10 border border-red-500/30 text-red-400 hover:bg-red-500/20'
                    : 'bg-quantum-bgSecondary border border-quantum-border text-quantum-fg hover:border-quantum-accent/40'
                }`}
              >
                {pushLoading
                  ? <Spinner size="sm" />
                  : pushActive
                    ? <><BellOff className="w-3.5 h-3.5" />Desativar</>
                    : <><Bell className="w-3.5 h-3.5" />Ativar</>
                }
              </button>
            )}
          </div>
          {pushPermission === 'denied' && (
            <p className="text-xs text-amber-400/80 mt-3 border-t border-quantum-border/30 pt-3">
              Para reativar, altere as permissões de notificação nas configurações do navegador.
            </p>
          )}
          {pushError && (
            <p className="text-xs text-red-400/70 mt-2">{pushError}</p>
          )}
          {!pushSupported && (
            <p className="text-xs text-quantum-fgMuted mt-3 border-t border-quantum-border/30 pt-3">
              {pushNeedsInstall
                ? 'No iPhone, adicione o Quantum à Tela de Início pelo Safari e abra por lá para ligar os avisos.'
                : 'As notificações dependem de um navegador compatível e ainda não estão disponíveis em todos os aparelhos.'}
            </p>
          )}
        </div>
      </section>
      </>)}

      {view === 'privacidade' && (<>
      {/* LGPD / Privacidade */}
      <section aria-labelledby="lgpd-heading">
        <div className="flex items-center gap-2 mb-4">
          <ShieldCheck className="w-4 h-4 text-quantum-fgMuted" />
          <h2 id="lgpd-heading" className="text-sm font-semibold text-quantum-fgMuted">Privacidade & LGPD</h2>
        </div>
        <DataPrivacyPanel uid={uid} />
      </section>
      </>)}

      {/* AuditTimeline drawer */}
      <AuditTimeline uid={uid} open={showAuditTimeline} onClose={() => setShowAuditTimeline(false)} />

      {/* Diário de Decisões IA — drawer completo */}
      <AIJournalDrawer
        uid={uid}
        decisions={decisions}
        stats={stats}
        loading={loadingDecisions}
        open={showJournal}
        onClose={() => setShowJournal(false)}
      />
    </div>
  );
}
