// Parser offline determinístico de NFC-e (modelo 65) — FASE Compras Inteligentes.
// Escopo autorizado: docs/product/FASE_COMPRAS_RADAR_GITHUB_NFCE_2026-07-04.md
//
// ZERO I/O e ZERO REDE por contrato: recebe uma string XML (fixture, arquivo
// colado pelo usuário) e extrai itens fiscais. Fetch real de NFC-e permanece
// BLOQUEADO até o gate SSRF do threat model passar — este módulo nunca deve
// ganhar código de rede.
//
// Regras monetárias do projeto:
// - Valores fiscais de 2 casas (vProd, vDesc, vNF) → centavos inteiros via
//   Decimal.js, com verificação de integralidade (nunca Math.round/parseFloat).
// - vUnCom/qCom (até 10/4 casas) NÃO são convertidos para centavos: são
//   preservados como string fiscal original; a verdade financeira do item é vProd.
// - Dados do destinatário (CPF do comprador) NUNCA são extraídos (LGPD).

import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';

export interface NfceItem {
  /** Código interno do produto no emitente (cProd). */
  codigo: string;
  /** GTIN/EAN quando presente e numérico (cEAN); null para "SEM GTIN". */
  ean: string | null;
  /** Descrição fiscal ORIGINAL, imutável (xProd). */
  descricaoFiscal: string;
  /** Unidade comercial (uCom), ex.: UN, KG. */
  unidade: string;
  /** Quantidade comercial como string fiscal original (qCom). */
  quantidadeStr: string;
  /** Valor unitário como string fiscal original (vUnCom) — pode ter sub-centavo. */
  valorUnitarioStr: string;
  /** Total do item em centavos (vProd) — fonte financeira canônica. */
  totalCents: Centavos;
  /** Desconto do item em centavos (vDesc), 0 se ausente. */
  descontoCents: Centavos;
  /** Frete, seguro e outras despesas do item (vFrete, vSeg, vOutro). Só no XML. */
  acrescimoCents?: Centavos;
  /** Código fiscal da mercadoria (NCM). Só no XML. */
  ncm?: string | null;
  /** Tributos que a nota informa para este item. Só no XML. */
  tributos?: NfceTributos;
}

/**
 * Tributos informados na própria NFC-e. Informativo e opcional: um valor
 * ausente ou malformado vira null e NUNCA derruba a leitura dos itens.
 */
export interface NfceTributos {
  /** Valor aproximado total dos tributos (Lei 12.741/2012): ICMSTot/vTotTrib
   *  no XML ou a linha "Tributos Totais Incidentes" da consulta. */
  aproximadoCents: Centavos | null;
  /** IBS total da nota (Reforma Tributária, grupo IBSCBSTot/gIBS/vIBS). */
  ibsCents: Centavos | null;
  /** CBS total da nota (Reforma Tributária, grupo IBSCBSTot/gCBS/vCBS). */
  cbsCents: Centavos | null;
}

/** true quando a nota traz ao menos um valor de tributo. */
export function temTributos(t: NfceTributos): boolean {
  return t.aproximadoCents !== null || t.ibsCents !== null || t.cbsCents !== null;
}

export interface NfceParseResult {
  /** Chave de acesso (44 dígitos) extraída de infNFe@Id, já validada por DV. */
  chaveAcesso: string;
  /** Nome do emitente (emit/xNome). */
  emitenteNome: string;
  /** CNPJ do emitente (emit/CNPJ) — dado público do estabelecimento. */
  emitenteCnpj: string;
  /** Data/hora de emissão como string fiscal original (ide/dhEmi no XML);
   *  null quando a fonte (HTML colado) não expõe o campo de forma confiável. */
  emitidoEm: string | null;
  itens: NfceItem[];
  /** Total efetivo da nota em centavos (vNF no XML; valor a pagar no HTML quando informado). */
  totalNotaCents: Centavos;
  /** Valores declarados na consulta HTML; não estima nem distribui descontos entre itens. */
  resumoHtml?: { valorBrutoCents: Centavos | null; descontoCents: Centavos | null; valorAPagarCents: Centavos | null };
  /** Desconto e acréscimos totais que o XML declara (ICMSTot). */
  ajustes?: { descontoCents: Centavos; acrescimoCents: Centavos };
  /** Soma de totalCents dos itens (conferência; difere de vNF com descontos globais). */
  somaItensCents: Centavos;
  /** Tributos que a nota informa (aproximados, IBS e CBS). */
  tributos: NfceTributos;
}

export type NfceParseErrorCode =
  | 'xml_invalido'
  | 'protocolo_inconsistente'
  | 'uso_denegado'
  | 'nao_e_nfce'
  | 'chave_ausente'
  | 'chave_invalida'
  | 'valor_monetario_invalido'
  | 'sem_itens'
  | 'campo_obrigatorio_ausente';

export class NfceParseError extends Error {
  readonly code: NfceParseErrorCode;
  constructor(code: NfceParseErrorCode, message: string) {
    super(message);
    this.name = 'NfceParseError';
    this.code = code;
  }
}

const NFCE_MODELO = '65';
const CHAVE_RE = /^\d{44}$/;

/**
 * Valida a chave de acesso de 44 dígitos pelo dígito verificador (módulo 11,
 * pesos 2..9 da direita para a esquerda sobre os 43 primeiros dígitos).
 */
export function isValidChaveAcesso(chave: string): boolean {
  if (!CHAVE_RE.test(chave)) return false;

  let peso = 2;
  let soma = 0;
  for (let i = 42; i >= 0; i--) {
    soma += Number(chave[i]) * peso;
    peso = peso === 9 ? 2 : peso + 1;
  }
  const resto = soma % 11;
  const dv = resto === 0 || resto === 1 ? 0 : 11 - resto;
  return dv === Number(chave[43]);
}

/**
 * Extrai a chave de acesso de uma string arbitrária (URL de QR Code, texto
 * colado, atributo Id). NÃO valida host nem faz fetch — apenas localiza uma
 * sequência de 44 dígitos com DV válido.
 */
export function extractChaveAcesso(raw: string): string | null {
  const matches = raw.match(/\d{44}/g);
  if (!matches) return null;
  for (const candidate of matches) {
    if (isValidChaveAcesso(candidate)) return candidate;
  }
  return null;
}

/** Converte valor fiscal de 2 casas ("12.34") em centavos inteiros, fail-closed. */
function fiscalToCents(raw: string, field: string): Centavos {
  const trimmed = raw.trim();
  if (!/^\d+(\.\d{1,2})?$/.test(trimmed)) {
    throw new NfceParseError('valor_monetario_invalido', `Valor fiscal inválido em ${field}.`);
  }
  const cents = new Decimal(trimmed).times(100);
  if (!cents.isInteger() || !cents.abs().lessThanOrEqualTo(Number.MAX_SAFE_INTEGER)) {
    throw new NfceParseError('valor_monetario_invalido', `Valor fiscal não-integral em ${field}.`);
  }
  return cents.toNumber() as Centavos;
}

/** Como fiscalToCents, mas fail-soft: ausente ou malformado → null. */
function optionalFiscalToCents(raw: string | null): Centavos | null {
  if (raw === null) return null;
  try {
    return fiscalToCents(raw, 'tributo');
  } catch {
    return null;
  }
}

/** Primeiro filho DIRETO de `parent` com a tag (não desce nos itens). */
function childOf(parent: Element | null | undefined, tag: string): Element | null {
  if (!parent) return null;
  for (const child of Array.from(parent.children)) {
    if (child.localName === tag) return child;
  }
  return null;
}

/**
 * Tributos do bloco <total>. Lê só os totais da nota (filhos diretos), nunca
 * os grupos por item (det/imposto), para não somar nem confundir valores.
 */
export function extractTributosXml(infNFe: Element): NfceTributos {
  const total = childOf(infNFe, 'total');
  const icmsTot = childOf(total, 'ICMSTot');
  const ibsCbsTot = childOf(total, 'IBSCBSTot');
  return {
    aproximadoCents: optionalFiscalToCents(childOf(icmsTot, 'vTotTrib')?.textContent?.trim() ?? null),
    ibsCents: optionalFiscalToCents(childOf(childOf(ibsCbsTot, 'gIBS'), 'vIBS')?.textContent?.trim() ?? null),
    cbsCents: optionalFiscalToCents(childOf(childOf(ibsCbsTot, 'gCBS'), 'vCBS')?.textContent?.trim() ?? null),
  };
}

/** Soma os filhos diretos informados; ausente conta zero e valor malformado é recusado. */
function sumFiscal(parent: Element, tags: readonly string[]): Centavos {
  return tags.reduce((acc, tag) => {
    const raw = childOf(parent, tag)?.textContent?.trim();
    return acc + (raw ? fiscalToCents(raw, tag) : 0);
  }, 0) as Centavos;
}

/** Tributos do próprio item (det/imposto); ausência vira null, nunca estimativa. */
function extractTributosItem(det: Element): NfceTributos {
  const imposto = childOf(det, 'imposto');
  const ibsCbs = childOf(childOf(imposto, 'IBSCBS'), 'gIBSCBS');
  return {
    aproximadoCents: optionalFiscalToCents(childOf(imposto, 'vTotTrib')?.textContent?.trim() ?? null),
    ibsCents: optionalFiscalToCents(childOf(ibsCbs, 'vIBS')?.textContent?.trim() ?? null),
    cbsCents: optionalFiscalToCents(childOf(childOf(ibsCbs, 'gCBS'), 'vCBS')?.textContent?.trim() ?? null),
  };
}

function textOf(parent: Element, tag: string): string | null {
  const el = parent.getElementsByTagName(tag)[0];
  const text = el?.textContent?.trim();
  return text ? text : null;
}

function requireText(parent: Element, tag: string): string {
  const text = textOf(parent, tag);
  if (text === null) {
    throw new NfceParseError('campo_obrigatorio_ausente', `Campo fiscal obrigatório ausente: ${tag}.`);
  }
  return text;
}

/** Interpreta o protocolo fornecido no XML; não confirma autenticidade nem situação atual no fisco. */
function checkNfceProtocol(root: Element, infNFe: Element, chave: string): void {
  const children = (parent: Element, tag: string) =>
    Array.from(parent.children).filter((el) => el.localName === tag);
  if (root.localName !== 'nfeProc') return;
  const protocols = children(root, 'protNFe');
  if (protocols.length === 0) return; // XML sem protocolo continua aceito; isso não comprova autorização.

  const inconsistent = () => new NfceParseError(
    'protocolo_inconsistente',
    'Não consegui vincular o protocolo à NFC-e. Confira o arquivo XML da nota e tente novamente.',
  );
  const one = (parent: Element, tag: string): Element => {
    const matches = children(parent, tag);
    const el = matches[0];
    if (matches.length !== 1 || !el || el.namespaceURI !== root.namespaceURI) throw inconsistent();
    return el;
  };
  const value = (parent: Element, tag: string): string => {
    const el = one(parent, tag);
    if (el.children.length !== 0) throw inconsistent();
    return el.textContent?.trim() ?? '';
  };

  if (one(one(root, 'NFe'), 'infNFe') !== infNFe) throw inconsistent();
  const protocol = one(one(root, 'protNFe'), 'infProt');
  if (value(protocol, 'chNFe') !== chave) throw inconsistent();
  const status = value(protocol, 'cStat');
  if (!/^\d{3}$/.test(status)) throw inconsistent();

  // MOC 7.0: 110 e variantes históricas de uso denegado (301, 302, 303).
  if (/^(110|301|302|303)$/.test(status)) {
    throw new NfceParseError(
      'uso_denegado',
      'O protocolo do XML indica uso denegado. A nota não foi importada.',
    );
  }
}

/**
 * Faz o parse de um XML de NFC-e (modelo 65). Determinístico, sem rede.
 * Lança NfceParseError com código estável para roteamento de UI.
 */
export function parseNfceXml(xml: string): NfceParseResult {
  const doc = new DOMParser().parseFromString(xml, 'text/xml');
  if (doc.getElementsByTagName('parsererror').length > 0) {
    throw new NfceParseError('xml_invalido', 'XML malformado.');
  }

  const infNFe = doc.getElementsByTagName('infNFe')[0];
  if (!infNFe) throw new NfceParseError('nao_e_nfce', 'Documento não contém infNFe.');

  const ide = infNFe.getElementsByTagName('ide')[0];
  if (!ide || textOf(ide, 'mod') !== NFCE_MODELO) {
    throw new NfceParseError('nao_e_nfce', 'Documento não é NFC-e (modelo 65).');
  }

  const idAttr = infNFe.getAttribute('Id') ?? '';
  const chaveAcesso = extractChaveAcesso(idAttr);
  if (!chaveAcesso) {
    if (!/\d{44}/.test(idAttr)) {
      throw new NfceParseError('chave_ausente', 'Chave de acesso ausente em infNFe@Id.');
    }
    throw new NfceParseError('chave_invalida', 'Chave de acesso com dígito verificador inválido.');
  }

  checkNfceProtocol(doc.documentElement, infNFe, chaveAcesso);

  const emit = infNFe.getElementsByTagName('emit')[0];
  if (!emit) throw new NfceParseError('campo_obrigatorio_ausente', 'Bloco emit ausente.');

  const dets = Array.from(infNFe.getElementsByTagName('det'));
  if (dets.length === 0) throw new NfceParseError('sem_itens', 'NFC-e sem itens (det).');

  const itens: NfceItem[] = dets.map((det) => {
    const prod = det.getElementsByTagName('prod')[0];
    if (!prod) {
      throw new NfceParseError('campo_obrigatorio_ausente', 'Item det sem bloco prod.');
    }
    const eanRaw = textOf(prod, 'cEAN');
    const vDescRaw = textOf(prod, 'vDesc');
    const ncmRaw = textOf(prod, 'NCM');
    return {
      codigo: requireText(prod, 'cProd'),
      ean: eanRaw && /^\d{8,14}$/.test(eanRaw) ? eanRaw : null,
      descricaoFiscal: requireText(prod, 'xProd'),
      unidade: requireText(prod, 'uCom'),
      quantidadeStr: requireText(prod, 'qCom'),
      valorUnitarioStr: requireText(prod, 'vUnCom'),
      totalCents: fiscalToCents(requireText(prod, 'vProd'), 'vProd'),
      descontoCents: vDescRaw ? fiscalToCents(vDescRaw, 'vDesc') : (0 as Centavos),
      acrescimoCents: sumFiscal(prod, ['vFrete', 'vSeg', 'vOutro']),
      ncm: ncmRaw && /^\d{2,8}$/.test(ncmRaw) ? ncmRaw : null,
      tributos: extractTributosItem(det),
    };
  });

  const icmsTot = infNFe.getElementsByTagName('ICMSTot')[0];
  if (!icmsTot) throw new NfceParseError('campo_obrigatorio_ausente', 'Bloco ICMSTot ausente.');

  const somaItensCents = itens.reduce((acc, item) => acc + item.totalCents, 0) as Centavos;

  return {
    chaveAcesso,
    emitenteNome: requireText(emit, 'xNome'),
    emitenteCnpj: requireText(emit, 'CNPJ'),
    emitidoEm: requireText(ide, 'dhEmi'),
    itens,
    totalNotaCents: fiscalToCents(requireText(icmsTot, 'vNF'), 'vNF'),
    ajustes: {
      descontoCents: sumFiscal(icmsTot, ['vDesc']),
      acrescimoCents: sumFiscal(icmsTot, ['vST', 'vFCPST', 'vFrete', 'vSeg', 'vII', 'vIPI', 'vIPIDevol', 'vOutro']),
    },
    somaItensCents,
    tributos: extractTributosXml(infNFe),
  };
}
