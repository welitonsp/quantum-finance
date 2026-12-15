/**
 * Quantum Product Intelligence — identidade local e conservadora.
 *
 * Inspirado nas regras e na canonização do sistema-gestao-compras do próprio
 * projeto. Família semântica NÃO equivale à identidade comercial/SKU.
 * Sem I/O, IA externa, mutação de descrições fiscais ou cálculo de preço.
 */
import Decimal from 'decimal.js';

export const PRODUCT_CATEGORIES = [
  'Mercearia', 'Hortifruti', 'Carnes e peixes', 'Frios e laticínios',
  'Padaria', 'Bebidas', 'Limpeza', 'Higiene e beleza', 'Pet', 'Farmácia', 'Não classificado',
] as const;
export type ProductCategory = (typeof PRODUCT_CATEGORIES)[number];

export interface ProductIdentityInput {
  description: string;
  gtin?: string | null;
  issuerCnpj?: string | null;
  fiscalCode?: string | null;
  commercialUnit?: string | null;
}

export interface ProductPackage {
  baseQuantity: number;
  unit: 'g' | 'mL';
}

export interface ProductIdentity {
  /** Original imutável e derivação exclusiva para consulta/classificação. */
  originalDescription: string;
  normalizedDescription: string;
  category: ProductCategory;
  family: string | null;
  familyKey: string | null;
  source: 'rule' | 'review' | 'confirmed';
  ruleId: string | null;
  package: ProductPackage | null;
  riceType: '1' | '2' | '3' | null;
  ricePreparation: 'branco' | 'integral' | 'parboilizado' | 'arbóreo' | null;
  gtin: string | null;
  issuerCnpj: string | null;
  fiscalCode: string | null;
  commercialUnit: string | null;
}

interface FamilyRule {
  id: string;
  family: string;
  category: ProductCategory;
  pattern: RegExp;
}

// Prioridade: compostos antes de alimentos-base. Correspondência por
// palavras inteiras evita, por exemplo, "arrozal" virar arroz.
const RULES: readonly FamilyRule[] = [
  { id: 'tomato-sauce', family: 'Molho de tomate', category: 'Mercearia', pattern: /\b(?:molho|extrato)\s+(?:de\s+)?tomate\b/ },
  { id: 'coconut-milk', family: 'Leite de coco', category: 'Mercearia', pattern: /\bleite\s+de\s+coco\b/ },
  { id: 'medicine', family: 'Medicamento', category: 'Farmácia', pattern: /\bmedicamentos?\b/ },
  { id: 'rice-flour', family: 'Farinha de arroz', category: 'Mercearia', pattern: /\bfarinha\s+(?:de\s+)?arroz\b/ },
  { id: 'biscuit', family: 'Biscoito', category: 'Mercearia', pattern: /\b(?:biscoitos?|bolachas?)\b/ },
  { id: 'rice', family: 'Arroz', category: 'Mercearia', pattern: /\barroz\b/ },
  { id: 'beans', family: 'Feijão', category: 'Mercearia', pattern: /\bfeij(?:ao|oes)\b/ },
  { id: 'pasta', family: 'Macarrão', category: 'Mercearia', pattern: /\b(?:macarrao|espaguete|talharim|penne)\b/ },
  { id: 'coffee', family: 'Café', category: 'Mercearia', pattern: /\bcafe\b/ },
  { id: 'sugar', family: 'Açúcar', category: 'Mercearia', pattern: /\bacucar\b/ },
  { id: 'flour', family: 'Farinha', category: 'Mercearia', pattern: /\bfarinha\b/ },
  { id: 'oil', family: 'Óleo culinário', category: 'Mercearia', pattern: /\b(?:oleo\s+(?:de\s+)?(?:soja|milho|girassol|canola)|azeite)\b/ },
  { id: 'condensed-milk', family: 'Leite condensado', category: 'Frios e laticínios', pattern: /\bleite\s+condensad[oa]\b/ },
  { id: 'powdered-milk', family: 'Leite em pó', category: 'Frios e laticínios', pattern: /\bleite\s+(?:em\s+)?po\b/ },
  { id: 'milk', family: 'Leite', category: 'Frios e laticínios', pattern: /\bleite\b/ },
  { id: 'cheese', family: 'Queijo', category: 'Frios e laticínios', pattern: /\b(?:queijo|mucarela|mussarela|mu[cç]arela)\b/ },
  { id: 'yogurt', family: 'Iogurte', category: 'Frios e laticínios', pattern: /\biogurte\b/ },
  { id: 'bread', family: 'Pão', category: 'Padaria', pattern: /\b(?:pao|paes)\b/ },
  { id: 'tomato', family: 'Tomate', category: 'Hortifruti', pattern: /\btomates?\b/ },
  { id: 'banana', family: 'Banana', category: 'Hortifruti', pattern: /\bbananas?\b/ },
  { id: 'potato', family: 'Batata', category: 'Hortifruti', pattern: /\bbatatas?\b/ },
  { id: 'onion', family: 'Cebola', category: 'Hortifruti', pattern: /\bcebolas?\b/ },
  { id: 'chicken', family: 'Frango', category: 'Carnes e peixes', pattern: /\bfrango\b/ },
  { id: 'beef', family: 'Carne bovina', category: 'Carnes e peixes', pattern: /\b(?:carne\s+bovina|patinho|alcatra|acem|picanha)\b/ },
  { id: 'fish', family: 'Peixe', category: 'Carnes e peixes', pattern: /\b(?:peixe|tilapia|salmao|sardinha)\b/ },
  { id: 'softdrink', family: 'Refrigerante', category: 'Bebidas', pattern: /\b(?:refrigerante|coca\s+cola|guarana)\b/ },
  { id: 'water', family: 'Água mineral', category: 'Bebidas', pattern: /\bagua\s+mineral\b/ },
  { id: 'juice', family: 'Suco', category: 'Bebidas', pattern: /\bsuco\b/ },
  { id: 'detergent', family: 'Detergente', category: 'Limpeza', pattern: /\bdetergente\b/ },
  { id: 'laundry-soap', family: 'Sabão para roupa', category: 'Limpeza', pattern: /\bsabao\s+(?:em\s+po|em\s+barra|liquido|em\s+liquido)\b/ },
  { id: 'softener', family: 'Amaciante', category: 'Limpeza', pattern: /\bamaciante\b/ },
  { id: 'bleach', family: 'Água sanitária', category: 'Limpeza', pattern: /\bagua\s+sanitaria\b/ },
  { id: 'toilet-paper', family: 'Papel higiênico', category: 'Higiene e beleza', pattern: /\bpapel\s+higienico\b/ },
  { id: 'toothpaste', family: 'Creme dental', category: 'Higiene e beleza', pattern: /\b(?:creme\s+dental|pasta\s+de\s+dente)\b/ },
  { id: 'shampoo', family: 'Shampoo', category: 'Higiene e beleza', pattern: /\bshampoo\b/ },
  { id: 'soap', family: 'Sabonete', category: 'Higiene e beleza', pattern: /\bsabonete\b/ },
  { id: 'pet-food', family: 'Ração', category: 'Pet', pattern: /\bracao\b/ },
];

/** Identidade da família pelo rótulo canônico, não pelas palavras da descrição fiscal. */
export function findCanonicalFamilyKey(family: string, category: ProductCategory): string | null {
  const key = normalizeProductDescription(family);
  return RULES.find(rule => rule.category === category && normalizeProductDescription(rule.family) === key)?.id ?? null;
}

export function normalizeProductDescription(value: string): string {
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\btp\s*([123])\b/g, 'tipo $1')
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:kgs?|quilos?|kilos?)\b/g, '$1 kg')
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:gr|gramas?)\b/g, '$1 g')
    .replace(/\b(\d+(?:[.,]\d+)?)\s*(?:lt|lts|litros?)\b/g, '$1 l')
    .replace(/(\d+(?:[.,]\d+)?)\s*(kg|ml|g|l)\b/g, '$1 $2')
    .replace(/[^a-z0-9.,\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Só aceita embalagem inequívoca; não confunde peso fiscal comprado com
 * tamanho de embalagem, nem tenta adivinhar o total de multipacks. */
export function readProductPackage(description: string): ProductPackage | null {
  const raw = description.normalize('NFKD').toLowerCase();
  if (/\d\s*[x×]\s*\d|\bc\s*\/\s*\d|\bcom\s+\d+\s*(?:un|unid|pct|cx)\b/i.test(raw)) return null;
  const normalized = normalizeProductDescription(description);
  const matches = [...normalized.matchAll(/\b(\d+(?:[.,]\d+)?)\s*(kg|g|ml|l)\b/g)];
  if (matches.length !== 1) return null;
  const [, quantity, unit] = matches[0]!;
  if (!quantity || !unit) return null;
  try {
    const baseQuantity = new Decimal(quantity.replace(',', '.')).times(unit === 'kg' || unit === 'l' ? 1000 : 1);
    if (!baseQuantity.isInteger() || !baseQuantity.gt(0) || baseQuantity.gt(100_000_000)) return null;
    return { baseQuantity: baseQuantity.toNumber(), unit: unit === 'kg' || unit === 'g' ? 'g' : 'mL' };
  } catch {
    return null;
  }
}

/** GTIN 8/12/13/14 com dígito verificador; padronizado em 14 dígitos.
 * Não se inventa GTIN a partir de código interno, texto ou hash. */
export function validGtin(value: string | null | undefined): string | null {
  const digits = value?.trim() ?? '';
  if (!/^(?:\d{8}|\d{12}|\d{13}|\d{14})$/.test(digits) || /^0+$/.test(digits)) return null;
  let sum = 0;
  let weight = 3;
  for (let i = digits.length - 2; i >= 0; i--) {
    sum += Number(digits[i]) * weight;
    weight = weight === 3 ? 1 : 3;
  }
  const expected = (10 - sum % 10) % 10;
  return expected === Number(digits[digits.length - 1]) ? digits.padStart(14, '0') : null;
}

export function classifyProduct(input: ProductIdentityInput): ProductIdentity {
  const normalized = normalizeProductDescription(input.description);
  // O primeiro termo de produto é preferido a um ingrediente/atributo
  // posterior. Empates usam a ordem da regra específica (compostos antes
  // de alimentos-base). Não transforma uma palavra isolada em SKU.
  let rule: FamilyRule | undefined;
  let earliest = Number.POSITIVE_INFINITY;
  for (const candidate of RULES) {
    const match = candidate.pattern.exec(normalized);
    if (match && match.index < earliest) {
      rule = candidate;
      earliest = match.index;
    }
  }
  const rice = rule?.id === 'rice';
  const riceTypeMatch = rice ? /\btipo\s*([123])\b/.exec(normalized)?.[1] : undefined;
  const prep = rice
    ? ['branco', 'integral', 'parboilizado', 'arboreo'].filter(kind => new RegExp('\\b' + kind + '\\b').test(normalized))
    : [];
  const ricePreparation = prep.length === 1
    ? (prep[0] === 'arboreo' ? 'arbóreo' : prep[0] as 'branco' | 'integral' | 'parboilizado')
    : null;
  const cnpj = input.issuerCnpj?.replace(/\D/g, '') ?? '';
  const localCode = input.fiscalCode?.trim() ?? '';
  return {
    originalDescription: input.description,
    normalizedDescription: normalized,
    category: rule?.category ?? 'Não classificado',
    family: rule?.family ?? null,
    familyKey: rule?.id ?? null,
    source: rule ? 'rule' : 'review',
    ruleId: rule?.id ?? null,
    package: readProductPackage(input.description),
    riceType: riceTypeMatch === '1' || riceTypeMatch === '2' || riceTypeMatch === '3' ? riceTypeMatch : null,
    ricePreparation,
    gtin: validGtin(input.gtin),
    issuerCnpj: /^\d{14}$/.test(cnpj) ? cnpj : null,
    fiscalCode: localCode && localCode.length <= 60 ? localCode : null,
    commercialUnit: input.commercialUnit?.trim().toLowerCase() || null,
  };
}

export type ProductMatchKind = 'same_gtin' | 'same_merchant_code' | 'family_only' | 'variant_conflict' | 'different_family' | 'review';
export interface ProductMatch {
  kind: ProductMatchKind;
  reason: string;
  /** Nunca autoriza fusão, edição de histórico ou comparação automática de preços. */
  requiresReview: true;
}

/** Avalia sinais fortes e família semântica, sem fundir registros fiscais. */
export function assessProductMatch(left: ProductIdentity, right: ProductIdentity): ProductMatch {
  const result = (kind: ProductMatchKind, reason: string): ProductMatch => ({ kind, reason, requiresReview: true });
  if (left.familyKey && right.familyKey && left.familyKey !== right.familyKey) {
    return result('different_family', 'Famílias de produtos diferentes.');
  }
  const conflict = (left.package !== null && right.package !== null &&
      (left.package.unit !== right.package.unit || left.package.baseQuantity !== right.package.baseQuantity)) ||
    (left.riceType !== null && right.riceType !== null && left.riceType !== right.riceType) ||
    (left.ricePreparation !== null && right.ricePreparation !== null && left.ricePreparation !== right.ricePreparation);
  if (conflict) return result('variant_conflict', 'Tipo, preparo ou embalagem declarada diverge.');
  if (left.gtin && right.gtin) {
    if (left.gtin === right.gtin) return result('same_gtin', 'GTIN válido coincidente; revisar os demais atributos.');
    return result(left.familyKey && left.familyKey === right.familyKey ? 'family_only' : 'review', 'GTINs distintos; não são prova do mesmo SKU.');
  }
  if (left.issuerCnpj && left.issuerCnpj === right.issuerCnpj &&
      left.fiscalCode && left.fiscalCode === right.fiscalCode) {
    return result('same_merchant_code', 'Código coincide no mesmo emitente; revisar identidade.');
  }
  if (left.familyKey && left.familyKey === right.familyKey) {
    return result('family_only', 'Mesma família; marca e variante comercial não confirmadas.');
  }
  return result('review', 'Informação insuficiente para identificar produto.');
}

export interface ProductFamilySummary {
  key: string;
  family: string;
  category: ProductCategory;
  observationCount: number;
  descriptions: string[];
  needsReview: boolean;
}

/** Agrupa apenas para visão de catálogo; cada observação permanece intacta.
 * Desconhecidos não são fundidos num único produto "Outros". */
export function summarizeProductFamilies(observations: readonly { productName: string }[],
  resolve?: (identity: ProductIdentity) => ProductIdentity): ProductFamilySummary[] {
  const grouped = new Map<string, ProductFamilySummary & { seen: Set<string> }>();
  for (const observation of observations) {
    const classified = classifyProduct({ description: observation.productName });
    const identity = resolve ? resolve(classified) : classified;
    if (!identity.normalizedDescription) continue;
    const key = identity.familyKey ? 'family:' + identity.familyKey : 'review:' + identity.normalizedDescription;
    let group = grouped.get(key);
    if (!group) {
      group = {
        key, family: identity.family ?? identity.originalDescription, category: identity.category,
        observationCount: 0, descriptions: [], needsReview: identity.source === 'review', seen: new Set(),
      };
      grouped.set(key, group);
    }
    group.observationCount++;
    if (!group.seen.has(identity.normalizedDescription)) {
      group.seen.add(identity.normalizedDescription);
      group.descriptions.push(identity.originalDescription);
    }
  }
  return [...grouped.values()].map(group => ({
    key: group.key, family: group.family, category: group.category, observationCount: group.observationCount,
    descriptions: group.descriptions, needsReview: group.needsReview,
  })).sort((a, b) => b.observationCount - a.observationCount || a.family.localeCompare(b.family, 'pt-BR'));
}
