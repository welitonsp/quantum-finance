import { describe, expect, it } from 'vitest';
import { classifyProduct, assessProductMatch, summarizeProductFamilies } from './productIdentity';
import { applyProductAlias, buildAliasTarget, makeAliasEvent, resolveProductAlias, sameAliasEvent, type ProductAlias } from './productAlias';

const request = '00000000-0000-0000-0000-000000000001';
const source = classifyProduct({ description: 'ARRZ TP1 C 5KG', issuerCnpj: '11222333000181', fiscalCode: 'A1' });
function alias(scope: 'description' | 'issuer', family = 'Arroz'): ProductAlias {
  return { ...buildAliasTarget(source, scope)!, id: request, family, category: 'Mercearia', created_at: '2026-12-14T00:00:00Z' };
}

describe('memória pessoal de produtos', () => {
  it('reconhece descrição exata confirmada; não adivinha nomes parecidos', () => {
    const remembered = alias('description');
    const resolved = applyProductAlias(source, resolveProductAlias(source, [remembered]));
    expect(resolved).toMatchObject({ family: 'Arroz', category: 'Mercearia', source: 'confirmed', originalDescription: source.originalDescription });
    expect(resolved.package).toEqual(source.package);
    expect(resolved.fiscalCode).toBe(source.fiscalCode);
    const ambiguous = classifyProduct({ description: 'ARRZ TP1 D 5KG' });
    expect(resolveProductAlias(ambiguous, [remembered])).toBeNull();
  });
  it('prefere o emitente exato e não usa códigos iguais de lojas diferentes', () => {
    const scoped = alias('issuer', 'Arroz especial');
    const general = alias('description');
    expect(resolveProductAlias(source, [general, scoped])?.family).toBe('Arroz especial');
    const other = classifyProduct({ description: source.originalDescription, issuerCnpj: '99888777000100', fiscalCode: 'A1' });
    expect(resolveProductAlias(other, [scoped])).toBeNull();
    expect(resolveProductAlias(other, [general, scoped])?.family).toBe('Arroz');
    expect(resolveProductAlias(classifyProduct({ description: source.originalDescription }), [scoped])).toBeNull();
  });
  it('integra descrição confirmada ao catálogo sem fundir embalagens ou preços', () => {
    const remembered = alias('description');
    const groups = summarizeProductFamilies([{ productName: source.originalDescription }, { productName: 'ARROZ TIPO 1 1KG' }],
      identity => applyProductAlias(identity, resolveProductAlias(identity, [remembered])));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ family: 'Arroz', observationCount: 2 });
    expect(assessProductMatch(applyProductAlias(source, remembered), classifyProduct({ description: 'ARROZ TIPO 1 1KG' })).kind).toBe('variant_conflict');
  });
  it.each([
    ['OLEO SOJ 900ML', 'OLEO DE SOJA 900ML', 'Óleo culinário', 'Mercearia'],
    ['SABAO ROUP 1KG', 'SABAO EM PO 1KG', 'Sabão para roupa', 'Limpeza'],
  ] as const)('usa a chave canônica mesmo quando o rótulo da família não é a descrição fiscal: %s', (abbreviated, full, family, category) => {
    const identity = classifyProduct({ description: abbreviated });
    const remembered: ProductAlias = {
      ...buildAliasTarget(identity, 'description')!, id: request, family, category, created_at: '2026-12-14T00:00:00Z',
    };
    const groups = summarizeProductFamilies([{ productName: abbreviated }, { productName: full }],
      product => applyProductAlias(product, resolveProductAlias(product, [remembered])));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ family, category, observationCount: 2 });
  });
  it('recusa descrição truncada, escopo fiscal incompleto e categoria indefinida', () => {
    expect(buildAliasTarget(classifyProduct({ description: 'x'.repeat(121) }), 'description')).toBeNull();
    expect(buildAliasTarget(classifyProduct({ description: 'ARROZ' }), 'issuer')).toBeNull();
    expect(makeAliasEvent(buildAliasTarget(source, 'description')!, request, 'confirm', '', 'Mercearia')).toBeNull();
  });
  it('a reversão preserva a chave mas não envia campos da view nem classificação antiga', () => {
    const event = makeAliasEvent(alias('issuer'), request, 'revert')!;
    expect(event).toMatchObject({ event_type: 'revert', family: null, category: null, request_id: request, issuer_cnpj: '11222333000181' });
    expect(event).not.toHaveProperty('id');
    expect(event).not.toHaveProperty('created_at');
    expect(sameAliasEvent(event, { ...event, id: 'server-id' })).toBe(true);
    expect(sameAliasEvent(event, { ...event, fiscal_code: 'B1' })).toBe(false);
  });
});
