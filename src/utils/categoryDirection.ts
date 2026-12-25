// Trava de categoria por tipo: uma entrada só recebe categoria de receita e uma
// saída só recebe categoria de despesa. "ambos" (Diversos, Outros, Importado)
// serve para os dois lados. Puro: as telas e a classificação automática usam
// só estas funções para decidir o que aparece e o que pode ser gravado.
import { normalizeCategoryName, type CategoryType } from '../shared/schemas/categorySchemas';
import { isIncome } from './transactionUtils';

/** Lado do lançamento. Transferência e pagamento contam como saída. */
export type Direction = 'entrada' | 'saida';

/** Tipo das categorias que já vêm com o app. Nome fora da lista vale para os dois lados. */
export const DEFAULT_CATEGORY_TYPES: Readonly<Record<string, CategoryType>> = {
  'Alimentação': 'saida',
  'Restaurantes': 'saida',
  'Transporte': 'saida',
  'Moradia': 'saida',
  'Contas da Casa': 'saida',
  'Saúde': 'saida',
  'Educação': 'saida',
  'Assinaturas': 'saida',
  'Impostos/Taxas': 'saida',
  'Tarifas Bancárias': 'saida',
  'Seguros': 'saida',
  'Cuidados Pessoais': 'saida',
  'Filhos': 'saida',
  'Pets': 'saida',
  'Lazer': 'saida',
  'Viagem': 'saida',
  'Vestuário': 'saida',
  'Presentes/Doações': 'saida',
  'Pagamento de Fatura': 'saida',
  'Salário': 'entrada',
  '13º Salário': 'entrada',
  'Freelance': 'entrada',
  'Investimento': 'entrada',
  'Aluguel Recebido': 'entrada',
  'Reembolso': 'entrada',
  'Diversos': 'ambos',
  'Outros': 'ambos',
  'Importado': 'ambos',
};

export const directionOf = (type: string | undefined): Direction =>
  type !== undefined && isIncome(type) ? 'entrada' : 'saida';

/** Categoria sem tipo conhecido (nome antigo, texto livre) vale para os dois lados. */
export const fitsDirection = (categoryType: CategoryType | undefined, direction: Direction): boolean =>
  categoryType === undefined || categoryType === 'ambos' || categoryType === direction;

/** Devolve o tipo de uma categoria pelo nome, ou undefined se o nome não é conhecido. */
export type CategoryTypeLookup = (name: string) => CategoryType | undefined;

interface TypedCategory {
  name: string;
  type: CategoryType;
  isActive?: boolean;
}

/** Tipos das categorias padrão, sobrepostos pelos das categorias da pessoa. */
export function categoryTypeLookup(categories: ReadonlyArray<TypedCategory> = []): CategoryTypeLookup {
  const byName = new Map<string, CategoryType>();
  for (const [name, type] of Object.entries(DEFAULT_CATEGORY_TYPES)) byName.set(normalizeCategoryName(name), type);
  for (const category of categories) byName.set(normalizeCategoryName(category.name), category.type);
  return name => byName.get(normalizeCategoryName(name));
}

/** Só as categorias padrão, para quem não tem a lista da pessoa à mão. */
export const defaultCategoryType: CategoryTypeLookup = categoryTypeLookup();

/** A categoria cabe no lançamento deste tipo? Sem tipo de lançamento, cabe. */
export function categoryFitsType(
  category: string,
  transactionType: string | undefined,
  lookup: CategoryTypeLookup = defaultCategoryType,
): boolean {
  return transactionType === undefined || fitsDirection(lookup(category), directionOf(transactionType));
}

/**
 * Categorias ativas que servem para todos os lados pedidos. Uma seleção com
 * entradas e saídas só aceita as categorias que valem para os dois lados.
 */
export function categoriesForDirections<T extends TypedCategory>(
  categories: readonly T[],
  directions: Iterable<Direction>,
): T[] {
  const wanted = [...new Set(directions)];
  return categories.filter(category =>
    category.isActive !== false && wanted.every(direction => fitsDirection(category.type, direction)));
}

/** "despesa" ou "receita", para as mensagens. */
export const directionLabel = (direction: Direction): string => direction === 'entrada' ? 'receita' : 'despesa';
