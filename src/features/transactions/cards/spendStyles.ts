// Ícone e cor de cada grupo de gasto do cartão. A cor acompanha o grupo, nunca
// a posição: trocar de fatura não repinta as categorias.
import {
  BookOpen, Car, CircleHelp, HeartPulse, House, Landmark, PartyPopper, PawPrint, Plane, Receipt, Repeat,
  RotateCcw, Shirt, ShoppingBasket, Smile, Tag, Users, Utensils, UtensilsCrossed, Gift, type LucideIcon,
} from 'lucide-react';
import { ESTORNOS, LANCHES, MERCADO, OUTROS_ALIMENTACAO, SEM_CATEGORIA } from '../../../lib/cardSpending';

const ICONS: Record<string, LucideIcon> = {
  [MERCADO]: ShoppingBasket, [LANCHES]: Utensils, [OUTROS_ALIMENTACAO]: UtensilsCrossed,
  [SEM_CATEGORIA]: CircleHelp, [ESTORNOS]: RotateCcw,
  'Educação': BookOpen, 'Saúde': HeartPulse, 'Transporte': Car, 'Moradia': House, 'Contas da Casa': Receipt,
  'Assinaturas': Repeat, 'Impostos/Taxas': Landmark, 'Tarifas Bancárias': Landmark, 'Cuidados Pessoais': Smile,
  'Filhos': Users, 'Pets': PawPrint, 'Lazer': PartyPopper, 'Viagem': Plane, 'Vestuário': Shirt, 'Presentes/Doações': Gift,
};

/** Cor fixa (número de --q-chart-N) dos grupos mais comuns no cartão. */
const SLOT: Record<string, number> = {
  'Educação': 1, [LANCHES]: 2, [MERCADO]: 3, 'Transporte': 4, 'Lazer': 5, 'Assinaturas': 6, 'Vestuário': 7, 'Saúde': 8,
};
export const REST_COLOR = 'var(--q-chart-rest)';

export const spendIcon = (group: string): LucideIcon => ICONS[group] ?? Tag;

/**
 * Cores a partir do ranking do período inteiro do cartão: os grupos comuns têm
 * cor fixa; entre os 8 maiores, um grupo sem cor recebe uma que está sobrando.
 */
export function spendColors(ranking: readonly string[]): (group: string) => string {
  const top = ranking.filter(g => g !== SEM_CATEGORIA && g !== ESTORNOS).slice(0, 8);
  const taken = new Set(top.map(g => SLOT[g]).filter(n => n !== undefined));
  const free = [1, 2, 3, 4, 5, 6, 7, 8].filter(n => !taken.has(n));
  const slots = new Map<string, number>(Object.entries(SLOT).filter(([, n]) => taken.has(n)));
  for (const g of top) {
    const slot = slots.has(g) ? undefined : free.shift();
    if (slot !== undefined) slots.set(g, slot);
  }
  return group => {
    const slot = slots.get(group);
    return slot === undefined ? REST_COLOR : `var(--q-chart-${slot})`;
  };
}
