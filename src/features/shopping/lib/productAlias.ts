import { classifyProduct, normalizeProductDescription, PRODUCT_CATEGORIES, type ProductIdentity, type ProductCategory } from './productIdentity';

export type AliasScope = 'description' | 'issuer';
export type ConfirmedCategory = Exclude<ProductCategory, 'Não classificado'>;
export interface ProductAliasTarget {
  scope: AliasScope;
  source_description: string;
  description_key: string;
  issuer_cnpj: string | null;
  fiscal_code: string | null;
}
export interface ProductAlias extends ProductAliasTarget {
  id: string;
  family: string;
  category: ConfirmedCategory;
  created_at: string;
}
export interface ProductAliasEvent extends ProductAliasTarget {
  request_id: string;
  event_type: 'confirm' | 'revert';
  family: string | null;
  category: ConfirmedCategory | null;
}
export const CONFIRMED_CATEGORIES = PRODUCT_CATEGORIES.filter((category): category is ConfirmedCategory => category !== 'Não classificado');
const hasControl = (value: string): boolean => [...value].some(char => char.charCodeAt(0) < 32 || char.charCodeAt(0) === 127);

export function buildAliasTarget(identity: ProductIdentity, scope: AliasScope): ProductAliasTarget | null {
  const source = identity.originalDescription.trim();
  // Evita colisões entre descrições truncadas. A observação fiscal permanece intacta.
  if (!source || source.length > 120 || hasControl(source)) return null;
  const key = normalizeProductDescription(source);
  if (!key || key.length > 180 || !/^[a-z0-9., ]+$/.test(key)) return null;
  if (scope === 'issuer') {
    const code = identity.fiscalCode?.trim() ?? '';
    if (!identity.issuerCnpj || !/^\d{14}$/.test(identity.issuerCnpj) ||
        !code || code.length > 60 || hasControl(code)) return null;
    return { scope, source_description: source, description_key: key, issuer_cnpj: identity.issuerCnpj, fiscal_code: code };
  }
  return { scope, source_description: source, description_key: key, issuer_cnpj: null, fiscal_code: null };
}

export function sameAliasTarget(left: ProductAliasTarget, right: ProductAliasTarget): boolean {
  return left.scope === right.scope && left.description_key === right.description_key &&
    left.issuer_cnpj === right.issuer_cnpj && left.fiscal_code === right.fiscal_code;
}

/** Somente correspondências exatas confirmadas: jamais fuzzy/similaridade. */
export function resolveProductAlias(identity: ProductIdentity, aliases: readonly ProductAlias[]): ProductAlias | null {
  const issuer = buildAliasTarget(identity, 'issuer');
  if (issuer) {
    const result = aliases.find(alias => sameAliasTarget(alias, issuer));
    if (result) return result;
  }
  const general = buildAliasTarget(identity, 'description');
  return general ? aliases.find(alias => sameAliasTarget(alias, general)) ?? null : null;
}

export function validConfirmedFamily(family: string, category: string): boolean {
  const trimmed = family.trim();
  return trimmed.length > 0 && trimmed.length <= 80 && !hasControl(trimmed) &&
    normalizeProductDescription(trimmed).length > 0 && CONFIRMED_CATEGORIES.includes(category as ConfirmedCategory);
}

/** Classificação confirmada é uma visão da família, não uma mutação de SKU.
 * O nome original, códigos fiscais, preço, unidade e embalagem não mudam. */
export function applyProductAlias(identity: ProductIdentity, alias: ProductAlias | null): ProductIdentity {
  if (!alias || !validConfirmedFamily(alias.family, alias.category)) return identity;
  const expected = buildAliasTarget(identity, alias.scope);
  if (!expected || !sameAliasTarget(alias, expected)) return identity;
  const canonical = classifyProduct({ description: alias.family });
  const existingFamily = canonical.family && normalizeProductDescription(canonical.family) === normalizeProductDescription(alias.family) &&
    canonical.category === alias.category ? canonical.familyKey : null;
  return { ...identity, family: alias.family, category: alias.category,
    familyKey: existingFamily ?? 'confirmed:' + alias.category + ':' + normalizeProductDescription(alias.family),
    source: 'confirmed', ruleId: null };
}

export function makeAliasEvent(target: ProductAliasTarget, requestId: string, event: 'confirm' | 'revert',
  family?: string, category?: ConfirmedCategory): ProductAliasEvent | null {
  if (!/^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i.test(requestId)) return null;
  const fields: ProductAliasTarget = { scope: target.scope, source_description: target.source_description,
    description_key: target.description_key, issuer_cnpj: target.issuer_cnpj, fiscal_code: target.fiscal_code };
  if (event === 'revert') return { ...fields, request_id: requestId, event_type: event, family: null, category: null };
  if (!family || !category || !validConfirmedFamily(family, category)) return null;
  return { ...fields, request_id: requestId, event_type: event, family: family.trim(), category };
}

export function sameAliasEvent(expected: ProductAliasEvent, received: unknown): boolean {
  if (!received || typeof received !== 'object') return false;
  const row = received as Record<string, unknown>;
  return Object.entries(expected).every(([key, value]) => row[key] === value);
}
