import { parseGoNfceAccessEntry } from '../lib/nfceAccessEntry';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservation } from '../../../shared/types/shopping';
import { batchOf } from './priceBatch';
import NfceImportPanel from '../components/NfceImportPanel';

vi.mock('react-hot-toast', () => ({
  default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }),
}));

const readQr = vi.hoisted(() => vi.fn());
vi.mock('../lib/nfceQrImage', () => ({ readNfceQrImage: readQr, NfceQrImageError: class extends Error {} }));

const readPdf = vi.hoisted(() => vi.fn());
vi.mock('../lib/nfcePdfReader', () => ({ readNfcePdf: readPdf }));

const CHAVE_VALIDA = '52260711222333000181650010000001231123456780';

const XML_FIXTURE = `<?xml version="1.0"?>
<nfeProc><NFe><infNFe Id="NFe${CHAVE_VALIDA}" versao="4.00">
  <ide><mod>65</mod><dhEmi>2026-07-04T10:30:00-03:00</dhEmi></ide>
  <emit><CNPJ>11222333000181</CNPJ><xNome>SUPERMERCADO EXEMPLO LTDA</xNome></emit>
  <det nItem="1"><prod><cProd>001</cProd><xProd>ARROZ TIPO 1 5KG</xProd><uCom>UN</uCom>
    <qCom>2.0000</qCom><vUnCom>21.4500000000</vUnCom><vProd>42.90</vProd></prod></det>
  <det nItem="2"><prod><cProd>002</cProd><xProd>TOMATE KG</xProd><uCom>KG</uCom>
    <qCom>0.7480</qCom><vUnCom>8.9900000000</vUnCom><vProd>6.72</vProd></prod></det>
  <total><ICMSTot><vNF>49.62</vNF></ICMSTot></total>
</infNFe></NFe></nfeProc>`;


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

function pasteFormattedReceipt(html: string) {
  return fireEvent.paste(screen.getByLabelText(/conteúdo da nfc-e/i), {
    clipboardData: { getData: (type: string) => type === 'text/html' ? html : 'Consulta de NFC-e' },
  });
}

const PRICE_HISTORY: PriceObservation[] = [
  { id: 'prior', uid: 'ficticio', productName: 'arroz tipo 1 5kg', store: 'supermercado exemplo ltda',
    observedAt: '2026-07-03', createdAt: '2026-07-03T12:00:00Z', unitPriceCents: 1900 as Centavos,
    quantity: '1', unit: 'un', schemaVersion: 1 },
];

function setup(onRecord = vi.fn().mockResolvedValue('obs-id')) {
  const onClose = vi.fn();
  render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecord)} />);
  return { onClose, onRecord };
}

async function pasteAndAnalyze(content: string) {
  const textarea = screen.getByLabelText(/conteúdo da nfc-e/i);
  // paste é muito mais rápido que type para conteúdo longo
  await userEvent.click(textarea);
  await userEvent.paste(content);
  await userEvent.click(screen.getByRole('button', { name: /analisar/i }));
}

beforeEach(() => vi.clearAllMocks());

describe('NfceImportPanel', () => {

  it.each([
    ['1.23', 123],
    ['1,23', 123],
    ['1.234,56', 123456],
    ['R$ 12,5', 1250],
  ])('grava o preço digitado %s sem perder o separador decimal', async (value, cents) => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE);
    fireEvent.change(screen.getAllByLabelText(/preço unit\./i)[0]!, { target: { value } });
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));
    expect(onRecord.mock.calls[0]?.[0].unitPriceCents).toBe(cents);
  });

  it.each(['1.234', '1.2.3,45', '90071992547409,92', '0'])('não grava preço digitado inválido ou ambíguo (%s)', async (value) => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE);
    fireEvent.change(screen.getAllByLabelText(/preço unit\./i)[0]!, { target: { value } });
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    const toast = (await import('react-hot-toast')).default;
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/sem preço unitário válido/i));
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('a nota vai numa chamada só; o que passou do limite espera e volta com o mesmo id', async () => {
    const onClose = vi.fn();
    const record = vi.fn().mockResolvedValueOnce(['gravado', 'limite']).mockRejectedValueOnce(new Error('sem rede')).mockResolvedValueOnce(['ja_gravado']);
    render(<NfceImportPanel onClose={onClose} onRecordObservations={record} />);
    await pasteAndAnalyze(XML_FIXTURE);
    const toast = (await import('react-hot-toast')).default;
    const confirm = async () => userEvent.click(await screen.findByRole('button', { name: /registrar [12] preço/i }));
    await confirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/^1 preço não coube agora/)));
    expect(onClose).not.toHaveBeenCalled();
    await confirm();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/1 item.*falharam/)));
    await confirm();
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    const sent = record.mock.calls.map(([batch]) => batch.map((sentRow: { id: string }) => sentRow.id) as string[]);
    expect(sent.map(ids => ids.length)).toEqual([2, 1, 1]);
    expect(new Set(sent[0]).size).toBe(2);
    expect(sent[1]).toEqual(sent[0]!.slice(1));
    expect(sent[2]).toEqual(sent[1]);
  });

  it('na mesma revisão NFC-e, o reenvio não repete preço nem tributo cujo sucesso foi confirmado', async () => {
    const onRecordObservation = vi.fn()
      .mockResolvedValueOnce('arroz-1')
      .mockRejectedValueOnce(new Error('falha fictícia'))
      .mockResolvedValue('tomate-1');
    const onRecordTributos = vi.fn().mockResolvedValue('salvo');
    const onClose = vi.fn();
    render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos} />);
    const xml = XML_FIXTURE.replace('<vNF>49.62</vNF>', '<vNF>49.62</vNF><vTotTrib>1.00</vTotTrib>');
    await pasteAndAnalyze(xml);
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    const toast = (await import('react-hot-toast')).default;
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/1 item.*falharam/i)));
    await userEvent.click(screen.getByRole('button', { name: /registrar [12] preço/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onRecordObservation.mock.calls.map(([p]) => p.productName)).toEqual(['ARROZ TIPO 1 5KG', 'TOMATE KG', 'TOMATE KG']);
    expect(onRecordTributos).toHaveBeenCalledTimes(1);
  });

  it.each(['salvo', 'ja_registrada'] as const)('permite repetir apenas os tributos quando os preços já foram registrados (%s)', async (retryResult) => {
    const onRecordObservation = vi.fn().mockResolvedValue('observação fictícia');
    const onRecordTributos = vi.fn().mockRejectedValueOnce(new Error('falha fictícia')).mockResolvedValue(retryResult);
    const onClose = vi.fn();
    render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos} />);
    const withTax = CLIPBOARD_HTML.replace(
      '<div id="totalNota">',
      '<div id="totalNota"><div id="linhaTotal"><label>Tributos</label><span class="totalNumb">1,00</span></div>',
    );
    pasteFormattedReceipt(withTax);
    expect(screen.getByText(/será usada a data local da confirmação/i)).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(screen.getAllByText('Preço já registrado.')).toHaveLength(2));
    expect(onClose).not.toHaveBeenCalled();
    expect(onRecordObservation).toHaveBeenCalledTimes(2);
    const firstConfirmation = onRecordTributos.mock.calls[0]?.[1];
    expect(firstConfirmation).toBeInstanceOf(Date);
    await userEvent.click(screen.getByRole('button', { name: /tentar tributos novamente/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onRecordObservation).toHaveBeenCalledTimes(2);
    expect(onRecordTributos).toHaveBeenCalledTimes(2);
    expect(onRecordTributos.mock.calls[1]?.[1]).toBe(firstConfirmation);
  });

  it('continua a registrar preços quando tributos estão indisponíveis', async () => {
    const onRecordObservation = vi.fn().mockResolvedValue('observação fictícia');
    const onRecordTributos = vi.fn().mockResolvedValue('indisponivel');
    const onClose = vi.fn();
    render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos} />);
    const xml = XML_FIXTURE.replace('<vNF>49.62</vNF>', '<vNF>49.62</vNF><vTotTrib>1.00</vTotTrib>');
    await pasteAndAnalyze(xml);
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onRecordObservation).toHaveBeenCalledTimes(2);
    expect(onRecordTributos).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('button', { name: /tentar tributos novamente/i })).not.toBeInTheDocument();
  });

  it('distingue linhas com o mesmo produto e permite corrigir só o preço pendente', async () => {
    const { onClose, onRecord } = setup(vi.fn().mockResolvedValueOnce('linha-1').mockRejectedValueOnce(new Error('falhou')).mockResolvedValue('linha-2'));
    await pasteAndAnalyze(XML_FIXTURE.replace('TOMATE KG</xProd>', 'ARROZ TIPO 1 5KG</xProd>'));
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    expect(await screen.findByText('Preço já registrado.')).toBeInTheDocument();
    const boxes = screen.getAllByRole('checkbox', { name: 'ARROZ TIPO 1 5KG' });
    expect(boxes[0]).toBeDisabled();
    expect(boxes[1]).toBeEnabled();
    const price = screen.getByLabelText(/preço unit\./i);
    await userEvent.clear(price);
    await userEvent.type(price, '9,01');
    await userEvent.click(screen.getByRole('button', { name: /registrar 1 preço/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onRecord.mock.calls.map(([p]) => p.unitPriceCents)).toEqual([2145, 899, 901]);
  });

  it('pede ajuste em vez de inflar um preço unitário XML com fração de centavo', async () => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE
      .replace('<qCom>2.0000</qCom><vUnCom>21.4500000000</vUnCom><vProd>42.90</vProd>',
        '<qCom>5.0000</qCom><vUnCom>1.234</vUnCom><vProd>6.17</vProd>')
      .replace('<vNF>49.62</vNF>', '<vNF>12.89</vNF>'));
    expect(screen.getAllByLabelText(/preço unit\./i)[0]).toHaveValue('');
    expect(screen.queryByDisplayValue('1234,00')).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    const toast = (await import('react-hot-toast')).default;
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/sem preço unitário válido/i));
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('preserva centavos exatos quando o preço XML tem um zero decimal a mais', async () => {
    setup();
    await pasteAndAnalyze(XML_FIXTURE
      .replace('<vUnCom>21.4500000000</vUnCom><vProd>42.90</vProd>',
        '<vUnCom>1.230</vUnCom><vProd>2.46</vProd>')
      .replace('<vNF>49.62</vNF>', '<vNF>9.18</vNF>'));
    expect(screen.getByDisplayValue('1,23')).toBeInTheDocument();
    expect(screen.queryByDisplayValue('1230,00')).not.toBeInTheDocument();
  });

  it('preserva o total da linha quando a quantidade no XML é um e o unitário tem subcentavos', async () => {
    setup();
    await pasteAndAnalyze(XML_FIXTURE
      .replace('<qCom>2.0000</qCom><vUnCom>21.4500000000</vUnCom><vProd>42.90</vProd>',
        '<qCom>1.0000</qCom><vUnCom>1.234</vUnCom><vProd>1.23</vProd>')
      .replace('<vNF>49.62</vNF>', '<vNF>7.95</vNF>'));
    expect(screen.getByDisplayValue('1,23')).toBeInTheDocument();
  });

  it('mantém separadores brasileiros no preço unitário do HTML', () => {
    setup();
    pasteFormattedReceipt(CLIPBOARD_HTML.replace('21,45', '1.234,56').replace('42,90', '2.469,12'));
    expect(screen.getByDisplayValue('1234,56')).toBeInTheDocument();
  });

  it('mostra a data e os valores reconciliados da consulta sem gravar', () => {
    const { onRecord } = setup();
    const html = CLIPBOARD_HTML
      .replace('<div id="totalNota">', '<div id="totalNota"><div id="linhaTotal"><label>Valor total R$:</label><span class="totalNumb">49,62</span></div><div id="linhaTotal"><label>Descontos R$:</label><span class="totalNumb">4,00</span></div>')
      .replace('</body>', '<ul><li><strong>Emissão:</strong> 04/07/2026 10:30:00 - Via Consumidor</li></ul></body>');
    pasteFormattedReceipt(html);
    expect(screen.getByText(/Total da nota:/)).toHaveTextContent('45,62');
    expect(screen.getByText(/Valor bruto dos produtos:/)).toHaveTextContent('49,62');
    expect(screen.getByText(/Desconto informado:/)).toHaveTextContent('4,00');
    expect(screen.getByText(/Emissão: 04\/07\/2026/)).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('lê o HTML copiado mediante clique e mantém a revisão sem gravação', async () => {
    const { onRecord } = setup();
    const original = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const read = vi.fn().mockResolvedValue([{ types: ['text/html'], getType: vi.fn().mockResolvedValue({ text: async () => CLIPBOARD_HTML }) }]);
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { read } });
    try {
      fireEvent.click(screen.getByRole('button', { name: /ler consulta copiada/i }));
      expect(await screen.findByText('ARROZ FICTÍCIO')).toBeInTheDocument();
      expect(read).toHaveBeenCalledTimes(1);
      expect(onRecord).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, 'clipboard', original);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  });

  it('abre revisão do código HTML de uma só nota mesmo sem contagem declarada', async () => {
    const { onRecord } = setup();
    await pasteAndAnalyze(CLIPBOARD_HTML.replace(/<div id="linhaTotal"><label>Qtd\. total de itens:<\/label>.*?<\/div>/, ''));
    expect(screen.getByText('ARROZ FICTÍCIO')).toBeInTheDocument();
    expect(screen.getByText('TOMATE FICTÍCIO')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['duas tabelas', CLIPBOARD_HTML.replace('</table>', '</table><table id="tabResult">' + row('FEIJÃO DE OUTRA NOTA', 'UN', '1', '4,00', '4,00') + '</table>')],
    ['duas chaves', CLIPBOARD_HTML.replace('</body>', '<span class="chave">52260711222333000181650010000001241123456787</span></body>')],
  ])('recusa código HTML ambíguo com %s antes da revisão', async (_label, html) => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    await pasteAndAnalyze(html);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/uma única nfc-e/i));
    expect(screen.queryByRole('button', { name: /registrar.*preços/i })).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  const protocol = (status: string, key = CHAVE_VALIDA) =>
    `<protNFe><infProt><chNFe>${key}</chNFe><cStat>${status}</cStat></infProt></protNFe>`;

  it.each(['110', '301', '302', '303'])('não abre revisão se o protocolo da mesma chave indicar denegação (%s)', async (status) => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    const xml = XML_FIXTURE
      .replace('<nfeProc>', '<nfeProc xmlns="http://www.portalfiscal.inf.br/nfe">')
      .replace('</nfeProc>', `${protocol(status)}</nfeProc>`);
    await pasteAndAnalyze(xml);
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/uso denegado/i));
    expect(screen.getByLabelText(/conteúdo da nfc-e/i)).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /registrar.*preços/i })).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('abre revisão com protocolo de autorização da mesma nota, sem confundir campo de item com protocolo', async () => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE
      .replace('</prod>', '<cStat>110</cStat></prod>')
      .replace('</nfeProc>', `${protocol('100')}</nfeProc>`));
    expect(screen.getByRole('button', { name: /registrar 2 preços/i })).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it.each([
    protocol('110', '52260711222333000181650010000001241123456786'),
    protocol('100') + protocol('110'),
    protocol('100').replace('</cStat>', '</cStat><cStat>110</cStat>'),
    protocol('100').replace('<cStat>100</cStat>', '<detalhe><cStat>100</cStat></detalhe>'),
  ])('não abre revisão quando o vínculo do protocolo é inconsistente', async (content) => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    await pasteAndAnalyze(XML_FIXTURE.replace('</nfeProc>', `${content}</nfeProc>`));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/vincular o protocolo/i));
    expect(screen.queryByRole('button', { name: /registrar.*preços/i })).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });
  it('aplica memória confirmada na revisão sem registrar nota, preço ou alias automaticamente', () => {
    const record = vi.fn().mockResolvedValue(undefined);
    const onRecord = vi.fn().mockResolvedValue('obs-id');
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(onRecord)} aliasMemory={{
      enabled: true, ready: true, loading: false, record, refresh: vi.fn().mockResolvedValue(true),
      aliases: [{
        id: 'alias-ficticio', scope: 'description', source_description: 'ARRZ FICTÍCIO',
        description_key: 'arrz ficticio', issuer_cnpj: null, fiscal_code: null,
        family: 'Arroz', category: 'Mercearia', created_at: '2026-07-04T12:00:00Z',
      }],
    }} />);
    pasteFormattedReceipt(CLIPBOARD_HTML.replace('ARROZ FICTÍCIO', 'ARRZ FICTÍCIO'));
    expect(screen.getByText('ARRZ FICTÍCIO')).toBeInTheDocument();
    expect(screen.getByText(/Classificação confirmada: Arroz · Mercearia/)).toBeInTheDocument();
    expect(record).not.toHaveBeenCalled();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('sugere famílias sem alterar as descrições fiscais ou unir preços', async () => {
    const { onRecord } = setup();
    const html = CLIPBOARD_HTML.replace('ARROZ FICTÍCIO', 'ARROZ TIPO 1 C 5KG')
      .replace('TOMATE FICTÍCIO', 'ARROZ TIPO 1 D 5KG');
    pasteFormattedReceipt(html);
    expect(screen.getAllByText(/Família sugerida: Arroz · Mercearia/)).toHaveLength(2);
    expect(screen.getByText('ARROZ TIPO 1 C 5KG')).toBeInTheDocument();
    expect(screen.getByText('ARROZ TIPO 1 D 5KG')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));
    expect(onRecord.mock.calls.map(([item]) => item.productName)).toEqual(['ARROZ TIPO 1 C 5KG', 'ARROZ TIPO 1 D 5KG']);
  });

  it('abre revisão ao colar a página formatada com os itens completos, sem gravar', () => {
    const { onRecord } = setup();
    pasteFormattedReceipt(CLIPBOARD_HTML);
    expect(screen.getByText('ARROZ FICTÍCIO')).toBeInTheDocument();
    expect(screen.getByText('TOMATE FICTÍCIO')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('mantém o campo aberto se a seleção perder um item, sem liberar gravação', async () => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    pasteFormattedReceipt(CLIPBOARD_HTML.replace(SECOND_ROW, ''));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/copie a página inteira/i));
    expect(screen.getByLabelText(/conteúdo da nfc-e/i)).toBeInTheDocument();
    expect(screen.queryByText('ARROZ FICTÍCIO')).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('confirma preços e tributos com a mesma data local, mesmo se a gravação passar da meia-noite', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    try {
      const initial = new Date(2026, 10, 30, 22, 30);
      vi.setSystemTime(initial);
      const onRecordTributos = vi.fn().mockImplementation(async () => {
        vi.setSystemTime(new Date(2026, 11, 1, 0, 5));
        return 'salvo';
      });
      const onRecordObservation = vi.fn().mockResolvedValue('obs-id');
      render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos} />);
      const withTax = CLIPBOARD_HTML.replace(
        '<div id="totalNota">',
        '<div id="totalNota"><div id="linhaTotal"><label>Tributos</label><span class="totalNumb">1,00</span></div>',
      );
      pasteFormattedReceipt(withTax);
      expect(screen.getByText(/será usada a data local da confirmação/i)).toBeInTheDocument();
      await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
      await waitFor(() => expect(onRecordObservation).toHaveBeenCalledTimes(2));
      expect(onRecordTributos).toHaveBeenCalledWith(expect.objectContaining({ emitidoEm: null }), initial);
      for (const [observation] of onRecordObservation.mock.calls) {
        expect(observation.observedAt).toBe('2026-11-30');
      }
    } finally {
      vi.useRealTimers();
    }
  });

  it('mostra somente uma referência anterior comparável, sem alterar o preço da nota', async () => {
    const onRecord = vi.fn().mockResolvedValue('obs-id');
    const previous = PRICE_HISTORY[0]!;
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(onRecord)} referenceHistory={[
      previous, { ...previous, id: 'future', observedAt: '2026-07-05', unitPriceCents: 9999 as Centavos },
      { ...previous, id: 'store', store: 'outra loja', unitPriceCents: 8888 as Centavos },
    ]} />);
    await pasteAndAnalyze(XML_FIXTURE);
    expect(screen.getByText(/referência no histórico carregado/i)).toHaveTextContent(/19,00.*03\/07\/2026/i);
    expect(screen.getByText(/2,45 mais caro por un/i)).toBeInTheDocument();
    expect(screen.getByDisplayValue('21,45')).toBeInTheDocument();
    fireEvent.change(screen.getAllByLabelText(/preço unit\./i)[0]!, { target: { value: '18,00' } });
    expect(screen.getByText(/1,00 mais barato por un/i)).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('não compara o preço se a unidade original não for reconhecida', async () => {
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(vi.fn())} referenceHistory={PRICE_HISTORY} />);
    await pasteAndAnalyze(XML_FIXTURE.replace('<uCom>UN</uCom>', '<uCom>M2</uCom>'));
    expect(screen.queryByText(/referência no histórico carregado/i)).not.toBeInTheDocument();
  });

  it('não mostra referência baseada na data de confirmação se falta emissão', () => {
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(vi.fn())} referenceHistory={PRICE_HISTORY.map(obs => ({ ...obs, productName: 'ARROZ FICTÍCIO', store: 'LOJA FICTÍCIA LTDA' }))} />);
    pasteFormattedReceipt(CLIPBOARD_HTML);
    expect(screen.getByText('ARROZ FICTÍCIO')).toBeInTheDocument();
    expect(screen.queryByText(/referência no histórico carregado/i)).not.toBeInTheDocument();
  });

  it('analisa XML colado e mostra a revisão com emitente, chave e itens', async () => {
    setup();
    await pasteAndAnalyze(XML_FIXTURE);

    await waitFor(() => {
      expect(screen.getByText('SUPERMERCADO EXEMPLO LTDA')).toBeInTheDocument();
    });
    expect(screen.getByText(new RegExp(CHAVE_VALIDA))).toBeInTheDocument();
    expect(screen.getByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(screen.getByText('TOMATE KG')).toBeInTheDocument();
    // Aviso de divergência: 42,90 + 6,72 = 49,62 == vNF → SEM aviso.
    expect(screen.queryByText(/difere do total/i)).not.toBeInTheDocument();
  });

  it.each([
    ['chave em grupos', CHAVE_VALIDA.match(/.{4}/g)!.join(' '), '/nfeweb/sites/nfe/consulta-completa'],
    ['link do QR Code', `https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?p=${CHAVE_VALIDA}%7C3%7C1`, '/nfeweb/sites/nfce/danfeNFCe'],
  ])('usa %s como entrada para revisar os mesmos produtos', async (_mode, value, pathname) => {
    const { onRecord } = setup();
    await userEvent.click(screen.getByLabelText(/chave de acesso ou link/i));
    await userEvent.paste(value);
    const official = screen.getByRole('link', { name: /abrir consulta oficial/i });
    expect(new URL(official.getAttribute('href')!).pathname).toBe(pathname);
    expect(official).toHaveAttribute('rel', 'noopener noreferrer');
    expect(new URL(official.getAttribute('href')!).hostname).toBe('nfeweb.sefaz.go.gov.br');
    if (_mode === 'chave em grupos') {
      const direct = screen.getByRole('link', { name: /abrir nota pela chave na sefaz/i });
      expect(new URL(direct.getAttribute('href')!).searchParams.get('p')).toBe(`${CHAVE_VALIDA}|3|1`);
      expect(screen.queryByText('ARROZ TIPO 1 5KG')).not.toBeInTheDocument();
      expect(onRecord).not.toHaveBeenCalled();
    }
    await pasteAndAnalyze(XML_FIXTURE);
    expect(screen.getByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(screen.getByText('TOMATE KG')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('lê a imagem, mas exige que o usuário abra a consulta oficial', async () => {
    const { onRecord } = setup();
    const qrUrl = `https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?p=${CHAVE_VALIDA}%7C3%7C1`;
    readQr.mockResolvedValueOnce(qrUrl);
    const picture = new File(['fictício'], 'qr-ficticio.png', { type: 'image/png' });
    await userEvent.upload(screen.getByLabelText('Selecionar imagem do QR Code'), picture);
    const link = await screen.findByRole('link', { name: /abrir consulta oficial/i });
    expect(link).toHaveAttribute('href', qrUrl.replace('://nfe.sefaz', '://nfeweb.sefaz'));
    expect(readQr).toHaveBeenCalledWith(picture);
    expect(screen.getByRole('status')).toHaveTextContent('QR Code lido');
    expect(screen.queryByText('SUPERMERCADO EXEMPLO LTDA')).not.toBeInTheDocument();
    await pasteAndAnalyze(XML_FIXTURE);
    expect(screen.getByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('cancela a câmera ao editar a chave e libera uma permissão tardia', async () => {
    const original = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
    let grant: (stream: MediaStream) => void = () => {};
    const getUserMedia = vi.fn(() => new Promise<MediaStream>((resolve) => { grant = resolve; }));
    const stop = vi.fn();
    const stream = { getTracks: () => [{ stop }] } as unknown as MediaStream;
    Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
    try {
      const { onRecord } = setup();
      const input = screen.getByLabelText('Chave de acesso ou link do QR Code (Goiás)');
      const video = screen.getByLabelText('Prévia da câmera');
      fireEvent.click(screen.getByRole('button', { name: 'Escanear QR com a câmera' }));
      expect(screen.getByRole('button', { name: 'Fechar câmera' })).toBeInTheDocument();
      expect(getUserMedia).toHaveBeenCalledTimes(1);

      fireEvent.change(input, { target: { value: CHAVE_VALIDA } });
      expect(screen.queryByRole('button', { name: 'Fechar câmera' })).not.toBeInTheDocument();
      expect(video).not.toBeInTheDocument();
      await act(async () => { grant(stream); });
      expect(stop).toHaveBeenCalledTimes(1);
      expect(input).toHaveValue(CHAVE_VALIDA);
      expect(onRecord).not.toHaveBeenCalled();
    } finally {
      if (original) Object.defineProperty(navigator, 'mediaDevices', original);
      else Reflect.deleteProperty(navigator, 'mediaDevices');
    }
  });

  it.each([
    [`https://example.invalid/?p=${CHAVE_VALIDA}`, /não contém um QR Code oficial/],
    [CHAVE_VALIDA, /não contém um QR Code oficial/],
    [null, /não encontrei um QR Code legível/i],
  ])('não oferece consulta nem gravação se a imagem não contém QR fiscal válido (%s)', async (decoded, message) => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    readQr.mockResolvedValueOnce(decoded);
    const picture = new File(['fictício'], 'qr-invalido.png', { type: 'image/png' });
    await userEvent.upload(screen.getByLabelText('Selecionar imagem do QR Code'), picture);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(message)));
    expect(screen.queryByRole('link', { name: /abrir consulta oficial/i })).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('não oferece consulta quando o dígito da chave não confere', async () => {
    setup();
    await userEvent.click(screen.getByLabelText(/chave de acesso ou link/i));
    await userEvent.paste(CHAVE_VALIDA.slice(0, -1) + '1');
    expect(screen.queryByRole('link', { name: /abrir consulta oficial/i })).not.toBeInTheDocument();
    expect(screen.getByText(/confira os 44 dígitos/i)).toBeInTheDocument();
  });

  it('recusa um XML de outra nota e não prepara a gravação', async () => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    await userEvent.click(screen.getByLabelText(/chave de acesso ou link/i));
    await userEvent.paste(CHAVE_VALIDA);
    const base = CHAVE_VALIDA.slice(0, 34) + (CHAVE_VALIDA[34] === '0' ? '1' : '0') + CHAVE_VALIDA.slice(35, -1);
    const { isValidChaveAcesso } = await import('../lib/nfceParser');
    const other = Array.from({ length: 10 }, (_, n) => base + n).find(isValidChaveAcesso)!;
    expect(other).not.toBe(CHAVE_VALIDA);
    await pasteAndAnalyze(XML_FIXTURE.replace(CHAVE_VALIDA, other));
    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/não corresponde à chave/i));
    expect(screen.queryByRole('button', { name: /registrar.*preço/i })).not.toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('abre um arquivo XML local para revisão sem pedir que a pessoa copie o conteúdo', async () => {
    const { onRecord } = setup();
    const file = new File([XML_FIXTURE], 'nota-ficticia.xml', { type: 'text/xml' });
    Object.defineProperty(file, 'text', { value: async () => XML_FIXTURE });
    await userEvent.upload(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), file);
    expect(await screen.findByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('leva os produtos de um PDF fictício à mesma revisão sem gravar antes da confirmação', async () => {
    const { parseNfceXml } = await import('../lib/nfceParser');
    const { onRecord } = setup();
    readPdf.mockResolvedValueOnce(parseNfceXml(XML_FIXTURE));
    const pdf = new File(['fictício'], 'nota-ficticia.pdf', { type: 'application/pdf' });
    await userEvent.upload(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), pdf);
    expect(await screen.findByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(readPdf).toHaveBeenCalledWith(pdf);
    expect(onRecord).not.toHaveBeenCalled();
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));
  });

  it('leva PDF identificado pelo tipo, mas sem extensão, à revisão', async () => {
    const { parseNfceXml } = await import('../lib/nfceParser');
    const { onRecord } = setup();
    readPdf.mockResolvedValueOnce(parseNfceXml(XML_FIXTURE));
    const pdf = new File(['%PDF-1.7'], 'nota-ficticia', { type: 'application/pdf' });
    const readPrefix = vi.fn().mockResolvedValue('%PDF-');
    const slice = vi.spyOn(pdf, 'slice').mockReturnValue({ text: readPrefix } as unknown as Blob);
    await userEvent.upload(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), pdf);
    expect(await screen.findByText('ARROZ TIPO 1 5KG')).toBeInTheDocument();
    expect(slice).toHaveBeenCalledWith(0, 5);
    expect(readPdf).toHaveBeenCalledWith(pdf);
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('não envia arquivo sem extensão ao leitor quando o tipo PDF não corresponde ao início do arquivo', async () => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    const pdf = new File(['outro formato'], 'nota-ficticia', { type: 'application/pdf' });
    vi.spyOn(pdf, 'slice').mockReturnValue({ text: async () => 'outro' } as unknown as Blob);
    await userEvent.upload(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), pdf);
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith('O arquivo não começa com um cabeçalho PDF válido.'));
    expect(readPdf).not.toHaveBeenCalled();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it.each([
    ['nota-ficticia', 'application/octet-stream'],
    ['nota-ficticia.bin', 'application/pdf'],
  ])('não presume que um arquivo de tipo ou extensão genérica seja PDF (%s)', async (name, type) => {
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    fireEvent.change(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), {
      target: { files: [new File(['%PDF-1.7'], name, { type })] },
    });
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/selecione um XML/i)));
    expect(readPdf).not.toHaveBeenCalled();
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('recusa PDF com chave diferente da escolhida', async () => {
    const { parseNfceXml } = await import('../lib/nfceParser');
    const { onRecord } = setup();
    const toast = (await import('react-hot-toast')).default;
    readPdf.mockResolvedValueOnce({ ...parseNfceXml(XML_FIXTURE), chaveAcesso: 'outra-chave-fictícia' });
    await userEvent.click(screen.getByLabelText(/chave de acesso ou link/i));
    await userEvent.paste(CHAVE_VALIDA);
    await userEvent.upload(screen.getByLabelText(/selecionar XML ou PDF da NFC-e/i), new File(['fictício'], 'nota.pdf', { type: 'application/pdf' }));
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/não corresponde à chave/i)));
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('conteúdo inválido mostra erro e permanece na tela de colagem', async () => {
    const toast = (await import('react-hot-toast')).default;
    setup();
    await pasteAndAnalyze('conteúdo aleatório sem nota');

    expect(toast.error).toHaveBeenCalled();
    expect(screen.getByLabelText(/conteúdo da nfc-e/i)).toBeInTheDocument();
  });

  it('confirmar registra 1 observação por item incluído com store/data da nota', async () => {
    const { onRecord, onClose } = setup();
    await pasteAndAnalyze(XML_FIXTURE);
    await waitFor(() => screen.getByText('SUPERMERCADO EXEMPLO LTDA'));

    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));

    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));
    const first = onRecord.mock.calls[0]?.[0];
    expect(first).toMatchObject({
      productName: 'ARROZ TIPO 1 5KG',
      store: 'SUPERMERCADO EXEMPLO LTDA',
      unitPriceCents: 2145, // vUnCom 21.4500000000 → exato
      quantity: '2',
      unit: 'un',
      observedAt: '2026-07-04', // data de emissão da nota
    });
    const second = onRecord.mock.calls[1]?.[0];
    expect(second).toMatchObject({
      productName: 'TOMATE KG',
      unitPriceCents: 899,
      quantity: '0.748',
      unit: 'kg',
    });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it('item desmarcado não é registrado', async () => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE);
    await waitFor(() => screen.getByText('TOMATE KG'));

    const checkboxes = screen.getAllByRole('checkbox');
    await userEvent.click(checkboxes[1]!); // desmarca TOMATE

    await userEvent.click(screen.getByRole('button', { name: /registrar 1 preço/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(1));
    expect(onRecord.mock.calls[0]?.[0]?.productName).toBe('ARROZ TIPO 1 5KG');
  });

  it('falha em um item não fecha o painel e reporta erro', async () => {
    const toast = (await import('react-hot-toast')).default;
    const onRecord = vi.fn()
      .mockResolvedValueOnce('ok')
      .mockRejectedValueOnce(new Error('permission-denied'));
    const { onClose } = setup(onRecord);
    await pasteAndAnalyze(XML_FIXTURE);
    await waitFor(() => screen.getByText('TOMATE KG'));

    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));

    expect(toast.error).toHaveBeenCalledWith(expect.stringMatching(/1 item/));
    expect(onClose).not.toHaveBeenCalled();
  });

  it('mostra os impostos que a nota informa (aproximados, CBS e IBS)', async () => {
    setup();
    await pasteAndAnalyze(XML_FIXTURE.replace(
      '<total><ICMSTot><vNF>49.62</vNF></ICMSTot></total>',
      '<total><ICMSTot><vNF>49.62</vNF><vTotTrib>9.92</vTotTrib></ICMSTot>'
        + '<IBSCBSTot><gIBS><vIBS>0.05</vIBS></gIBS><gCBS><vCBS>0.45</vCBS></gCBS></IBSCBSTot></total>',
    ));

    const box = await screen.findByTestId('nfce-tributos');
    expect(box).toHaveTextContent(/impostos nesta compra/i);
    expect(box).toHaveTextContent(/9,92/);
    expect(box).toHaveTextContent(/20% do total/);
    expect(box).toHaveTextContent(/CBS\s*R\$\s*0,45/);
    expect(box).toHaveTextContent(/IBS\s*R\$\s*0,05/);
  });

  it('nota já importada: desmarca os preços repetidos e registra só os impostos', async () => {
    const onRecordObservation = vi.fn().mockResolvedValue('obs');
    const onRecordTributos = vi.fn().mockResolvedValue('salvo');
    const onClose = vi.fn();
    const recorded = (productName: string, unit: 'un' | 'kg', unitPriceCents: number, quantity: string): PriceObservation => ({
      id: productName, uid: 'ficticio', productName, store: 'supermercado exemplo ltda', observedAt: '2026-07-04',
      createdAt: '2026-07-04T12:00:00Z', unitPriceCents: unitPriceCents as Centavos, quantity, unit, schemaVersion: 1,
    });
    render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos}
      referenceHistory={[recorded('arroz tipo 1 5kg', 'un', 2145, '2'), recorded('tomate kg', 'kg', 899, '0,748')]} />);
    await pasteAndAnalyze(XML_FIXTURE.replace('<vNF>49.62</vNF>', '<vNF>49.62</vNF><vTotTrib>1.00</vTotTrib>'));

    expect(await screen.findByTestId('nfce-ja-registrada')).toHaveTextContent(/todos os itens já têm o mesmo preço e quantidade/i);
    await userEvent.click(screen.getByRole('button', { name: /registrar só os impostos/i }));
    await waitFor(() => expect(onClose).toHaveBeenCalledTimes(1));
    expect(onRecordTributos).toHaveBeenCalledTimes(1);
    expect(onRecordObservation).not.toHaveBeenCalled();
  });

  it('nota repetida em parte: grava só o item novo e não oferece imposto sem tributos', async () => {
    const onRecordObservation = vi.fn().mockResolvedValue('obs');
    const onRecordTributos = vi.fn().mockResolvedValue('salvo');
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(onRecordObservation)} onRecordTributos={onRecordTributos}
      referenceHistory={[{ id: 'a', uid: 'ficticio', productName: 'ARROZ TIPO 1 5KG', store: 'SUPERMERCADO EXEMPLO LTDA',
        observedAt: '2026-07-04', createdAt: '2026-07-04T12:00:00Z', unitPriceCents: 2145 as Centavos, quantity: '2', unit: 'un', schemaVersion: 1 }]} />);
    await pasteAndAnalyze(XML_FIXTURE);
    expect(await screen.findByTestId('nfce-ja-registrada')).toHaveTextContent(/1 de 2 itens/);
    await userEvent.click(screen.getByRole('button', { name: /registrar 1 preço/i }));
    await waitFor(() => expect(onRecordObservation).toHaveBeenCalledTimes(1));
    expect(onRecordObservation.mock.calls[0]?.[0]).toMatchObject({ productName: 'TOMATE KG' });
    expect(onRecordTributos).not.toHaveBeenCalled();
  });

  it('mesmo produto com outro preço ou outra data não é tratado como repetido', async () => {
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(vi.fn())} referenceHistory={[
      { id: 'a', uid: 'ficticio', productName: 'arroz tipo 1 5kg', store: 'supermercado exemplo ltda', observedAt: '2026-07-04',
        createdAt: '2026-07-04T12:00:00Z', unitPriceCents: 2000 as Centavos, quantity: '1', unit: 'un', schemaVersion: 1 },
      { id: 'b', uid: 'ficticio', productName: 'tomate kg', store: 'supermercado exemplo ltda', observedAt: '2026-07-03',
        createdAt: '2026-07-03T12:00:00Z', unitPriceCents: 899 as Centavos, quantity: '1', unit: 'kg', schemaVersion: 1 },
    ]} />);
    await pasteAndAnalyze(XML_FIXTURE);
    expect(await screen.findByRole('button', { name: /registrar 2 preços/i })).toBeEnabled();
    expect(screen.queryByTestId('nfce-ja-registrada')).not.toBeInTheDocument();
  });

  it.each([['quantidade diferente', XML_FIXTURE, '1'], ['unidade desconhecida', XML_FIXTURE.replace('<uCom>UN</uCom>', '<uCom>M2</uCom>'), '2']])('não desmarca %s com preço idêntico', async (_case, xml, quantity) => {
    const recorded = { ...PRICE_HISTORY[0]!, observedAt: '2026-07-04', unitPriceCents: 2145 as Centavos, quantity };
    render(<NfceImportPanel onClose={vi.fn()} onRecordObservations={batchOf(vi.fn())} referenceHistory={[recorded]} />);
    await pasteAndAnalyze(xml);
    expect(screen.queryByTestId('nfce-ja-registrada')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: /registrar 2 preços/i })).toBeEnabled();
  });

  it('bloqueia quantidade ou unidade desconhecida e permite confirmar ou desmarcar', async () => {
    const { onRecord } = setup();
    const invalid = XML_FIXTURE.replace('<qCom>2.0000</qCom>', '<qCom>0</qCom>').replace('<uCom>UN</uCom>', '<uCom>M2</uCom>');
    await pasteAndAnalyze(invalid);
    expect(screen.getAllByLabelText('Qtde')[0]).toHaveValue('');
    expect(screen.getAllByLabelText('Unidade')[0]).toHaveValue('');
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    expect(onRecord).not.toHaveBeenCalled();
    fireEvent.change(screen.getAllByLabelText('Qtde')[0]!, { target: { value: '2,5' } });
    fireEvent.change(screen.getAllByLabelText('Unidade')[0]!, { target: { value: 'un' } });
    await userEvent.click(screen.getByRole('button', { name: /registrar 2 preços/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(2));
    expect(onRecord.mock.calls[0]?.[0]).toMatchObject({ quantity: '2,5', unit: 'un' });
  });

  it('não impede os demais itens válidos se o item pendente for desmarcado', async () => {
    const { onRecord } = setup();
    await pasteAndAnalyze(XML_FIXTURE.replace('<qCom>2.0000</qCom>', '<qCom>0</qCom>'));
    await userEvent.click(screen.getByRole('checkbox', { name: 'ARROZ TIPO 1 5KG' }));
    await userEvent.click(screen.getByRole('button', { name: /registrar 1 preço/i }));
    await waitFor(() => expect(onRecord).toHaveBeenCalledTimes(1));
    expect(onRecord.mock.calls[0]?.[0]).toMatchObject({ productName: 'TOMATE KG' });
  });

  it('avisa quando a nota não informa impostos', async () => {
    setup();
    await pasteAndAnalyze(XML_FIXTURE);
    expect(await screen.findByTestId('nfce-tributos-ausentes')).toBeInTheDocument();
    expect(screen.queryByTestId('nfce-tributos')).not.toBeInTheDocument();
  });
});

describe('entrada assistida NFC-e de Goiás', () => {
  it('valida a chave por dígito e tipo de nota, sem pôr a chave no link da consulta manual', () => {
    const result = parseGoNfceAccessEntry(CHAVE_VALIDA);
    expect(result).toMatchObject({ key: CHAVE_VALIDA, mode: 'key' });
    expect(result?.consultationUrl).not.toContain(CHAVE_VALIDA);
    const direct = new URL(result!.directConsultationUrl!);
    expect(direct.origin + direct.pathname).toBe('https://nfeweb.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe');
    expect(direct.searchParams.get('p')).toBe(`${CHAVE_VALIDA}|3|1`);
    expect(parseGoNfceAccessEntry(CHAVE_VALIDA.slice(0, -1) + '1')).toBeNull();
    expect(parseGoNfceAccessEntry('1' + CHAVE_VALIDA)).toBeNull();
  });

  it('usa apenas o parâmetro da nota na URL oficial ao ler o QR Code', () => {
    const qr = parseGoNfceAccessEntry(`https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?tema=claro&p=${CHAVE_VALIDA}%7C3%7C1`);
    expect(qr).toMatchObject({ key: CHAVE_VALIDA, mode: 'qr' });
    const url = new URL(qr!.consultationUrl);
    expect(url.searchParams.get('p')).toBe(`${CHAVE_VALIDA}|3|1`);
    expect(url.searchParams.has('tema')).toBe(false);
    expect(parseGoNfceAccessEntry(`https://example.org/?p=${CHAVE_VALIDA}`)).toBeNull();
  });
  it('aceita o QR oficial atual, converte QR antigo para HTTPS e recusa outros destinos', () => {
    const path = '/nfeweb/sites/nfce/danfeNFCe';
    const query = `?p=${CHAVE_VALIDA}%7C3%7C1`;
    const current = `https://nfeweb.sefaz.go.gov.br${path}${query}`;
    expect(parseGoNfceAccessEntry(current)?.consultationUrl).toBe(current);
    expect(parseGoNfceAccessEntry(`http://nfe.sefaz.go.gov.br${path}${query}`)?.consultationUrl).toBe(current);
    expect(parseGoNfceAccessEntry(`https://nfeweb.sefaz.go.gov.br.evil.invalid${path}${query}`)).toBeNull();
    expect(parseGoNfceAccessEntry(`${current}&p=${CHAVE_VALIDA}`)).toBeNull();
  });

  it('não inventa dados do QR de contingência ao receber só a chave', () => {
    // Chave sintética: tipo de emissão 9, com dígito verificador recalculado.
    const body = CHAVE_VALIDA.slice(0, 34) + '9' + CHAVE_VALIDA.slice(35, 43);
    const sum = [...body].reverse().reduce((total, digit, i) => total + Number(digit) * (i % 8 + 2), 0);
    const remaining = 11 - sum % 11;
    const key = body + String(remaining >= 10 ? 0 : remaining);
    expect(parseGoNfceAccessEntry(key)).toMatchObject({ key, mode: 'key' });
    expect(parseGoNfceAccessEntry(key)?.directConsultationUrl).toBeUndefined();
  });

});
