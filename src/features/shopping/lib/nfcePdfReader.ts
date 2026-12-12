import { GlobalWorkerOptions, getDocument } from 'pdfjs-dist';
import workerUrl from 'pdfjs-dist/build/pdf.worker.mjs?url';
import { NfcePdfImportError, parseNfcePdfLayout, type FiscalPdfCell } from './nfcePdfLayout';

const MAX_BYTES = 2 * 1024 * 1024;
const MAX_PAGES = 12;
const MAX_CELLS = 20_000;

/** Read visible fiscal text on the device, without uploading the PDF. */
export async function readNfcePdf(file: File) {
  if (file.size === 0 || file.size > MAX_BYTES) throw new NfcePdfImportError('Selecione um PDF fiscal de até 2 MB.');
  GlobalWorkerOptions.workerSrc = workerUrl;
  const task = getDocument({
    data: new Uint8Array(await file.arrayBuffer()),
    stopAtErrors: true,
    useWorkerFetch: false,
    useWasm: false,
    enableXfa: false,
  });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES) throw new NfcePdfImportError('Selecione um PDF com uma única NFC-e, de até 12 páginas.');
    const pages: FiscalPdfCell[][] = [];
    let cellCount = 0;
    for (let index = 1; index <= pdf.numPages; index++) {
      const page = await pdf.getPage(index);
      try {
        const { items } = await page.getTextContent();
        cellCount += items.length;
        if (cellCount > MAX_CELLS) throw new NfcePdfImportError('A estrutura deste PDF é grande demais para a leitura fiscal.');
        pages.push(items.flatMap(item => {
          if (!('str' in item)) return [];
          const x = item.transform[4];
          const y = item.transform[5];
          return x === undefined || y === undefined ? [] : [{ text: item.str, x, y, width: item.width }];
        }));
      } finally {
        page.cleanup();
      }
    }
    return parseNfcePdfLayout(pages);
  } finally {
    await task.destroy();
  }
}
