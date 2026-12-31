import { Reminder } from '../../planning/Prevention';
import { useMemo, useState } from 'react';
import { ChevronDown, Trash2 } from 'lucide-react';
import toast from 'react-hot-toast';
import { formatBRL, type Centavos } from '../../../shared/types/money';
import type { NfceNota } from '../hooks/useNfceNotas';
import { diferencaDaNota, liquidoDoItem, type NfceNotaItemRow } from '../lib/nfceNote';

interface Props {
  notas: NfceNota[];
  noLimite: boolean;
  onExcluir: (id: string) => Promise<void>;
}

const PAGINA = 5;
const ORIGEM: Record<NfceNota['origem'], string> = { xml: 'XML', html: 'página da Sefaz', pdf: 'PDF' };

const money = (cents: number) => formatBRL(cents as Centavos);
const brDate = (iso: string) => iso.split('-').reverse().join('/');
const plain = (text: string) => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

function itemCombina(item: NfceNotaItemRow, busca: string): boolean {
  return plain(item.descricao).includes(busca) || item.ean === busca;
}

/** Notas fiscais guardadas, com busca por produto ou loja e o detalhe de cada item. */
export default function NotasGuardadasCard({ notas, noLimite, onExcluir }: Props) {
  const [busca, setBusca] = useState('');
  const [visiveis, setVisiveis] = useState(PAGINA);
  const termo = plain(busca.trim());
  const achadas = useMemo(() => termo
    ? notas.filter(n => plain(n.emitente).includes(termo) || n.itens.some(i => itemCombina(i, termo)))
    : notas, [notas, termo]);
  if (notas.length === 0) return null;

  return (
    <section className="bg-quantum-card border border-quantum-border rounded-xl p-4 space-y-3" data-testid="notas-guardadas">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-quantum-fg">Notas fiscais guardadas</h2>
          <p className="text-xs text-quantum-muted">
            Cada item como a loja informou, com desconto e impostos. Não entram nos seus gastos.
            {noLimite && ` Mostrando as ${notas.length} mais recentes.`}
          </p>
        </div>
        <label className="w-full text-xs text-quantum-muted sm:w-72">
          Buscar produto ou loja
          <input type="search" value={busca} onChange={e => { setBusca(e.target.value); setVisiveis(PAGINA); }}
            className="mt-1 min-h-11 w-full rounded-lg border border-quantum-border bg-quantum-bg px-3 text-sm text-quantum-fg" />
        </label>
      </div>
      <p className="sr-only" role="status">
        {termo ? `${achadas.length} ${achadas.length === 1 ? 'nota encontrada' : 'notas encontradas'}` : ''}
      </p>
      {achadas.length === 0
        ? <p className="py-2 text-sm text-quantum-muted">Nenhuma nota guardada tem esse produto ou loja.</p>
        : (
          <ul className="divide-y divide-quantum-border">
            {achadas.slice(0, visiveis).map(nota => <Nota key={nota.id} nota={nota} termo={termo} onExcluir={onExcluir} />)}
          </ul>
        )}
      {achadas.length > visiveis && (
        <button type="button" onClick={() => setVisiveis(v => v + 20)} className="min-h-11 text-sm font-semibold text-quantum-accent">
          Ver mais notas
        </button>
      )}
    </section>
  );
}

function Nota({ nota, termo, onExcluir }: { nota: NfceNota; termo: string; onExcluir: Props['onExcluir'] }) {
  const [aberta, setAberta] = useState(false);
  const [excluindo, setExcluindo] = useState(false);
  const diferenca = diferencaDaNota(nota);
  const detalhe = `nota-${nota.id}`;
  const nomeLoja = termo !== '' && plain(nota.emitente).includes(termo);
  const itens = termo && !nomeLoja ? nota.itens.filter(i => itemCombina(i, termo)) : nota.itens;

  const excluir = async () => {
    if (!confirm(`Excluir a nota de ${nota.emitente}, de ${brDate(nota.emitido_em)}? Os preços e os impostos já registrados continuam.`)) return;
    setExcluindo(true);
    try {
      await onExcluir(nota.id);
      toast.success('Nota excluída.');
    } catch {
      setExcluindo(false);
      toast.error('Não foi possível excluir a nota.');
    }
  };

  return (
    <li>
      <button type="button" aria-expanded={aberta} aria-controls={detalhe} onClick={() => setAberta(v => !v)}
        className="flex min-h-11 w-full flex-wrap items-center gap-x-4 gap-y-1 py-3 text-left text-sm">
        <span className="min-w-0 flex-1 basis-40 break-words font-medium text-quantum-fg">{nota.emitente}</span>
        <span className="text-xs text-quantum-muted">
          {brDate(nota.emitido_em)} · {nota.itens.length} {nota.itens.length === 1 ? 'item' : 'itens'}
          {!!nota.desconto_cents && <> · desconto {money(nota.desconto_cents)}</>}
        </span>
        <span className="ml-auto flex items-center gap-2 font-mono text-quantum-fg">
          {money(nota.total_cents)}
          <ChevronDown size={16} aria-hidden="true" className={`text-quantum-muted transition-transform ${aberta ? 'rotate-180' : ''}`} />
        </span>
      </button>
      {aberta && (
        <div id={detalhe} className="space-y-3 pb-4">
          <dl className="grid grid-cols-2 gap-x-4 gap-y-2 text-xs sm:grid-cols-3 lg:grid-cols-6">
            <Valor nome="Produtos" valor={money(nota.produtos_cents)} />
            <Valor nome="Desconto" valor={nota.desconto_cents === null ? 'Não informado' : money(nota.desconto_cents)} />
            <Valor nome="Acréscimos" valor={nota.acrescimo_cents === null ? 'Não informado' : money(nota.acrescimo_cents)} />
            <Valor nome="Tributos aproximados" valor={nota.aproximado_cents === null ? 'Não informado' : money(nota.aproximado_cents)} />
            <Valor nome="CBS" valor={nota.cbs_cents === null ? 'Não informado' : money(nota.cbs_cents)} />
            <Valor nome="IBS" valor={nota.ibs_cents === null ? 'Não informado' : money(nota.ibs_cents)} />
          </dl>
          {diferenca !== 0 && (
            <p className="text-xs text-amber-400">
              O total da nota é {money(Math.abs(diferenca))} {diferenca < 0 ? 'menor' : 'maior'} que a conta dos itens. O motivo não veio na leitura.
            </p>
          )}
          {itens.length < nota.itens.length && (
            <p className="text-xs text-quantum-muted">Mostrando {itens.length} de {nota.itens.length} itens, os que combinam com a busca.</p>
          )}
          <ul className="grid gap-x-8 md:grid-cols-2 2xl:grid-cols-3">
            {itens.map((item, i) => <Item key={`${i}-${item.descricao}`} purchase={nota.emitido_em} store={nota.emitente} item={item} />)}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-quantum-muted">
            <span className="min-w-0 break-all">Leitura: {ORIGEM[nota.origem]}. Chave {nota.chave_acesso}</span>
            <button type="button" onClick={() => void excluir()} disabled={excluindo}
              className="inline-flex min-h-11 items-center gap-2 text-sm text-quantum-red disabled:opacity-50">
              <Trash2 size={16} aria-hidden="true" /> Excluir nota
            </button>
          </div>
        </div>
      )}
    </li>
  );
}

function Valor({ nome, valor }: { nome: string; valor: string }) {
  return <div><dt className="text-quantum-muted">{nome}</dt><dd className="font-mono text-quantum-fg">{valor}</dd></div>;
}

function Item({ item, purchase, store }: { purchase: string; store: string; item: NfceNotaItemRow }) {
  const partes = [
    item.quantidade && `${item.quantidade.replace('.', ',')} ${item.unidade ?? ''}`.trim(),
    item.desconto_cents > 0 && `de ${money(item.bruto_cents)}, desconto ${money(item.desconto_cents)}`,
    item.acrescimo_cents > 0 && `acréscimo ${money(item.acrescimo_cents)}`,
    item.aproximado_cents !== null && `tributos ${money(item.aproximado_cents)}`,
    item.cbs_cents !== null && `CBS ${money(item.cbs_cents)}`,
    item.ibs_cents !== null && `IBS ${money(item.ibs_cents)}`,
  ].filter(Boolean);
  return (
    <li className="flex items-start justify-between gap-3 border-t border-quantum-border/60 py-2 text-sm">
      <div className="min-w-0">
        <p className="break-words text-quantum-fg">{item.descricao}</p>
        <p className="text-xs text-quantum-muted">{partes.join(' · ')}</p>
        <Reminder label={`Garantia de ${item.descricao} · ${store} · compra ${purchase}`} min={purchase} />
      </div>
      <span className="shrink-0 font-mono text-quantum-fg">{money(liquidoDoItem(item))}</span>
    </li>
  );
}
