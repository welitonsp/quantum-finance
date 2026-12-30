import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { latestMonths, loadMonthIndex, restoreMonths, savedYear } from './savedPayroll';
import SavedPayrollView, { SavedAnnualLink } from './SavedPayrollView';

const database = vi.hoisted(() => ({ from: vi.fn(), auth: { getUser: vi.fn() } }));
vi.mock('../../shared/api/supabase/client', () => ({ getSupabase: () => database }));

const row = (id: string, month: string, value: number, revision = 1, source = 'A') => ({
  id, source_id: source, source: { label: 'Fonte ' + source }, competence: month + '-01', revision,
  gross_cents: value, withheld_cents: 100, net_cents: value - 100,
});
const line = (id: string, value: number, n = 1, label = 'Base ' + id) => ({
  record_id: id, line_no: n, code: '100', label, nature: 'earning', amount_cents: value,
});
function entries(id: string, value: number) {
  return [line(id, value), { ...line(id, 100, 2, 'Retenção'), nature: 'withholding' }];
}
const months = [row('prior', '2024-11', 12345), row('old', '2026-02', 12100),
  row('new', '2026-02', 90000, 2), row('other', '2026-02', 22200, 1, 'B')];
const user = (id: string) => ({ data: { user: { id } }, error: null });

function mockDb(rows = months) {
  database.auth.getUser.mockResolvedValue(user('u'));
  const selected: string[][] = [];
  database.from.mockImplementation((table: string) => {
    let data: unknown[] = rows;
    let offset = 0;
    const query = {
      select: () => query,
      eq: (column: string, id: string) => {
        expect([column, id]).toEqual(['user_id', 'u']);
        return query;
      },
      order: () => query,
      in: (col: string, ids: string[]) => {
        expect([table, col]).toEqual(['payroll_rubric_entries', 'record_id']);
        selected.push(ids);
        data = rows.filter(r => ids.includes(r.id)).flatMap(r => entries(r.id, r.gross_cents));
        return query;
      },
      range: (start: number) => { offset = start; return query; },
      abortSignal: async () => ({ data: data.slice(offset, offset + 2), count: data.length, error: null }),
    };
    return query;
  });
  return selected;
}

afterEach(() => { cleanup(); vi.resetAllMocks(); });

describe('Remuneração salva por competência e ano', () => {
  it('pagina além de 12 registros, separa fontes e usa a revisão mais alta', async () => {
    mockDb([...months, ...Array.from({ length: 12 }, (_, i) => row('y' + i, '2025-' + String(i + 1).padStart(2, '0'), 500))]);
    const index = await loadMonthIndex('u', new AbortController().signal);
    expect(index).toHaveLength(15);
    expect(index.map(m => m.id)).not.toContain('old');
    expect(index[14]?.reference).toBe('2024-11');
  });
  it('não devolve dados se a sessão mudou durante a leitura', async () => {
    mockDb();
    database.auth.getUser.mockResolvedValueOnce(user('u')).mockResolvedValueOnce(user('outro'));
    await expect(loadMonthIndex('u', new AbortController().signal)).rejects.toThrow();
  });
  it('confere os centavos, preserva rubricas ausentes e soma linhas repetidas', () => {
    const index = latestMonths([row('a', '2026-03', 500), row('b', '2026-04', 700)]);
    const lines = [line('a', 100), line('a', 400, 2), { ...line('a', 100, 3), nature: 'withholding' }, ...entries('b', 700)];
    const sheets = restoreMonths(index, lines);
    const { payroll, present } = savedYear(sheets);
    expect(payroll.totals).toEqual({ gross: 1200, discounts: 200, net: 1000 });
    expect(present.size).toBe(2);
    expect(payroll.rubrics.find(r => r.description === 'Base a' && r.nature === 'Provento')?.months.slice(1, 4)).toEqual([null, 500, null]);
    expect(() => restoreMonths(index, lines.slice(0, -1))).toThrow();
    expect(() => restoreMonths(index, [line('a', 101), ...lines.slice(1)])).toThrow();
    expect(() => savedYear([...sheets, ...sheets])).toThrow();
    expect(() => savedYear([...sheets, { ...sheets[0]!, reference: '2025-04' }])).toThrow();
  });
  it('abre o último ano, indica lacunas e troca de ano sem reaproveitar o destaque ou a busca', async () => {
    const selected = mockDb();
    render(<SavedPayrollView uid="u" mode="annual" />);
    expect(await screen.findByText('Visão anual · 2026')).toBeTruthy();
    expect(screen.getByText(/1 de 12 meses salvos/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Jan' }));
    expect(screen.getByText(/Sem folha salva/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText('Fonte pagadora'), { target: { value: 'B' } });
    expect(await screen.findByText('Base other')).toBeTruthy();
    fireEvent.change(screen.getByRole('searchbox'), { target: { value: 'other' } });
    fireEvent.click(screen.getByRole('button', { name: /Base other/ }));
    fireEvent.change(screen.getByLabelText('Ano de análise'), { target: { value: '2024' } });
    expect(await screen.findByText('Base prior')).toBeTruthy();
    expect(screen.queryByText(/Base other|Limpar destaque/)).toBeNull();
    expect(screen.queryByLabelText('Fonte pagadora')).toBeNull();
    expect(selected).toEqual([['new'], ['other'], ['prior']]);
  });
  it('abre o holerite mais recente e permite escolher um mês anterior', async () => {
    mockDb();
    render(<SavedPayrollView uid="u" mode="monthly" />);
    expect(await screen.findByText('Base new')).toBeTruthy();
    fireEvent.change(screen.getByRole('combobox', { name: 'Competência' }), { target: { value: '2024-11' } });
    expect(await screen.findByText('Base prior')).toBeTruthy();
    expect(screen.queryByText('Base new')).toBeNull();
  });
  it('não inventa históricos e permite nova tentativa', async () => {
    mockDb([]);
    database.auth.getUser.mockResolvedValueOnce(user('outro'));
    render(<SavedPayrollView uid="u" mode="annual" />);
    fireEvent.click(await screen.findByRole('button', { name: 'Tentar de novo' }));
    expect(await screen.findByText(/Nenhuma folha salva/)).toBeTruthy();
    expect(screen.queryByRole('table')).toBeNull();
  });
});

it('leva apenas a fonte e o ano selecionados ao IR, reiniciando classificações ao trocar de ano', async () => {
  mockDb();
  const open = vi.fn();
  render(<SavedPayrollView uid="u" mode="annual" onOpenInIR={open} />);
  fireEvent.click(await screen.findByText(/Preparar Imposto de Renda · 2026/));
  fireEvent.click(screen.getByText('Composição dos proventos'));
  fireEvent.change(screen.getByLabelText(/Tipo de provento: 100 Base new/), { target: { value: 'regular' } });
  fireEvent.change(screen.getByLabelText(/Tributação do provento: 100 Base new/), { target: { value: 'taxable' } });
  fireEvent.change(screen.getByLabelText(/Tipo de desconto para o IR:/), { target: { value: 'withheld' } });
  fireEvent.click(screen.getByText(/Simular o ajuste anual na aba/));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({
    year: '2026', income: expect.objectContaining({ taxable: 90000n }),
    deductions: expect.objectContaining({ withheld: 100n }), savedCoverage: { months: 1, sources: 2 },
  }));
  fireEvent.change(screen.getByLabelText('Ano de análise'), { target: { value: '2024' } });
  fireEvent.click(await screen.findByText(/Preparar Imposto de Renda · 2024/));
  fireEvent.click(screen.getByText(/Simular o ajuste anual na aba/));
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({
    year: '2024', income: expect.objectContaining({ taxable: 0n, pending: 12345n }),
    savedCoverage: { months: 1, sources: 1 },
  }));
});

it('abre a ficha a partir do contracheque da fonte selecionada, sem juntar outras fontes ou anos', async () => {
  const selected = mockDb([...months, row('jan', '2026-01', 4000, 1, 'B')]);
  const open = vi.fn();
  render(<SavedPayrollView uid="u" mode="monthly" onOpenInIR={open} />);
  fireEvent.change(await screen.findByLabelText('Fonte pagadora'), { target: { value: 'B' } });
  fireEvent.click(await screen.findByRole('button', { name: /Ver ficha anual e preparar IR/ }));
  expect(await screen.findByText(/2 de 12 competências salvas/)).toHaveTextContent('Meses sem folha: mar, abr');
  expect(selected[selected.length - 1]).toEqual(['other', 'jan']);
  fireEvent.click(screen.getByText(/Preparar Imposto de Renda · 2026/));
  fireEvent.click(screen.getByText(/Simular o ajuste anual na aba/));
  expect(open).toHaveBeenCalledWith(expect.objectContaining({
    year: '2026', income: expect.objectContaining({ pending: 26200n }), savedCoverage: { months: 2, sources: 2 },
  }));
});

it('não abre uma versão diferente se a competência recebeu uma revisão mais recente', async () => {
  const selected = mockDb();
  render(<SavedAnnualLink uid="u" reference="2026-02" recordId="old" onOpenInIR={vi.fn()} />);
  fireEvent.click(screen.getByRole('button', { name: /Ver ficha anual/ }));
  expect(await screen.findByRole('alert')).toHaveTextContent('Esta versão não está no histórico atual');
  expect(selected).toHaveLength(0);
});

describe('por que o líquido mudou, pelo histórico salvo', () => {
  it('compara com a folha anterior da mesma fonte e avisa dos meses que faltam', async () => {
    const selected = mockDb();
    render(<SavedPayrollView uid="u" mode="monthly" />);
    const change = await screen.findByRole('region', { name: 'Por que o líquido mudou' });
    await waitFor(() => expect(change).toHaveTextContent(/11\/2024 para 02\/2026: o líquido subiu R\$\s776,55/));
    expect(change).toHaveTextContent('Há 14 meses sem folha salva entre as duas');
    expect(change).toHaveTextContent('02/2026 versão 2');
    expect(selected.filter(ids => ids.includes('prior'))).toHaveLength(1);
    fireEvent.change(screen.getByRole('combobox', { name: 'Competência' }), { target: { value: '2024-11' } });
    expect(await screen.findByText(/Não há folha anterior salva desta fonte/)).toBeTruthy();
  });

  it('não usa a folha de outra fonte', async () => {
    mockDb();
    render(<SavedPayrollView uid="u" mode="monthly" />);
    fireEvent.change(await screen.findByLabelText('Fonte pagadora'), { target: { value: 'B' } });
    expect(await screen.findByText(/Não há folha anterior salva desta fonte/)).toBeTruthy();
  });
});

it('consulta o relatório do ano salvo com a mesma classificação e só os meses com folha', async () => {
  mockDb();
  render(<SavedPayrollView uid="u" mode="annual" />);
  fireEvent.click(await screen.findByText('Composição dos proventos'));
  fireEvent.change(screen.getByLabelText(/Tipo de provento: 100 Base new/), { target: { value: 'extra' } });
  fireEvent.click(screen.getByRole('button', { name: /Consultar e baixar rubricas · 2026/ }));
  const report = screen.getByRole('region', { name: 'Relatório de rubricas' });
  expect(within(report).getByLabelText('Competência do relatório')).toHaveTextContent('Meses salvos (1 de 12)');
  expect(within(within(report).getByLabelText('Competência do relatório')).getAllByRole('option')).toHaveLength(2);
  fireEvent.change(within(report).getByLabelText('Tipo de provento no relatório'), { target: { value: 'extra' } });
  expect(within(report).getByRole('table')).toHaveTextContent('Base new');
  expect(within(report).getByRole('table')).not.toHaveTextContent('Retenção');
  expect(within(report).getByRole('button', { name: 'Baixar CSV do recorte' })).toBeEnabled();
});

it('sincroniza o gráfico anual com a coluna sem tratar meses ausentes como zero', async () => {
  mockDb();
  render(<SavedPayrollView uid="u" mode="annual" />);
  const graph = await screen.findByRole('region', { name: 'Evolução do líquido' });
  const jan = within(graph).getByRole('button', { name: 'Destacar Jan · Sem registro' });
  expect(within(graph).getAllByRole('button')).toHaveLength(12);
  fireEvent.click(jan);
  expect(graph).toHaveTextContent('Sem folha salva para este mês');
  expect(graph.querySelector('dl')).toBeNull();
  expect(screen.getByRole('button', { name: 'Jan' })).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(screen.getByRole('button', { name: 'Fev' }));
  expect(graph).toHaveTextContent('Fev/2026');
  expect(graph.querySelector('dl')).toHaveTextContent(/Líquido.*899,00.*Bruto.*900,00.*Descontos.*1,00/);
  expect(jan).toHaveAttribute('aria-pressed', 'false');
  expect(within(graph).getByRole('button', { name: /Destacar Fev/ })).toHaveAttribute('aria-pressed', 'true');
});
