/**
 * cardPeople.ts — quem usou o cartão e como a compra foi paga. Motor puro.
 *
 * Tudo vem da fatura importada: o nome do bloco de cada final e o símbolo ao
 * lado da compra. O que a fatura não diz continua sem resposta, nunca é
 * deduzido pela loja.
 */
import type { CardChannel, Transaction } from '../shared/types/transaction';

export interface CardPerson {
  /** Nome inteiro sem acento e em minúsculas: identifica a pessoa. */
  id: string;
  /** Primeiro nome; com duas pessoas de mesmo primeiro nome, o nome inteiro. */
  label: string;
  /** Finais de cartão vistos com esse nome, em ordem. */
  finals: string[];
}

export type PayWay = CardChannel | 'sem_simbolo';

export const PAY_WAYS: Record<PayWay, { label: string; title: string }> = {
  carteira_digital: { label: 'Celular', title: 'Pago com carteira digital, o cartão no celular' },
  virtual: { label: 'Cartão virtual', title: 'Pago com o cartão virtual, usado em compras online' },
  cartao_senha: { label: 'Cartão com senha', title: 'Compra presencial com o cartão e a senha' },
  sem_simbolo: { label: 'Fatura não informa', title: 'A fatura não traz símbolo ao lado desta compra' },
};

const personId = (name: string) => name.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
const nice = (id: string) => id.replace(/(^|\s)\p{L}/gu, letter => letter.toUpperCase());

/** Como a compra foi paga; null quando o lançamento não veio de um cartão identificado. */
export function payWayOf(tx: Pick<Transaction, 'cardChannel' | 'cardHolder'>): PayWay | null {
  return tx.cardChannel ?? (tx.cardHolder ? 'sem_simbolo' : null);
}

export interface CardPeople {
  /** Em ordem alfabética. */
  people: CardPerson[];
  personOf: (tx: Pick<Transaction, 'cardHolder' | 'cardFinal' | 'cardId'>) => CardPerson | null;
}

/** A compra do SMS traz só o final: o nome sai das faturas do mesmo cartão com esse final. */
export function cardPeople(transactions: readonly Transaction[]): CardPeople {
  const names = new Map<string, Set<string>>();
  const byFinal = new Map<string, string>();
  for (const tx of transactions) {
    if (!tx.cardHolder) continue;
    const id = personId(tx.cardHolder);
    if (!id) continue;
    const finals = names.get(id) ?? new Set<string>();
    if (tx.cardFinal) {
      finals.add(tx.cardFinal);
      byFinal.set(`${tx.cardId ?? ''}|${tx.cardFinal}`, id);
    }
    names.set(id, finals);
  }
  const first = (id: string) => id.split(' ')[0]!;
  const ids = [...names.keys()].sort((a, b) => a.localeCompare(b, 'pt-BR'));
  const people = ids.map((id): CardPerson => ({
    id,
    label: nice(ids.filter(other => first(other) === first(id)).length > 1 ? id : first(id)),
    finals: [...names.get(id)!].sort(),
  }));
  const byId = new Map(people.map(person => [person.id, person]));
  return {
    people,
    personOf: tx => {
      const id = tx.cardHolder ? personId(tx.cardHolder) : tx.cardFinal && byFinal.get(`${tx.cardId ?? ''}|${tx.cardFinal}`);
      return (id && byId.get(id)) || null;
    },
  };
}

/** "Leuzana · Celular"; sem símbolo na fatura, só o nome. null quando não se sabe quem foi. */
export function whoAndHow(tx: Transaction, { personOf }: CardPeople): { label: string; title: string } | null {
  const person = personOf(tx);
  if (!person) return null;
  const way = payWayOf(tx);
  const card = tx.cardFinal ? `, cartão final ${tx.cardFinal}` : '';
  return {
    label: way && way !== 'sem_simbolo' ? `${person.label} · ${PAY_WAYS[way].label}` : person.label,
    title: `Compra de ${person.label}${card}${way ? `. ${PAY_WAYS[way].title}` : ''}`,
  };
}
