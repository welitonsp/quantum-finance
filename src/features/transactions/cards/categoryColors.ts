// Cores das categorias na tela do cartão: a barra do raio-X (classe) e os
// gráficos (hex) usam a mesma cor para a mesma categoria.
// Classes escritas por inteiro para o Tailwind gerar.

interface CategoryColor { bar: string; hex: string }

const BY_CATEGORY: Record<string, CategoryColor> = {
  'Alimentação': { bar: 'bg-amber-400', hex: '#fbbf24' },
  'Restaurantes': { bar: 'bg-orange-400', hex: '#fb923c' },
  'Transporte': { bar: 'bg-blue-400', hex: '#60a5fa' },
  'Assinaturas': { bar: 'bg-cyan-400', hex: '#22d3ee' },
  'Saúde': { bar: 'bg-rose-400', hex: '#fb7185' },
  'Moradia': { bar: 'bg-yellow-500', hex: '#eab308' },
  'Educação': { bar: 'bg-indigo-400', hex: '#818cf8' },
  'Lazer': { bar: 'bg-pink-400', hex: '#f472b6' },
  'Vestuário': { bar: 'bg-purple-400', hex: '#c084fc' },
  'Impostos/Taxas': { bar: 'bg-red-400', hex: '#f87171' },
  'Tarifas Bancárias': { bar: 'bg-red-400', hex: '#f87171' },
  'Pets': { bar: 'bg-lime-400', hex: '#a3e635' },
  'Viagem': { bar: 'bg-sky-400', hex: '#38bdf8' },
  'Cuidados Pessoais': { bar: 'bg-fuchsia-400', hex: '#e879f9' },
  'Filhos': { bar: 'bg-emerald-400', hex: '#34d399' },
  'Presentes/Doações': { bar: 'bg-teal-400', hex: '#2dd4bf' },
  'Pagamento de Fatura': { bar: 'bg-slate-400', hex: '#94a3b8' },
};

const NEUTRAL: CategoryColor = { bar: 'bg-slate-400', hex: '#94a3b8' };
/** Categorias criadas pelo usuário: cores de reserva, sempre a mesma para o mesmo nome. */
const SPARE = ['#2dd4bf', '#a3e635', '#38bdf8', '#e879f9', '#34d399'];

export const OUTRAS = 'Outras';

export function categoryBarClass(category: string): string {
  return (BY_CATEGORY[category] ?? NEUTRAL).bar;
}

export function categoryHex(category: string): string {
  const known = BY_CATEGORY[category];
  if (known) return known.hex;
  if (category === OUTRAS) return '#64748b';
  if (category === 'Diversos' || category === 'Outros' || category === 'Importado') return NEUTRAL.hex;
  let h = 0;
  for (const ch of category) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  return SPARE[h % SPARE.length] ?? NEUTRAL.hex;
}
