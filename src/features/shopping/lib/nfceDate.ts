import { todayLocalISO } from '../../../shared/lib/txDate';

export function nfceCivilDate(value: string | null): string | null {
  const civil = /^(\d{4}-\d{2}-\d{2})(?:$|T\d{2}:\d{2})/.exec(value ?? '')?.[1];
  if (!civil) return null;
  const date = new Date(`${civil}T12:00:00Z`);
  return Number.isNaN(date.getTime()) || date.toISOString().slice(0, 10) !== civil ? null : civil;
}

export function nfceRecordingDate(emitidoEm: string | null, now: Date = new Date()): string {
  return nfceCivilDate(emitidoEm) ?? todayLocalISO(now);
}
