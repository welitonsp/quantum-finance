import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { NfceParseResult } from './nfceParser';
import { buildReceiptPayload, readReceiptResult } from './nfceReceiptLedger';

const cents = (n: number) => n as Centavos;
const parsed: NfceParseResult = {
  chaveAcesso: '52260711222333000181650010000001231123456780', emitenteNome: 'LOJA FICTÍCIA',
  emitenteCnpj: '11222333000181', emitidoEm: '2026-07-04', totalNotaCents: cents(4500), somaItensCents: cents(5000),
  resumoHtml: { valorBrutoCents: cents(5000), descontoCents: cents(500), valorAPagarCents: cents(4500) },
  tributos: { aproximadoCents: null, ibsCents: null, cbsCents: null },
  itens: [
    { descricaoFiscal: 'ARROZ TIPO 1 C 5KG', codigo: '001', ean: null, unidade: 'UN', quantidadeStr: '1', valorUnitarioStr: '30,00', totalCents: cents(3000), descontoCents: cents(0) },
    { descricaoFiscal: 'ARROZ TIPO 1 D 5KG', codigo: '002', ean: null, unidade: 'UN', quantidadeStr: '1', valorUnitarioStr: '20,00', totalCents: cents(2000), descontoCents: cents(0) },
  ],
};
const selected = [{ index: 1, quantity: '2', unit: 'un', unitPriceCents: 1950 }];

describe('ledger fiscal NFC-e', () => {
  it('preserva nota e itens originais, separando a seleção editada', () => {
    const payload = buildReceiptPayload(parsed, 'html', selected);
    expect(payload.p_header).toMatchObject({ total_cents: 4500, soma_itens_cents: 5000, desconto_cents: 500, emitido_em: '2026-07-04' });
    expect(payload.p_items).toHaveLength(2);
    expect(payload.p_items[1]).toMatchObject({ description: 'ARROZ TIPO 1 D 5KG', quantity: '1', total_cents: 2000, discount_cents: null });
    expect(payload.p_selected).toEqual([{ line_no: 2, quantity: '2', unit: 'un', price_cents: 1950 }]);
    expect(parsed.itens[1]?.quantidadeStr).toBe('1');
  });
  it('recusa seleção repetida, quantidade nula e soma fiscal divergente', () => {
    expect(() => buildReceiptPayload(parsed, 'html', [...selected, ...selected])).toThrow();
    expect(() => buildReceiptPayload(parsed, 'html', [{ ...selected[0]!, quantity: '0' }])).toThrow();
    expect(() => buildReceiptPayload({ ...parsed, somaItensCents: cents(5001) }, 'html', selected)).toThrow();
    expect(() => buildReceiptPayload({ ...parsed, emitenteCnpj: '01222333000181' }, 'html', selected)).toThrow();
  });
  it('não inventa data fiscal e valida resultado explícito do servidor', () => {
    expect(buildReceiptPayload({ ...parsed, emitidoEm: null }, 'html', selected).p_header.emitido_em).toBeNull();
    expect(readReceiptResult({ status: 'already_imported', added: 0, skipped: 1 })).toEqual({ status: 'already_imported', added: 0, skipped: 1 });
    expect(() => readReceiptResult({ status: 'success', added: 1, skipped: 0 })).toThrow();
  });
});
