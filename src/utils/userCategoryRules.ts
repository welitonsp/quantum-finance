// Regras de categoria da pessoa: como casam com a descrição do lançamento. Puro.
import type { UserCategoryRule } from '../hooks/useCategoryRules';
import { categoryFitsType, type CategoryTypeLookup } from './categoryDirection';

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


/**
 * A categoria cabe no tipo do lançamento: entrada só com categoria de receita,
 * saída só com categoria de despesa. Sem `lookup`, usa o tipo das categorias padrão.
 */
export const fitsType = (category: string, type: string | undefined, lookup?: CategoryTypeLookup) =>
  categoryFitsType(category, type, lookup);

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
  lookup?: CategoryTypeLookup,
): string | undefined {
  const raw = description.toLowerCase();
  const normalized = collapse(normalizeCategoryText(description));
  return userRules.find(rule => fitsType(rule.category, type, lookup) && rule.keywords.some(kw => {
    const keyword = kw.toLowerCase();
    return keyword.trim() !== '' && (raw.includes(keyword) || normalized.includes(collapse(keyword)));
  }))?.category;
}
