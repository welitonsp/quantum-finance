import { CATEGORY_KEYWORDS } from '../../../shared/data/categoryKeywords';
import type { UserCategoryRule } from '../../../hooks/useCategoryRules';
import { batchCategorizeDescriptions } from '../../../utils/aiCategorize';
import { isExpense } from '../../../utils/transactionUtils';
import { categoryFromUserRules, fitsType } from '../../../utils/userCategoryRules';
import type { CategoryTypeLookup } from '../../../utils/categoryDirection';
import type { Transaction } from '../../../shared/types/transaction';
import type { ParsedTransaction } from './importTypes';
import { categoryFromEarlierInstallment } from './installmentCategory';

/** Teto de descrições que a função de IA aceita por pedido. */
const AI_CATEGORY_BATCH = 100;

/** Primeira categoria do dicionário que casa e serve para o tipo da linha. */
function categoryFromKeywords(description: string, fits: (category: string) => boolean): string | undefined {
  const upper = description.toUpperCase();
  return Object.entries(CATEGORY_KEYWORDS)
    .find(([category, keywords]) => fits(category) && keywords.some(keyword => upper.includes(keyword.toUpperCase())))?.[0];
}

/**
 * Preenche a categoria das linhas (altera as próprias linhas). Ordem: parcela
 * anterior da mesma compra (`cardHistory`), regra da pessoa, dicionário, categoria
 * impressa pelo banco e, por último, a IA, que só recebe gastos ainda sem categoria
 * e sem repetir descrição. Nenhuma fonte põe
 * categoria de despesa numa entrada nem de receita numa saída.
 */
export async function categorizeImportRows(
  rows: readonly ParsedTransaction[],
  userRules: readonly UserCategoryRule[],
  ownCategoryNames: string[],
  categoryTypes?: CategoryTypeLookup,
  cardHistory: readonly Transaction[] = [],
): Promise<void> {
  const forAI: ParsedTransaction[] = [];
  const fits = (category: string | undefined, type: string) =>
    category && fitsType(category, type, categoryTypes) ? category : undefined;
  for (const tx of rows) {
    const known = fits(categoryFromEarlierInstallment(tx, cardHistory), tx.type)
      || categoryFromUserRules(tx.description, tx.type, userRules, categoryTypes)
      || categoryFromKeywords(tx.description, category => fitsType(category, tx.type, categoryTypes))
      || fits(tx._bankCategory, tx.type);
    if (known) tx.category = known;
    else if (isExpense(tx.type)) forAI.push(tx);
  }

  const descriptions = [...new Set(forAI.map(tx => tx.description).filter(Boolean))];
  const byDescription: Record<string, string> = {};
  for (let i = 0; i < descriptions.length; i += AI_CATEGORY_BATCH) {
    Object.assign(byDescription, await batchCategorizeDescriptions(descriptions.slice(i, i + AI_CATEGORY_BATCH), ownCategoryNames));
  }
  for (const tx of forAI) {
    const category = fits(byDescription[tx.description], tx.type);
    if (category) { tx.category = category; tx._aiCategorized = true; }
  }
}
