// Nota fiscal guardada item a item, sem repetir e sem virar lançamento. Dados fictícios.
import { expect, test } from '../helpers/app';
import { dismissOnboardingIfPresent } from '../helpers/onboarding';

const CHAVE = '52260711222333000181650010000001231123456780';
const item = (n: number, nome: string, qtd: string, unit: string, total: string, desconto: string, tributos: string) => `
<det nItem="${n}"><prod><cProd>${n}</cProd><cEAN>SEM GTIN</cEAN><xProd>${nome}</xProd><NCM>10063021</NCM><uCom>UN</uCom>
<qCom>${qtd}</qCom><vUnCom>${unit}</vUnCom><vProd>${total}</vProd>${desconto ? `<vDesc>${desconto}</vDesc>` : ''}</prod>
<imposto><vTotTrib>${tributos}</vTotTrib><IBSCBS><gIBSCBS><vIBS>0.04</vIBS><gCBS><vCBS>0.36</vCBS></gCBS></gIBSCBS></IBSCBS></imposto></det>`;
const XML = `<?xml version="1.0"?><nfeProc><NFe><infNFe Id="NFe${CHAVE}" versao="4.00">
<ide><mod>65</mod><dhEmi>2026-07-04T10:30:00-03:00</dhEmi></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>SUPERMERCADO FICTICIO DO CERRADO LTDA</xNome></emit>
${item(1, 'ARROZ FICTICIO TIPO 1 PACOTE 5KG', '2.0000', '21.4500000000', '42.90', '2.90', '5.00')}
${item(2, 'CAFE FICTICIO TORRADO E MOIDO 500G', '1.0000', '18.0000000000', '18.00', '', '3.00')}
<total><ICMSTot><vProd>60.90</vProd><vDesc>2.90</vDesc><vNF>58.00</vNF><vTotTrib>8.00</vTotTrib></ICMSTot></total>
</infNFe></NFe></nfeProc>`;

test('guarda a nota inteira uma vez só, com desconto e tributos por item', async ({ page, account }) => {
  test.setTimeout(90_000);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/#/shopping');
  await dismissOnboardingIfPresent(page);
  const dialog = page.getByRole('dialog', { name: 'Importar NFC-e' });
  const abrir = async () => {
    await page.getByRole('button', { name: 'Importar NFC-e', exact: true }).click({ timeout: 20_000 });
    await dialog.getByLabel('Conteúdo da NFC-e').fill(XML);
    await dialog.getByRole('button', { name: 'Analisar', exact: true }).click();
  };

  // Só um preço escolhido: o documento é guardado por inteiro.
  await abrir();
  await dialog.getByRole('checkbox').nth(1).uncheck();
  await dialog.getByRole('button', { name: 'Registrar 1 preço', exact: true }).click();
  await expect(dialog).toBeHidden();
  const [nota] = await account.rows('nfce_notas');
  expect(nota).toMatchObject({ origem: 'xml', produtos_cents: 6090, desconto_cents: 290, total_cents: 5800, aproximado_cents: 800 });
  expect(nota!.itens).toHaveLength(2);
  expect(await account.rows('price_observations')).toHaveLength(1);
  expect(await account.countTransactions()).toBe(0);

  // Ler de novo avisa e não repete.
  await abrir();
  await expect(dialog.getByText('Esta nota já está guardada com todos os itens e não será repetida.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Registrar 1 preço', exact: true }).click();
  await expect(dialog).toBeHidden();
  expect(await account.rows('nfce_notas')).toHaveLength(1);
  expect(await account.rows('nfce_tributos')).toHaveLength(1);
  expect(await account.rows('price_observations')).toHaveLength(2);

  const card = page.getByTestId('notas-guardadas');
  await card.getByRole('button', { name: /SUPERMERCADO FICTICIO/ }).click();
  await expect(card.getByText('2 UN · de R$ 42,90, desconto R$ 2,90 · tributos R$ 5,00 · CBS R$ 0,36 · IBS R$ 0,04')).toBeVisible();
  await expect(card.getByText(/que a conta dos itens/)).toHaveCount(0);
  for (const [width, height] of [[390, 844], [1366, 768], [1920, 1080]] as const) {
    await page.setViewportSize({ width, height });
    await expect.poll(() => card.evaluate(el => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
    if (process.env.QF_SHOTS) {
      await card.scrollIntoViewIfNeeded();
      await page.screenshot({ path: `${process.env.QF_SHOTS}/notas-${width}.png` });
    }
  }

  await card.getByLabel('Buscar produto ou loja').fill('café');
  await expect(card.getByText('Mostrando 1 de 2 itens, os que combinam com a busca.')).toBeVisible();
  await card.getByLabel('Buscar produto ou loja').fill('sabonete');
  await expect(card.getByText('Nenhuma nota guardada tem esse produto ou loja.')).toBeVisible();
  await card.getByLabel('Buscar produto ou loja').fill('');

  await card.getByRole('button', { name: /SUPERMERCADO FICTICIO/ }).click();
  page.once('dialog', d => void d.accept());
  await card.getByRole('button', { name: 'Excluir nota' }).click();
  await expect(card).toBeHidden();
  expect(await account.rows('nfce_notas')).toHaveLength(0);
  expect(await account.rows('price_observations')).toHaveLength(2);
});
