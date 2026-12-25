import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import { buildNota, decimalFiscal, diferencaDaNota, liquidoDoItem } from './nfceNote';
import { parseNfceXml } from './nfceParser';

const CHAVE = '52260711222333000181650010000001231123456780';
const xml = (extraTotal = '') => `<nfeProc><NFe><infNFe Id="NFe${CHAVE}">
<ide><mod>65</mod><dhEmi>2026-07-04T10:30:00-03:00</dhEmi></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>LOJA FICTICIA</xNome></emit>
<dest><CPF>00000000000</CPF><xNome>PESSOA FICTICIA</xNome></dest>
<det nItem="1"><prod><cProd>1</cProd><cEAN>7891234567895</cEAN><xProd>ARROZ</xProd><NCM>10063021</NCM><uCom>UN</uCom>
<qCom>2.0000</qCom><vUnCom>21.4500000000</vUnCom><vProd>42.90</vProd><vDesc>2.90</vDesc><vOutro>0.50</vOutro></prod>
<imposto><vTotTrib>5.00</vTotTrib><IBSCBS><gIBSCBS><vIBS>0.04</vIBS><gCBS><vCBS>0.36</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>
<det nItem="2"><prod><cProd>2</cProd><cEAN>SEM GTIN</cEAN><xProd>TOMATE</xProd><uCom>KG</uCom>
<qCom>0.7480</qCom><vUnCom>8.9900000000</vUnCom><vProd>6.72</vProd></prod></det>
<total><ICMSTot><vProd>49.62</vProd><vDesc>2.90</vDesc><vOutro>0.50</vOutro>${extraTotal}<vNF>47.22</vNF><vTotTrib>5.00</vTotTrib></ICMSTot></total>
</infNFe></NFe></nfeProc>`;

describe('nota guardada', () => {
  it('leva desconto, acréscimo e tributos de cada item, e a conta fecha com o total', () => {
    const nota = buildNota(parseNfceXml(xml()), 'xml');
    expect(nota).toMatchObject({
      emitido_em: '2026-07-04', produtos_cents: 4962, desconto_cents: 290, acrescimo_cents: 50, total_cents: 4722, aproximado_cents: 500,
    });
    expect(nota.itens[0]).toEqual({
      descricao: 'ARROZ', codigo: '1', ean: '7891234567895', ncm: '10063021', unidade: 'UN', quantidade: '2', valor_unitario: '21.45',
      bruto_cents: 4290, desconto_cents: 290, acrescimo_cents: 50, aproximado_cents: 500, ibs_cents: 4, cbs_cents: 36,
    });
    expect(nota.itens[1]).toMatchObject({ ean: null, ncm: null, quantidade: '0.748', aproximado_cents: null, ibs_cents: null, cbs_cents: null });
    expect(diferencaDaNota(nota)).toBe(0);
    expect(nota.itens.reduce((soma, item) => soma + liquidoDoItem(item), 0)).toBe(nota.total_cents);
  });

  it('nunca leva dados do comprador', () => {
    expect(JSON.stringify(buildNota(parseNfceXml(xml()), 'xml'))).not.toMatch(/PESSOA FICTICIA|00000000000"/);
  });

  it('mostra a diferença em vez de corrigir, e distingue zero de não informado', () => {
    const parsed = parseNfceXml(xml());
    delete parsed.ajustes;
    const semAjuste = buildNota(parsed, 'html');
    expect(semAjuste.desconto_cents).toBeNull();
    expect(diferencaDaNota(semAjuste)).toBe(-240);
    parsed.resumoHtml = { valorBrutoCents: null, descontoCents: 240 as Centavos, valorAPagarCents: null };
    expect(diferencaDaNota(buildNota(parsed, 'html'))).toBe(0);
  });

  it.each([
    ['21.4500000000', 'xml', '21.45'], ['1.234', 'xml', '1.234'], ['0,748', 'html', '0.748'], ['R$ 1.234,50', 'html', '1234.5'],
    ['1.234', 'html', null], ['', 'pdf', null], ['abc', 'html', null], ['100', 'xml', '100'],
  ] as const)('lê o decimal %s de %s como %s', (raw, origem, esperado) => {
    expect(decimalFiscal(raw, origem)).toBe(esperado);
  });
});
