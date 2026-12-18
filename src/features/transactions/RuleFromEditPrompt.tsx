// Depois de mudar a categoria de um lançamento, oferece uma regra para os
// próximos com o mesmo texto e, se a pessoa quiser, muda também os parecidos
// já registrados (Monarch: "create rule" depois de editar).
import { useId, useMemo, useState } from 'react';
import { X, Wand2 } from 'lucide-react';
import type { Transaction } from '../../shared/types/transaction';
import type { CategoryRule } from '../../hooks/useCategoryRules';
import {
  MAX_KEYWORD_LENGTH,
  isUsefulRuleKeyword,
  ruleKeyword,
  similarTransactions,
  type RuleOffer,
} from './ruleFromEdit';

export interface RuleFromEditChoice {
  keyword: string;
  category: string;
  /** Regras antigas com o mesmo texto e outra categoria, a remover. */
  replaceRuleIds: string[];
  /** Já existe regra com esse texto e essa categoria: não grava outra. */
  ruleExists: boolean;
  /** Lançamentos já registrados a mudar para a categoria (vazio = só os próximos). */
  applyToIds: string[];
}

interface Props {
  offer: RuleOffer;
  transactions: readonly Transaction[];
  /** Regras gravadas, para achar conflito com o texto que a pessoa editou. */
  rules?: readonly CategoryRule[];
  onConfirm: (choice: RuleFromEditChoice) => Promise<void>;
  onClose: () => void;
}

function lancamentos(count: number): string {
  return count === 1 ? '1 lançamento parecido já registrado' : `${count} lançamentos parecidos já registrados`;
}

export default function RuleFromEditPrompt({ offer, transactions, rules = [], onConfirm, onClose }: Props) {
  const fieldId = useId();
  const [text, setText] = useState(offer.keyword);
  const [applyPast, setApplyPast] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keyword = ruleKeyword(text);
  const valid = isUsefulRuleKeyword(text);
  const similar = useMemo(
    () => (valid ? similarTransactions(transactions, keyword, offer.category, offer.editedId) : []),
    [valid, transactions, keyword, offer.category, offer.editedId],
  );
  // Confere o texto atual (que a pessoa pode ter encurtado) contra todas as regras.
  const sameText = useMemo(() => {
    const all = offer.replacesRule && !rules.some(r => r.id === offer.replacesRule?.id)
      ? [...rules, offer.replacesRule]
      : rules;
    return valid ? all.filter(rule => ruleKeyword(rule.keyword) === keyword) : [];
  }, [rules, offer.replacesRule, valid, keyword]);
  const replaced = sameText.filter(rule => rule.category !== offer.category);
  const ruleExists = sameText.some(rule => rule.category === offer.category);
  const replaces = replaced[0];

  const confirm = async () => {
    if (busy) return;
    if (!valid) {
      setError('Use um texto que diga onde foi o gasto, com pelo menos 3 letras.');
      return;
    }
    if (keyword.length > MAX_KEYWORD_LENGTH) {
      setError(`Encurte o texto da regra para até ${MAX_KEYWORD_LENGTH} letras.`);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onConfirm({
        keyword,
        category: offer.category,
        replaceRuleIds: replaced.map(rule => rule.id),
        ruleExists,
        applyToIds: applyPast ? similar.map(tx => tx.id) : [],
      });
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Não foi possível criar a regra agora.');
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[200] flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-labelledby={`${fieldId}-title`}>
      <div className="absolute inset-0 bg-quantum-card/60 backdrop-blur-sm" onClick={busy ? undefined : onClose} aria-hidden="true" />
      <div className="bg-white dark:bg-quantum-card w-full max-w-md rounded-3xl p-6 relative z-10 shadow-2xl border dark:border-quantum-border">
        <div className="flex items-center justify-between mb-3">
          <h3 id={`${fieldId}-title`} className="flex items-center gap-2 text-lg font-semibold text-quantum-fg">
            <Wand2 className="w-4 h-4 text-quantum-accent" aria-hidden="true" />
            Classificar sempre assim?
          </h3>
          <button type="button" onClick={onClose} disabled={busy} className="p-1.5 text-quantum-fgMuted hover:text-quantum-fg rounded-lg" aria-label="Fechar"><X className="w-4 h-4" /></button>
        </div>
        <p className="text-sm text-quantum-fgMuted mb-4">
          Você colocou “{offer.example}” em <strong className="text-quantum-fg">{offer.category}</strong>.
          Com uma regra, os próximos lançamentos com este texto já entram nessa categoria.
        </p>

        <label htmlFor={`${fieldId}-keyword`} className="block text-xs font-semibold text-quantum-fgMuted mb-2">Texto que a regra procura</label>
        <input
          id={`${fieldId}-keyword`} type="text" value={text} disabled={busy}
          maxLength={MAX_KEYWORD_LENGTH}
          onChange={e => { setText(e.target.value); setError(null); }}
          className="w-full bg-quantum-bg border border-quantum-border rounded-xl px-3 py-2.5 text-sm text-quantum-fg"
        />
        <p className="text-[11px] text-quantum-fgMuted mt-1">Pode encurtar para pegar variações, como “uber” em vez de “uber trip”.</p>

        {replaces && (
          <p className="text-xs text-amber-500 mt-3">
            Isto troca a regra que mandava “{replaces.keyword}” para {replaces.category}.
          </p>
        )}

        {similar.length > 0 && (
          <label className="mt-4 flex items-start gap-2 text-sm text-quantum-fg cursor-pointer">
            <input
              type="checkbox" checked={applyPast} disabled={busy}
              onChange={e => setApplyPast(e.target.checked)}
              className="mt-0.5"
            />
            <span>Também mudar {lancamentos(similar.length)} para {offer.category}</span>
          </label>
        )}

        {error && <p role="alert" className="mt-3 text-sm text-red-500">{error}</p>}

        <div className="mt-5 flex gap-2">
          <button type="button" onClick={onClose} disabled={busy} className="flex-1 border border-quantum-border text-quantum-fg font-semibold py-2.5 rounded-xl disabled:opacity-50">
            Agora não
          </button>
          <button type="button" onClick={() => void confirm()} disabled={busy} className="flex-1 bg-quantum-accent text-[var(--q-on-accent)] font-semibold py-2.5 rounded-xl disabled:opacity-50">
            {busy ? 'Criando...' : 'Criar regra'}
          </button>
        </div>
      </div>
    </div>
  );
}
