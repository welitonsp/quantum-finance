import { useEffect, useRef, useCallback } from 'react';
import ParserWorker from './workers/parserWorker?worker';
import type { ParsedTransaction } from '../types/transaction';
import type { ColumnMapping } from './csvParser';
import type { OFXStatementBalance } from './ofxStatementBalance';
import type { CardInvoiceSummary } from './itauCardInvoice';
import { FILE_TOO_LARGE, FILE_TOO_LARGE_MESSAGE, MAX_IMPORT_BYTES } from './importLimits';
import { logSanitizedFirebaseError } from './firebaseErrorHandling';

/** Lançamentos do arquivo + saldo final informado pelo banco (só OFX) + resumo da fatura (Itaú). */
export type ParsedFile = ParsedTransaction[] & {
  statementBalance?: OFXStatementBalance | null;
  cardInvoice?: CardInvoiceSummary | null;
};

interface WorkerError extends Error {
  code?: string;
  headers?: string[];
  autoMap?: ColumnMapping;
  separator?: string;
  previewRows?: string[][];
}

interface WorkerResponse {
  id: string;
  success: boolean;
  transactions?: ParsedTransaction[];
  statementBalance?: OFXStatementBalance | null;
  cardInvoice?: CardInvoiceSummary | null;
  error?: string;
  code?: string;
  headers?: string[];
  autoMap?: ColumnMapping;
  separator?: string;
  previewRows?: string[][];
}

interface PendingRequest {
  resolve: (txs: ParsedFile) => void;
  reject: (err: WorkerError) => void;
}

export function useParserWorker() {
  const workerRef  = useRef<Worker | null>(null);
  const pendingRef = useRef<Map<string, PendingRequest>>(new Map());

  const rejectPending = useCallback((error: WorkerError) => {
    const requests = [...pendingRef.current.values()];
    pendingRef.current.clear();
    requests.forEach(({ reject }) => reject(error));
  }, []);

  const stopWorker = useCallback((worker: Worker) => {
    if (workerRef.current !== worker) return;
    workerRef.current = null;
    worker.onmessage = null;
    worker.onerror = null;
    worker.terminate();
    const error = new Error('Leitura do arquivo cancelada.');
    error.name = 'AbortError';
    rejectPending(error);
  }, [rejectPending]);

  useEffect(() => {
    const worker = new ParserWorker();

    worker.onmessage = (event: MessageEvent<WorkerResponse>) => {
      const {
        id, success, transactions, statementBalance, cardInvoice, error, code, headers, autoMap, separator, previewRows,
      } = event.data;
      const pending = pendingRef.current.get(id);
      if (!pending) return;
      pendingRef.current.delete(id);

      if (success && transactions) {
        pending.resolve(Object.assign(transactions, {
          statementBalance: statementBalance ?? null,
          cardInvoice: cardInvoice ?? null,
        }));
      } else {
        const err: WorkerError = new Error(error || 'Erro desconhecido no parser worker.');
        if (code)        err.code        = code;
        if (headers)     err.headers     = headers;
        if (autoMap)     err.autoMap     = autoMap;
        if (separator)   err.separator   = separator;
        if (previewRows) err.previewRows = previewRows;
        pending.reject(err);
      }
    };

    worker.onerror = (event: ErrorEvent) => {
      logSanitizedFirebaseError('import_parse_worker', event.message);
      rejectPending(new Error(`Worker crash: ${event.message}`));
    };

    workerRef.current = worker;
    return () => stopWorker(worker);
  }, [stopWorker, rejectPending]);

  const parseFile = useCallback((file: File, opts: Record<string, unknown> = {}): Promise<ParsedFile> => {
    return new Promise((resolve, reject) => {
      const worker = workerRef.current;
      if (!worker) {
        reject(new Error('Parser worker não está disponível.'));
        return;
      }

      // Antes de ler: um arquivo enorme travaria a aba.
      if (file.size > MAX_IMPORT_BYTES) {
        reject(Object.assign(new Error(FILE_TOO_LARGE_MESSAGE), { code: FILE_TOO_LARGE }));
        return;
      }

      const ext = file.name.split('.').pop()?.toLowerCase() ?? '';
      const id = crypto.randomUUID();
      // Track the request while reading the file, not just after dispatch.
      pendingRef.current.set(id, { resolve, reject });

      void (async () => {
        try {
          const buffer = await file.arrayBuffer();
          if (workerRef.current !== worker || !pendingRef.current.has(id)) return;
          worker.postMessage({ id, type: ext, buffer, fileName: file.name, ...opts }, [buffer]);
        } catch (e: unknown) {
          if (!pendingRef.current.delete(id)) return;
          const err = e as Error;
          reject(new Error(`Falha ao ler o arquivo "${file.name}": ${err.message}`));
        }
      })();
    });
  }, []);

  const parseFileWithMapping = useCallback((file: File, mapping: ColumnMapping): Promise<ParsedFile> => {
    return parseFile(file, { mapping });
  }, [parseFile]);

  const terminateWorker = useCallback(() => {
    const worker = workerRef.current;
    if (worker) stopWorker(worker);
  }, [stopWorker]);

  return { parseFile, parseFileWithMapping, terminateWorker };
}
