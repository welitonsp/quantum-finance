import { createWorker, OEM } from 'tesseract.js';
import { getDocument, GlobalWorkerOptions } from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.mjs?url';

const maxPixels = 3_000_000;
function resize(width: number, height: number) {
  const scale = Math.min(2, 2400 / Math.max(width, height), Math.sqrt(maxPixels / (width * height)));
  if (!Number.isFinite(scale) || scale <= 0) throw new Error('invalid_dimensions');
  return scale;
}

// Um único worker por documento. Nenhuma imagem ou texto vai para um provedor de OCR.
export async function recognizeReceipt(file: Blob, pdf: boolean, signal: AbortSignal) {
  signal.throwIfAborted();
  const origin = location.origin + '/workers';
  const ready = createWorker('por', OEM.LSTM_ONLY, {
    workerPath: origin + '/ocr-v7.js', workerBlobURL: false,
    corePath: origin + '/tesseract-core-lstm.js', langPath: origin, cacheMethod: 'none',
    errorHandler: () => { /* erros tratados pelo fluxo de conferência */ },
  });
  let expired = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stop: () => void = () => {};
  let task: ReturnType<typeof getDocument> | undefined;
  const interrupted = new Promise<never>((_, reject) => {
    stop = () => { expired = true; reject(new Error('ocr_interrupted')); };
    signal.addEventListener('abort', stop, { once: true });
    timer = setTimeout(stop, 60_000);
  });
  const canvas = document.createElement('canvas');
  async function run() {
    const worker = await ready;
    const texts: string[] = [];
    let confidence = 100;
    function check() {
      if (expired || signal.aborted) throw new Error('ocr_interrupted');
    }
    async function read() {
      check();
      const { data } = await worker.recognize(canvas);
      texts.push(data.text);
      confidence = Math.min(confidence, data.confidence);
    }
    check();
    if (pdf) {
      GlobalWorkerOptions.workerSrc = pdfWorker;
      const bytes = new Uint8Array(await file.arrayBuffer());
      check();
      task = getDocument({ data: bytes, useWorkerFetch: false, useWasm: false, enableXfa: false, stopAtErrors: true, maxImageSize: 16_000_000 });
      const doc = await task.promise;
      if (doc.numPages > 3) throw new Error('too_many_pages');
      for (let i = 1; i <= doc.numPages; i++) {
        check();
        const page = await doc.getPage(i);
        const base = page.getViewport({ scale: 1 });
        const viewport = page.getViewport({ scale: resize(base.width, base.height) });
        canvas.width = Math.ceil(viewport.width);
        canvas.height = Math.ceil(viewport.height);
        await page.render({ canvas, viewport }).promise;
        await read();
        page.cleanup();
      }
    } else {
      const bitmap = await createImageBitmap(file);
      try {
        check();
        const scale = resize(bitmap.width, bitmap.height);
        canvas.width = Math.ceil(bitmap.width * scale);
        canvas.height = Math.ceil(bitmap.height * scale);
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas_unavailable');
        ctx.fillStyle = 'white';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      } finally { bitmap.close(); }
      await read();
    }
    return { text: texts.join(' '), confidence };
  }
  try {
    return await Promise.race([run(), interrupted]);
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    void ready.then(worker => worker.terminate()).catch(() => {});
    if (task) void task.destroy().catch(() => {});
    canvas.width = canvas.height = 0;
  }
}
