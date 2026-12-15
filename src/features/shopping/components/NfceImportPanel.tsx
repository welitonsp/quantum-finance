// Importação de NFC-e por conteúdo COLADO (XML fiscal ou HTML da consulta
// pública) — FASE Compras Inteligentes, entregável 4.
// ZERO rede: todo o parse é local (parseNfceDocument). Fetch real permanece
// bloqueado até a fase própria consumir o gate SSRF (functions/src/nfceUrlGate.ts).
//
// Contrato de governança: NADA é gravado sem revisão humana — o usuário vê
// os itens extraídos, ajusta preço/unidade, desmarca o que não quer e só
// então confirma. Cada item confirmado vira uma priceObservation via a
// callable server-trusted recordPriceObservation.

import { useMemo, useRef, useState, type ClipboardEvent } from 'react';
import { ClipboardPaste, X, AlertTriangle, CheckCircle2, Landmark } from 'lucide-react';
import toast from 'react-hot-toast';
import Decimal from 'decimal.js';
import { formatBRL } from '../../../shared/types/money';
import type { Centavos } from '../../../shared/types/money';
import type { PriceObservationCreateInput } from '../../../shared/schemas/shoppingSchemas';
import NfceQrCamera from './NfceQrCamera';
import { parseGoNfceAccessEntry } from '../lib/nfceAccessEntry';
import { NfcePdfImportError } from '../lib/nfcePdfLayout';
import type { PriceObservation } from '../../../shared/types/shopping';
import { indexPriorNfcePrices, nfcePriceKey } from '../lib/nfcePriceReference';
import { nfceCivilDate, nfceRecordingDate } from '../lib/nfceDate';
import { classifyProduct, type ProductIdentity } from '../lib/productIdentity';
import ProductAISuggestionPanel from './ProductAISuggestionPanel';
import ProductAliasEditor from './ProductAliasEditor';
import { buildReceiptPayload, type NfceImportSource, type ReceiptPayload, type ReceiptResult } from '../lib/nfceReceiptLedger';
import { applyProductAlias, resolveProductAlias } from '../lib/productAlias';
import type { ProductAliasMemory } from '../hooks/useProductAliasMemory';
import { parseNfceClipboardHtml, parseNfceDocumentWithSource } from '../lib/nfceHtmlParser';
import { NfceParseError, temTributos, type NfceParseResult } from '../lib/nfceParser';
import type { SalvarTributosResultado } from '../hooks/useNfceTributos';

interface Props {
  onClose: () => void;
  referenceHistory?: readonly PriceObservation[] | undefined;
  aliasMemory?: ProductAliasMemory | undefined;
  onRecordReceipt?: ((payload: ReceiptPayload) => Promise<ReceiptResult>) | undefined;
  onRecordObservation: (payload: PriceObservationCreateInput) => Promise<string>;
  /** Guarda os impostos da nota para o resumo mensal (opcional). */
  onRecordTributos?: (parsed: NfceParseResult, confirmedAt: Date) => Promise<SalvarTributosResultado>;
}

interface ReviewItem {
  include: boolean;
  recorded: boolean;
  productName: string;
  identity: ProductIdentity;
  quantity: string;
  unit: string;
  unitConfirmed: boolean;
  /** Preço unitário em centavos; 0 = pendente de ajuste manual. */
  unitPriceCents: Centavos;
  documentTotalCents?: Centavos;
}

const UNIT_OPTIONS = ['un', 'kg', 'g', 'L', 'mL', 'cx', 'pct', 'dz'] as const;

/** uCom fiscal → unidade conhecida do catálogo; unidade desconhecida não é referência. */
function mapUnidade(uCom: string): string | undefined {
  const key = uCom.trim().toUpperCase();
  const map: Record<string, string> = {
    UN: 'un', UND: 'un', UNID: 'un', PC: 'un',
    KG: 'kg', G: 'g', GR: 'g',
    L: 'L', LT: 'L', LTS: 'L', ML: 'mL',
    CX: 'cx', PCT: 'pct', PT: 'pct', DZ: 'dz',
  };
  return map[key];
}

/** "2.0000"/"0,748" → string decimal enxuta ("2"/"0.748"); inválida → "1". */
function normalizeQuantidade(raw: string): string {
  const normalized = raw.trim().replace(/\./g, (m, _i, s) =>
    s.includes(',') ? '' : m).replace(',', '.');
  try {
    const d = new Decimal(normalized);
    if (d.isNaN() || d.lessThanOrEqualTo(0)) return '1';
    return d.toString();
  } catch {
    return '1';
  }
}

/**
 * Deriva o preço unitário em centavos SEM heurística float:
 * 1) vUnCom fiscal quando converte exatamente para centavos inteiros;
 * 2) senão, total do item quando a quantidade é 1;
 * 3) senão, 0 → o usuário ajusta manualmente antes de confirmar.
 */
function deriveUnitPriceCents(
  valorUnitarioStr: string,
  totalCents: Centavos,
  quantidade: string,
  source: 'xml' | 'html' | 'pdf',
): Centavos {
  const raw = valorUnitarioStr.trim();
  // No XML e no resultado normalizado do PDF, ponto é decimal, não agrupamento.
  const normalized = source === 'html'
    ? raw.replace(/R\$/gi, '').replace(/\s+/g, '').replace(/\.(?=\d{3}(?:\D|$))/g, '').replace(',', '.')
    : raw;
  try {
    const cents = /^\d+(?:\.\d+)?$/.test(normalized) ? new Decimal(normalized).times(100) : null;
    if (cents?.isInteger() && cents.greaterThan(0) && cents.lessThanOrEqualTo(Number.MAX_SAFE_INTEGER)) {
      return cents.toNumber() as Centavos;
    }
  } catch { /* cai para os fallbacks */ }
  if (quantidade === '1') return totalCents;
  return 0 as Centavos;
}

/** Preço digitado em reais, com vírgula ou ponto decimal; não adivinha agrupamentos. */
function parseManualUnitPrice(raw: string): Centavos | null {
  const input = raw.trim().replace(/^R\$\s*/i, '');
  const groupedBrl = /^\d{1,3}(?:\.\d{3})+,\d{1,2}$/;
  const plain = /^\d+(?:[.,]\d{1,2})?$/;
  if (!groupedBrl.test(input) && !plain.test(input)) return null;
  const normalized = input.includes(',') ? input.replace(/\./g, '').replace(',', '.') : input;
  const cents = new Decimal(normalized).times(100);
  return cents.isInteger() && cents.gt(0) && cents.lte(Number.MAX_SAFE_INTEGER)
    ? cents.toNumber() as Centavos : null;
}

export default function NfceImportPanel({ onClose, onRecordObservation, onRecordTributos, referenceHistory, aliasMemory, onRecordReceipt }: Props) {
  const [rawInput, setRawInput] = useState('');
  const [accessInput, setAccessInput] = useState('');
  const [fileLoading, setFileLoading] = useState(false);
  const [qrLoading, setQrLoading] = useState(false);
  const [clipboardLoading, setClipboardLoading] = useState(false);
  const [qrRead, setQrRead] = useState(false);
  const busy = fileLoading || qrLoading || clipboardLoading;
  const access = useMemo(() => parseGoNfceAccessEntry(accessInput), [accessInput]);
  const [parsed, setParsed] = useState<NfceParseResult | null>(null);
  const [receiptSource, setReceiptSource] = useState<NfceImportSource | null>(null);
  const [items, setItems] = useState<ReviewItem[]>([]);
  const aliases = aliasMemory?.ready ? aliasMemory.aliases : undefined;
  const classifiedItems = useMemo(() => aliases ? items.map(item => ({
    ...item, identity: applyProductAlias(item.identity, resolveProductAlias(item.identity, aliases)),
  })) : items, [items, aliases]);
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const taxFinished = useRef(false);
  const confirmedAtRef = useRef<Date | null>(null);
  const [taxRetry, setTaxRetry] = useState(false);

  const checkAccessInput = () => {
    if (!accessInput.trim() || access) return true;
    toast.error('Confira a chave de acesso ou limpe o campo para importar o documento diretamente.');
    return false;
  };

  const showReview = (result: NfceParseResult, source: 'xml' | 'html' | 'pdf') => {
    if (access && result.chaveAcesso !== access.key) {
      toast.error('A nota não corresponde à chave informada. Confira o documento e tente novamente.');
      return;
    }
    taxFinished.current = false;
    confirmedAtRef.current = null;
    setTaxRetry(false);
    setParsed(result);
    setReceiptSource(source);
    setItems(result.itens.map((item) => {
      const knownUnit = mapUnidade(item.unidade);
      const quantity = normalizeQuantidade(item.quantidadeStr);
      return {
        include: true,
        recorded: false,
        productName: item.descricaoFiscal.slice(0, 120),
        identity: classifyProduct({ description: item.descricaoFiscal, gtin: item.ean, issuerCnpj: result.emitenteCnpj, fiscalCode: item.codigo, commercialUnit: item.unidade }),
        quantity,
        unit: knownUnit ?? 'un',
        unitConfirmed: knownUnit !== undefined,
        ...(source === 'pdf' ? { documentTotalCents: item.totalCents } : {}),
        unitPriceCents: deriveUnitPriceCents(item.valorUnitarioStr, item.totalCents, quantity, source),
      };
    }));
  };

  const handleAnalyze = (content: string) => {
    if (!checkAccessInput()) return;
    try {
      const { result, source } = parseNfceDocumentWithSource(content);
      showReview(result, source);
    } catch (error) {
      const msg = error instanceof NfceParseError
        ? error.message
        : 'Não foi possível interpretar o conteúdo colado.';
      toast.error(msg);
    }
  };

  const handleClipboardPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const plain = event.clipboardData.getData('text/plain').trimStart();
    // Código XML/HTML colado como texto continua disponível para o botão Analisar.
    if (plain.startsWith('<')) return;
    const html = event.clipboardData.getData('text/html');
    if (!/<table\b[^>]*\bid\s*=\s*(?:"tabResult"|'tabResult'|tabResult(?=[\s>]))/i.test(html)) return;
    event.preventDefault();
    if (busy || !checkAccessInput()) return;
    try {
      showReview(parseNfceClipboardHtml(html), 'html');
    } catch (error) {
      toast.error(error instanceof NfceParseError
        ? error.message
        : 'Não foi possível ler a página copiada. Use o PDF ou XML da NFC-e.');
    }
  };

  const readCopiedReceipt = async () => {
    if (busy || !checkAccessInput()) return;
    if (!navigator.clipboard?.read) {
      toast.error('Seu navegador não permite ler a área de transferência por botão. Clique no campo abaixo e use Ctrl+V.');
      return;
    }
    setClipboardLoading(true);
    try {
      // Só lê mediante clique explícito. Nada é enviado: o HTML é analisado localmente.
      const contents = await navigator.clipboard.read();
      for (const item of contents) {
        if (!item.types.includes('text/html')) continue;
        const html = await (await item.getType('text/html')).text();
        if (/<table\b[^>]*\bid\s*=\s*(?:"tabResult"|'tabResult'|tabResult(?=[\s>]))/i.test(html)) {
          showReview(parseNfceClipboardHtml(html), 'html');
          return;
        }
      }
      toast.error('Nenhuma consulta fiscal completa encontrada. Na SEFAZ, clique na nota, selecione toda a página e copie. Depois tente novamente ou use XML/PDF.');
    } catch (error) {
      toast.error(error instanceof NfceParseError
        ? error.message
        : 'Não consegui ler a área de transferência. Cole a consulta no campo abaixo com Ctrl+V.');
    } finally {
      setClipboardLoading(false);
    }
  };

  const readQrImage = async (file: File) => {
    setQrLoading(true);
    setQrRead(false);
    const reader = await import('../lib/nfceQrImage').catch(() => null);
    try {
      if (!reader) throw new Error();
      const { readNfceQrImage } = reader;
      const decoded = await readNfceQrImage(file);
      if (!decoded) {
        toast.error('Não encontrei um QR Code legível. Tente uma foto mais próxima ou cole o link oficial.');
        return;
      }
      const found = parseGoNfceAccessEntry(decoded);
      if (found?.mode !== 'qr') {
        toast.error('A imagem não contém um QR Code oficial de NFC-e de Goiás.');
        return;
      }
      setAccessInput(found.consultationUrl);
      setQrRead(true);
    } catch (error) {
      toast.error(reader && error instanceof reader.NfceQrImageError
        ? error.message
        : 'Não consegui ler a imagem. Use JPG, PNG ou WebP de até 8 MB ou cole o link oficial.');
    } finally {
      setQrLoading(false);
    }
  };

  const readNfceFile = async (file: File) => {
    if (!checkAccessInput()) return;
    const name = file.name.toLowerCase();
    const pdfWithoutExtension = !name.includes('.') && file.type === 'application/pdf';
    const isPdf = name.endsWith('.pdf') || pdfWithoutExtension;
    if (!isPdf && (!name.endsWith('.xml') || file.size > 512 * 1024)) {
      toast.error('Selecione um XML de até 512 KB ou um PDF fiscal de até 2 MB.');
      return;
    }
    setFileLoading(true);
    try {
      if (isPdf) {
        if (pdfWithoutExtension && (await file.slice(0, 5).text()) !== '%PDF-') {
          throw new NfcePdfImportError('O arquivo não começa com um cabeçalho PDF válido.');
        }
        const { readNfcePdf } = await import('../lib/nfcePdfReader');
        showReview(await readNfcePdf(file), 'pdf');
      } else {
        handleAnalyze(await file.text());
      }
    } catch (error) {
      toast.error(error instanceof NfcePdfImportError ? error.message : 'Não foi possível ler o arquivo da NFC-e.');
    } finally {
      setFileLoading(false);
    }
  };

  const updateItem = (index: number, patch: Partial<ReviewItem>) => {
    if (savingRef.current) return;
    setItems((prev) => prev.map((it, i) => (i === index && !it.recorded ? { ...it, ...patch } : it)));
  };

  const issueDay = nfceCivilDate(parsed?.emitidoEm ?? null);
  const issuer = parsed?.emitenteNome ?? '';
  const references = useMemo(() => indexPriorNfcePrices(referenceHistory, issuer, issueDay), [referenceHistory, issuer, issueDay]);
  const included = useMemo(() => items.flatMap((item, index) =>
    item.include && !item.recorded ? [{ item, index }] : [],
  ), [items]);
  const pendingPrice = useMemo(
    () => included.filter(({ item }) => item.unitPriceCents <= 0).length,
    [included],
  );
  const totalMismatch = parsed !== null && parsed.somaItensCents !== parsed.totalNotaCents;

  const canRetryTax = taxRetry && !!onRecordTributos;

  const handleConfirm = async () => {
    if (!parsed || savingRef.current) return;
    if (included.length === 0 && !canRetryTax) {
      toast.error('Nenhum item selecionado.');
      return;
    }
    if (pendingPrice > 0) {
      toast.error(`${pendingPrice} item(ns) sem preço unitário válido. Use até duas casas decimais, como 12,34 ou 12.34.`);
      return;
    }
    // No modo ledger, nenhuma gravação avulsa ou fallback após erro incerto.
    if (onRecordReceipt) {
      if (!receiptSource) { toast.error('Origem fiscal indisponível. Reabra a nota.'); return; }
      if (included.some(({ item }) => !item.unitConfirmed)) {
        toast.error('Confirme as unidades desconhecidas antes de importar.');
        return;
      }
      savingRef.current = true;
      setSaving(true);
      try {
        const payload = buildReceiptPayload(parsed, receiptSource, included.map(({ item, index }) => ({
          index, quantity: item.quantity, unit: item.unit, unitPriceCents: item.unitPriceCents,
        })));
        const result = await onRecordReceipt(payload);
        if (result.status === 'conflict') {
          toast.error('Esta chave já foi registrada com dados fiscais diferentes. Confira o documento original.');
        } else if (result.status === 'legacy_review') {
          toast.error('Nota anterior com tributos registrados. Revise o histórico antes de importar novamente.');
        } else {
          const message = result.added === 0
            ? 'Nota já registrada. Nenhum preço duplicado.'
            : result.added + ' preço(s) registrado(s); ' + result.skipped + ' item(ns) já registrado(s).';
          toast.success(message);
          onClose();
        }
      } catch {
        toast.error('Gravação não confirmada. Você pode tentar novamente sem repetir itens já gravados.');
      } finally {
        savingRef.current = false;
        setSaving(false);
      }
      return;
    }
    const confirmedAt = confirmedAtRef.current ?? new Date();
    confirmedAtRef.current = confirmedAt;
    const observedAt = nfceRecordingDate(parsed.emitidoEm, confirmedAt);
    savingRef.current = true;
    setSaving(true);
    let taxFailed = false;
    if (!taxFinished.current && onRecordTributos && temTributos(parsed.tributos)) {
      try {
        const resultado = await onRecordTributos(parsed, confirmedAt);
        taxFinished.current = true;
        if (resultado === 'ja_registrada') toast('Os impostos desta nota já estavam registrados.');
        if (resultado === 'indisponivel') toast('O registro de tributos não está disponível.');
        if (taxRetry && resultado === 'salvo') toast.success('Tributos da nota registrados.');
      } catch {
        taxFailed = true;
        toast.error('Não foi possível guardar os impostos desta nota.');
      }
    }
    const store = parsed.emitenteNome.slice(0, 80);
    let ok = 0;
    let failed = 0;
    for (const { item, index } of included) {
      try {
        await onRecordObservation({
          productName: item.productName,
          store,
          unitPriceCents: item.unitPriceCents,
          quantity: item.quantity,
          unit: item.unit as PriceObservationCreateInput['unit'],
          observedAt,
        });
        setItems((prev) => prev.map((entry, i) => i === index ? { ...entry, recorded: true } : entry));
        ok += 1;
      } catch {
        failed += 1;
      }
    }
    savingRef.current = false;
    setSaving(false);
    setTaxRetry(taxFailed);
    if (ok > 0) toast.success(`${ok} preço${ok !== 1 ? 's' : ''} registrado${ok !== 1 ? 's' : ''} de ${store}.`);
    if (failed > 0) toast.error(`${failed} item(ns) falharam — tente novamente.`);
    if (failed === 0 && !taxFailed) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-4" role="dialog" aria-label="Importar NFC-e">
      <div className="bg-quantum-card border border-quantum-border rounded-2xl w-full max-w-2xl max-h-[90vh] overflow-y-auto p-6 space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="text-lg font-semibold text-quantum-fg flex items-center gap-2">
            <ClipboardPaste size={20} className="text-blue-400" />
            Importar nota fiscal (NFC-e)
          </h2>
          <button onClick={onClose} disabled={saving} aria-label="Fechar" className="text-quantum-muted hover:text-quantum-fg">
            <X size={18} />
          </button>
        </div>

        {parsed === null ? (
          <>
            <div className="space-y-2 rounded-xl border border-quantum-border p-3">
              <label htmlFor="nfce-access-input" className="block text-sm font-medium text-quantum-fg">Chave de acesso ou link do QR Code (Goiás)</label>
              <input
                id="nfce-access-input"
                value={accessInput}
                onChange={(e) => { setAccessInput(e.target.value); setQrRead(false); }}
                placeholder="Chave de 44 dígitos ou link oficial"
                maxLength={2048}
                disabled={busy}
                autoComplete="off"
                spellCheck={false}
                className="w-full rounded-lg border border-quantum-border bg-quantum-bg px-3 py-2 text-sm text-quantum-fg"
              />
              <p className="text-xs text-quantum-muted">
                Escaneie o QR Code, selecione uma foto, cole o link oficial ou digite a chave.
              </p>
              {!busy && (
                <NfceQrCamera key={accessInput} onRead={(url) => { setAccessInput(url); setQrRead(true); }} />
              )}
              <label className="block text-xs text-quantum-fg">
                {qrLoading ? 'Lendo QR Code…' : 'Selecionar imagem do QR Code'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  aria-label="Selecionar imagem do QR Code"
                  disabled={busy}
                  className="block w-full pt-1 text-xs text-quantum-muted"
                  onChange={(e) => {
                    const file = e.currentTarget.files?.[0];
                    e.currentTarget.value = '';
                    if (file) void readQrImage(file);
                  }}
                />
              </label>
              <p role="status" className="text-xs text-quantum-muted">
                {qrLoading ? 'Lendo a imagem no seu dispositivo…' : qrRead ? 'QR Code lido. Abra a consulta oficial para continuar.' : 'A imagem não é enviada.'}
              </p>
              {accessInput.trim() && !access && (
                <p className="text-xs text-amber-400">Confira os 44 dígitos de uma NFC-e de Goiás ou cole o link oficial do QR Code.</p>
              )}
              {access && (
                <>
                  {access.directConsultationUrl && (
                    <a href={access.directConsultationUrl} target="_blank" rel="noopener noreferrer" className="mr-2 inline-block rounded-lg bg-blue-600 px-3 py-2 text-sm font-medium text-white">
                      Abrir nota pela chave na Sefaz
                    </a>
                  )}
                  <a href={access.consultationUrl} target="_blank" rel="noopener noreferrer" className="inline-block rounded-lg border border-quantum-border px-3 py-2 text-sm text-quantum-fg">
                    Abrir consulta oficial
                  </a>
                  <p className="text-xs text-quantum-muted">
                    {access.mode === 'key' ? 'A chave identifica a nota, mas não contém os produtos. Se a SEFAZ rejeitar o QR Code gerado, use Abrir consulta oficial e informe a chave. ' : ''}
                    Para importar os itens, copie a página inteira da nota e cole abaixo, ou selecione o XML ou o PDF do Nota Fiscal Goiana. O Quantum confere se é a mesma nota.
                  </p>
                </>
              )}
            </div>
            <p className="text-sm text-quantum-muted">
              Selecione o <strong>XML ou PDF do Nota Fiscal Goiana</strong>, ou copie a página inteira da consulta e cole no campo abaixo. A leitura ocorre no seu dispositivo.
            </p>
            <label className="block text-sm text-quantum-fg">
              {fileLoading ? 'Lendo documento…' : 'Selecionar XML ou PDF'}
              <input
                type="file"
                accept=".xml,text/xml,application/xml,.pdf,application/pdf"
                aria-label="Selecionar XML ou PDF da NFC-e"
                disabled={busy}
                className="block w-full pt-1 text-xs text-quantum-muted"
                onChange={(e) => {
                  const file = e.currentTarget.files?.[0];
                  e.currentTarget.value = '';
                  if (file) void readNfceFile(file);
                }}
              />
            </label>
            <button type="button" onClick={() => void readCopiedReceipt()} disabled={busy}
              className="inline-flex items-center gap-2 px-3 py-2 rounded-lg border border-quantum-border text-sm text-quantum-fg disabled:opacity-50">
              <ClipboardPaste size={16} />{clipboardLoading ? 'Lendo consulta copiada…' : 'Ler consulta copiada'}
            </button>
            <p className="text-xs text-quantum-muted">Na consulta oficial, clique dentro da nota, selecione a página inteira (Ctrl+A), copie (Ctrl+C) e volte para ler a consulta. Se preferir, cole no campo abaixo.</p>
            <textarea
              disabled={busy}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              onPaste={handleClipboardPaste}
              placeholder="Cole aqui a página da consulta ou o código XML/HTML da NFC-e…"
              aria-label="Conteúdo da NFC-e"
              rows={10}
              className="w-full bg-quantum-bg border border-quantum-border rounded-xl p-3 text-xs font-mono text-quantum-fg focus:outline-none focus:border-blue-500 resize-y"
            />
            <div className="flex justify-end gap-2">
              <button onClick={onClose} className="px-4 py-2 text-sm text-quantum-muted hover:text-quantum-fg">
                Cancelar
              </button>
              <button
                onClick={() => handleAnalyze(rawInput)}
                disabled={busy || rawInput.trim().length === 0}
                className="px-4 py-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-50 text-white text-sm rounded-xl font-medium"
              >
                Analisar
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="bg-quantum-bg border border-quantum-border rounded-xl p-3 text-sm space-y-1">
              <p className="text-quantum-fg font-medium">{parsed.emitenteNome}</p>
              <p className="text-xs text-quantum-muted font-mono break-all">Chave: {parsed.chaveAcesso}</p>
              <p className="text-xs text-quantum-muted">
                Total da nota: <span className="font-mono text-quantum-fg">{formatBRL(parsed.totalNotaCents)}</span>
                {' · '}{parsed.itens.length} {parsed.itens.length === 1 ? 'item' : 'itens'}
              </p>
              {issueDay && <p className="text-xs text-quantum-muted">Emissão: {issueDay.split('-').reverse().join('/')}</p>}
              {parsed.resumoHtml && parsed.resumoHtml.valorBrutoCents !== null && parsed.resumoHtml.valorBrutoCents !== parsed.totalNotaCents && (
                <p className="text-xs text-quantum-muted">Valor bruto dos produtos: {formatBRL(parsed.resumoHtml.valorBrutoCents)}</p>
              )}
              {parsed.resumoHtml && parsed.resumoHtml.descontoCents !== null && (
                <p className="text-xs text-quantum-muted">Desconto informado: {formatBRL(parsed.resumoHtml.descontoCents)}. Os preços unitários fiscais são preservados; o desconto global não é rateado.</p>
              )}
              {!nfceCivilDate(parsed.emitidoEm) && (
                <p className="text-xs text-quantum-muted">Sem data de emissão reconhecida. Será usada a data local da confirmação.</p>
              )}
              {totalMismatch && (
                <p className="text-xs text-amber-400 flex items-center gap-1">
                  <AlertTriangle size={12} />
                  Soma dos itens ({formatBRL(parsed.somaItensCents)}) difere do total — descontos/acréscimos da nota.
                </p>
              )}
            </div>

            <div className="rounded-lg border border-quantum-border px-3 py-2 text-xs text-quantum-muted">
              <p className="font-medium text-quantum-fg">Identidade dos produtos</p>
              <p>{classifiedItems.filter(item => item.identity.family !== null).length} de {items.length} itens com família identificada. A descrição fiscal e os preços são preservados; famílias não são SKUs idênticos.</p>
            </div>
            <ProductAISuggestionPanel descriptions={classifiedItems.filter(item => item.include && !item.recorded && item.identity.source === 'review').map(item => item.productName)} />
            {onRecordReceipt && <p className="text-xs text-quantum-muted">Registro fiscal por chave e item: novas importações não repetem preços já vinculados. Notas anteriores sem vínculo fiscal precisam de conferência manual.</p>}
            <TributosResumo parsed={parsed} />
            {taxRetry && (
              <p className="text-xs text-amber-400" role="status">
                Não foi possível confirmar o registro dos tributos. Ao tentar novamente, os preços já registrados não serão repetidos.
              </p>
            )}

            <div className="space-y-2">
              {classifiedItems.map((item, i) => (
                <div key={i} className={`border rounded-xl p-3 space-y-2 ${item.include ? 'border-quantum-border' : 'border-quantum-border/40 opacity-50'}`}>
                  <label className="flex items-start gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={item.include}
                      disabled={saving || item.recorded}
                      onChange={(e) => updateItem(i, { include: e.target.checked })}
                      className="mt-1"
                    />
                    <span className="text-sm text-quantum-fg flex-1">{item.productName}</span>
                  </label>
                  <p className="pl-6 text-xs text-quantum-muted">
                    {item.identity.family ? `${item.identity.source === 'confirmed' ? 'Classificação confirmada' : 'Família sugerida'}: ${item.identity.family} · ${item.identity.category}` : 'Família pendente de classificação'}
                    {item.identity.package && ` · Embalagem identificada: ${item.identity.package.baseQuantity} ${item.identity.package.unit}`}
                  </p>
                  {aliasMemory?.enabled && item.include && !item.recorded && !saving && (
                    <ProductAliasEditor identity={items[i]?.identity ?? item.identity} memory={aliasMemory} />
                  )}
                  {item.recorded && <p className="pl-6 text-xs text-quantum-muted">Preço já registrado.</p>}
                  {item.include && !item.recorded && item.unitConfirmed && (
                    <PriorPriceNote observation={references.get(nfcePriceKey(item.productName, item.unit))} />
                  )}
                  {item.include && !item.recorded && item.documentTotalCents !== undefined && (
                    <p className="pl-6 text-xs text-quantum-muted">
                      Total do item no PDF: {formatBRL(item.documentTotalCents)}.
                      {item.unitPriceCents <= 0 ? ' Confira o preço unitário antes de continuar.' : ''}
                    </p>
                  )}
                  {onRecordReceipt && item.include && !item.recorded && !item.unitConfirmed && (
                    <button type="button" disabled={saving} onClick={() => updateItem(i, { unitConfirmed: true })}
                      className="pl-6 text-xs text-quantum-accent">Confirmar unidade selecionada ({item.unit})</button>
                  )}
                  {item.include && !item.recorded && (
                    <fieldset disabled={saving} className="grid grid-cols-3 gap-2 pl-6">
                      <label className="text-xs text-quantum-muted">
                        Preço unit. (R$)
                        <input
                          type="text"
                          inputMode="decimal"
                          defaultValue={item.unitPriceCents > 0 ? (item.unitPriceCents / 100).toFixed(2).replace('.', ',') : ''}
                          placeholder="0,00"
                          onChange={(e) => {
                            const cents = parseManualUnitPrice(e.target.value);
                            updateItem(i, { unitPriceCents: (cents ?? 0) as Centavos });
                          }}
                          className={`w-full mt-1 bg-quantum-bg border rounded-lg px-2 py-1.5 text-sm font-mono text-quantum-fg focus:outline-none focus:border-blue-500 ${item.unitPriceCents <= 0 ? 'border-amber-500/60' : 'border-quantum-border'}`}
                        />
                      </label>
                      <label className="text-xs text-quantum-muted">
                        Qtde
                        <input
                          type="text"
                          inputMode="decimal"
                          value={item.quantity}
                          onChange={(e) => updateItem(i, { quantity: e.target.value })}
                          className="w-full mt-1 bg-quantum-bg border border-quantum-border rounded-lg px-2 py-1.5 text-sm font-mono text-quantum-fg focus:outline-none focus:border-blue-500"
                        />
                      </label>
                      <label className="text-xs text-quantum-muted">
                        Unidade
                        <select
                          value={item.unit}
                          onChange={(e) => updateItem(i, { unit: e.target.value, unitConfirmed: true })}
                          className="w-full mt-1 bg-quantum-bg border border-quantum-border rounded-lg px-2 py-1.5 text-sm text-quantum-fg focus:outline-none focus:border-blue-500"
                        >
                          {UNIT_OPTIONS.map((u) => <option key={u} value={u}>{u}</option>)}
                        </select>
                      </label>
                    </fieldset>
                  )}
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 pt-2">
              <button
                onClick={() => { setParsed(null); setItems([]); }}
                disabled={saving}
                className="px-4 py-2 text-sm text-quantum-muted hover:text-quantum-fg"
              >
                Voltar
              </button>
              <button
                onClick={() => void handleConfirm()}
                disabled={saving || (included.length === 0 && !canRetryTax)}
                className="flex items-center gap-2 px-4 py-2 bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 text-white text-sm rounded-xl font-medium"
              >
                <CheckCircle2 size={16} />
                {saving ? 'A registrar…' : included.length === 0 && canRetryTax ? 'Tentar tributos novamente'
                  : `Registrar ${included.length} preço${included.length !== 1 ? 's' : ''}`}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/**
 * Impostos que a própria nota informa. Só exibe o que veio na NFC-e: nada é
 * estimado nem calculado aqui, e a ausência é dita com clareza.
 */
function TributosResumo({ parsed }: { parsed: NfceParseResult }) {
  const { aproximadoCents, ibsCents, cbsCents } = parsed.tributos;
  if (!temTributos(parsed.tributos)) {
    return (
      <p className="text-xs text-quantum-muted flex items-center gap-1" data-testid="nfce-tributos-ausentes">
        <Landmark size={12} />
        Esta nota não informa os impostos pagos.
      </p>
    );
  }
  const percentual = aproximadoCents !== null && parsed.totalNotaCents > 0
    ? new Decimal(aproximadoCents).dividedBy(parsed.totalNotaCents).times(100).toDecimalPlaces(1).toString().replace('.', ',')
    : null;
  return (
    <div className="bg-quantum-bg border border-quantum-border rounded-xl p-3 text-sm space-y-1" data-testid="nfce-tributos">
      <p className="text-quantum-fg font-medium flex items-center gap-2">
        <Landmark size={14} className="text-quantum-fgMuted" />
        Impostos nesta compra
      </p>
      {aproximadoCents !== null && (
        <p className="text-xs text-quantum-muted">
          Tributos aproximados: <span className="font-mono text-quantum-fg">{formatBRL(aproximadoCents)}</span>
          {percentual !== null && <> ({percentual}% do total)</>}
        </p>
      )}
      {(ibsCents !== null || cbsCents !== null) && (
        <p className="text-xs text-quantum-muted">
          Reforma tributária:
          {cbsCents !== null && <> CBS <span className="font-mono text-quantum-fg">{formatBRL(cbsCents)}</span></>}
          {ibsCents !== null && cbsCents !== null && ' · '}
          {ibsCents !== null && <> IBS <span className="font-mono text-quantum-fg">{formatBRL(ibsCents)}</span></>}
        </p>
      )}
      <p className="text-[11px] text-quantum-muted/80">Valores informados pela loja na nota fiscal.</p>
    </div>
  );
}

function PriorPriceNote({ observation }: { observation: PriceObservation | undefined }) {
  if (!observation) return null;
  const date = observation.observedAt.split('-').reverse().join('/');
  return (
    <p className="pl-6 text-xs text-quantum-muted">
      Referência no histórico carregado: {formatBRL(observation.unitPriceCents)} por {observation.unit}, em {date}, para o mesmo nome de loja.
    </p>
  );
}
