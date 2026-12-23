import { expect, test } from '@playwright/test';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('portabilidade preserva o núcleo financeiro mas não o histórico interno, em emulador', async ({ page, request }) => {
  test.setTimeout(70_000);
  const loggedIn = page.waitForResponse(response => response.ok()
    && response.url().includes('127.0.0.1:9099') && response.url().includes('accounts:signUp'));
  await page.goto('/');
  const { localId } = await (await loggedIn).json() as { localId: string };
  expect(localId).toBeTruthy();
  await dismissOnboardingIfPresent(page);
  const sourceProject = process.env.VITE_FIREBASE_PROJECT_ID ?? 'demo-quantum-finance';
  const headers = { Authorization: 'Bearer owner' };
  const root = 'http://127.0.0.1:8080/v1/projects';
  const source = `${root}/${sourceProject}/databases/(default)/documents/users/${localId}`;
  const destination = `${root}/demo-quantum-finance-restore/databases/(default)/documents/users/fictitious-restore-${localId}`;
  const stringValue = (v: string) => ({ stringValue: v });
  const integerValue = (v: number) => ({ integerValue: String(v) });
  const fixture = [
    { path: 'accounts/fake-account', fields: { name: stringValue('Conta fictícia'), type: stringValue('corrente'), schemaVersion: integerValue(2), balance: integerValue(123457) } },
    { path: 'creditCards/fake-card', fields: { name: stringValue('Cartão fictício'), limit: integerValue(765432), closingDay: integerValue(25), dueDay: integerValue(5), active: { booleanValue: true } } },
    { path: 'transactions/fake-tx', fields: { type: stringValue('saida'), category: stringValue('Outros'), description: stringValue('Despesa fictícia'), date: stringValue('2026-12-01'), accountId: stringValue('fake-account'), cardId: stringValue('fake-card'), value_cents: integerValue(43209), schemaVersion: integerValue(2), createdAt: { timestampValue: '2026-12-01T12:00:00Z' } } },
  ];
  for (const { path, fields } of fixture) {
    const response = await request.patch(`${source}/${path}`, { headers, data: { fields } });
    expect(response.ok()).toBe(true);
  }
  const history = await request.patch(`${source}/transactions/fake-tx/history/fake-change`, {
    headers, data: { fields: { description: stringValue('historico interno ficticio') } },
  });
  expect(history.ok()).toBe(true);

  await page.keyboard.press('Control+k');
  const palette = page.getByRole('searchbox', { name: 'Paleta de Comandos' });
  await expect(palette).toBeFocused();
  await palette.fill('Cofre & Governança');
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
  for (const { path, fields: schema } of fixture) {
    const [collection, id] = path.split('/');
    expect(result.unavailableCollections).not.toContain(collection);
    const row = result.collections[collection!]!.find(item => item.id === id);
    expect(row, `registro fictício ausente em ${path}`).toBeDefined();
    const fields = Object.fromEntries(Object.entries(schema).map(([key, field]) => {
      const value = row![key];
      if ('integerValue' in field) return [key, integerValue(value as number)];
      if ('booleanValue' in field) return [key, { booleanValue: value }];
      if ('timestampValue' in field) {
        const seconds = (value as { seconds: number }).seconds;
        return [key, { timestampValue: new Date(seconds * 1000).toISOString().replace('.000Z', 'Z') }];
      }
      return [key, stringValue(value as string)];
    }));
    const response = await request.patch(`${destination}/${path}`, { headers, data: { fields } });
    expect(response.ok()).toBe(true);
    const restored = await request.get(`${destination}/${path}`, { headers });
    expect((await restored.json()).fields).toEqual(schema);
  }
  expect(JSON.stringify(result)).not.toContain('historico interno ficticio');
  expect((await request.get(`${destination}/transactions/fake-tx/history/fake-change`, { headers })).status()).toBe(404);
});
