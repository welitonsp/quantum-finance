import { describe, expect, it } from 'vitest';
import type { Centavos } from '../../../shared/types/money';
import type { NfceParseResult } from '../lib/nfceParser';
import {
  dataDaNota,
  mapNfceTributosRow,
  resumirPorMes,
  type NfceTributosRegistro,
} from './useNfceTributos';

const c = (n: number) => n as Centavos;

function reg(p: Partial<NfceTributosRegistro>): NfceTributosRegistro {
  return {
    id: 'x', chaveAcesso: '1'.repeat(44), emitente: 'LOJA', emitidoEm: '2026-11-10',
    totalCents: c(10000), aproximadoCents: null, ibsCents: null, cbsCents: null, ...p,
  };
}

describe('resumirPorMes', () => {
  it('soma por mês em centavos, mês mais recente primeiro', () => {
    const r = resumirPorMes([
      reg({ emitidoEm: '2026-10-05', totalCents: c(5000), aproximadoCents: c(1000) }),
      reg({ emitidoEm: '2026-11-10', totalCents: c(10000), aproximadoCents: c(3000), ibsCents: c(10), cbsCents: c(90) }),
      reg({ emitidoEm: '2026-11-20', totalCents: c(4962), aproximadoCents: c(992), ibsCents: c(5), cbsCents: c(45) }),
    ]);
    expect(r.map((m) => m.mes)).toEqual(['2026-11', '2026-10']);
    expect(r[0]).toEqual({
      mes: '2026-11', notas: 2, comprasCents: 14962, aproximadoCents: 3992,
      ibsCents: 15, cbsCents: 135, percentualAproximado: '26,7',
    });
    expect(r[1]!.percentualAproximado).toBe('20');
  });

  it('percentual só considera notas que informam tributos aproximados', () => {
    const [nov] = resumirPorMes([
      reg({ totalCents: c(10000), aproximadoCents: c(2500) }),
      reg({ totalCents: c(90000), cbsCents: c(810) }),
    ]);
    expect(nov!.comprasCents).toBe(100000);
    expect(nov!.percentualAproximado).toBe('25');
  });

  it('sem tributos aproximados no mês → percentual null; data inválida é ignorada', () => {
    const r = resumirPorMes([reg({ cbsCents: c(90) }), reg({ emitidoEm: '' , cbsCents: c(1) })]);
    expect(r).toHaveLength(1);
    expect(r[0]!.percentualAproximado).toBeNull();
    expect(r[0]!.aproximadoCents).toBe(0);
  });
});

describe('mapNfceTributosRow', () => {
  it('converte bigint em string e preserva null', () => {
    expect(mapNfceTributosRow({
      id: 'a', chave_acesso: '5'.repeat(44), emitente: 'LOJA', emitido_em: '2026-11-10',
      total_cents: '4962', aproximado_cents: 992, ibs_cents: null, cbs_cents: '45',
    })).toEqual({
      id: 'a', chaveAcesso: '5'.repeat(44), emitente: 'LOJA', emitidoEm: '2026-11-10',
      totalCents: 4962, aproximadoCents: 992, ibsCents: null, cbsCents: 45,
    });
  });
});

describe('dataDaNota', () => {
  const base = { emitidoEm: null } as unknown as NfceParseResult;
  it('usa a data de emissão do XML', () => {
    expect(dataDaNota({ ...base, emitidoEm: '2026-07-04T10:30:00-03:00' })).toBe('2026-07-04');
  });
  it('sem emissão (HTML colado) usa hoje', () => {
    expect(dataDaNota(base, new Date('2026-12-02T12:00:00Z'))).toBe('2026-12-02');
    expect(dataDaNota(base, new Date(2026, 10, 30, 22, 30))).toBe('2026-11-30');
  });
});
