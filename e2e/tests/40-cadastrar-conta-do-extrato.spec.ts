// A conta que se repete no extrato vira pergunta em Hoje e em Contas a pagar. Dados fictícios.
import { expect, monthDate, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';
import { measureWidth } from '../helpers/width';

const SHOTS = process.env.QF_SHOTS;
const SIZES = [['celular', 390, 844], ['notebook', 1366, 768], ['computador', 1920, 1080]] as const;

test('pergunta, muda antes de gravar, cadastra com um toque e desfaz', async ({ page, account }) => {
  test.setTimeout(90_000);
  const bank = await account.seedAccount('Banco Aurora');
  await account.seedTransactions([-5, -4, -3, -2, -1].flatMap(back => [
    { description: 'PIX QRS VIVAZ30 12', category: 'Celular e internet', value_cents: 19_990, date: monthDate(20, back), account_id: bank },
    { description: 'DA AGUA AURORA', category: 'Água e esgoto', value_cents: 12_345, date: monthDate(21, back), account_id: bank },
  ]));
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/');
  await dismissOnboardingIfPresent(page);

  const card = page.getByTestId('pergunta-conta');
  await expect(card.getByRole('heading', { name: 'Cadastrar Vivaz em Contas a pagar?' })).toBeVisible({ timeout: 15_000 });
  await expect(card).toContainText('1 de 2');
  for (const [device, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await card.scrollIntoViewIfNeeded();
    const box = (await card.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(width);
    for (const button of await card.getByRole('button').all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(40);
    if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/hoje-${device}.png` }); }
  }
  expect(await account.rows('recurring_tasks')).toHaveLength(0);

  // Mudar antes: o formulário vem preenchido, e o nome novo ainda é reconhecido no extrato.
  await page.setViewportSize({ width: 390, height: 844 });
  await card.getByRole('button', { name: 'Mudar antes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Nova conta' });
  await expect(dialog.getByLabel('Valor (R$)')).toHaveValue('199,90');
  await expect(dialog.getByLabel('Categoria')).toHaveValue('Celular e internet');
  await expect(dialog.getByLabel('Conta de onde sai')).toHaveValue(bank);
  if (SHOTS) { await page.waitForTimeout(400); await page.screenshot({ path: `${SHOTS}/mudar-celular.png` }); }
  await dialog.getByLabel('Nome da conta').fill('Combo Vivaz');
  await dialog.getByRole('button', { name: 'Salvar conta' }).click();
  await expect(card.getByRole('status')).toContainText('Combo Vivaz está em Contas a pagar');

  // A próxima entra com um toque e sai com Desfazer.
  await card.getByRole('button', { name: 'Cadastrar', exact: true }).click();
  await expect(card.getByRole('status')).toContainText('Agua Aurora está em Contas a pagar');
  expect((await account.rows('recurring_tasks')).map(t => [t.description, Number(t.value_cents), t.auto_post, t.frequency]).sort())
    .toEqual([['Agua Aurora', 12_345, false, 'mensal'], ['Combo Vivaz', 19_990, false, 'mensal']]);
  await card.getByRole('button', { name: 'Desfazer' }).click();
  await expect(card.getByRole('heading', { name: 'Cadastrar Agua Aurora em Contas a pagar?' })).toBeVisible();
  expect(await account.rows('recurring_tasks')).toHaveLength(1);

  // Em Contas a pagar a mesma pergunta aparece, e a cadastrada não volta.
  await page.goto('/#/contas-a-pagar');
  await page.reload();
  await expect(card.getByRole('heading', { name: 'Cadastrar Agua Aurora em Contas a pagar?' })).toBeVisible({ timeout: 15_000 });
  await expect(page.getByText('Combo Vivaz').first()).toBeVisible();
  for (const [device, width, height] of SIZES) {
    await page.setViewportSize({ width, height });
    await page.waitForTimeout(400);
    if (SHOTS) await page.screenshot({ path: `${SHOTS}/contas-${device}.png` });
    if (process.env.QF_AUDIT) console.log(device, JSON.stringify(await measureWidth(page)));
  }
  await card.getByRole('button', { name: 'Não é conta' }).click();
  await expect(card).toHaveCount(0);
});
