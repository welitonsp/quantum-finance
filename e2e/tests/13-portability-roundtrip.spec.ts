import type { Page } from '@playwright/test';
import { expect, insert, test, TestAccount } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

interface ExportFile {
  purpose: string; formatVersion: number; unavailableCollections: string[];
  collections: Record<string, Array<Record<string, unknown>>>;
}

async function downloadCopy(page: Page): Promise<ExportFile> {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.keyboard.press('Control+k');
  const palette = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
  await expect(palette).toBeFocused();
  await palette.fill('Governança');
  await page.keyboard.press('Enter');
  await page.getByRole('tab', { name: 'Privacidade e meus dados', exact: true }).click();
  const button = page.getByRole('button', { name: 'Baixar meus dados' });
  await expect(button).toBeVisible();
  const [download] = await Promise.all([page.waitForEvent('download', { timeout: 35_000 }), button.click()]);
  const stream = await download.createReadStream();
  const buffers: Buffer[] = [];
  if (!stream) throw new Error('Não recebeu arquivo.');
  for await (const chunk of stream) buffers.push(Buffer.from(chunk));
  return JSON.parse(Buffer.concat(buffers).toString('utf8')) as ExportFile;
}

test('a cópia baixada restaura contas, cartões e lançamentos sem expor dados internos', async ({ page, account }) => {
  test.setTimeout(70_000);
  const [bank] = await account.seed('accounts', [{ name: 'Conta fictícia', type: 'corrente', balance_cents: 123457 }]);
  const [card] = await account.seed('credit_cards', [
    { name: 'Cartão fictício', limit_cents: 765432, closing_day: 25, due_day: 5 },
  ]);
  await account.seed('transactions', [{
    type: 'saida', category: 'Outros', description: 'Despesa fictícia', date: '2026-12-01',
    account_id: bank!.id, card_id: card!.id, value_cents: 43209, import_hash: 'hash-interno-ficticio',
  }]);
  const tables = ['accounts', 'credit_cards', 'transactions'] as const;
  const original = Object.fromEntries(await Promise.all(tables.map(async table => [table, await account.rows(table)] as const)));
  const result = await downloadCopy(page);
  expect(result.purpose).toBe('data_portability');
  expect(result.formatVersion).toBe(1);
  for (const table of tables) expect(result.unavailableCollections).not.toContain(table);
  // Identificador da pessoa e controle interno de importação ficam fora do arquivo.
  expect(JSON.stringify(result)).not.toContain(account.id);
  expect(JSON.stringify(result.collections.transactions)).not.toContain('hash-interno-ficticio');

  // Apaga tudo e regrava só com o que veio no arquivo.
  for (const table of ['transactions', 'credit_cards', 'accounts']) await account.deleteRows(table);
  for (const table of tables) await account.seed(table, result.collections[table]!);
  const internal = new Set(['import_hash', 'created_at', 'updated_at']);
  const visible = (rows: Array<Record<string, unknown>>) => rows.map(row =>
    Object.fromEntries(Object.entries(row).filter(([key]) => !internal.has(key))));
  for (const table of tables) expect(visible(await account.rows(table))).toEqual(visible(original[table]!));
});

test('a cópia leva as despesas de grupo do titular e nada das outras pessoas', async ({ page, account }) => {
  test.setTimeout(70_000);
  const other = await TestAccount.create();
  try {
    const [group] = await insert('groups', [{ owner_id: other.id, name: 'Casa fictícia' }]);
    await insert('group_members', [
      { group_id: group!.id, user_id: account.id, display_name: 'Titular', email: account.email },
      { group_id: group!.id, user_id: other.id, display_name: 'Pessoa Alheia', email: other.email },
    ]);
    const expense = { group_id: group!.id, date: '2026-12-01', split_method: 'personalizado' };
    const [mine, theirs] = await insert('group_expenses', [
      { ...expense, description: 'Mercado do titular', total_cents: 10001, payer_id: account.id, payer_display_name: 'Titular' },
      { ...expense, description: 'Luz dividida', total_cents: 77777, payer_id: other.id, payer_display_name: 'Pessoa Alheia' },
    ]);
    await insert('group_expense_shares', [
      { expense_id: mine!.id, user_id: account.id, display_name: 'Titular', amount_cents: 5001, paid: true },
      { expense_id: mine!.id, user_id: other.id, display_name: 'Pessoa Alheia', amount_cents: 5000, paid: true },
      { expense_id: theirs!.id, user_id: account.id, display_name: 'Titular', amount_cents: 33333, paid: true },
      { expense_id: theirs!.id, user_id: other.id, display_name: 'Pessoa Alheia', amount_cents: 44444, paid: true },
    ]);

    const { collections, unavailableCollections } = await downloadCopy(page);
    expect(unavailableCollections).toEqual([]);
    expect(collections.groups).toMatchObject([{ name: 'Casa fictícia' }]);
    expect(collections.group_members).toMatchObject([{ display_name: 'Titular', email: account.email }]);
    expect(collections.group_expenses).toMatchObject([{ description: 'Mercado do titular', total_cents: 10001 }]);
    expect(collections.group_expense_shares).toHaveLength(2);
    expect(collections.group_expense_shares).toEqual(expect.arrayContaining([
      expect.objectContaining({ amount_cents: 5001, group_expenses: expect.objectContaining({ description: 'Mercado do titular' }) }),
      expect.objectContaining({ amount_cents: 33333, group_expenses: expect.objectContaining({ description: 'Luz dividida' }) }),
    ]));
    const file = JSON.stringify(collections);
    for (const secret of [account.id, other.id, other.email, 'Pessoa Alheia', '77777', '44444']) expect(file).not.toContain(secret);
  } finally {
    await other.remove();
  }
});

test('restaurar pela tela repõe o que sumiu, com transferência, e não duplica', async ({ page, account }) => {
  test.setTimeout(90_000);
  const [from, to] = await account.seed('accounts', [
    { name: 'Conta fictícia', type: 'corrente', balance_cents: 100000 }, { name: 'Reserva fictícia', type: 'poupanca', balance_cents: 0 },
  ]);
  await account.seed('transactions', [
    { type: 'saida', category: 'Outros', description: 'Compra fictícia', date: '2026-12-01', value_cents: 4321, account_id: from!.id },
    { type: 'transferencia', category: 'Transferência', description: 'Guardar', date: '2026-12-02', value_cents: 5000, from_account_id: from!.id, to_account_id: to!.id },
  ]);
  await account.seed('goals', [{ name: 'Meta fictícia', target_cents: 90000, current_cents: 1000, deadline: '2027-12-01' }]);
  const tables = ['accounts', 'transactions', 'goals'] as const;
  const visible = async (table: string) => (await account.rows(table))
    .map(({ created_at: _c, updated_at: _u, ...row }) => row).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const before = Object.fromEntries(await Promise.all(tables.map(async t => [t, await visible(t)] as const)));

  const copy = await downloadCopy(page);
  expect(copy.unavailableCollections).toEqual([]);
  for (const table of ['transactions', 'goals', 'accounts']) await account.deleteRows(table);

  const file = { name: 'copia.json', mimeType: 'application/json', buffer: Buffer.from(JSON.stringify(copy)) };
  const section = page.getByRole('region', { name: 'Restaurar uma cópia' });
  await section.getByLabel('Escolher arquivo da cópia').setInputFiles(file);
  await expect(section.getByText('Movimentações', { exact: true })).toBeVisible();
  expect(await account.rows('accounts')).toHaveLength(0);
  for (const width of [390, 1366, 1920]) {
    await page.setViewportSize({ width, height: 900 });
    await section.scrollIntoViewIfNeeded();
    if (process.env.QF_SHOTS) await section.screenshot({ path: `${process.env.QF_SHOTS}/restaurar-${width}.png` });
    expect(await section.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
  }
  await section.getByRole('button', { name: 'Repor o que falta' }).click();
  await expect(section.getByRole('status')).toContainText('Movimentações: 2 registros', { timeout: 20_000 });
  for (const table of tables) expect(await visible(table)).toEqual(before[table]);

  await section.getByLabel('Escolher arquivo da cópia').setInputFiles(file);
  await section.getByRole('button', { name: 'Repor o que falta' }).click();
  await expect(section.getByRole('status')).toContainText('Nada faltava');
  expect(await account.rows('transactions')).toHaveLength(2);

  await section.getByLabel('Escolher arquivo da cópia').setInputFiles({ ...file, buffer: Buffer.from('{"a":1}') });
  await expect(section.getByRole('alert')).toContainText('não é uma cópia');
});
