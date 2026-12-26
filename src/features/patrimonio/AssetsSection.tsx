import { useCallback, useState, type FormEvent } from 'react';
import { Car, House, Package, Pencil, Plus, Trash2, type LucideIcon } from 'lucide-react';
import toast from 'react-hot-toast';
import type { Asset, AssetInput, AssetKind, UseAssetsReturn } from '../../hooks/useAssets';
import { BottomSheet } from '../../shared/components/ui/BottomSheet';
import { ModuleSection, modulePrimaryButton, moduleSecondaryButton } from '../../shared/components/ui/ModuleLayout';
import { todayLocalISO } from '../../shared/lib/txDate';
import { formatBRL, toCentavos, type Centavos } from '../../shared/types/money';
import { fieldClass, labelClass } from '../bills/BillForm';

const KINDS: Record<AssetKind, { label: string; icon: LucideIcon }> = {
  imovel: { label: 'Imóvel', icon: House },
  veiculo: { label: 'Veículo', icon: Car },
  outro: { label: 'Outro bem', icon: Package },
};

const dateBR = (iso: string) => iso.slice(0, 10).split('-').reverse().join('/');

/** Confere o que foi digitado. Texto = erro para mostrar. */
export function parseAsset(name: string, kind: AssetKind, value: string, today: string, current?: Asset): AssetInput | string {
  if (!name.trim()) return 'Escreva o nome do bem.';
  let valueCents: Centavos;
  try {
    valueCents = toCentavos(value);
  } catch {
    return 'Digite um valor em reais, como 250.000,00.';
  }
  if (valueCents <= 0) return 'O valor deve ser maior que zero.';
  // Trocar só o nome não torna o valor mais recente.
  const valuedOn = current && current.valueCents === valueCents && current.valuedOn ? current.valuedOn : today;
  return { name: name.trim(), kind, valueCents, valuedOn };
}

function AssetForm({ asset, onSave }: { asset?: Asset | undefined; onSave: (data: AssetInput) => Promise<void> }) {
  const [name, setName] = useState(asset?.name ?? '');
  const [kind, setKind] = useState<AssetKind>(asset?.kind ?? 'imovel');
  const [value, setValue] = useState(asset ? formatBRL(asset.valueCents).replace(/[^\d.,]/g, '') : '');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    const input = parseAsset(name, kind, value, todayLocalISO(), asset);
    if (typeof input === 'string') { setError(input); return; }
    setError('');
    setSaving(true);
    try {
      await onSave(input);
    } catch {
      setError('Não foi possível salvar o bem. Tente de novo.');
      setSaving(false);
    }
  };

  return (
    <form className="space-y-4" noValidate onSubmit={e => { void handleSubmit(e); }}>
      <label className={labelClass}>Nome do bem
        <input value={name} onChange={e => setName(e.target.value)} maxLength={80} placeholder="Ex.: Casa, Carro" className={fieldClass} />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className={labelClass}>Tipo
          <select value={kind} onChange={e => setKind(e.target.value as AssetKind)} className={fieldClass}>
            {(Object.keys(KINDS) as AssetKind[]).map(k => <option key={k} value={k}>{KINDS[k].label}</option>)}
          </select>
        </label>
        <label className={labelClass}>Quanto vale hoje (R$)
          <input value={value} onChange={e => setValue(e.target.value)} inputMode="decimal" placeholder="0,00" className={`${fieldClass} tabular-nums`} />
        </label>
      </div>
      <p className="text-sm text-quantum-fgMuted">
        Pode ser aproximado. Use o valor inteiro, mesmo que ainda esteja pagando: o que falta pagar já é descontado em Dívidas. No Imposto de Renda vale outra conta, a do total pago.
      </p>
      {error && <p role="alert" className="text-sm text-[var(--q-badge-danger-fg)]">{error}</p>}
      <button type="submit" disabled={saving} className={`${modulePrimaryButton} w-full`}>{saving ? 'Salvando...' : 'Salvar bem'}</button>
    </form>
  );
}

type Sheet = { mode: 'form' | 'remove'; asset?: Asset } | null;

/** Casa, carro e outros bens. Contam no patrimônio líquido, nunca como dinheiro disponível. */
export default function AssetsSection({ assets, status, addAsset, updateAsset, removeAsset }: UseAssetsReturn) {
  const [sheet, setSheet] = useState<Sheet>(null);
  const [removing, setRemoving] = useState(false);
  const close = useCallback(() => setSheet(null), []);

  const save = async (data: AssetInput) => {
    if (sheet?.asset) await updateAsset(sheet.asset.id, data);
    else await addAsset(data);
    close();
    toast.success('Bem salvo.');
  };

  const remove = async (asset: Asset) => {
    setRemoving(true);
    try {
      await removeAsset(asset.id);
      close();
      toast.success('Bem excluído.');
    } catch {
      toast.error('Não foi possível excluir o bem. Tente de novo.');
    } finally {
      setRemoving(false);
    }
  };

  const title = sheet?.mode === 'remove' ? 'Excluir bem' : sheet?.asset ? 'Editar bem' : 'Adicionar bem';

  return (
    <ModuleSection
      title="Bens"
      icon={House}
      description="Casa, carro e o que mais tiver valor. Entram no patrimônio, não no saldo nem no que você pode gastar."
      actions={status !== 'unavailable' && (
        <button type="button" onClick={() => setSheet({ mode: 'form' })} className={`${moduleSecondaryButton} min-h-11`}>
          <Plus aria-hidden="true" className="h-4 w-4" />Adicionar bem
        </button>
      )}
    >
      {assets.length > 0 ? (
        <ul className="quantum-fill-row [--fill-min:17rem]">
          {assets.map(asset => {
            const { icon: Icon, label } = KINDS[asset.kind];
            return (
              <li key={asset.id} className="flex items-center gap-3 rounded-xl border border-quantum-border bg-quantum-bgSecondary p-4">
                <Icon aria-hidden="true" className="h-5 w-5 shrink-0 text-emerald-400" />
                <div className="min-w-0 flex-1">
                  <p className="break-words text-sm font-semibold text-quantum-fg">{asset.name}</p>
                  <p className="font-mono text-lg font-semibold text-quantum-fg">{formatBRL(asset.valueCents)}</p>
                  <p className="text-xs text-quantum-fgMuted">{label}{asset.valuedOn && `, valor de ${dateBR(asset.valuedOn)}`}</p>
                </div>
                <button type="button" onClick={() => setSheet({ mode: 'form', asset })} aria-label={`Editar ${asset.name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted transition-colors hover:text-quantum-fg">
                  <Pencil aria-hidden="true" className="h-4 w-4" />
                </button>
                <button type="button" onClick={() => setSheet({ mode: 'remove', asset })} aria-label={`Excluir ${asset.name}`}
                  className="grid h-11 w-11 shrink-0 place-items-center rounded-lg text-quantum-fgMuted transition-colors hover:text-red-400">
                  <Trash2 aria-hidden="true" className="h-4 w-4" />
                </button>
              </li>
            );
          })}
        </ul>
      ) : (
        <p role={status === 'unavailable' ? 'alert' : undefined} className="text-sm text-quantum-fgMuted">
          {status === 'loading' ? 'Carregando bens...'
            : status === 'unavailable' ? 'Não foi possível carregar seus bens. O que você cadastrou continua salvo.'
              : 'Nenhum bem cadastrado. Se você financia a casa ou o carro, cadastre aqui: a dívida já é descontada, e sem o bem o patrimônio aparece menor do que é.'}
        </p>
      )}

      <BottomSheet open={sheet !== null} onClose={close} title={title}>
        {sheet?.mode === 'form' && <AssetForm asset={sheet.asset} onSave={save} />}
        {sheet?.mode === 'remove' && sheet.asset && (
          <div className="space-y-4">
            <p className="text-sm text-quantum-fg">
              Excluir {sheet.asset.name}, de {formatBRL(sheet.asset.valueCents)}? O patrimônio líquido diminui nesse valor. As dívidas não mudam.
            </p>
            <button type="button" disabled={removing} onClick={() => { void remove(sheet.asset!); }}
              className="min-h-11 w-full rounded-xl bg-red-600 py-3 font-semibold text-white transition-colors hover:bg-red-500 disabled:opacity-50">
              Excluir bem
            </button>
          </div>
        )}
      </BottomSheet>
    </ModuleSection>
  );
}
