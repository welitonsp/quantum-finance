// Gerenciar categorias: criar, renomear e excluir as categorias do usuário.
// Renomear leva o novo nome aos lançamentos; excluir pede para onde mover os
// lançamentos e só desativa a categoria (nenhum dado é apagado).
// As categorias padrão ficam travadas: a categorização automática e os totais
// do servidor dependem do nome delas.
import { useCallback, useId, useMemo, useState } from 'react';
import { Check, Loader2, Lock, Pencil, Plus, Tag, Trash2, X } from 'lucide-react';
import toast from 'react-hot-toast';
import type { CategoryMoveResult } from '../hooks/useCategories';
import type { CategoryType, UserCategory } from '../shared/schemas/categorySchemas';

interface Props {
  categories: UserCategory[];
  loading: boolean;
  addCategory: (name: string, type?: CategoryType) => Promise<UserCategory>;
  renameCategory: (categoryId: string, newName: string) => Promise<CategoryMoveResult>;
  deleteCategory: (categoryId: string, moveTo: string) => Promise<CategoryMoveResult>;
  /** Avisa o modal pai para não fechar no meio de uma gravação. */
  onBusyChange?: (busy: boolean) => void;
}

type Mode =
  | { kind: 'idle' }
  | { kind: 'rename'; id: string; value: string }
  | { kind: 'delete'; id: string; moveTo: string };

const TYPE_LABEL: Record<CategoryType, string> = {
  saida: 'Despesa',
  entrada: 'Receita',
  ambos: 'Despesa e receita',
};

const FALLBACK_TARGET = 'Diversos';

function movedSummary(result: CategoryMoveResult): string {
  const n = result.transactions;
  if (n === 0) return 'Nenhum lançamento usava essa categoria.';
  return n === 1 ? '1 lançamento atualizado.' : `${n} lançamentos atualizados.`;
}

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error && error.message ? error.message : fallback;
}

const inputClass =
  'w-full px-3 py-2.5 bg-quantum-bg/50 border border-quantum-border rounded-xl text-quantum-fg text-sm focus:outline-none focus:ring-1 focus:ring-quantum-border placeholder:text-quantum-fgMuted';
const primaryButton =
  'flex items-center justify-center gap-2 bg-quantum-accent disabled:opacity-50 disabled:cursor-not-allowed text-[var(--q-on-accent)] text-sm font-semibold rounded-xl transition-colors px-4 min-h-[44px]';
const ghostButton =
  'flex items-center justify-center gap-1.5 px-3 min-h-[44px] text-sm font-semibold text-quantum-fgMuted hover:text-quantum-fg hover:bg-quantum-bgSecondary rounded-xl transition-colors disabled:opacity-50';

export default function CategoryManager({
  categories, loading, addCategory, renameCategory, deleteCategory, onBusyChange,
}: Props) {
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<CategoryType>('saida');
  const [mode, setMode] = useState<Mode>({ kind: 'idle' });
  const [busy, setBusyState] = useState(false);
  const headingId = useId();
  // Foco no campo que acabou de abrir (renomear/escolher destino), sem autoFocus.
  const focusOnMount = useCallback((el: HTMLInputElement | HTMLSelectElement | null) => { el?.focus(); }, []);
  const cancelOnEscape = (e: React.KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault(); // o modal pai ignora Escape já tratado
    if (!busy) setMode({ kind: 'idle' });
  };

  const custom = useMemo(() => categories.filter(c => !c.isDefault), [categories]);
  const defaults = useMemo(() => categories.filter(c => c.isDefault), [categories]);

  const setBusy = (value: boolean) => {
    setBusyState(value);
    onBusyChange?.(value);
  };

  const run = async (action: () => Promise<void>) => {
    setBusy(true);
    try {
      await action();
    } finally {
      setBusy(false);
    }
  };

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name) {
      toast.error('Digite o nome da categoria.');
      return;
    }
    const alreadyExists = categories.some(c => c.name.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'));
    void run(async () => {
      try {
        await addCategory(name, newType);
        toast.success(alreadyExists ? 'Essa categoria já existe.' : 'Categoria criada.');
        setNewName('');
      } catch (error) {
        toast.error(errorMessage(error, 'Não foi possível criar a categoria.'));
      }
    });
  };

  const handleRename = (category: UserCategory, value: string) => {
    const name = value.trim();
    if (!name || name === category.name) {
      setMode({ kind: 'idle' });
      return;
    }
    void run(async () => {
      try {
        const result = await renameCategory(category.id ?? '', name);
        toast.success(`Categoria renomeada. ${movedSummary(result)}`);
        setMode({ kind: 'idle' });
      } catch (error) {
        toast.error(errorMessage(error, 'Não foi possível renomear a categoria.'));
      }
    });
  };

  const handleDelete = (category: UserCategory, moveTo: string) => {
    void run(async () => {
      try {
        const result = await deleteCategory(category.id ?? '', moveTo);
        toast.success(`Categoria excluída. ${movedSummary(result)}`);
        setMode({ kind: 'idle' });
      } catch (error) {
        toast.error(errorMessage(error, 'Não foi possível excluir a categoria.'));
      }
    });
  };

  const startDelete = (category: UserCategory) => {
    const firstOther = categories.find(c => c.id !== category.id)?.name ?? '';
    const moveTo = categories.some(c => c.name === FALLBACK_TARGET && c.id !== category.id)
      ? FALLBACK_TARGET
      : firstOther;
    setMode({ kind: 'delete', id: category.id ?? '', moveTo });
  };

  return (
    <section aria-labelledby={headingId} className="bg-quantum-card/30 rounded-2xl p-5 border border-quantum-border space-y-4">
      <div>
        <h3 id={headingId} className="text-sm font-semibold text-quantum-fg flex items-center gap-2">
          <Tag className="w-4 h-4 text-quantum-fgMuted" aria-hidden="true" /> Suas categorias
        </h3>
        <p className="text-xs text-quantum-fgMuted mt-1">
          Renomear muda também os lançamentos que já usam a categoria. Ao excluir, você escolhe para onde eles vão.
        </p>
      </div>

      <form onSubmit={handleCreate} className="grid grid-cols-1 md:grid-cols-12 gap-3">
        <div className="md:col-span-6">
          <label className="sr-only" htmlFor={`${headingId}-name`}>Nome da nova categoria</label>
          <input
            id={`${headingId}-name`}
            type="text"
            value={newName}
            maxLength={60}
            onChange={e => setNewName(e.target.value)}
            placeholder="Nova categoria, ex.: Academia"
            className={inputClass}
          />
        </div>
        <div className="md:col-span-3">
          <label className="sr-only" htmlFor={`${headingId}-type`}>Tipo da nova categoria</label>
          <select
            id={`${headingId}-type`}
            value={newType}
            onChange={e => setNewType(e.target.value as CategoryType)}
            className={`${inputClass} appearance-none cursor-pointer`}
          >
            <option value="saida">Despesa</option>
            <option value="entrada">Receita</option>
            <option value="ambos">Despesa e receita</option>
          </select>
        </div>
        <div className="md:col-span-3">
          <button type="submit" disabled={busy} className={`${primaryButton} w-full`}>
            {busy && mode.kind === 'idle' ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Plus className="w-4 h-4" aria-hidden="true" />}
            Criar
          </button>
        </div>
      </form>

      {loading ? (
        <p className="text-sm text-quantum-fgMuted flex items-center gap-2">
          <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> Carregando categorias…
        </p>
      ) : custom.length === 0 ? (
        <p className="text-sm text-quantum-fgMuted">Você ainda não criou categorias. As padrão estão listadas abaixo.</p>
      ) : (
        <ul className="space-y-2" data-testid="custom-categories">
          {custom.map(category => {
            const isRenaming = mode.kind === 'rename' && mode.id === category.id;
            const isDeleting = mode.kind === 'delete' && mode.id === category.id;
            return (
              <li key={category.id} className="bg-quantum-bg/50 border border-quantum-border rounded-xl p-3">
                {isRenaming ? (
                  <form
                    className="flex flex-col sm:flex-row gap-2"
                    onSubmit={e => { e.preventDefault(); handleRename(category, mode.value); }}
                  >
                    <label className="sr-only" htmlFor={`rename-${category.id}`}>Novo nome para {category.name}</label>
                    <input
                      id={`rename-${category.id}`}
                      ref={focusOnMount}
                      type="text"
                      maxLength={60}
                      value={mode.value}
                      onChange={e => setMode({ kind: 'rename', id: category.id ?? '', value: e.target.value })}
                      onKeyDown={cancelOnEscape}
                      className={inputClass}
                    />
                    <div className="flex gap-2 shrink-0">
                      <button type="submit" disabled={busy} className={primaryButton}>
                        {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Check className="w-4 h-4" aria-hidden="true" />}
                        Salvar
                      </button>
                      <button type="button" disabled={busy} onClick={() => setMode({ kind: 'idle' })} className={ghostButton}>
                        Cancelar
                      </button>
                    </div>
                  </form>
                ) : (
                  <div className="flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-quantum-fg truncate">{category.name}</p>
                      <p className="text-xs text-quantum-fgMuted">{TYPE_LABEL[category.type]}</p>
                    </div>
                    {!isDeleting && (
                      <div className="flex gap-1 shrink-0">
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Renomear ${category.name}`}
                          onClick={() => setMode({ kind: 'rename', id: category.id ?? '', value: category.name })}
                          className={ghostButton}
                        >
                          <Pencil className="w-4 h-4" aria-hidden="true" />
                          <span className="hidden sm:inline">Renomear</span>
                        </button>
                        <button
                          type="button"
                          disabled={busy}
                          aria-label={`Excluir ${category.name}`}
                          onClick={() => startDelete(category)}
                          className={`${ghostButton} hover:text-red-400 hover:bg-red-500/10`}
                        >
                          <Trash2 className="w-4 h-4" aria-hidden="true" />
                          <span className="hidden sm:inline">Excluir</span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {isDeleting && (
                  <form
                    className="mt-3 pt-3 border-t border-quantum-border/60 space-y-2"
                    onSubmit={e => { e.preventDefault(); handleDelete(category, mode.moveTo); }}
                  >
                    <label htmlFor={`move-${category.id}`} className="block text-xs font-semibold text-quantum-fg">
                      Para onde mover os lançamentos de “{category.name}”?
                    </label>
                    <div className="flex flex-col sm:flex-row gap-2">
                      <select
                        id={`move-${category.id}`}
                        ref={focusOnMount}
                        value={mode.moveTo}
                        onKeyDown={cancelOnEscape}
                        onChange={e => setMode({ kind: 'delete', id: category.id ?? '', moveTo: e.target.value })}
                        className={`${inputClass} appearance-none cursor-pointer`}
                      >
                        {categories.filter(c => c.id !== category.id).map(c => (
                          <option key={c.id} value={c.name}>{c.name}</option>
                        ))}
                      </select>
                      <div className="flex gap-2 shrink-0">
                        <button
                          type="submit"
                          disabled={busy || !mode.moveTo}
                          className="flex items-center justify-center gap-2 bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white text-sm font-semibold rounded-xl px-4 min-h-[44px]"
                        >
                          {busy ? <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" /> : <Trash2 className="w-4 h-4" aria-hidden="true" />}
                          Excluir e mover
                        </button>
                        <button type="button" disabled={busy} onClick={() => setMode({ kind: 'idle' })} className={ghostButton}>
                          <X className="w-4 h-4" aria-hidden="true" /> Cancelar
                        </button>
                      </div>
                    </div>
                    <p className="text-xs text-quantum-fgMuted">
                      Recorrentes, regras e orçamentos dessa categoria também vão para a escolhida. Nenhum lançamento é apagado.
                    </p>
                  </form>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {defaults.length > 0 && (
        <details className="group">
          <summary className="cursor-pointer text-xs font-semibold text-quantum-fgMuted hover:text-quantum-fg flex items-center gap-1.5 min-h-[44px]">
            <Lock className="w-3.5 h-3.5" aria-hidden="true" /> Categorias padrão ({defaults.length})
          </summary>
          <p className="text-xs text-quantum-fgMuted mb-2">
            Não podem ser renomeadas nem excluídas: a categorização automática e os totais do painel dependem desses nomes.
          </p>
          <ul className="flex flex-wrap gap-1.5" data-testid="default-categories">
            {defaults.map(c => (
              <li key={c.id} className="px-2.5 py-1 text-xs text-quantum-fg bg-quantum-bgSecondary border border-quantum-border rounded-lg">
                {c.name}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}
