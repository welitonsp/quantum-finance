import { describe, expect, it } from 'vitest';
import { nfceCivilDate, nfceRecordingDate } from './nfceDate';

describe('data civil da importação de NFC-e', () => {
  it('preserva o dia de emissão mesmo quando o fuso do documento cruza a meia-noite UTC', () => {
    expect(nfceCivilDate('2026-11-30T22:30:00-03:00')).toBe('2026-11-30');
    expect(nfceCivilDate('2026-11-30')).toBe('2026-11-30');
    expect(nfceCivilDate('2024-02-29')).toBe('2024-02-29');
  });

  it.each([null, '2026-02-29', '2026-13-01', '2026-11-30inválida'])(
    'usa o dia local da confirmação se a data fiscal não é reconhecida (%s)',
    value => {
      expect(nfceCivilDate(value)).toBeNull();
      expect(nfceRecordingDate(value, new Date(2026, 10, 30, 22, 30))).toBe('2026-11-30');
    },
  );
});
