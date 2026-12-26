import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

test('IR · confere PDF digitalizado e alerta sobre foto ilegível no painel', async ({ page, account, context }) => {
  test.setTimeout(120_000);
  // A impressão contém só pixels. A foto vem do mesmo comprovante, reduzido e recomprimido.
  const source = await context.newPage();
  const jpeg = await source.evaluate(() => {
    const canvas = document.createElement('canvas');
    canvas.width = 1200;
    canvas.height = 480;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = 'black';
    ctx.font = '56px sans-serif';
    ctx.fillText('Consulta médica', 60, 110);
    ctx.fillText('Pago em 10/05/2026', 60, 230);
    ctx.fillText('Valor pago 123,45', 60, 350);
    canvas.style.width = '680px';
    document.body.append(canvas);
    const small = document.createElement('canvas');
    small.width = 40;
    small.height = 16;
    small.getContext('2d')!.drawImage(canvas, 0, 0, 40, 16);
    return small.toDataURL('image/jpeg', 0.15).split(',')[1]!;
  });
  const pdf = await source.pdf({ format: 'A4', printBackground: true });
  await source.close();

  const scan = account.id + '/scan.pdf';
  const photo = account.id + '/foto.jpg';
  await account.seed('transactions', [
    { type: 'saida', category: 'Saúde', description: 'Consulta digitalizada', date: '2026-05-10', value_cents: 12345, receipt_path: scan },
    { type: 'saida', category: 'Saúde', description: 'Consulta desfocada', date: '2026-05-11', value_cents: 23456, receipt_path: photo },
  ]);
  // Somente os downloads do Storage são simulados. O painel e os workers são do build local.
  await page.route('**/storage/v1/object/comprovantes/' + scan, route =>
    route.fulfill({ contentType: 'application/pdf', body: pdf }));
  await page.route('**/storage/v1/object/comprovantes/' + photo, route =>
    route.fulfill({ contentType: 'image/jpeg', body: Buffer.from(jpeg, 'base64') }));

  await page.goto('/');
  await dismissOnboardingIfPresent(page);
  await page.getByRole('button', { name: 'Remuneração', exact: true }).first().click();
  await page.getByRole('tab', { name: 'Imposto de Renda' }).click();
  await page.getByText(/Conferir saúde e educação/).first().click();
  await page.getByRole('button', { name: /Conferir PDFs e fotos/ }).click();
  const scanned = page.getByRole('listitem').filter({ hasText: 'Consulta digitalizada' });
  const degraded = page.getByRole('listitem').filter({ hasText: 'Consulta desfocada' });
  await expect(scanned.getByText(/Leitura por imagem/)).toBeVisible({ timeout: 60_000 });
  await expect(scanned.getByText(/10\/05\/2026 · .*123,45/)).toBeVisible();
  await expect(degraded.getByText('Leitura incerta. Confira o documento original.')).toBeVisible({ timeout: 60_000 });
  await expect(degraded.getByText(/Data e valor coincidem/)).toHaveCount(0);
});
