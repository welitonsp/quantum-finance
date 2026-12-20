import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Centavos } from '../../shared/types/money';
import type { RhnetPreview } from './readRhnetPayslip';
import { savePayrollPreview } from './savePayrollPreview';
const db = vi.hoisted(() => ({ rpc: vi.fn(), auth: { getUser: vi.fn() } }));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => db }));
const c = (n: number) => n as Centavos;
const preview = {
  reference: '2027-01', gross: c(500000), discounts: c(100000), net: c(400000),
  items: [
    { code: '910001', description: 'Provento fictício', quantity: '1', cents: c(500000), nature: 'Provento' },
    { code: '920001', description: 'Desconto fictício', quantity: null, cents: c(100000), nature: 'Desconto' },
  ],
} satisfies RhnetPreview;

describe('gravação do holerite conferido', () => {
  beforeEach(() => {
    db.rpc.mockReset(); db.auth.getUser.mockReset();
    db.auth.getUser.mockResolvedValue({ data: { user: { id: 'fixture' } }, error: null });
  });
  it('envia só competência, resumo e rubricas normalizadas, nunca o PDF', async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ result: 'saved', record_id: 'rec-fixture', revision: 1 }], error: null });
    expect(await savePayrollPreview('fixture', ' Fonte fictícia ', preview, null)).toEqual({ status: 'saved', revision: 1, recordId: 'rec-fixture' });
    expect(db.rpc.mock.calls).toEqual([
      ['save_my_monthly_payroll', {
        p_expected_user_id: 'fixture', p_source_label: 'Fonte fictícia', p_competence: '2027-01-01', p_gross_cents: 500000,
        p_withheld_cents: 100000, p_net_cents: 400000, p_confirmed: true, p_expected_revision_id: null,
        p_rubrics: [
          { code: '910001', label: 'Provento fictício', nature: 'earning', amount_cents: 500000 },
          { code: '920001', label: 'Desconto fictício', nature: 'withholding', amount_cents: 100000 },
        ],
      }],
    ]);
  });
  it('não mostra sucesso para a nova sessão se a conta mudar durante a gravação', async () => {
    db.rpc.mockResolvedValueOnce({ data: [{ result: 'saved', record_id: 'rec-fixture', revision: 1 }], error: null });
    db.auth.getUser.mockResolvedValueOnce({ data: { user: { id: 'fixture' } }, error: null })
      .mockResolvedValueOnce({ data: { user: { id: 'outra' } }, error: null });
    expect(await savePayrollPreview('fixture', 'Fonte fictícia', preview, null)).toEqual({ status: 'session' });
    expect(db.rpc).toHaveBeenCalledTimes(1);
  });
  it('não confunde erro de API com sucesso e distingue erro de sessão', async () => {
    db.rpc.mockResolvedValueOnce({ data: null, error: { code: '42501' } });
    expect(await savePayrollPreview('fixture', 'Fonte fictícia', preview, null)).toEqual({ status: 'session' });
    db.rpc.mockResolvedValueOnce({ data: [{ result: 'saved', revision: '1' }], error: null });
    expect(await savePayrollPreview('fixture', 'Fonte fictícia', preview, null)).toEqual({ status: 'unavailable' });
  });
});
