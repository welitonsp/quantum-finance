import { describe, expect, it } from 'vitest';
import { parseNfceClipboardHtml, parseNfceHtml } from './nfceHtmlParser';

const row = (description: string, unit: string, quantity: string, price: string, total: string) => `
<tr><td><span class="txtTit">${description}</span>
<span class="Rqtd"><strong>Qtde.:</strong>${quantity}</span>
<span class="RUN"><strong>UN:</strong>${unit}</span>
<span class="RvlUnit"><strong>Vl. Unit.:</strong>${price}</span></td>
<td><span class="valor">${total}</span></td></tr>`;

const FIRST_ROW = row('ARROZ FICTÍCIO', 'UN', '2', '21,45', '42,90');
const SECOND_ROW = row('TOMATE FICTÍCIO', 'KG', '1', '6,72', '6,72');
const CLIPBOARD_HTML = `<!doctype html><html><head><title>Consulta fictícia</title></head><body>
<div class="txtTopo">LOJA FICTÍCIA LTDA</div><div>CNPJ: 11.222.333/0001-81</div>
<table id="tabResult">${FIRST_ROW}${SECOND_ROW}</table>
<div id="totalNota">
  <div id="linhaTotal"><label>Qtd. total de itens:</label><span class="totalNumb">2</span></div>
  <div id="linhaTotal"><label>Valor a pagar R$:</label><span class="totalNumb">45,62</span></div>
</div>
<span class="chave">5226 0711 2223 3300 0181 6500 1000 0001 2311 2345 6780</span>
</body></html>`;

describe('seleção HTML da consulta de NFC-e', () => {
  it('valida a quantidade de itens sem confundir descontos com documento incompleto', () => {
    const result = parseNfceClipboardHtml(CLIPBOARD_HTML);
    expect(result.itens.map(item => item.descricaoFiscal)).toEqual(['ARROZ FICTÍCIO', 'TOMATE FICTÍCIO']);
    expect(result.somaItensCents).toBe(4962);
    expect(result.totalNotaCents).toBe(4562);
    expect(result.emitenteCnpj).toBe('11222333000181');
  });

  it.each([
    CLIPBOARD_HTML.replace(SECOND_ROW, ''),
    CLIPBOARD_HTML.replace('<label>Qtd. total de itens:</label>', '<label>Outra informação:</label>'),
    CLIPBOARD_HTML.replace('<span class="totalNumb">2</span>', '<span class="totalNumb">3</span>'),
    CLIPBOARD_HTML.replace('<span class="totalNumb">2</span>', '<span class="totalNumb">2,0</span>'),
    CLIPBOARD_HTML.replace('class="chave"', 'class="ignorar"'),
    CLIPBOARD_HTML.replace('class="Rqtd"', 'class="ignorar"'),
    CLIPBOARD_HTML.replace('>UN</span>', '>M2</span>'),
    CLIPBOARD_HTML + ' '.repeat(512 * 1024),
  ])('recusa seleção que não comprova os itens (caso %#)', (html) => {
    expect(() => parseNfceClipboardHtml(html)).toThrow(/não consegui confirmar/i);
  });

  it('preserva a colagem de HTML como código no fluxo existente', () => {
    const legacy = CLIPBOARD_HTML.replace('<label>Qtd. total de itens:</label>', '<label>Outra informação:</label>');
    expect(parseNfceHtml(legacy).itens).toHaveLength(2);
  });
});
