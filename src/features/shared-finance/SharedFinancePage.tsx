import { useState, useMemo, useEffect, useRef } from 'react';
import {
  Users, Plus, Trash2, ChevronRight, ArrowRight,
  Check, Copy, Receipt, X, ChevronDown, Mail, UserPlus, Clock,
} from 'lucide-react';
import { useGroups, useGroupExpenses, useGroupInvites } from './hooks/useGroups';
import { splitIgual, splitProporcional, calcularBalancete } from '../../lib/sharedSplitEngine';
import { formatBRL, toCentavos } from '../../shared/types/money';
import type { SplitMethod, Group, SharedExpense, SharedExpenseCreatePayload, GroupInvite } from '../../shared/types/shared';
import type { Centavos } from '../../shared/types/money';
import type { SplitParticipant } from '../../lib/sharedSplitEngine';
import { todayLocalISO } from '../../shared/lib/txDate';
import { modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { useCategories } from '../../hooks/useCategories';

interface Props {
  uid: string;
  displayName: string;
  email?: string;
}

/** O convite viaja como link; o campo aceita o link inteiro ou só o código. */
function inviteLink(groupId: string): string {
  return `${window.location.origin}${window.location.pathname}#/shared-finance?convite=${encodeURIComponent(groupId)}`;
}
function inviteCode(text: string): string {
  const raw = /[?&]convite=([^&\s]+)/.exec(text)?.[1];
  if (!raw) return text.trim();
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export default function SharedFinancePage({ uid, displayName, email }: Props) {
  const {
    groups, loading: loadingGroups,
    createGroup, deleteGroup,
    createInvite, checkGroupInvite, acceptInvite, rejectInvite,
  } = useGroups(uid);

  const [selectedGroupId, setSelectedGroupId] = useState<string | null>(null);
  const [showCreateGroup, setShowCreateGroup] = useState(false);
  const [newGroupName, setNewGroupName] = useState('');
  const groupNameRef = useRef<HTMLInputElement>(null);

  // Entrar em um grupo pelo link de convite
  const [joinGroupId, setJoinGroupId] = useState(() => window.location.hash.includes('convite=') ? inviteCode(window.location.hash) : '');
  const [joinInvite, setJoinInvite] = useState<GroupInvite | null>(null);
  const [joinLoading, setJoinLoading] = useState(false);
  const [joinError, setJoinError] = useState('');
  const [joinSuccess, setJoinSuccess] = useState('');

  const selectedGroup = groups.find((g) => g.id === selectedGroupId) ?? null;

  useEffect(() => {
    if (showCreateGroup) groupNameRef.current?.focus();
  }, [showCreateGroup]);

  async function handleCreateGroup() {
    const name = newGroupName.trim();
    if (!name) return;
    const id = await createGroup(name);
    setSelectedGroupId(id);
    setNewGroupName('');
    setShowCreateGroup(false);
  }

  async function handleCheckInvite() {
    const code = inviteCode(joinGroupId);
    if (!email || !code) return;
    setJoinLoading(true);
    setJoinError('');
    setJoinInvite(null);
    setJoinSuccess('');
    try {
      const inv = await checkGroupInvite(code, email);
      if (!inv) {
        setJoinError('Nenhum convite pendente encontrado para o seu e-mail neste grupo.');
      } else {
        setJoinInvite(inv);
      }
    } catch {
      setJoinError('Erro ao verificar convite. Tente novamente.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleAcceptInvite() {
    if (!joinInvite || !email) return;
    setJoinLoading(true);
    try {
      await acceptInvite(joinInvite.groupId, joinInvite.id, displayName, email);
      setJoinSuccess(`Você entrou no grupo "${joinInvite.groupName}"!`);
      setJoinInvite(null);
      setJoinGroupId('');
      setSelectedGroupId(joinInvite.groupId);
    } catch {
      setJoinError('Erro ao aceitar convite. Tente novamente.');
    } finally {
      setJoinLoading(false);
    }
  }

  async function handleRejectInvite() {
    if (!joinInvite) return;
    setJoinLoading(true);
    try {
      await rejectInvite(joinInvite.groupId, joinInvite.id);
      setJoinInvite(null);
      setJoinGroupId('');
      setJoinError('Convite recusado.');
    } catch {
      setJoinError('Erro ao recusar convite.');
    } finally {
      setJoinLoading(false);
    }
  }

  if (loadingGroups) {
    return (
      <div className="flex items-center justify-center h-64 text-quantum-fgMuted text-sm">
        Carregando grupos…
      </div>
    );
  }

  return (
    <div className="quantum-page-workspace flex flex-col md:flex-row gap-0 md:gap-4 h-full min-w-0 max-w-5xl mx-auto">
      {/* Painel lateral: lista de grupos */}
      <aside className="w-full md:w-64 flex-shrink-0 space-y-2">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-quantum-fgMuted" />
            <h1 className="text-base font-semibold text-quantum-fg">Grupos</h1>
          </div>
          {groups.length > 0 && (
            <button
              type="button"
              onClick={() => setShowCreateGroup((v) => !v)}
              className={`${moduleSecondaryButton} min-h-11`}
            >
              <Plus className="w-4 h-4" aria-hidden="true" /> Criar grupo
            </button>
          )}
        </div>

        {showCreateGroup && (
          <div className="flex gap-2 mb-2">
            <input
              ref={groupNameRef}
              type="text"
              placeholder="Nome do grupo"
              value={newGroupName}
              onChange={(e) => setNewGroupName(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleCreateGroup()}
              className="flex-1 text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
            />
            <button
              onClick={handleCreateGroup}
              className="px-3 py-2 bg-quantum-accent text-[var(--q-on-accent)] text-sm rounded-lg hover:bg-quantum-accent"
            >
              Criar
            </button>
          </div>
        )}

        {groups.length === 0 ? (
          !showCreateGroup && (
            <button type="button" onClick={() => setShowCreateGroup(true)} className={`${modulePrimaryButton} min-h-11 w-full`}>
              <Plus className="w-4 h-4" aria-hidden="true" /> Criar grupo
            </button>
          )
        ) : (
          groups.map((g) => (
            <GroupItem
              key={g.id}
              group={g}
              selected={g.id === selectedGroupId}
              isOwner={g.ownerUid === uid}
              onSelect={() => setSelectedGroupId(g.id)}
              onDelete={() => { deleteGroup(g.id); if (selectedGroupId === g.id) setSelectedGroupId(null); }}
            />
          ))
        )}

        {/* Entrar em grupo via convite */}
        <div className="mt-4 pt-3 border-t border-quantum-border">
          <p className="text-xs text-quantum-fgMuted font-medium mb-2 flex items-center gap-1">
            <UserPlus className="w-3.5 h-3.5" />
            Entrar em grupo
          </p>

          {joinSuccess && (
            <p className="text-xs text-quantum-accent bg-quantum-accentDim px-2 py-1.5 rounded-lg mb-2">{joinSuccess}</p>
          )}

          {joinInvite ? (
            <div className="bg-quantum-bgSecondary border border-quantum-border rounded-xl p-3 space-y-2">
              <p className="text-xs text-quantum-fgMuted font-medium">
                Convite para <strong>{joinInvite.groupName}</strong>
              </p>
              <p className="text-xs text-quantum-fgMuted">
                Convidado por {joinInvite.inviterDisplayName}
              </p>
              <div className="flex gap-2">
                <button
                  onClick={handleAcceptInvite}
                  disabled={joinLoading}
                  className="flex-1 min-h-11 py-1.5 bg-quantum-accent text-[var(--q-on-accent)] text-xs rounded-lg hover:bg-quantum-accent disabled:opacity-50"
                >
                  Aceitar
                </button>
                <button
                  onClick={handleRejectInvite}
                  disabled={joinLoading}
                  className="flex-1 min-h-11 py-1.5 border border-quantum-border text-quantum-fgMuted text-xs rounded-lg hover:bg-quantum-cardHover disabled:opacity-50"
                >
                  Recusar
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-1.5">
              <input
                type="text"
                aria-label="Link do convite"
                placeholder="Cole o link do convite"
                value={joinGroupId}
                onChange={(e) => { setJoinGroupId(e.target.value); setJoinError(''); setJoinSuccess(''); }}
                onKeyDown={(e) => e.key === 'Enter' && handleCheckInvite()}
                className="w-full text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
              />
              <button
                onClick={handleCheckInvite}
                disabled={joinLoading || !joinGroupId.trim() || !email}
                className="w-full min-h-11 py-2 bg-quantum-bgSecondary text-quantum-fg text-sm rounded-lg hover:bg-quantum-cardHover disabled:opacity-50 transition-colors"
              >
                {joinLoading ? 'Verificando…' : 'Verificar convite'}
              </button>
              {joinError && <p className="text-xs text-[var(--q-badge-danger-fg)]">{joinError}</p>}
              {!email && (
                <p className="text-xs text-[var(--q-badge-warning-fg)]">E-mail necessário para verificar convite.</p>
              )}
            </div>
          )}
        </div>
      </aside>

      {/* Área principal */}
      <div className="flex-1 min-w-0">
        {selectedGroup ? (
          <GroupDetail
            group={selectedGroup}
            uid={uid}
            displayName={displayName}
            {...(email !== undefined ? { email } : {})}
            onInvite={createInvite}
          />
        ) : (
          <div className="flex flex-col items-center justify-center py-8 md:h-64 text-quantum-fgMuted gap-2">
            <Users className="w-10 h-10 opacity-30" />
            <p className="max-w-xs text-center text-sm">
              {groups.length === 0
                ? 'Crie um grupo para dividir a casa, uma viagem ou um presente. O app calcula quanto cada pessoa deve.'
                : 'Selecione um grupo para ver as despesas'}
            </p>
          </div>
        )}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// GroupItem
// ──────────────────────────────────────────────

function GroupItem({
  group, selected, isOwner, onSelect, onDelete,
}: {
  group: Group;
  selected: boolean;
  isOwner: boolean;
  onSelect: () => void;
  onDelete: () => void;
}) {
  return (
    <div
      className={`flex items-center justify-between px-3 py-2.5 rounded-xl cursor-pointer transition-colors ${
        selected ? 'bg-quantum-bgSecondary border border-quantum-border' : 'hover:bg-quantum-cardHover border border-transparent'
      }`}
      onClick={onSelect}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => e.key === 'Enter' && onSelect()}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Users className="w-4 h-4 text-quantum-fgMuted flex-shrink-0" />
        <span className="text-sm font-medium text-quantum-fg truncate">{group.name}</span>
      </div>
      <div className="flex items-center gap-1 flex-shrink-0">
        <span className="text-xs text-quantum-fgMuted">{group.memberUids.length}</span>
        {isOwner && (
          <button
            onClick={(e) => { e.stopPropagation(); onDelete(); }}
            className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted hover:text-[var(--q-badge-danger-fg)] transition-colors"
            aria-label="Excluir grupo"
          >
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        )}
        <ChevronRight className="w-3.5 h-3.5 text-quantum-fgMuted" />
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// GroupDetail
// ──────────────────────────────────────────────

function GroupDetail({
  group, uid, displayName, onInvite,
}: {
  group: Group;
  uid: string;
  displayName: string;
  email?: string;
  onInvite: (groupId: string, groupName: string, inviteeEmail: string, inviterDisplayName: string) => Promise<void>;
}) {
  const isOwner = group.ownerUid === uid;
  const { expenses, loading, addExpense, markSharePaid, deleteExpense } = useGroupExpenses(group.id);
  const { invites } = useGroupInvites(isOwner ? group.id : null);
  const [showForm, setShowForm] = useState(false);
  const [showBalancete, setShowBalancete] = useState(false);
  const [showInviteForm, setShowInviteForm] = useState(false);
  const [inviteEmail, setInviteEmail] = useState('');
  const [inviteLoading, setInviteLoading] = useState(false);
  const [inviteMsg, setInviteMsg] = useState('');
  const inviteEmailRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (showInviteForm) inviteEmailRef.current?.focus();
  }, [showInviteForm]);

  const allMembers: SplitParticipant[] = [
    { uid, displayName },
    ...group.members
      .filter((m) => m.uid !== uid)
      .map((m) => ({ uid: m.uid, displayName: m.displayName })),
  ];

  const balancete = useMemo(
    () => calcularBalancete(expenses.filter((e) => !e.shares.every((s) => s.paid))),
    [expenses],
  );

  const totalDespesas = expenses.reduce((a, e) => a + e.totalCents, 0) as Centavos;

  async function handleSendInvite() {
    const targetEmail = inviteEmail.trim();
    if (!targetEmail) return;
    setInviteLoading(true);
    setInviteMsg('');
    try {
      await onInvite(group.id, group.name, targetEmail, displayName);
      setInviteMsg(`Convite criado para ${targetEmail}. O app não envia e-mail: copie o link e mande para a pessoa.`);
      setInviteEmail('');
    } catch {
      setInviteMsg('Não foi possível criar o convite. Tente de novo.');
    } finally {
      setInviteLoading(false);
    }
  }

  async function handleCopyLink() {
    try {
      await navigator.clipboard.writeText(inviteLink(group.id));
      setInviteMsg('Link copiado.');
    } catch {
      setInviteMsg(`Copie o link: ${inviteLink(group.id)}`);
    }
  }

  return (
    <div className="space-y-4">
      {/* Cabeçalho do grupo */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-quantum-fg">{group.name}</h2>
          <p className="text-xs text-quantum-fgMuted">{group.memberUids.length} membros · {expenses.length} despesas</p>
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => setShowBalancete((v) => !v)}
            className="flex min-h-11 items-center gap-1.5 px-3 py-2 border border-quantum-border rounded-lg text-sm text-quantum-fgMuted hover:bg-quantum-cardHover transition-colors"
          >
            <ArrowRight className="w-4 h-4" />
            Balancete
            <ChevronDown className="w-3.5 h-3.5" />
          </button>
          {isOwner && (
            <button
              onClick={() => setShowInviteForm((v) => !v)}
              className="flex min-h-11 items-center gap-1.5 px-3 py-2 border border-quantum-border rounded-lg text-sm text-quantum-fgMuted hover:bg-quantum-cardHover transition-colors"
            >
              <Mail className="w-4 h-4" />
              Convidar
            </button>
          )}
          <button
            onClick={() => setShowForm(true)}
            className="flex min-h-11 items-center gap-1.5 px-3 py-2 bg-quantum-accent text-[var(--q-on-accent)] text-sm rounded-lg hover:bg-quantum-accent transition-colors"
          >
            <Plus className="w-4 h-4" />
            Despesa
          </button>
        </div>
      </div>

      {/* Formulário de convite */}
      {isOwner && showInviteForm && (
        <div className="bg-quantum-bgSecondary border border-quantum-border rounded-xl p-4 space-y-3">
          <p className="text-sm font-medium text-quantum-fgMuted">Convidar por e-mail</p>
          <div className="flex gap-2">
            <input
              ref={inviteEmailRef}
              type="email"
              placeholder="email@exemplo.com"
              value={inviteEmail}
              onChange={(e) => setInviteEmail(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendInvite()}
              className="flex-1 min-h-11 min-w-0 text-sm border border-[var(--q-input-border)] rounded-lg px-3 py-2 focus:ring-2 focus:ring-quantum-accent focus:outline-none bg-quantum-card"
            />
            <button
              onClick={handleSendInvite}
              disabled={inviteLoading || !inviteEmail.trim()}
              className="px-4 py-2 bg-quantum-accent text-[var(--q-on-accent)] text-sm rounded-lg hover:bg-quantum-accent disabled:opacity-50"
            >
              {inviteLoading ? 'Criando…' : 'Criar convite'}
            </button>
          </div>
          {inviteMsg && <p role="status" className="text-sm text-quantum-fg">{inviteMsg}</p>}
          <button type="button" onClick={() => void handleCopyLink()} className={`${moduleSecondaryButton} min-h-11`}>
            <Copy className="w-4 h-4" aria-hidden="true" /> Copiar link do convite
          </button>
          <p className="text-xs text-quantum-fgMuted">O link só funciona para quem entrar com o e-mail convidado.</p>

          {/* Convites pendentes */}
          {invites.length > 0 && (
            <div className="pt-2 border-t border-quantum-border">
              <p className="text-xs text-quantum-fgMuted font-medium mb-1.5">Convites pendentes</p>
              <div className="space-y-1">
                {invites.map((inv) => (
                  <div key={inv.id} className="flex items-center gap-2 text-xs text-quantum-fgMuted">
                    <Clock className="w-3 h-3 flex-shrink-0" />
                    <span className="truncate">{inv.inviteeEmail}</span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Resumo */}
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
        <div className="bg-quantum-bgSecondary border border-quantum-border rounded-xl p-3">
          <p className="text-xs text-quantum-fgMuted">Total despesas</p>
          <p className="text-xl font-semibold text-quantum-fgMuted mt-0.5">{formatBRL(totalDespesas)}</p>
        </div>
        <div className="bg-quantum-goldDim border border-quantum-gold/20 rounded-xl p-3">
          <p className="text-xs text-[var(--q-badge-warning-fg)]">Pendentes</p>
          <p className="text-xl font-semibold text-[var(--q-badge-warning-fg)] mt-0.5">
            {expenses.filter((e) => e.shares.some((s) => !s.paid && s.uid === uid)).length}
          </p>
        </div>
        <div className="bg-quantum-accentDim border border-quantum-accent/20 rounded-xl p-3">
          <p className="text-xs text-quantum-accent">Quitadas</p>
          <p className="text-xl font-semibold text-quantum-accent mt-0.5">
            {expenses.filter((e) => e.shares.every((s) => s.paid)).length}
          </p>
        </div>
      </div>

      {/* Balancete */}
      {showBalancete && (
        <div className="bg-quantum-card border border-quantum-border rounded-xl p-4">
          <h3 className="text-sm font-semibold text-quantum-fg mb-3">Quem deve para quem</h3>
          {balancete.length === 0 ? (
            <p className="text-sm text-quantum-fgMuted">Nenhuma dívida pendente.</p>
          ) : (
            <div className="space-y-2">
              {balancete.map((item, i) => (
                <div key={i} className="flex items-center gap-2 text-sm">
                  <span className="font-medium text-[var(--q-badge-danger-fg)]">{item.devedorNome}</span>
                  <ArrowRight className="w-3.5 h-3.5 text-quantum-fgMuted flex-shrink-0" />
                  <span className="font-medium text-quantum-accent">{item.credorNome}</span>
                  <span className="ml-auto font-semibold text-quantum-fg">{formatBRL(item.valorCents)}</span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Lista de despesas */}
      {loading ? (
        <p className="text-sm text-quantum-fgMuted text-center py-8">Carregando despesas…</p>
      ) : expenses.length === 0 ? (
        <div className="text-center py-12 text-quantum-fgMuted">
          <Receipt className="w-10 h-10 mx-auto mb-3 opacity-30" />
          <p className="text-sm">Nenhuma despesa ainda. Adicione a primeira!</p>
        </div>
      ) : (
        <div className="space-y-2">
          {expenses.map((e) => (
            <ExpenseCard
              key={e.id}
              expense={e}
              currentUid={uid}
              onMarkPaid={(memberUid) => markSharePaid(group.id, e.id, memberUid)}
              onDelete={() => deleteExpense(group.id, e.id)}
            />
          ))}
        </div>
      )}

      {/* Modal de nova despesa */}
      {showForm && (
        <AddExpenseModal
          groupId={group.id}
          currentUid={uid}
          currentDisplayName={displayName}
          members={allMembers}
          onAdd={async (payload) => { await addExpense(group.id, payload); setShowForm(false); }}
          onClose={() => setShowForm(false)}
        />
      )}
    </div>
  );
}

// ──────────────────────────────────────────────
// ExpenseCard
// ──────────────────────────────────────────────

function ExpenseCard({
  expense, currentUid, onMarkPaid, onDelete,
}: {
  expense: SharedExpense;
  currentUid: string;
  onMarkPaid: (uid: string) => void;
  onDelete: () => void;
}) {
  const allPaid = expense.shares.every((s) => s.paid);

  return (
    <div className={`bg-quantum-card border rounded-xl p-4 ${allPaid ? 'border-quantum-accent/20' : 'border-quantum-border'}`}>
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-sm font-medium text-quantum-fg truncate">{expense.description}</p>
          <p className="text-xs text-quantum-fgMuted mt-0.5">
            {expense.date} · {expense.category} · Pago por <strong>{expense.payerDisplayName}</strong>
          </p>
        </div>
        <div className="flex items-center gap-2 flex-shrink-0">
          <span className="text-sm font-semibold text-quantum-fg">{formatBRL(expense.totalCents)}</span>
          <button onClick={onDelete} className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted hover:text-[var(--q-badge-danger-fg)] transition-colors" aria-label="Excluir despesa">
            <Trash2 className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Shares */}
      <div className="mt-3 flex flex-wrap gap-2">
        {expense.shares.map((share) => (
          <div
            key={share.uid}
            className={`flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs border ${
              share.paid
                ? 'bg-quantum-accentDim border-quantum-accent/20 text-quantum-accent'
                : 'bg-quantum-bgSecondary border-quantum-border text-quantum-fgMuted'
            }`}
          >
            {share.paid ? <Check className="w-3 h-3" /> : null}
            <span>{share.displayName}</span>
            <span className="font-semibold">{formatBRL(share.amountCents)}</span>
            {!share.paid && share.uid === currentUid && (
              <button
                onClick={() => onMarkPaid(share.uid)}
                className="ml-1 text-quantum-fgMuted hover:text-quantum-fg font-medium"
              >
                Pagar
              </button>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

// ──────────────────────────────────────────────
// AddExpenseModal
// ──────────────────────────────────────────────

function AddExpenseModal({
  groupId: _groupId, currentUid, currentDisplayName, members, onAdd, onClose,
}: {
  groupId: string;
  currentUid: string;
  currentDisplayName: string;
  members: SplitParticipant[];
  onAdd: (payload: SharedExpenseCreatePayload) => Promise<void>;
  onClose: () => void;
}) {
  const [description, setDescription] = useState('');
  const [totalStr, setTotalStr] = useState('');
  const { categories } = useCategories(currentUid);
  const options = categories.filter(c => c.isActive && c.type !== 'entrada').map(c => c.name);
  const [choice, setCategory] = useState('Outros');
  const category = options.includes(choice) ? choice : options[0] ?? '';
  const [date, setDate] = useState(() => todayLocalISO());
  const [splitMethod, setSplitMethod] = useState<SplitMethod>('igual');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  async function handleSubmit() {
    let totalCents = 0 as Centavos;
    try {
      totalCents = toCentavos(totalStr);
    } catch {
      // invalid input — totalCents remains 0, caught by validation below
    }
    if (!category) { setError('Selecione uma categoria de despesa.'); return; }
    if (!description.trim() || totalCents <= 0) {
      setError('Preencha descrição e valor válido.');
      return;
    }
    const effectiveMembers = members.length > 0 ? members : [{ uid: currentUid, displayName: currentDisplayName }];

    const splitResult = splitMethod === 'proporcional'
      ? splitProporcional(totalCents, effectiveMembers)
      : splitIgual(totalCents, effectiveMembers);

    setSubmitting(true);
    try {
      await onAdd({
        description: description.trim(),
        totalCents,
        category,
        date,
        payerUid: currentUid,
        payerDisplayName: currentDisplayName,
        splitMethod,
        shares: splitResult.shares,
      });
    } catch {
      setError('Erro ao salvar. Tente novamente.');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/40" role="dialog" aria-modal="true" aria-label="Adicionar despesa">
      <div className="bg-quantum-card rounded-2xl shadow-xl w-full max-w-md max-h-full overflow-y-auto p-4 sm:p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h3 className="text-base font-semibold text-quantum-fg">Nova Despesa Compartilhada</h3>
          <button onClick={onClose} aria-label="Fechar formulário de despesa" className="grid h-11 w-11 place-items-center rounded-lg text-quantum-fgMuted hover:bg-quantum-cardHover hover:text-quantum-fg"><X className="w-5 h-5" /></button>
        </div>

        {error && <p className="text-sm text-[var(--q-badge-danger-fg)] bg-quantum-redDim px-3 py-2 rounded-lg">{error}</p>}

        <div className="space-y-3">
          <input
            type="text"
            placeholder="Descrição"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            className="w-full text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2.5 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
          />
          <div className="flex gap-2">
            <input
              type="text"
              inputMode="decimal"
              placeholder="Valor (R$)"
              value={totalStr}
              onChange={(e) => setTotalStr(e.target.value)}
              className="flex-1 text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2.5 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
            />
            <input
              type="date"
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className="flex-1 text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2.5 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
            />
          </div>
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value)}
            className="w-full text-sm border border-[var(--q-input-border)] bg-quantum-card text-quantum-fg min-h-11 min-w-0 rounded-lg px-3 py-2.5 focus:ring-2 focus:ring-quantum-accent focus:outline-none"
          >
            {options.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
          <div>
            <p className="text-xs text-quantum-fgMuted mb-1.5">Método de divisão</p>
            <div className="flex gap-2">
              {(['igual', 'proporcional'] as SplitMethod[]).map((m) => (
                <button
                  key={m}
                  onClick={() => setSplitMethod(m)}
                  className={`flex-1 text-sm py-2 rounded-lg border capitalize transition-colors ${
                    splitMethod === m
                      ? 'bg-quantum-accent text-[var(--q-on-accent)] border-quantum-border'
                      : 'border-quantum-border text-quantum-fgMuted hover:bg-quantum-cardHover'
                  }`}
                >
                  {m}
                </button>
              ))}
            </div>
          </div>
        </div>

        <button
          onClick={handleSubmit}
          disabled={submitting}
          className="w-full py-2.5 bg-quantum-accent text-[var(--q-on-accent)] text-sm font-medium rounded-lg hover:bg-quantum-accent disabled:opacity-50 transition-colors"
        >
          {submitting ? 'Salvando…' : 'Salvar Despesa'}
        </button>
      </div>
    </div>
  );
}
