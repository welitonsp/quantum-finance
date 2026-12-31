import type { Centavos } from '../../shared/types/money';
import type { AnnualPayroll } from './parseRhnetAnnual';
import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useAnnualReview } from './useAnnualReview';

it('compartilha a classificação com o IR sem repassar escolhas para outra ficha', () => {
  const zero = 0 as Centavos;
  const sheet: AnnualPayroll = { year: '2031', rubrics: [], months: [], totals: { gross: zero, discounts: zero, net: zero } };
  const first = renderHook(() => useAnnualReview(sheet));
  const other = renderHook(() => useAnnualReview(sheet));
  act(() => first.result.current.composition.onClassificationChange({
    choices: { 0: 'regular', 1: 'decimo' }, suggested: new Set(),
  }));
  expect(first.result.current.summary.earnings).toBe(first.result.current.composition.classification.choices);
  expect(first.result.current.summary.earnings[1]).toBe('decimo');
  expect(other.result.current.summary.earnings).toEqual({});
  expect(other.result.current.summary.classification.choices).toEqual({});
});
