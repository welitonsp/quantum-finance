import { beforeEach, expect, it, vi } from 'vitest';
import { readReceipt } from './readReceipt';
import { familyReview } from './familyReview';
import { toCentavos } from '../../../shared/types/money';

const mocks = vi.hoisted(() => ({ download: vi.fn(), getSession: vi.fn(), extract: vi.fn() }));
vi.mock('../../../shared/api/supabase/client', () => ({ getSupabase: () => ({
  auth: { getSession: mocks.getSession }, storage: { from: () => ({ download: mocks.download }) },
}) }));
vi.mock('../../remuneracao/readRhnetPayslip', () => ({ readRhnetCells: mocks.extract }));
const row = familyReview([{ id: 'a', type: 'saida', description: 'Escola', date: '2026-05-10', category: 'Educação',
  value_cents: toCentavos('299,90'), receiptPath: 'u/doc.pdf' }], 'u', 2026)[0]!;
const session = (id: string) => ({ data: { session: { user: { id } } }, error: null });
beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue(session('u'));
  mocks.download.mockResolvedValue({ data: new Blob(['simulado']), error: null });
  mocks.extract.mockResolvedValue([[{ text: 'Aluno: Nome Fictício Pago em 10/05/2026 Valor pago 299,90' }]]);
});
it('usa somente o caminho privado autorizado', async () => {
  const signal = new AbortController().signal;
  expect((await readReceipt(row, 'u', signal)).issues).toEqual([]);
  expect(mocks.download).toHaveBeenCalledWith('u/doc.pdf', undefined, { signal });
});
it('recusa outra conta antes do download', async () => {
  await expect(readReceipt(row, 'v', new AbortController().signal)).rejects.toThrow();
  expect(mocks.download).not.toHaveBeenCalled();
});
it('descarta a leitura se a conta mudar', async () => {
  mocks.getSession.mockResolvedValueOnce(session('u')).mockResolvedValueOnce(session('v'));
  await expect(readReceipt(row, 'u', new AbortController().signal)).rejects.toThrow('invalid_session');
});
it('interrompe antes de processar uma leitura cancelada', async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await expect(readReceipt(row, 'u', ctrl.signal)).rejects.toThrow();
  expect(mocks.download).not.toHaveBeenCalled();
});

const ocr = vi.hoisted(() => vi.fn());
vi.mock('./receiptOcr', () => ({ recognizeReceipt: ocr }));
it.each(['png', 'jpg', 'jpeg', 'webp', 'pdf'])('usa OCR local para %s sem texto', async ext => {
  mocks.extract.mockResolvedValueOnce([[]]);
  ocr.mockResolvedValueOnce({ text: 'Aluno: Nome Fictício Pago em 10/05/2026 Valor pago 299,90 Ensino fundamental', confidence: 94 });
  const checked = await readReceipt({ ...row, receipt: 'u/foto.' + ext }, 'u', new AbortController().signal);
  expect(checked.ocr).toBe(true);
  expect(checked.screening).toContain('Ensino');
  expect(checked.issues).toEqual([]);
  expect(ocr.mock.calls[0]?.[1]).toBe(ext === 'pdf');
});
it('sinaliza baixa confiança mesmo com data e valor iguais', async () => {
  ocr.mockResolvedValueOnce({ text: 'Aluno: Nome Fictício Pago em 10/05/2026 Valor pago 299,90', confidence: 62 });
  const checked = await readReceipt({ ...row, receipt: 'u/foto.png' }, 'u', new AbortController().signal);
  expect(checked.issues).toContain('Leitura incerta. Confira o documento original.');
});

it.each(['', ' Estornos'])('preserva o alerta de estorno uma única vez em PDF parcial com OCR "%s"', async extra => {
  mocks.extract.mockResolvedValueOnce([[{ text: 'Estornos' }], []]);
  ocr.mockResolvedValueOnce({ text: 'Aluno: Nome Fictício Pago em 10/05/2026 Valor pago 299,90' + extra, confidence: 94 });
  const checked = await readReceipt(row, 'u', new AbortController().signal);
  expect(checked.ocr).toBe(true);
  expect(checked.issues.filter(issue => issue.includes('situação do pagamento'))).toHaveLength(1);
  expect(checked.issues).toContain('PDF com texto parcial. Confira todas as páginas.');
});
