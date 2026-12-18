// Regra de categorização a partir de uma edição (Monarch: "criar regra" depois
// que a pessoa troca a categoria de um lançamento). Puro: não grava nada.
import { normalizeCategoryText, specificPart } from '../../utils/aiCategorize';
import type { Transaction } from '../../shared/types/transaction';
import type { CategoryRule } from '../../hooks/useCategoryRules';

/** Mesmo mínimo das sugestões de regra: palavras curtas casariam com tudo. */
const MIN_KEYWORD_LENGTH = 3;

export interface RuleOffer {
  /** Texto que a regra procura, já na forma que a categorização compara. */
  keyword: string;
  /** Categoria escolhida na edição. */
  category: string;
  /** Descrição como a pessoa vê, para reconhecer o lançamento. */
  example: string;
  /** Lançamento editado (fica fora da lista de parecidos: já foi mudado). */
  editedId: string;
  /** Regra com o mesmo texto que mandava para outra categoria (será trocada). */
  replacesRule?: CategoryRule;
}

type EditInput = Pick<Transaction, 'id' | 'description' | 'category' | 'type'> &
  Partial<Pick<Transaction, 'fromAccountId' | 'toAccountId'>>;

/**
 * Forma do texto da regra, igual à usada para casar regras na categorização
 * (sem números nem pontuação). Os espaços ficam como estão: a categorização
 * compara com a descrição normalizada do mesmo jeito.
 */
export function ruleKeyword(text: string): string {
  return normalizeCategoryText(text);
}

/** Texto bom para regra: não é curto demais nem só palavras de banco ("PIX ENVIADO"). */
export function isUsefulRuleKeyword(text: string): boolean {
  return ruleKeyword(text).length >= MIN_KEYWORD_LENGTH
    && specificPart(text).length >= MIN_KEYWORD_LENGTH;
}

/**
 * Oferta de regra depois de salvar uma edição. Só existe quando a categoria
 * mudou, o lançamento não é transferência e a descrição diz onde foi o gasto.
 * Uma regra igual já gravada (mesmo texto e categoria) dispensa a oferta.
 */
export function ruleOfferFromEdit(
  previous: EditInput,
  saved: Partial<Pick<Transaction, 'description' | 'category'>>,
  rules: readonly CategoryRule[],
): RuleOffer | null {
  const category = (saved.category ?? '').trim();
  if (!category || category === (previous.category ?? '').trim()) return null;
  if (previous.type === 'transferencia' || previous.fromAccountId || previous.toAccountId) return null;

  const description = (saved.description ?? previous.description ?? '').trim();
  if (!isUsefulRuleKeyword(description)) return null;

  const keyword = ruleKeyword(description);
  const sameKeyword = rules.find(rule => ruleKeyword(rule.keyword) === keyword);
  if (sameKeyword && sameKeyword.category === category) return null;

  return {
    keyword,
    category,
    example: description,
    editedId: previous.id,
    ...(sameKeyword ? { replacesRule: sameKeyword } : {}),
  };
}

type SimilarInput = Pick<Transaction, 'id' | 'description' | 'category' | 'type'> &
  Partial<Pick<Transaction, 'isDeleted' | 'fromAccountId' | 'toAccountId'>>;

/**
 * Lançamentos já registrados que a regra pegaria e hoje estão em outra
 * categoria. Transferências e excluídos ficam de fora, como na categorização.
 */
export function similarTransactions<T extends SimilarInput>(
  transactions: readonly T[],
  keyword: string,
  category: string,
  excludeId?: string,
): T[] {
  const kw = ruleKeyword(keyword);
  if (kw.length < MIN_KEYWORD_LENGTH) return [];
  return transactions.filter(tx =>
    !tx.isDeleted
    && tx.id !== excludeId
    && tx.type !== 'transferencia' && !tx.fromAccountId && !tx.toAccountId
    && (tx.category ?? '') !== category
    && Boolean(tx.description)
    && normalizeCategoryText(tx.description).includes(kw));
}
