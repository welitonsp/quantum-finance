// Regras de categoria da pessoa: como casam com a descrição do lançamento. Puro.
import type { UserCategoryRule } from '../hooks/useCategoryRules';
import { isIncome } from './transactionUtils';

/**
 * Forma normalizada usada para casar regras e histórico. Regras do usuário são
 * comparadas com `includes` sobre este texto, então uma palavra-chave só casa
 * se for um trecho desta forma (sem dígitos nem pontuação).
 */
export const normalizeCategoryText = (text: string): string =>
  text
    .toLowerCase()
    .replace(/\d+/g, '')
    .replace(/[^\w\s]/g, '')
    .trim();


/** Categoria que só existe em saída: quem recebe não está pagando fatura. */
const EXPENSE_ONLY_CATEGORY = 'Pagamento de Fatura';

export const fitsType = (category: string, type: string | undefined) =>
  !(type !== undefined && isIncome(type) && category === EXPENSE_ONLY_CATEGORY);

const collapse = (text: string) => text.replace(/\s+/g, ' ').trim();

/**
 * Primeira regra da pessoa que casa com a descrição. Compara com o texto como veio
 * e com a forma normalizada: as regras sugeridas pelo app são gravadas sem números
 * nem pontuação ("ted 102.0001 fulano" vira "ted  fulano"), e o número de espaços
 * que sobra depende dos números do extrato.
 */
export function categoryFromUserRules(
  description: string,
  type: string | undefined,
  userRules: readonly UserCategoryRule[],
): string | undefined {
  const raw = description.toLowerCase();
  const normalized = collapse(normalizeCategoryText(description));
  return userRules.find(rule => fitsType(rule.category, type) && rule.keywords.some(kw => {
    const keyword = kw.toLowerCase();
    return keyword.trim() !== '' && (raw.includes(keyword) || normalized.includes(collapse(keyword)));
  }))?.category;
}
