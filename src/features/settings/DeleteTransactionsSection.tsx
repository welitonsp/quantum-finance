import { useEffect, useId, useMemo, useState } from 'react';
import { Loader2, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import {
  accountHasTotp,
  countTransactionsInPeriod,
  deleteTransactionsWithPassword,
  DeleteTransactionsError,
  isValidPeriod,
  type DeletePeriod,
  type DeleteTransactionsErrorCode,
} from '../../shared/services/supabase/deleteTransactionsSupabase';
import { exportAllUserDataSupabase } from '../../shared/services/supabase/dataPrivacySupabase';

const ERROR_MESSAGES: Record<DeleteTransactionsErrorCode, string> = {
  NO_PASSWORD_LOGIN:     'Sua conta não tem e-mail e senha. Crie uma senha para usar esta opção.',
  WRONG_PASSWORD:        'Senha incorreta. Nada foi excluído.',
  TOTP_REQUIRED:         'Digite o código de 6 dígitos do autenticador.',
  WRONG_TOTP:            'Código do autenticador inválido. Nada foi excluído.',
  INVALID_PERIOD:        'Período inválido: a data inicial precisa ser antes da final.',
  REQUIRES_RECENT_LOGIN: 'Não foi possível confirmar sua identidade agora. Tente de novo.',
  EXPORT_INCOMPLETE:     'A cópia dos lançamentos não pôde ser lida por completo. Nada foi excluído. Tente novamente.',
  DELETE_FAILED:         'Não foi possível excluir os lançamentos. Nada foi alterado.',
};

/** Tabelas cuja cópia precisa estar completa antes de apagar lançamentos. */
export const PERIOD_DELETE_REQUIRED_TABLES = ['transactions', 'transaction_history'] as const;

/**
 * EX01b: baixa a cópia e recusa seguir se faltar algo que a exclusão apaga.
 * Tabelas sem relação com lançamentos não bloqueiam.
 */
export async function exportBeforePeriodDelete(uid: string): Promise<void> {
  const { unavailableCollections, sessionRejected } = await exportAllUserDataSupabase(uid);
  if (sessionRejected) throw new DeleteTransactionsError('REQUIRES_RECENT_LOGIN');
  if (PERIOD_DELETE_REQUIRED_TABLES.some((t) => unavailableCollections.includes(t))) {
    throw new DeleteTransactionsError('EXPORT_INCOMPLETE');
  }
}

type Scope = 'year' | 'range' | 'all';

const fmtDate = (iso: string) => iso.split('-').reverse().join('/');

interface Props {
  uid: string;
  /** Ano de referência para a lista de anos (testes). */
  currentYear?: number;
}

/**
 * Exclui lançamentos de uma vez: de um ano, de um período ou todos. Exige a
 * senha da conta (e o código do autenticador, se houver), baixa uma cópia dos
 * dados e só então apaga.
 */
export default function DeleteTransactionsSection({ uid, currentYear = new Date().getFullYear() }: Props) {
  const [open,       setOpen]       = useState(false);
  const [scope,      setScope]      = useState<Scope>('year');
  const [year,       setYear]       = useState(String(currentYear));
  const [from,       setFrom]       = useState('');
  const [to,         setTo]         = useState('');
  const [count,      setCount]      = useState<number | null>(null);
  const [password,   setPassword]   = useState('');
  const [totpCode,   setTotpCode]   = useState('');
  const [needsTotp,  setNeedsTotp]  = useState(false);
  const [isDeleting, setIsDeleting] = useState(false);
  const [error,      setError]      = useState<string | null>(null);
  const passwordId = useId();
  const totpId     = useId();
  const scopeId    = useId();
  const yearId     = useId();
  const fromId     = useId();
  const toId       = useId();

  const years = useMemo(
    () => Array.from({ length: 8 }, (_, i) => String(currentYear + 1 - i)),
    [currentYear],
  );

  const period: DeletePeriod | null = useMemo(() => {
    if (scope === 'all') return { from: null, to: null };
    if (scope === 'year') return { from: `${year}-01-01`, to: `${year}-12-31` };
    if (!from || !to) return null;
    const p = { from, to };
    return isValidPeriod(p) ? p : null;
  }, [scope, year, from, to]);

  const periodLabel = !period
    ? ''
    : scope === 'all'
      ? 'todos os lançamentos'
      : scope === 'year'
        ? `os lançamentos de ${year}`
        : `os lançamentos de ${fmtDate(period.from!)} a ${fmtDate(period.to!)}`;

  useEffect(() => {
    if (!open) return;
    let active = true;
    void accountHasTotp().then(has => { if (active) setNeedsTotp(has); });
    return () => { active = false; };
  }, [open]);

  useEffect(() => {
    if (!open || !period) { setCount(null); return; }
    let active = true;
    setCount(null);
    void countTransactionsInPeriod(period).then(n => { if (active) setCount(n); });
    return () => { active = false; };
  }, [open, period]);

  const reset = () => {
    setOpen(false);
    setPassword('');
    setTotpCode('');
    setError(null);
  };

  // Escape cancela este passo sem fechar o modal de Configurações.
  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || e.isComposing) return;
      e.preventDefault();
      if (!isDeleting) reset();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [open, isDeleting]);

  const canSubmit = period !== null
    && count !== 0
    && password.length > 0
    && (!needsTotp || totpCode.trim().length > 0)
    && !isDeleting;

  const handleConfirm = async () => {
    if (!canSubmit || !period) return;
    setIsDeleting(true);
    setError(null);
    try {
      const deleted = await deleteTransactionsWithPassword(
        password, totpCode, period, () => exportBeforePeriodDelete(uid),
      );
      toast.success(`${deleted} lançamento(s) excluído(s). Uma cópia foi baixada antes.`);
      reset();
    } catch (err) {
      const code = err instanceof DeleteTransactionsError ? err.code : 'DELETE_FAILED';
      setError(ERROR_MESSAGES[code]);
      setPassword('');
    } finally {
      setIsDeleting(false);
    }
  };

  const inputCls = 'px-3 py-2 rounded-xl bg-quantum-bgSecondary border border-quantum-border text-quantum-fg text-sm focus:outline-none focus:ring-1 focus:ring-red-600 disabled:opacity-60';

  return (
    <div className="space-y-3 border-t border-red-900/40 pt-4">
      <h3 className="text-sm font-semibold text-red-300">Excluir lançamentos em lote</h3>
      <p className="text-sm text-quantum-fgMuted">
        Apaga de uma vez as movimentações (manuais e importadas) de um ano, de um período ou todas, com o histórico
        delas. Contas, cartões, orçamentos, metas e categorias continuam. Não dá para desfazer: antes de apagar, o
        app baixa uma cópia dos seus dados.
      </p>

      {!open && (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-red-700 hover:bg-red-900/40 text-red-400 text-sm font-medium transition-colors"
        >
          <Trash2 className="w-4 h-4" />
          Excluir lançamentos em lote
        </button>
      )}

      {open && (
        <form
          className="space-y-3"
          onSubmit={e => { e.preventDefault(); void handleConfirm(); }}
        >
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1">
              <label htmlFor={scopeId} className="block text-sm text-red-300">O que excluir</label>
              <select
                id={scopeId}
                value={scope}
                onChange={e => setScope(e.target.value as Scope)}
                disabled={isDeleting}
                className={inputCls}
              >
                <option value="year">Um ano inteiro</option>
                <option value="range">Um período (de / até)</option>
                <option value="all">Todos os lançamentos</option>
              </select>
            </div>
            {scope === 'year' && (
              <div className="space-y-1">
                <label htmlFor={yearId} className="block text-sm text-red-300">Ano</label>
                <select id={yearId} value={year} onChange={e => setYear(e.target.value)} disabled={isDeleting} className={inputCls}>
                  {years.map(y => <option key={y} value={y}>{y}</option>)}
                </select>
              </div>
            )}
            {scope === 'range' && (
              <>
                <div className="space-y-1">
                  <label htmlFor={fromId} className="block text-sm text-red-300">De</label>
                  <input id={fromId} type="date" value={from} onChange={e => setFrom(e.target.value)} disabled={isDeleting} className={inputCls} />
                </div>
                <div className="space-y-1">
                  <label htmlFor={toId} className="block text-sm text-red-300">Até</label>
                  <input id={toId} type="date" value={to} onChange={e => setTo(e.target.value)} disabled={isDeleting} className={inputCls} />
                </div>
              </>
            )}
          </div>

          {scope === 'range' && from && to && !period && (
            <p className="text-sm text-red-400">{ERROR_MESSAGES.INVALID_PERIOD}</p>
          )}
          {period && (
            <p className="text-sm text-quantum-fg" aria-live="polite">
              {count === null
                ? 'Contando lançamentos…'
                : count === 0
                  ? 'Não há lançamentos nesse período.'
                  : `Serão excluídos ${count} lançamento(s): ${periodLabel}.`}
            </p>
          )}

          <div className="space-y-1">
            <label htmlFor={passwordId} className="block text-sm text-red-300">Digite sua senha para confirmar</label>
            <input
              id={passwordId}
              type="password"
              autoComplete="current-password"
              value={password}
              onChange={e => setPassword(e.target.value)}
              disabled={isDeleting}
              className={`w-full sm:w-72 ${inputCls}`}
            />
          </div>
          {needsTotp && (
            <div className="space-y-1">
              <label htmlFor={totpId} className="block text-sm text-red-300">Código do autenticador</label>
              <input
                id={totpId}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={7}
                value={totpCode}
                onChange={e => setTotpCode(e.target.value)}
                disabled={isDeleting}
                className={`w-full sm:w-40 font-mono ${inputCls}`}
              />
            </div>
          )}
          {error && <p role="alert" className="text-sm text-red-400">{error}</p>}
          <div className="flex items-center gap-3">
            <button
              type="submit"
              disabled={!canSubmit}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-red-700 hover:bg-red-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium transition-colors"
            >
              {isDeleting ? <Loader2 className="w-4 h-4 animate-spin" /> : <Trash2 className="w-4 h-4" />}
              {isDeleting ? 'Excluindo…' : count ? `Excluir ${count} lançamento(s)` : 'Excluir'}
            </button>
            <button
              type="button"
              onClick={reset}
              disabled={isDeleting}
              className="px-4 py-2 rounded-xl border border-quantum-border hover:bg-quantum-bgSecondary text-quantum-fgMuted text-sm font-medium transition-colors disabled:opacity-60"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
