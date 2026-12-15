// Parser offline de HTML COLADO da consulta pública de NFC-e — FASE Compras
// Inteligentes, entregável 2 (docs/product/FASE_COMPRAS_RADAR_GITHUB_NFCE_2026-07-04.md).
//
// Cenário: quando a consulta da SEFAZ exige CAPTCHA, o usuário abre a página
// no navegador e COLA o HTML aqui. ZERO I/O e ZERO REDE por contrato — este
// módulo nunca deve ganhar código de fetch (isso pertence ao gate SSRF futuro).
//
// Layout suportado: "portal nacional" da consulta resumida de NFC-e (spans
// .txtTit/.Rqtd/.RvlUnit/.valor em #tabResult, chave em .chave), usado por
// várias UFs. Layouts fora desse padrão → erro claro, nunca dado inventado.
//
// Regras monetárias: valores BRL ("1.234,56") → centavos inteiros via
// Decimal.js fail-closed (nunca Math.round/parseFloat). EAN não existe na
// página pública → sempre null. Dados do consumidor nunca são extraídos.

import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';
import { nfceCivilDate } from './nfceDate';
import {
  extractChaveAcesso,
  NfceParseError,
  parseNfceXml,
  type NfceItem,
  type NfceParseResult,
  type NfceTributos,
} from './nfceParser';

/** Converte valor em formato BRL ("1.234,56", "R$ 42,90") em centavos, fail-closed. */
export function brlToCents(raw: string, field: string): Centavos {
  const normalized = raw
    .replace(/R\$/gi, '')
    .replace(/\s+/g, '')
    .replace(/\./g, '')
    .replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) {
    throw new NfceParseError('valor_monetario_invalido', `Valor BRL inválido em ${field}.`);
  }
  const cents = new Decimal(normalized).times(100);
  if (!cents.isInteger() || !cents.abs().lessThanOrEqualTo(Number.MAX_SAFE_INTEGER)) {
    throw new NfceParseError('valor_monetario_invalido', `Valor BRL não-integral em ${field}.`);
  }
  return cents.toNumber() as Centavos;
}

/** Como brlToCents, mas fail-soft: malformado → null. */
function optionalBrlToCents(raw: string): Centavos | null {
  try {
    return brlToCents(raw, 'tributo');
  } catch {
    return null;
  }
}

function textContent(el: Element | null | undefined): string {
  return el?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

/** Remove o rótulo em <strong> (ex.: "Qtde.:2" → "2"). */
function stripLabel(el: Element | null | undefined): string {
  if (!el) return '';
  const clone = el.cloneNode(true) as Element;
  for (const strong of Array.from(clone.getElementsByTagName('strong'))) {
    strong.remove();
  }
  return textContent(clone);
}

/**
 * Faz o parse do HTML da consulta pública de NFC-e (layout portal nacional).
 * Determinístico, sem rede. Lança NfceParseError com código estável.
 */
export function parseNfceHtml(html: string): NfceParseResult {
  return parseNfceHtmlContent(html, false);
}

const MAX_CLIPBOARD_HTML_BYTES = 512 * 1024;

export function parseNfceClipboardHtml(html: string): NfceParseResult {
  if (html.length > MAX_CLIPBOARD_HTML_BYTES || new TextEncoder().encode(html).length > MAX_CLIPBOARD_HTML_BYTES) {
    throw clipboardIncomplete();
  }
  return parseNfceHtmlContent(html, true);
}

function clipboardIncomplete(): NfceParseError {
  return new NfceParseError(
    'campo_obrigatorio_ausente',
    'Não consegui confirmar todos os itens copiados. Copie a página inteira da consulta ou selecione o PDF ou XML da nota.',
  );
}

/** A consulta resumida de Goiás expõe a data civil após o rótulo Emissão. */
function readIssueDate(doc: DocumentFragment, chave: string): string | null {
  const dates = new Set<string>();
  for (const label of Array.from(doc.querySelectorAll('strong'))) {
    if (!/^emiss[ãa]o\s*:\s*$/i.test(textContent(label))) continue;
    const value = textContent(label.parentElement);
    const match = /emiss[ãa]o\s*:\s*(\d{2})\/(\d{2})\/(\d{4})(?=\s|$)/i.exec(value);
    if (!match) continue;
    const civil = `${match[3]}-${match[2]}-${match[1]}`;
    // Confere o ano/mês fiscal codificado na própria chave; nunca supõe fuso.
    if (nfceCivilDate(civil) === civil && `${civil.slice(2, 4)}${civil.slice(5, 7)}` === chave.slice(2, 6)) dates.add(civil);
  }
  return dates.size === 1 ? (Array.from(dates)[0] ?? null) : null;
}

function parseNfceHtmlContent(html: string, fromClipboardSelection: boolean): NfceParseResult {
  // O conteúdo nunca é anexado à página. Imagens, scripts e outros
  // subrecursos ficam no documento inerte do template.
  const template = document.createElement('template');
  template.innerHTML = html;
  const doc = template.content;
  for (const el of doc.querySelectorAll('script, style, noscript, head, template')) el.remove();
  const itemTables = doc.querySelectorAll('#tabResult');
  const keyElements = doc.querySelectorAll('.chave');
  if (itemTables.length > 1 || keyElements.length > 1) {
    throw new NfceParseError(
      'campo_obrigatorio_ausente',
      'Cole o conteúdo de uma única NFC-e por vez, com uma tabela de produtos e uma chave de acesso.',
    );
  }
  if (fromClipboardSelection && (itemTables.length !== 1 || keyElements.length !== 1)) {
    throw clipboardIncomplete();
  }

  // Chave de acesso: âncora de confiança — sem ela (com DV válido), rejeita.
  const chaveEl = keyElements[0];
  const displayedKey = textContent(chaveEl).replace(/\s+/g, '');
  if (fromClipboardSelection && !/^\d{20}65\d{22}$/.test(displayedKey)) throw clipboardIncomplete();
  const chaveAcesso = extractChaveAcesso(displayedKey)
    ?? (fromClipboardSelection ? null : extractChaveAcesso(html.replace(/[\s.-]+/g, '')));
  if (!chaveAcesso) {
    throw new NfceParseError(
      'chave_ausente',
      'Chave de acesso não encontrada no HTML colado (ou DV inválido). Cole a página completa da consulta.',
    );
  }

  const rows = Array.from(itemTables[0]?.querySelectorAll('tr') ?? []);
  const itens: NfceItem[] = [];
  const knownUnits = /^(?:UN|UND|UNID|PC|KG|G|GR|L|LT|LTS|ML|CX|PCT|PT|DZ)$/i;
  for (const row of rows) {
    const desc = row.querySelector('.txtTit');
    const valorEl = row.querySelector('.valor');
    if (fromClipboardSelection && (desc || valorEl)) {
      const quantity = stripLabel(row.querySelector('.Rqtd'));
      if (!textContent(desc) || !textContent(valorEl) ||
        !knownUnits.test(stripLabel(row.querySelector('.RUN'))) ||
        !/^\d+(?:[.,]\d+)?$/.test(quantity) || !/[1-9]/.test(quantity) ||
        !stripLabel(row.querySelector('.RvlUnit'))
      ) throw clipboardIncomplete();
    }
    if (!desc || !valorEl) continue; // linha de layout, não de item

    const codigoRaw = textContent(row.querySelector('.RCod'));
    const codigoMatch = codigoRaw.match(/C[óo]digo:\s*([^)]+)\)?/i);

    itens.push({
      codigo: codigoMatch?.[1]?.trim() ?? '',
      ean: null, // a página pública não expõe GTIN
      descricaoFiscal: textContent(desc),
      unidade: stripLabel(row.querySelector('.RUN')),
      quantidadeStr: stripLabel(row.querySelector('.Rqtd')),
      valorUnitarioStr: stripLabel(row.querySelector('.RvlUnit')),
      totalCents: brlToCents(textContent(valorEl), 'valor do item'),
      descontoCents: 0 as Centavos, // desconto por item não aparece na consulta resumida
    });
  }
  if (itens.length === 0) {
    throw new NfceParseError('sem_itens', 'Nenhum item encontrado no HTML (esperado #tabResult).');
  }

  // Valor a pagar é o total efetivo após descontos; preserve o bruto separadamente.
  // Tributos (informativos, fail-soft): "Tributos Totais Incidentes (Lei
  // Federal 12.741/2012)" e, quando a UF já exibe, linhas de IBS e CBS.
  let totalNotaCents: Centavos | null = null;
  let valorAPagar: Centavos | null = null;
  let descontoCents: Centavos | null = null;
  const declaredItemCounts: string[] = [];
  const tributos: NfceTributos = { aproximadoCents: null, ibsCents: null, cbsCents: null };
  for (const linha of Array.from(doc.querySelectorAll('#totalNota #linhaTotal, #linhaTotal'))) {
    const label = textContent(linha.querySelector('label')).toLowerCase();
    const num = linha.querySelector('.totalNumb');
    if (/^q(?:td\.?|tde\.?|uantidade) total de itens\s*:?$/.test(label)) {
      declaredItemCounts.push(textContent(num));
    }
    if (!num) continue;
    if (label.includes('tributo')) tributos.aproximadoCents ??= optionalBrlToCents(textContent(num));
    else if (/\bibs\b/.test(label)) tributos.ibsCents ??= optionalBrlToCents(textContent(num));
    else if (/\bcbs\b/.test(label)) tributos.cbsCents ??= optionalBrlToCents(textContent(num));
    else if (label.includes('valor total')) totalNotaCents = brlToCents(textContent(num), 'valor total');
    else if (label.includes('valor a pagar')) valorAPagar = brlToCents(textContent(num), 'valor a pagar');
    else if (/^descontos?\b/.test(label)) descontoCents = brlToCents(textContent(num), 'desconto');
  }
  const declaredCount = declaredItemCounts[0] ?? '';
  if ((fromClipboardSelection || declaredItemCounts.length > 0) && (
    declaredItemCounts.length !== 1 || !/^\d{1,5}$/.test(declaredCount) || Number(declaredCount) !== itens.length
  )) throw clipboardIncomplete();
  const total = valorAPagar ?? totalNotaCents;
  if (total === null) {
    throw new NfceParseError('campo_obrigatorio_ausente', 'Total da nota não encontrado no HTML.');
  }

  // Emitente: .txtTopo (nome) + primeiro CNPJ no texto (dado público da loja).
  const emitenteNome = textContent(doc.querySelector('.txtTopo'));
  if (!emitenteNome) {
    throw new NfceParseError('campo_obrigatorio_ausente', 'Nome do emitente não encontrado no HTML.');
  }
  const cnpjMatch = (doc.textContent ?? '').match(/CNPJ:?\s*([\d./-]{14,18})/i);
  const emitenteCnpj = cnpjMatch?.[1]?.replace(/\D/g, '') ?? '';
  if (!/^\d{14}$/.test(emitenteCnpj)) {
    throw new NfceParseError('campo_obrigatorio_ausente', 'CNPJ do emitente não encontrado no HTML.');
  }

  const somaItensCents = itens.reduce((acc, i) => acc + i.totalCents, 0) as Centavos;

  return {
    chaveAcesso,
    emitenteNome,
    emitenteCnpj,
    emitidoEm: readIssueDate(doc, chaveAcesso),
    itens,
    totalNotaCents: total,
    resumoHtml: { valorBrutoCents: totalNotaCents, descontoCents, valorAPagarCents: valorAPagar },
    somaItensCents,
    tributos,
  };
}

/**
 * Ponto de entrada único para conteúdo colado: detecta XML fiscal vs HTML da
 * consulta pública e roteia para o parser adequado. Sem rede, sempre.
 */
export function parseNfceDocument(raw: string): NfceParseResult {
  return parseNfceDocumentWithSource(raw).result;
}

export function parseNfceDocumentWithSource(raw: string): {
  source: 'xml' | 'html';
  result: NfceParseResult;
} {
  const trimmed = raw.trimStart();
  const looksLikeXml =
    trimmed.startsWith('<?xml') || /<(nfeProc|NFe|infNFe)[\s>]/.test(trimmed.slice(0, 2000));
  return looksLikeXml
    ? { source: 'xml', result: parseNfceXml(raw) }
    : { source: 'html', result: parseNfceHtml(raw) };
}
