import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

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
  const result = JSON.parse(Buffer.concat(buffers).toString('utf8')) as {
    purpose: string; formatVersion: number; unavailableCollections: string[];
    collections: Record<string, Array<Record<string, unknown>>>;
  };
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
