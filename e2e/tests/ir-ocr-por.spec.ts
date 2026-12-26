import { readdirSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('IR · lê comprovante sintético em português no Chromium e distingue imagem vazia', async ({ page }) => {
  test.setTimeout(120_000);
  // Usa o módulo e os workers do build E2E, sem sessão, documentos reais ou serviços externos.
  const assets = readdirSync('node_modules/.cache/e2e-dist/assets');
  const chunk = assets.find(name => /^receiptOcr-[\w-]+\.js$/.test(name));
  if (!chunk) throw new Error('Módulo receiptOcr ausente do build');
  await page.route('**/ocr-test.html', route => route.fulfill({
    contentType: 'text/html', body: '<!doctype html><title>OCR</title>',
  }));
  await page.goto('/ocr-test.html');
  const language = page.waitForResponse(response =>
    response.url() === new URL('/workers/por.traineddata.gz', page.url()).href && response.ok());
  const result = await page.evaluate(async path => {
    const module = await import(path);
    // O bundler pode abreviar o nome da única função exportada.
    const functions = Object.values(module).filter(value => typeof value === 'function');
    if (functions.length !== 1) throw new Error('Exportação OCR inesperada');
    const recognize = functions[0] as typeof import('../../src/features/ir/tax/receiptOcr').recognizeReceipt;
    const canvas = document.createElement('canvas');
    canvas.width = 1000;
    canvas.height = 300;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = 'white';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    const read = async () => {
      const file = await new Promise<Blob>((resolve, reject) => canvas.toBlob(
        blob => blob ? resolve(blob) : reject(new Error('PNG indisponível')), 'image/png'));
      return recognize(file, false, new AbortController().signal);
    };
    const blank = await read();
    ctx.fillStyle = 'black';
    ctx.font = '48px sans-serif';
    ctx.fillText('Comprovante de pagamento', 50, 90);
    ctx.fillText('Valor total 123,45', 50, 190);
    const receipt = await read();
    return { blank, receipt };
  }, '/assets/' + chunk);
  await language;
  expect(result.blank.text.trim()).toBe('');
  expect(result.blank.confidence).toBeLessThan(85);
  expect(result.receipt.text).toMatch(/pagamento/i);
  expect(result.receipt.text).toContain('123,45');
});
