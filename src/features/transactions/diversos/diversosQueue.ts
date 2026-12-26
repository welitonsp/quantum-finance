// Fila de revisão do que caiu em Diversos (Monarch: "transações para revisar";
// Copilot: revisão por comerciante). Agrupa por pagador, do maior valor para o
// menor, para que um toque arrume todos os lançamentos do mesmo pagador e crie
// a regra para os próximos. Puro: não grava nada.
import type { Transaction } from '../../../shared/types/transaction';
import type { UserCategoryRule } from '../../../hooks/useCategoryRules';
import { FALLBACK_CATEGORY, categorizeTransaction, normalizeCategoryText } from '../../../utils/aiCategorize';
import type { CategoryTypeLookup } from '../../../utils/categoryDirection';
import { getTransactionAbsCentavos, isIncome, isTransfer } from '../../../utils/transactionUtils';
import { clampRuleKeyword, isUsefulRuleKeyword, ruleKeyword } from '../ruleFromEdit';

export type DiversosDirection = 'out' | 'in';

export interface DiversosGroup {
  /** Identidade estável do grupo na tela (sentido + texto normalizado). */
  key: string;
  /** Texto da regra a gravar; vazio quando a descrição é genérica demais. */
  keyword: string;
  /** Descrição como a pessoa vê, do lançamento mais recente. */
  example: string;
  direction: DiversosDirection;
  /** Tipo do lançamento mais recente, para escolher categorias que servem. */
  type: string;
  ids: string[];
  totalCents: number;
  lastDate: string;
  /** Só cria regra quando a descrição diz onde foi o gasto ("PIX ENVIADO" não diz). */
  canCreateRule: boolean;
  /** Categoria provável: regra, histórico do mesmo pagador ou dicionário. */
  suggestedCategory?: string;
}

export interface DiversosQueue {
  groups: DiversosGroup[];
  /** Saídas em Diversos (soma em centavos), para o resumo do topo. */
  outCents: number;
  /** Lançamentos em Diversos considerados na fila. */
  count: number;
}

type QueueInput = Pick<Transaction, 'id' | 'description' | 'category' | 'type' | 'date' | 'value_cents' | 'value' | 'schemaVersion'> &
  Partial<Pick<Transaction, 'isDeleted' | 'deletedAt' | 'fromAccountId' | 'toAccountId'>>;

interface Options {
  userRules?: UserCategoryRule[];
  /** Nomes das categorias da pessoa: a sugestão só vale se existir entre elas. */
  categoryNames?: readonly string[];
  /** Tipo das categorias da pessoa: a sugestão só usa categoria do mesmo lado. */
  categoryTypes?: CategoryTypeLookup;
}

export function isInDiversos(category: string | undefined): boolean {
  const value = (category ?? '').trim();
  return value === '' || value === FALLBACK_CATEGORY;
}

/**
 * Monta a fila. Ficam de fora transferências entre contas próprias e
 * lançamentos excluídos. Ordem: maior total primeiro; empate, o mais recente.
 */
export function diversosQueue(transactions: readonly QueueInput[], options: Options = {}): DiversosQueue {
  const { userRules = [], categoryNames, categoryTypes } = options;
  const allowed = categoryNames ? new Set(categoryNames) : undefined;

  const groups = new Map<string, DiversosGroup>();
  const history: Transaction[] = [];
  let outCents = 0;
  let count = 0;

  for (const tx of transactions) {
    if (tx.isDeleted || tx.deletedAt) continue;
    if (isTransfer(tx.type) || tx.fromAccountId || tx.toAccountId) continue;
    if (!isInDiversos(tx.category)) {
      history.push(tx as Transaction);
      continue;
    }
    const description = (tx.description ?? '').trim();
    if (!description) continue;

    const direction: DiversosDirection = isIncome(tx.type) ? 'in' : 'out';
    const normalized = ruleKeyword(description);
    const text = normalized || description.toLowerCase();
    const key = `${direction}|${text}`;
    const cents = getTransactionAbsCentavos(tx) as number;

    count += 1;
    if (direction === 'out') outCents += cents;

    let group = groups.get(key);
    if (!group) {
      const canCreateRule = isUsefulRuleKeyword(description);
      group = {
        key,
        keyword: canCreateRule ? clampRuleKeyword(normalized) : '',
        example: description,
        direction,
        type: tx.type,
        ids: [],
        totalCents: 0,
        lastDate: tx.date ?? '',
        canCreateRule,
      };
      groups.set(key, group);
    }
    group.ids.push(tx.id);
    group.totalCents += cents;
    if ((tx.date ?? '') > group.lastDate) {
      group.lastDate = tx.date ?? '';
      group.example = description;
      group.type = tx.type;
    }
  }

  const list = [...groups.values()];
  for (const group of list) {
    const guess = categorizeTransaction(group.example, history, userRules, group.type, categoryTypes);
    if (guess && guess !== FALLBACK_CATEGORY && (!allowed || allowed.has(guess))) {
      group.suggestedCategory = guess;
    }
  }

  list.sort((a, b) =>
    b.totalCents - a.totalCents || b.lastDate.localeCompare(a.lastDate) || a.key.localeCompare(b.key));

  return { groups: list, outCents, count };
}

/** Texto já normalizado de uma regra existente, para comparar com o do grupo. */
export function sameRuleKeyword(a: string, b: string): boolean {
  return normalizeCategoryText(a) === normalizeCategoryText(b);
}
