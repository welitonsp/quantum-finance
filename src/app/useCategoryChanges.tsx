import { useCallback, useState } from 'react';
import toast from 'react-hot-toast';
import { trackBulkUndoToast } from '../hooks/bulkUndoToast';
import { savedIdsOf } from '../shared/lib/partialBatch';
import type { CategoryChange } from '../features/transactions/cards/ChangeCategorySheet';
import type { RuleFromEditChoice } from '../features/transactions/RuleFromEditPrompt';
import { ruleOfferFromEdit, type RuleOffer } from '../features/transactions/ruleFromEdit';
import type { useCategoryRules } from '../hooks/useCategoryRules';
import type { useTransactions } from '../hooks/useTransactions';
import { logSanitizedFirebaseError } from '../shared/lib/firebaseErrorHandling';
import type { Transaction } from '../shared/types/transaction';

type Rules = ReturnType<typeof useCategoryRules>;
type Transactions = ReturnType<typeof useTransactions>;

interface Params extends Pick<Rules, 'addRule' | 'removeRule'>, Pick<Transactions, 'bulkUpdateTransactions' | 'undoLastBulkUpdate'> {
  transactionToEdit: Transaction | null;
  handleSaveTransaction: (data: Partial<Transaction>) => Promise<void>;
  categoryRules: Rules['rules'];
}

/** Mudança de categoria pelo formulário e por Cartões, com a oferta de regra para os próximos. */
export function useCategoryChanges({
  transactionToEdit, handleSaveTransaction, categoryRules, addRule, removeRule, bulkUpdateTransactions, undoLastBulkUpdate,
}: Params) {
  // Depois de mudar a categoria de um lançamento, oferece uma regra para os
  // próximos com o mesmo texto (e, se a pessoa quiser, muda os parecidos).
  const [ruleOffer, setRuleOffer] = useState<RuleOffer | null>(null);
  const saveTransaction = useCallback(async (data: Partial<Transaction>) => {
    const previous = transactionToEdit;
    await handleSaveTransaction(data);
    if (previous) setRuleOffer(ruleOfferFromEdit(previous, data, categoryRules));
  }, [transactionToEdit, handleSaveTransaction, categoryRules]);
  const confirmRuleFromEdit = useCallback(async (choice: RuleFromEditChoice) => {
    if (!choice.ruleExists) await addRule(choice.keyword, choice.category);
    for (const ruleId of choice.replaceRuleIds) await removeRule(ruleId);
    if (choice.applyToIds.length > 0) {
      let changed = choice.applyToIds.length;
      try {
        const gone = await bulkUpdateTransactions(choice.applyToIds, { category: choice.category });
        changed -= gone.length;
      } catch (error) {
        logSanitizedFirebaseError('transaction_bulk_update', error);
        const saved = savedIdsOf(error).length;
        if (saved > 0) throw new Error(`A regra foi criada, mas só ${saved} de ${choice.applyToIds.length} lançamentos antigos mudaram. Tente de novo pela seleção em lote.`);
        throw new Error('A regra foi criada, mas não deu para mudar os lançamentos antigos. Tente de novo pela seleção em lote.');
      }
      toast.success(changed === 1
        ? 'Regra criada e 1 lançamento antigo mudado.'
        : `Regra criada e ${changed} lançamentos antigos mudados.`);
    } else {
      toast.success('Regra criada. Vale para os próximos lançamentos.');
    }
  }, [addRule, removeRule, bulkUpdateTransactions]);

  // Troca de categoria na aba Gastos de Cartões. A regra só nasce se a pessoa marcar.
  const changeCardCategory = useCallback(async ({ tx, ids, category, always }: CategoryChange) => {
    let changed = ids.length;
    try {
      changed -= (await bulkUpdateTransactions(ids, { category })).length;
      const rule = always ? ruleOfferFromEdit(tx, { category }, categoryRules) : null;
      if (rule) {
        await addRule(rule.keyword, category);
        if (rule.replacesRule) await removeRule(rule.replacesRule.id);
      }
    } catch (error) {
      logSanitizedFirebaseError('transaction_bulk_update', error);
      throw error;
    }
    trackBulkUndoToast(toast(t => (
      <span className="flex items-center gap-3 text-sm">
        {changed === 1 ? 'Compra' : `${changed} compras`} em {category}.{always ? ' Vale para as próximas.' : ''}
        <button type="button" className="min-h-11 font-semibold text-quantum-accent" onClick={() => {
          toast.dismiss(t.id);
          undoLastBulkUpdate()
            .then(kept => kept.length > 0
              ? toast(`${kept.length === 1 ? '1 compra mudou depois ou foi excluída e ficou como está' : `${kept.length} compras mudaram depois ou foram excluídas e ficaram como estão`}.${always ? ' A regra continua em Movimentações.' : ''}`)
              : toast.success(always ? 'Compras de volta à categoria anterior. A regra continua em Movimentações.' : 'Categoria anterior de volta.'))
            .catch((error: unknown) => {
              logSanitizedFirebaseError('transaction_bulk_undo', error);
              toast.error('Não foi possível desfazer. Tente de novo pela compra.');
            });
        }}>Desfazer</button>
      </span>
    ), { duration: 10_000 }));
  }, [bulkUpdateTransactions, undoLastBulkUpdate, categoryRules, addRule, removeRule]);

  return { ruleOffer, setRuleOffer, saveTransaction, confirmRuleFromEdit, changeCardCategory };
}
