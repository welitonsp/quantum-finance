import { act, renderHook } from '@testing-library/react';
import { expect, it } from 'vitest';
import { useAnnualReview } from './useAnnualReview';

it('compartilha a classificação com o IR sem repassar escolhas para outra ficha', () => {
  const first = renderHook(useAnnualReview);
  const other = renderHook(useAnnualReview);
  act(() => first.result.current.composition.onClassificationChange({
    choices: { 0: 'regular', 1: 'decimo' }, suggested: new Set(),
  }));
  expect(first.result.current.summary.earnings).toBe(first.result.current.composition.classification.choices);
  expect(first.result.current.summary.earnings[1]).toBe('decimo');
  expect(other.result.current.summary.earnings).toEqual({});
  expect(other.result.current.summary.classification.choices).toEqual({});
});
