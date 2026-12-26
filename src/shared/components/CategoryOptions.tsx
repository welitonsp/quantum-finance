// Opções de um <select> de categoria separadas por grupo (<optgroup>), na ordem
// do catálogo. O valor continua sendo o nome da categoria.
import { useMemo } from 'react';
import {
  categoryGroupLookup, groupOfCategory, CATEGORY_GROUPS,
  type CategoryGroupKey, type GroupedCategoryLike,
} from '../data/categoryCatalog';

interface Props {
  /** Nomes das categorias, na ordem desejada dentro de cada grupo. */
  names: readonly string[];
  /** Categorias da pessoa, para achar o grupo das que ela criou. */
  categories?: ReadonlyArray<GroupedCategoryLike> | undefined;
  /** Texto da opção (padrão: o nome). */
  label?: (name: string) => string;
  optionClassName?: string;
}

export default function CategoryOptions({ names, categories, label, optionClassName }: Props) {
  const sections = useMemo(() => {
    const lookup = categories ? categoryGroupLookup(categories) : (name: string) => groupOfCategory({ name });
    const buckets = new Map<CategoryGroupKey, string[]>();
    for (const name of names) {
      const key = lookup(name).key;
      const bucket = buckets.get(key);
      if (bucket) bucket.push(name);
      else buckets.set(key, [name]);
    }
    return CATEGORY_GROUPS
      .filter(group => buckets.has(group.key))
      .map(group => ({ group, items: buckets.get(group.key)! }));
  }, [names, categories]);

  return (
    <>
      {sections.map(({ group, items }) => (
        <optgroup key={group.key} label={`${group.icon} ${group.label}`}>
          {items.map(name => (
            <option key={name} value={name} className={optionClassName}>{label ? label(name) : name}</option>
          ))}
        </optgroup>
      ))}
    </>
  );
}
