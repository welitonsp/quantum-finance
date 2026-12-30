// Colar os SMS de compra do banco: lê, mostra o que vai entrar e só grava com o
// toque da pessoa. Compra que já está no app ou na fatura vem desmarcada.
import { useEffect, useId, useMemo, useRef, useState } from 'react';
import { ClipboardPaste } from 'lucide-react';
import toast from 'react-hot-toast';
import { BottomSheet } from '../../shared/components/ui/BottomSheet';
import { modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import type { CreditCard, Transaction } from '../../shared/types/transaction';
import { formatBRL, type Centavos } from '../../shared/types/money';
import { logSanitizedFirebaseError } from '../../shared/lib/firebaseErrorHandling';
import { todayLocalISO } from '../../shared/lib/txDate';
import { listTransactionsInPeriodForDedupe } from '../../shared/services/supabase/transactionRepoSupabase';
import { FirestoreService } from '../../shared/services/FirestoreService';
import { useCategoryRules } from '../../hooks/useCategoryRules';
import { addDays } from '../transactions/import/cardStatementImport';
import {
  categoryForSms, MAX_SMS_TEXT, readCardSms, reviewSms, type SmsPurchase, type SmsReviewItem, type SmsStatus,
} from '../../lib/cardSms';

interface Props {
  uid: string;
  cards: ReadonlyArray<Pick<CreditCard, 'id' | 'name' | 'closingDay'>>;
  transactions: readonly Transaction[];
  onClose: () => void;
}

/** Cobre a fatura inteira de cada compra, para saber se ela já foi importada. */
const HISTORY_DAYS = 35;

const STATUS_TEXT: Record<Exclude<SmsStatus, 'new'>, string> = {
  saved: 'Já está no app.',
  invoice: 'Já está na fatura importada.',
  manual: 'Parece um lançamento que você já fez à mão.',
  deleted: 'Você já excluiu esta compra antes.',
  closed: 'A fatura deste período já foi importada e não traz esta compra.',
};

const br = (iso: string) => iso.split('-').reverse().join('/');
const plural = (n: number) => `${n} ${n === 1 ? 'compra' : 'compras'}`;

type History = { key: string; items: SmsReviewItem[] } | { key: string; items: null };

export function PasteSmsSheet({ uid, cards, transactions, onClose }: Props) {
  const fieldId = useId();
  const [text, setText] = useState('');
  const [cardId, setCardId] = useState(cards.length === 1 ? cards[0]!.id : '');
  const [review, setReview] = useState<History | null>(null);
  const [toggled, setToggled] = useState<ReadonlySet<string>>(new Set());
  const [attempt, setAttempt] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const { asUserRules } = useCategoryRules(uid);
  const inFlight = useRef(false);

  const today = todayLocalISO();
  const reading = useMemo(() => readCardSms(text, today), [text, today]);
  const card = cards.find(item => item.id === cardId);
  const checkKey = card ? `${attempt}|${card.id}|${reading.purchases.map(item => `${item.fitId}=${item.cents}`).join('|')}` : '';

  useEffect(() => {
    if (!card || reading.purchases.length === 0) return;
    let current = true;
    const dates = reading.purchases.map(item => item.date).sort();
    void listTransactionsInPeriodForDedupe(
      addDays(dates[0]!, -HISTORY_DAYS), addDays(dates[dates.length - 1]!, HISTORY_DAYS), null, card.id,
    ).then(history => {
      if (!current) return;
      setReview({ key: checkKey, items: history.status === 'complete' ? reviewSms(reading.purchases, history.rows, card) : null });
    });
    return () => { current = false; };
    // checkKey resume cartão, compras lidas e nova tentativa.
  }, [checkKey]);

  const checked = review?.key === checkKey ? review : null;
  const idOf = (item: SmsPurchase) => `${item.fitId}=${item.cents}`;
  // Nova entra marcada; o resto entra só se a pessoa marcar. A já gravada não tem escolha.
  const isSelected = ({ purchase, status }: SmsReviewItem) =>
    status !== 'saved' && (status === 'new') !== toggled.has(idOf(purchase));
  const selected = (checked?.items ?? []).filter(isSelected);
  const total = selected.reduce((sum, item) => sum + item.purchase.cents, 0);

  const toggle = (id: string) => setToggled(old => {
    const next = new Set(old);
    if (!next.delete(id)) next.add(id);
    return next;
  });

  const change = (value: string) => { setText(value.slice(0, MAX_SMS_TEXT)); setMessage(null); };

  const pasteFromClipboard = async () => {
    try {
      const copied = await navigator.clipboard.readText();
      if (!copied.trim()) { setMessage('Não há texto copiado. Copie o SMS e tente de novo.'); return; }
      change(text.trim() ? `${text.trim()}\n${copied}` : copied);
    } catch {
      setMessage('O aparelho não deixou ler o texto copiado. Toque no campo e cole por lá.');
    }
  };

  const save = async () => {
    if (!card || selected.length === 0 || inFlight.current) return;
    inFlight.current = true;
    setSaving(true);
    setMessage(null);
    try {
      const result = await FirestoreService.saveAllTransactions(uid, selected.map(({ purchase }) => ({
        description: purchase.store,
        value_cents: purchase.cents as Centavos,
        type: 'saida',
        category: categoryForSms(purchase.store, transactions, asUserRules),
        date: purchase.date,
        source: 'manual',
        fitId: purchase.fitId,
        cardId: card.id,
        ...(purchase.cardFinal ? { cardFinal: purchase.cardFinal } : {}),
      })));
      const left = selected.length - result.added;
      if (result.added > 0) toast.success(`${plural(result.added)} no cartão ${card.name}.`);
      if (left > 0) {
        // Outra aba gravou no meio: confere de novo em vez de fechar calado.
        setMessage(`${plural(left)} não ${left === 1 ? 'entrou' : 'entraram'}. Confira a lista abaixo.`);
        setToggled(new Set());
        setAttempt(n => n + 1);
      } else onClose();
    } catch (error) {
      logSanitizedFirebaseError('card_sms', error);
      setMessage('Não foi possível gravar agora. Confira a lista e tente de novo.');
      setAttempt(n => n + 1);
    } finally {
      inFlight.current = false;
      setSaving(false);
    }
  };

  const hasResult = reading.purchases.length > 0 || reading.unread.length > 0;
  const close = () => { if (!saving) onClose(); };

  return (
    <BottomSheet open onClose={close} title="Colar SMS do cartão" className={hasResult ? 'md:max-w-4xl xl:max-w-6xl' : ''}>
      {/* Com compras lidas, a janela alarga: texto de um lado, conferência do outro. */}
      <div className={hasResult ? 'grid gap-4 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)] md:gap-6' : ''}>
        <div className="min-w-0 space-y-4">
        <div className="space-y-2">
          <label htmlFor={`${fieldId}-text`} className="block text-sm text-quantum-fg">
            Copie o SMS da compra e cole aqui. Pode colar vários, um depois do outro.
          </label>
          <textarea
            id={`${fieldId}-text`}
            value={text}
            onChange={event => change(event.target.value)}
            rows={hasResult ? 5 : 4}
            disabled={saving}
            placeholder="Compra aprovada no seu..."
            className="input-quantum w-full resize-y text-base"
          />
          <div className="flex flex-wrap gap-2">
            <button type="button" disabled={saving} onClick={() => { void pasteFromClipboard(); }} className={`${moduleSecondaryButton} min-h-11`}>
              <ClipboardPaste className="h-4 w-4" aria-hidden="true" /> Colar o que copiei
            </button>
            {text && <button type="button" disabled={saving} onClick={() => change('')} className={`${moduleSecondaryButton} min-h-11`}>Limpar</button>}
          </div>
        </div>

        {message && <p role="alert" className="text-sm text-quantum-fg">{message}</p>}

        {cards.length > 1 && reading.purchases.length > 0 && (
          <div>
            <label htmlFor={`${fieldId}-card`} className="mb-1.5 block text-sm text-quantum-fg">Em qual cartão entram?</label>
            <select id={`${fieldId}-card`} value={cardId} disabled={saving} onChange={event => setCardId(event.target.value)} className="input-quantum w-full">
              <option value="">Escolha o cartão</option>
              {cards.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
            </select>
          </div>
        )}

        </div>

        {hasResult && <div className="min-w-0 space-y-4">
        {card && reading.purchases.length > 0 && !checked && <p role="status" className="text-sm text-quantum-fgMuted">Conferindo o que já está no cartão...</p>}

        {checked && !checked.items && (
          <div className="space-y-2">
            <p role="alert" className="text-sm text-quantum-fg">Não consegui conferir o que já está no cartão, então nada foi gravado.</p>
            <button type="button" onClick={() => setAttempt(n => n + 1)} className={`${moduleSecondaryButton} min-h-11`}>Conferir de novo</button>
          </div>
        )}

        {checked?.items && (
          <ul aria-label="Compras lidas" className="divide-y divide-quantum-border rounded-xl border border-quantum-border px-3">
            {checked.items.map(item => {
              const { purchase, status } = item;
              const id = idOf(purchase);
              return (
                <li key={id}>
                  <label className="flex min-h-11 cursor-pointer items-start gap-3 py-3">
                    <input
                      type="checkbox"
                      className="mt-1 h-5 w-5 shrink-0 accent-[var(--q-accent)]"
                      checked={isSelected(item)}
                      disabled={saving || status === 'saved'}
                      onChange={() => toggle(id)}
                    />
                    <span className="min-w-0 flex-1">
                      <span className="block break-words text-sm font-medium text-quantum-fg">{purchase.store}</span>
                      <span className="block text-xs text-quantum-fgMuted">
                        {br(purchase.date)} às {purchase.time}, {purchase.cardFinal ? `final ${purchase.cardFinal}` : 'cartão adicional'}. {categoryForSms(purchase.store, transactions, asUserRules)}
                      </span>
                      {status !== 'new' && <span className="block text-xs text-quantum-fg">{STATUS_TEXT[status]}</span>}
                    </span>
                    <span className="shrink-0 font-mono text-sm text-quantum-fg">{formatBRL(purchase.cents as Centavos)}</span>
                  </label>
                </li>
              );
            })}
          </ul>
        )}

        {reading.unread.length > 0 && (
          <div role="status" className="space-y-1 text-sm">
            <p className="text-quantum-fg">Não reconheci {reading.unread.length === 1 ? 'este trecho' : 'estes trechos'} como compra à vista, e {reading.unread.length === 1 ? 'ele não entra' : 'eles não entram'}:</p>
            <ul className="list-disc space-y-1 pl-5 text-quantum-fgMuted">
              {reading.unread.slice(0, 10).map((part, index) => <li key={index} className="break-words">{part.length > 200 ? `${part.slice(0, 200)}...` : part}</li>)}
            </ul>
          </div>
        )}

        {checked?.items && (
          <div className="space-y-2">
            <button type="button" disabled={saving || selected.length === 0} onClick={() => { void save(); }} className={`${modulePrimaryButton} min-h-11 w-full`}>
              {saving ? 'Gravando...' : selected.length === 0 ? 'Nada novo para lançar' : `Lançar ${plural(selected.length)}, ${formatBRL(total as Centavos)}`}
            </button>
            <p className="text-xs text-quantum-fgMuted">Quando você importar a fatura, a linha dela entra no lugar da compra do SMS, sem contar duas vezes.</p>
          </div>
        )}
        </div>}
      </div>
    </BottomSheet>
  );
}
