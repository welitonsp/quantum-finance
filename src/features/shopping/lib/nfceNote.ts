// Nota fiscal guardada (tabela public.nfce_notas): o documento inteiro, item a
// item, como foi lido. Nada é estimado: o que a fonte não informa fica nulo.
import Decimal from 'decimal.js';
import type { Centavos } from '../../../shared/types/money';
import { nfceRecordingDate } from './nfceDate';
import type { NfceParseResult, NfceTributos } from './nfceParser';

export type NfceOrigem = 'xml' | 'html' | 'pdf';

/** Item como gravado no banco (as chaves são conferidas por nfce_itens_valid). */
export interface NfceNotaItemRow {
  descricao: string;
  codigo: string | null;
  ean: string | null;
  ncm: string | null;
  unidade: string | null;
  quantidade: string | null;
  valor_unitario: string | null;
  bruto_cents: number;
  desconto_cents: number;
  acrescimo_cents: number;
  aproximado_cents: number | null;
  ibs_cents: number | null;
  cbs_cents: number | null;
}

export interface NfceNotaInsert {
  chave_acesso: string;
  emitente: string;
  emitente_cnpj: string;
  emitido_em: string;
  origem: NfceOrigem;
  produtos_cents: number;
  desconto_cents: number | null;
  acrescimo_cents: number | null;
  total_cents: number;
  aproximado_cents: number | null;
  ibs_cents: number | null;
  cbs_cents: number | null;
  itens: NfceNotaItemRow[];
}

const SEM_TRIBUTOS: NfceTributos = { aproximadoCents: null, ibsCents: null, cbsCents: null };

/** "21.4500000000", "R$ 1.234,50" ou "0,748" em decimal com ponto; duvidoso vira null. */
export function decimalFiscal(raw: string, origem: NfceOrigem): string | null {
  let text = raw.replace(/R\$/i, '').trim();
  if (text.includes(',') || origem === 'html') {
    if (/^\d{1,3}(?:\.\d{3})+,\d+$/.test(text)) text = text.replace(/\./g, '');
    // Na página, "1.234" pode ser mil duzentos e trinta e quatro ou 1,234.
    else if (/^\d{1,3}(?:\.\d{3})+$/.test(text)) return null;
    text = text.replace(',', '.');
  }
  return /^\d{1,12}(?:\.\d{1,10})?$/.test(text) ? new Decimal(text).toFixed() : null;
}

const textOrNull = (value: string, max: number): string | null => value.trim().slice(0, max) || null;

export function buildNota(parsed: NfceParseResult, origem: NfceOrigem, confirmedAt?: Date): NfceNotaInsert {
  return {
    chave_acesso: parsed.chaveAcesso,
    emitente: parsed.emitenteNome.trim().slice(0, 80),
    emitente_cnpj: parsed.emitenteCnpj,
    emitido_em: nfceRecordingDate(parsed.emitidoEm, confirmedAt),
    origem,
    produtos_cents: parsed.somaItensCents,
    desconto_cents: parsed.ajustes?.descontoCents ?? parsed.resumoHtml?.descontoCents ?? null,
    acrescimo_cents: parsed.ajustes?.acrescimoCents ?? null,
    total_cents: parsed.totalNotaCents,
    aproximado_cents: parsed.tributos.aproximadoCents,
    ibs_cents: parsed.tributos.ibsCents,
    cbs_cents: parsed.tributos.cbsCents,
    itens: parsed.itens.map(item => {
      const tributos = item.tributos ?? SEM_TRIBUTOS;
      return {
        descricao: item.descricaoFiscal.trim().slice(0, 240),
        codigo: textOrNull(item.codigo, 60),
        ean: item.ean,
        ncm: item.ncm ?? null,
        unidade: textOrNull(item.unidade, 10),
        quantidade: decimalFiscal(item.quantidadeStr, origem),
        valor_unitario: decimalFiscal(item.valorUnitarioStr, origem),
        bruto_cents: item.totalCents,
        desconto_cents: item.descontoCents,
        acrescimo_cents: item.acrescimoCents ?? 0,
        aproximado_cents: tributos.aproximadoCents,
        ibs_cents: tributos.ibsCents,
        cbs_cents: tributos.cbsCents,
      };
    }),
  };
}

/**
 * Total da nota menos (produtos − desconto + acréscimo). Zero = fecha. Diferente
 * de zero é mostrado, nunca corrigido: pode ser desconto que a página não informa.
 */
export function diferencaDaNota(nota: Pick<NfceNotaInsert, 'produtos_cents' | 'desconto_cents' | 'acrescimo_cents' | 'total_cents'>): number {
  return nota.total_cents - (nota.produtos_cents - (nota.desconto_cents ?? 0) + (nota.acrescimo_cents ?? 0));
}

/** Valor do item depois do desconto e do acréscimo dele. */
export function liquidoDoItem(item: Pick<NfceNotaItemRow, 'bruto_cents' | 'desconto_cents' | 'acrescimo_cents'>): Centavos {
  return (item.bruto_cents - item.desconto_cents + item.acrescimo_cents) as Centavos;
}
