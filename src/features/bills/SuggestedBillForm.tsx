import { useMemo } from 'react';
import { useCategories } from '../../hooks/useCategories';
import type { Account, CreditCard, RecurringTask } from '../../shared/types/transaction';
import { BillForm } from './BillForm';

interface Props {
  uid: string;
  accounts: Account[];
  cards: CreditCard[];
  initial: Omit<RecurringTask, 'id'>;
  onSave: (task: Omit<RecurringTask, 'id'>) => Promise<unknown>;
  onDone: () => void;
}

/** O formulário de conta já preenchido com o que o extrato mostra. */
export default function SuggestedBillForm({ uid, accounts, cards, initial, onSave, onDone }: Props) {
  const { categories } = useCategories(uid);
  const names = useMemo(() => {
    const active = categories.filter(c => c.isActive && c.type !== 'entrada').map(c => c.name);
    return active.includes(initial.category) ? active : [initial.category, ...active];
  }, [categories, initial.category]);
  return (
    <BillForm categories={names} categoryGroups={categories} accounts={accounts.filter(a => a.type !== 'cartao')}
      cards={cards.filter(c => c.active !== false)} initial={initial} onSave={onSave} onDone={onDone} />
  );
}
