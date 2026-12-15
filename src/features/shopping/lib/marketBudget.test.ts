import { describe, expect, it } from 'vitest';
import type { ShoppingList, ShoppingListItem } from '../../../shared/types/shopping';
import {
  budgetLevel, checkListAgainstBudget, listProjectedCents, parseBudgetInput, summarizeMarketMonth,
} from './marketBudget';

function item(estimated: number, checked = false, actual?: number): ShoppingListItem {
  return {
    id: `i${estimated}-${String(checked)}`, productName: 'x', quantity: '1', unit: 'un',
    estimatedUnitPriceCents: estimated, estimatedTotalCents: estimated,
    ...(actual !== undefined ? { actualTotalCents: actual, actualUnitPriceCents: actual } : {}),
    checked, createdAt: '2026-12-01',
  } as ShoppingListItem;
}

function list(items: ShoppingListItem[], status: ShoppingList['status'] = 'open'): Pick<ShoppingList, 'items' | 'status'> {
  return { items, status };
}

describe('listProjectedCents', () => {
  it('usa o preço real dos itens pegos e o estimado do resto', () => {
    expect(listProjectedCents(list([item(1000, true, 1200), item(500), item(300, true)]))).toBe(1200 + 500 + 300);
  });
});

describe('budgetLevel', () => {
  it('fica tranquilo abaixo de 80%, perto até 100% e estourado acima', () => {
    expect(budgetLevel(79_99, 100_00)).toBe('ok');
    expect(budgetLevel(80_00, 100_00)).toBe('perto');
    expect(budgetLevel(100_00, 100_00)).toBe('perto');
    expect(budgetLevel(100_01, 100_00)).toBe('estourado');
  });
});

describe('summarizeMarketMonth', () => {
  it('soma só as listas não concluídas e mostra quanto sobra depois delas', () => {
    const summary = summarizeMarketMonth(
      { targetCents: 1000_00, spentCents: 600_00 },
      [list([item(250_00)]), list([item(100_00)]), list([item(999_00)], 'done')],
    );
    expect(summary).toMatchObject({
      remainingCents: 400_00, openListsCents: 350_00, afterListsCents: 50_00, level: 'perto',
    });
  });

  it('marca estourado quando o gasto já passou do teto', () => {
    const summary = summarizeMarketMonth({ targetCents: 500_00, spentCents: 520_00 }, []);
    expect(summary.remainingCents).toBe(-20_00);
    expect(summary.level).toBe('estourado');
  });
});

describe('checkListAgainstBudget', () => {
  it('avisa quanto passa do teto com a lista', () => {
    const check = checkListAgainstBudget(list([item(300_00), item(100_00, true, 150_00)]), { targetCents: 800_00, spentCents: 400_00 });
    expect(check).toEqual({ projectedCents: 450_00, leftAfterCents: -50_00, level: 'estourado' });
  });

  it('não avisa nada sem teto ou com lista concluída', () => {
    expect(checkListAgainstBudget(list([item(1)]), { targetCents: 0, spentCents: 0 })).toBeNull();
    expect(checkListAgainstBudget(list([item(1)], 'done'), { targetCents: 100, spentCents: 0 })).toBeNull();
  });
});

describe('parseBudgetInput', () => {
  it('aceita formatos brasileiros e recusa vazio, zero e texto', () => {
    expect(parseBudgetInput('1.200,50')).toBe(1200.5);
    expect(parseBudgetInput('800')).toBe(800);
    expect(parseBudgetInput('')).toBeNull();
    expect(parseBudgetInput('0')).toBeNull();
    expect(parseBudgetInput('abc')).toBeNull();
  });
});
