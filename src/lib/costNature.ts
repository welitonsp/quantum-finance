// O que conta como custo fixo e como custo essencial, pelo GRUPO da categoria.
// Antes eram duas listas de nomes antigos («Moradia», «Educação»…). Quem usa as
// subcategorias (Energia, Mensalidade escolar, Financiamento da casa…) ou criou as
// suas ficava com quase nada nessas somas, e a nota de saúde saía melhor do que é.
import { normalizeCategoryName } from '../shared/schemas/categorySchemas';
import { categoryGroupLookup, type CategoryGroup, type CategoryGroupKey } from '../shared/data/categoryCatalog';

export type GroupLookup = (name: string) => CategoryGroup;

const defaultLookup = categoryGroupLookup();
const names = (...list: string[]) => new Set(list.map(normalizeCategoryName));

/** Contas e contratos que se repetem: casa, escola, saúde, assinaturas, financiamento, impostos. */
const FIXED_GROUPS = new Set<CategoryGroupKey>(['casa', 'educacao', 'saude', 'assinaturas', 'financeiro', 'consorcio']);
/** Fixos fora desses grupos, e nomes antigos que não estão no catálogo. */
const FIXED_NAMES = names('IPVA e licenciamento', 'Seguro do veículo', 'Impostos', 'Contas');
/** Do grupo, mas gasto de ocasião. */
const NOT_FIXED = names('Móveis e decoração', 'Manutenção e reparos', 'Farmácia', 'Tarifas Bancárias', 'Saque em dinheiro');

/** O que continua sendo pago se a renda parar: os fixos de sobrevivência e o dia a dia. */
const ESSENTIAL_GROUPS = new Set<CategoryGroupKey>(['casa', 'alimentacao', 'transporte', 'saude', 'educacao', 'financeiro']);
const ESSENTIAL_NAMES = names('Mercado', 'Impostos', 'Contas');
const NOT_ESSENTIAL = names('Restaurantes', 'Delivery', 'Móveis e decoração', 'Tarifas Bancárias', 'Saque em dinheiro');

const matches = (groups: Set<CategoryGroupKey>, extra: Set<string>, except: Set<string>) =>
  (category: string | undefined, groupOf: GroupLookup = defaultLookup): boolean => {
    if (!category) return false;
    const name = normalizeCategoryName(category);
    return !except.has(name) && (extra.has(name) || groups.has(groupOf(category).key));
  };

export const isFixedCost = matches(FIXED_GROUPS, FIXED_NAMES, NOT_FIXED);
export const isEssentialCost = matches(ESSENTIAL_GROUPS, ESSENTIAL_NAMES, NOT_ESSENTIAL);
