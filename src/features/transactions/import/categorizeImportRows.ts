import { CATEGORY_KEYWORDS } from '../../../shared/data/categoryKeywords';
import type { AllowedCategory } from '../../../shared/schemas/financialSchemas';
import type { UserCategoryRule } from '../../../hooks/useCategoryRules';
import { batchCategorizeDescriptions } from '../../../utils/aiCategorize';
import { isExpense } from '../../../utils/transactionUtils';
import { categoryFromUserRules, fitsType } from '../../../utils/userCategoryRules';
import type { CategoryTypeLookup } from '../../../utils/categoryDirection';
import type { ParsedTransaction } from './importTypes';

/** Teto de descrições que a função de IA aceita por pedido. */
const AI_CATEGORY_BATCH = 100;

function categoryFromKeywords(description: string): AllowedCategory | undefined {
  const upper = description.toUpperCase();
  for (const [category, keywords] of Object.entries(CATEGORY_KEYWORDS)) {
    if (keywords.some(keyword => upper.includes(keyword.toUpperCase()))) return category as AllowedCategory;
  }
  return undefined;
}

/**
 * Preenche a categoria das linhas (altera as próprias linhas). Ordem: regra da
 * pessoa, dicionário, categoria impressa pelo banco e, por último, a IA, que só
 * recebe gastos ainda sem categoria e sem repetir descrição. Nenhuma fonte põe
 * categoria de despesa numa entrada nem de receita numa saída.
 */
export async function categorizeImportRows(
  rows: readonly ParsedTransaction[],
  userRules: readonly UserCategoryRule[],
  ownCategoryNames: string[],
  categoryTypes?: CategoryTypeLookup,
): Promise<void> {
  const forAI: ParsedTransaction[] = [];
  const fits = (category: string | undefined, type: string) =>
    category && fitsType(category, type, categoryTypes) ? category : undefined;
  for (const tx of rows) {
    const known = categoryFromUserRules(tx.description, tx.type, userRules, categoryTypes)
      || fits(categoryFromKeywords(tx.description), tx.type)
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
