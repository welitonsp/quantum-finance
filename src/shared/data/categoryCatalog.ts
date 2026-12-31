// Catálogo de grupos e categorias padrão. Fonte única para:
// - os grupos (pasta com nome, cor e ícone) em que as categorias se organizam;
// - as categorias que já vêm com o app, com tipo (entrada/saída), grupo e ícone.
// O lançamento continua gravando só o nome da categoria (a subcategoria). O grupo
// é calculado pelo nome: categoria padrão pelo catálogo, categoria criada pela
// pessoa pela coluna `group_key` (sem ela, pelo nome, e por fim "Outros").
import { normalizeCategoryName, type CategoryType } from '../schemas/categorySchemas';

export const CATEGORY_GROUP_KEYS = [
  'casa', 'alimentacao', 'transporte', 'saude', 'educacao', 'filhos', 'compras',
  'lazer', 'assinaturas', 'cuidados', 'igreja', 'financeiro', 'mei', 'familia',
  'consorcio', 'cartao', 'salario', 'reembolsos', 'investimentos', 'renda_extra',
  'pessoas', 'deposito', 'outros',
] as const;

export type CategoryGroupKey = typeof CATEGORY_GROUP_KEYS[number];

export interface CategoryGroup {
  key: CategoryGroupKey;
  label: string;
  /** Cor do grupo (hex). As subcategorias padrão usam a mesma cor. */
  color: string;
  icon: string;
  /**
   * Fora do gasto por categoria: a compra no cartão já entrou uma a uma, então
   * somar a fatura de novo dobraria o gasto (como Monarch e Simplifi fazem).
   */
  outOfSpending?: boolean;
}

/** Na ordem em que aparecem: despesas do dia a dia primeiro, receitas depois. */
export const CATEGORY_GROUPS: readonly CategoryGroup[] = [
  { key: 'casa',          label: 'Casa',                 color: '#f59e0b', icon: '🏠' },
  { key: 'alimentacao',   label: 'Comida e bebida',      color: '#f97316', icon: '🛒' },
  { key: 'transporte',    label: 'Transporte e veículo', color: '#3b82f6', icon: '🚗' },
  { key: 'saude',         label: 'Saúde e bem-estar',    color: '#f43f5e', icon: '❤️' },
  { key: 'educacao',      label: 'Educação',             color: '#6366f1', icon: '📚' },
  { key: 'filhos',        label: 'Filhos',               color: '#f472b6', icon: '🧸' },
  { key: 'compras',       label: 'Compras',              color: '#a855f7', icon: '🛍️' },
  { key: 'lazer',         label: 'Lazer e viagem',       color: '#ec4899', icon: '🎉' },
  { key: 'assinaturas',   label: 'Assinaturas',          color: '#8b5cf6', icon: '📱' },
  { key: 'cuidados',      label: 'Cuidados pessoais',    color: '#d946ef', icon: '💇' },
  { key: 'igreja',        label: 'Igreja e doações',     color: '#eab308', icon: '🙏' },
  { key: 'financeiro',    label: 'Financeiro',           color: '#ef4444', icon: '🏦' },
  { key: 'mei',           label: 'MEI',                  color: '#047857', icon: '💼' },
  { key: 'familia',       label: 'Família',              color: '#fb7185', icon: '👨‍👩‍👧' },
  { key: 'consorcio',     label: 'Consórcio',            color: '#0ea5e9', icon: '🤝' },
  { key: 'cartao',        label: 'Pagamento de cartão',  color: '#475569', icon: '💳', outOfSpending: true },
  { key: 'salario',       label: 'Salário',              color: '#10b981', icon: '💰' },
  { key: 'reembolsos',    label: 'Reembolsos',           color: '#0d9488', icon: '↩️' },
  { key: 'investimentos', label: 'Investimentos',        color: '#84cc16', icon: '📈' },
  { key: 'renda_extra',   label: 'Renda extra',          color: '#14b8a6', icon: '🧾' },
  { key: 'pessoas',       label: 'Recebido de pessoas',  color: '#22c55e', icon: '🫱' },
  { key: 'deposito',      label: 'Depósito em dinheiro', color: '#65a30d', icon: '💵' },
  { key: 'outros',        label: 'Outros',               color: '#64748b', icon: '📦' },
];

const GROUP_BY_KEY = new Map<string, CategoryGroup>(CATEGORY_GROUPS.map(group => [group.key, group]));

export const OTHER_GROUP: CategoryGroup = GROUP_BY_KEY.get('outros')!;

export function isCategoryGroupKey(value: unknown): value is CategoryGroupKey {
  return typeof value === 'string' && GROUP_BY_KEY.has(value);
}

export function categoryGroupByKey(key: string | null | undefined): CategoryGroup | undefined {
  return key ? GROUP_BY_KEY.get(key) : undefined;
}

export interface CatalogCategory {
  name: string;
  group: CategoryGroupKey;
  type: CategoryType;
  icon: string;
  /** Explica o que entra quando o nome sozinho não diz (aparece nas Configurações). */
  hint?: string;
}

/**
 * Categorias que já vêm com o app. Os nomes antigos continuam iguais: as
 * regras, a importação, a IA e a fatura do Itaú dependem deles.
 */
export const DEFAULT_CATEGORY_CATALOG: readonly CatalogCategory[] = [
  // Casa
  { name: 'Moradia',             group: 'casa', type: 'saida', icon: '🏠', hint: 'aluguel e gastos gerais da casa' },
  { name: 'Contas da Casa',      group: 'casa', type: 'saida', icon: '💡', hint: 'contas gerais da casa' },
  { name: 'Gás',                 group: 'casa', type: 'saida', icon: '🔥' },
  { name: 'Serviços domésticos', group: 'casa', type: 'saida', icon: '🧹', hint: 'diarista e ajuda em casa' },
  // Comida e bebida
  { name: 'Alimentação',         group: 'alimentacao', type: 'saida', icon: '🛒', hint: 'mercado, açougue e hortifrúti' },
  { name: 'Restaurantes',        group: 'alimentacao', type: 'saida', icon: '🍽️' },
  { name: 'Padaria e lanches',   group: 'alimentacao', type: 'saida', icon: '🥐' },
  { name: 'Delivery',            group: 'alimentacao', type: 'saida', icon: '🛵' },
  // Transporte e veículo
  { name: 'Transporte',              group: 'transporte', type: 'saida', icon: '🚗', hint: 'geral' },
  { name: 'Combustível',             group: 'transporte', type: 'saida', icon: '⛽' },
  { name: 'Manutenção do veículo',   group: 'transporte', type: 'saida', icon: '🔧' },
  { name: 'IPVA e licenciamento',    group: 'transporte', type: 'saida', icon: '📄' },
  { name: 'Seguro do veículo',       group: 'transporte', type: 'saida', icon: '🛡️' },
  { name: 'Estacionamento e pedágio', group: 'transporte', type: 'saida', icon: '🅿️' },
  { name: 'Transporte por app',      group: 'transporte', type: 'saida', icon: '🚕' },
  // Saúde e bem-estar
  { name: 'Saúde',                   group: 'saude', type: 'saida', icon: '❤️', hint: 'geral' },
  { name: 'Farmácia',                group: 'saude', type: 'saida', icon: '💊' },
  { name: 'Consultas e exames',      group: 'saude', type: 'saida', icon: '🩺' },
  { name: 'Fisioterapia e terapias', group: 'saude', type: 'saida', icon: '🧘' },
  { name: 'Dentista',                group: 'saude', type: 'saida', icon: '🦷' },
  { name: 'Academia e esporte',      group: 'saude', type: 'saida', icon: '🏋️' },
  // Educação
  { name: 'Educação',            group: 'educacao', type: 'saida', icon: '📚', hint: 'geral' },
  { name: 'Mensalidade escolar', group: 'educacao', type: 'saida', icon: '🏫' },
  { name: 'Material escolar',    group: 'educacao', type: 'saida', icon: '✏️', hint: 'material, papelaria e uniforme' },
  { name: 'Cursos e livros',     group: 'educacao', type: 'saida', icon: '🎓' },
  // Filhos
  { name: 'Filhos',              group: 'filhos', type: 'saida', icon: '🧸', hint: 'geral' },
  { name: 'Atividades infantis', group: 'filhos', type: 'saida', icon: '🤸' },
  { name: 'Brinquedos',          group: 'filhos', type: 'saida', icon: '🪀' },
  // Compras
  { name: 'Vestuário',           group: 'compras', type: 'saida', icon: '👗', hint: 'roupas e calçados' },
  { name: 'Utilidades do lar',   group: 'compras', type: 'saida', icon: '🧺' },
  // Lazer e viagem
  { name: 'Lazer',               group: 'lazer', type: 'saida', icon: '🎮', hint: 'passeios e diversão' },
  { name: 'Viagem',              group: 'lazer', type: 'saida', icon: '✈️' },
  { name: 'Ingressos e eventos', group: 'lazer', type: 'saida', icon: '🎟️' },
  { name: 'Pets',                group: 'lazer', type: 'saida', icon: '🐾' },
  // Assinaturas
  { name: 'Assinaturas',         group: 'assinaturas', type: 'saida', icon: '📱', hint: 'geral' },
  { name: 'Streaming',           group: 'assinaturas', type: 'saida', icon: '📺' },
  { name: 'Apps e nuvem',        group: 'assinaturas', type: 'saida', icon: '☁️' },
  // Cuidados pessoais
  { name: 'Cuidados Pessoais',   group: 'cuidados', type: 'saida', icon: '💇', hint: 'cosméticos e perfumaria' },
  { name: 'Barbearia e salão',   group: 'cuidados', type: 'saida', icon: '💈' },
  // Igreja e doações
  { name: 'Presentes/Doações',   group: 'igreja', type: 'saida', icon: '🎁' },
  // Financeiro
  { name: 'Financiamentos',      group: 'financeiro', type: 'saida', icon: '🏘️', hint: 'parcela da casa ou do carro' },
  { name: 'Empréstimos',         group: 'financeiro', type: 'saida', icon: '🤝' },
  { name: 'Tarifas Bancárias',   group: 'financeiro', type: 'saida', icon: '🏦', hint: 'tarifas, juros e IOF' },
  { name: 'Impostos/Taxas',      group: 'financeiro', type: 'saida', icon: '📋' },
  { name: 'Seguros',             group: 'financeiro', type: 'saida', icon: '🛡️' },
  { name: 'Saque em dinheiro',   group: 'financeiro', type: 'saida', icon: '🏧' },
  // MEI
  { name: 'Custos do negócio',   group: 'mei', type: 'saida', icon: '🧾' },
  // Família
  { name: 'Repasse para a casa', group: 'familia', type: 'saida', icon: '🏡' },
  { name: 'Ajuda a parentes',    group: 'familia', type: 'saida', icon: '🤲' },
  // Pagamento de cartão
  { name: 'Pagamento de Fatura', group: 'cartao', type: 'saida', icon: '💳', hint: 'geral' },
  { name: 'Fatura Itaú',         group: 'cartao', type: 'saida', icon: '💳' },
  // Salário
  { name: 'Salário',             group: 'salario', type: 'entrada', icon: '💰' },
  { name: '13º Salário',         group: 'salario', type: 'entrada', icon: '🎄' },
  { name: 'Férias',              group: 'salario', type: 'entrada', icon: '🏖️' },
  // Reembolsos
  { name: 'Reembolso',           group: 'reembolsos', type: 'entrada', icon: '↩️' },
  { name: 'Estorno de compra',   group: 'reembolsos', type: 'entrada', icon: '🔁' },
  // Investimentos: aplicação sai da conta e resgate volta, então vale para os dois lados.
  { name: 'Investimento',        group: 'investimentos', type: 'ambos', icon: '📈', hint: 'aplicação e resgate' },
  { name: 'Rendimento de aplicação', group: 'investimentos', type: 'entrada', icon: '🌱' },
  // Renda extra
  { name: 'Freelance',           group: 'renda_extra', type: 'entrada', icon: '💼' },
  { name: 'Vendas',              group: 'renda_extra', type: 'entrada', icon: '🏷️' },
  { name: 'Aluguel Recebido',    group: 'renda_extra', type: 'entrada', icon: '🏘️' },
  // Recebido de pessoas
  { name: 'Recebido de familiares', group: 'pessoas', type: 'entrada', icon: '👨‍👩‍👧' },
  { name: 'Recebido de amigos',  group: 'pessoas', type: 'entrada', icon: '🤝' },
  // Depósito em dinheiro
  { name: 'Depósito em dinheiro', group: 'deposito', type: 'entrada', icon: '💵' },
  // Outros
  { name: 'Diversos',            group: 'outros', type: 'ambos', icon: '📦' },
  { name: 'Outros',              group: 'outros', type: 'ambos', icon: '•' },
  { name: 'Importado',           group: 'outros', type: 'ambos', icon: '•' },
  { name: 'Outras entradas',     group: 'outros', type: 'entrada', icon: '📥' },
];

const CATALOG_BY_NAME = new Map<string, CatalogCategory>(
  DEFAULT_CATEGORY_CATALOG.map(category => [normalizeCategoryName(category.name), category]),
);

export function catalogCategory(name: string): CatalogCategory | undefined {
  return CATALOG_BY_NAME.get(normalizeCategoryName(name));
}

/** O mínimo de uma categoria para saber o grupo dela. */
export interface GroupedCategoryLike {
  name: string;
  groupKey?: string | undefined;
}

/**
 * Grupo de uma categoria: o escolhido pela pessoa, senão o do catálogo, senão
 * "Outros". Nome sem categoria conhecida (texto antigo) também cai em "Outros".
 */
export function groupOfCategory(category: GroupedCategoryLike): CategoryGroup {
  return categoryGroupByKey(category.groupKey)
    ?? categoryGroupByKey(catalogCategory(category.name)?.group)
    ?? OTHER_GROUP;
}

/** Devolve o grupo pelo nome gravado no lançamento, usando a lista da pessoa. */
export function categoryGroupLookup(
  categories: ReadonlyArray<GroupedCategoryLike> = [],
): (name: string) => CategoryGroup {
  const byName = new Map<string, CategoryGroup>();
  for (const category of categories) byName.set(normalizeCategoryName(category.name), groupOfCategory(category));
  return name => byName.get(normalizeCategoryName(name)) ?? groupOfCategory({ name });
}

export interface CategoryGroupSection<T> {
  group: CategoryGroup;
  items: T[];
}

/** Separa as categorias por grupo, na ordem do catálogo; dentro do grupo, a ordem recebida. */
export function sectionsByGroup<T extends GroupedCategoryLike>(categories: readonly T[]): CategoryGroupSection<T>[] {
  const buckets = new Map<CategoryGroupKey, T[]>();
  for (const category of categories) {
    const key = groupOfCategory(category).key;
    const bucket = buckets.get(key);
    if (bucket) bucket.push(category);
    else buckets.set(key, [category]);
  }
  return CATEGORY_GROUPS
    .filter(group => buckets.has(group.key))
    .map(group => ({ group, items: buckets.get(group.key)! }));
}

/** Cor neutra usada quando a categoria foi criada sem escolher cor. */
export const NEUTRAL_CATEGORY_COLOR = '#64748b';

/**
 * Cor de exibição: a escolhida pela pessoa ou, se ficou a neutra, a do grupo.
 * Assim nenhuma categoria aparece cinza só porque foi criada sem cor.
 */
export function displayColorOf(category: GroupedCategoryLike & { color?: string | undefined }): string {
  const own = category.color?.trim().toLowerCase();
  if (own && own !== NEUTRAL_CATEGORY_COLOR && /^#[0-9a-f]{6}$/.test(own)) return own;
  return groupOfCategory(category).color;
}

/** Ícone de exibição: o da categoria, senão o do catálogo, senão o do grupo. */
export function displayIconOf(category: GroupedCategoryLike & { icon?: string | undefined }): string {
  const own = category.icon?.trim();
  if (own && own !== '•') return own;
  return catalogCategory(category.name)?.icon ?? groupOfCategory(category).icon;
}

/**
 * Fundo e borda de um chip na cor dada (hex #rrggbb). O texto fica na cor do
 * tema: cinza-escuro ou azul-escuro como texto não teria contraste no fundo escuro.
 */
export function categoryChipStyle(hex: string): { backgroundColor: string; borderColor: string } {
  return { backgroundColor: `${hex}26`, borderColor: `${hex}66` };
}

/** Fica fora do gasto por categoria? (grupo Pagamento de cartão.) */
export function isOutOfSpending(
  name: string,
  lookup: (name: string) => CategoryGroup = n => groupOfCategory({ name: n }),
): boolean {
  return lookup(name).outOfSpending === true;
}

export interface NamedValue {
  name: string;
  value: number;
}

/** Soma os valores por grupo (nome do grupo com ícone), maior primeiro, na cor do grupo. */
export function sumByGroup<T extends NamedValue>(
  points: readonly T[],
  lookup: (name: string) => CategoryGroup,
): Array<{ name: string; value: number; color: string; groupKey: CategoryGroupKey }> {
  const totals = new Map<CategoryGroupKey, number>();
  for (const point of points) {
    const group = lookup(point.name);
    if (group.outOfSpending) continue;
    // Centavos inteiros para não acumular erro de ponto flutuante.
    totals.set(group.key, (totals.get(group.key) ?? 0) + Math.round(point.value * 100));
  }
  return [...totals.entries()]
    .filter(([, cents]) => cents > 0)
    .map(([key, cents]) => {
      const group = categoryGroupByKey(key) ?? OTHER_GROUP;
      return { name: `${group.icon} ${group.label}`, value: cents / 100, color: group.color, groupKey: key };
    })
    .sort((a, b) => b.value - a.value);
}
