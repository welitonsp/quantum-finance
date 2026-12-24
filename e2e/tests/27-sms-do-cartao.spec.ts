import { expect, test } from '../helpers/app';
import { localSupabase } from '../helpers/stack';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

/**
 * SMS do cartão: cria a chave na tela, entrega o texto como o iPhone faz (HTTP,
 * sem login) e confere a lista. Textos fictícios.
 */
const deliver = (key: string, text: string) => fetch(`${localSupabase().API_URL}/rest/v1/rpc/receive_card_sms`, {
  method: 'POST',
  headers: { apikey: localSupabase().ANON_KEY, 'Content-Type': 'application/json' },
  body: JSON.stringify({ p_key: key, p_text: text }),
});

test('o SMS entregue pelo iPhone aparece na tela e a chave cancelada para de valer', async ({ page, account }) => {
  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Configurações', exact: true }).first().click();
  await page.setViewportSize({ width: 390, height: 844 });
  const panel = page.getByTestId('sms-cartao');
  await panel.getByRole('button', { name: 'Criar chave' }).click();
  const key = (await panel.getByText(/^qf_[0-9a-f]{64}$/).textContent())!;
  if (process.env.QF_SHOT) await panel.screenshot({ path: `${process.env.QF_SHOT}/ligar.png` });

  const sent = await deliver(key, 'Texto fictício: compra de R$ 45,90 em LOJA TESTE');
  expect(sent.status).toBe(200);
  expect((await deliver('qf_errada', 'não entra')).status).toBe(401);

  await panel.getByRole('button', { name: 'Atualizar' }).click();
  await expect(panel.getByText(/LOJA TESTE/)).toBeVisible();
  expect(await account.countTransactions()).toBe(0);
  if (process.env.QF_SHOT) await panel.screenshot({ path: `${process.env.QF_SHOT}/recebido.png` });
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);

  await panel.getByRole('button', { name: 'Cancelar chave' }).click();
  await panel.getByRole('button', { name: 'Cancelar a chave' }).click();
  await expect(panel.getByRole('button', { name: 'Criar chave' })).toBeVisible();
  expect((await deliver(key, 'depois de cancelar')).status).toBe(401);
  expect(await account.rows('card_sms_inbox')).toHaveLength(1);
});
