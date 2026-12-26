import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { FILE_TOO_LARGE, MAX_IMPORT_BYTES } from './importLimits';
import { useParserWorker } from './useParserWorker';

const workers = vi.hoisted(() => {
  type Message = { data: Record<string, unknown> };
  class FakeWorker {
    onmessage: ((event: Message) => void) | null = null;
    onerror: ((event: { message: string }) => void) | null = null;
    postMessage = vi.fn<(message: Record<string, unknown>, transfer: Transferable[]) => void>();
    terminate = vi.fn();
    constructor() { instances.push(this); }
  }
  const instances: FakeWorker[] = [];
  return { FakeWorker, instances };
});
vi.mock('./workers/parserWorker?worker', () => ({ default: workers.FakeWorker }));
vi.mock('./firebaseErrorHandling', () => ({ logSanitizedFirebaseError: vi.fn() }));

function fakeFile(name = 'extrato-ficticio.ofx', contents = Promise.resolve(new ArrayBuffer(1))): File {
  const file = new File([], name);
  Object.defineProperty(file, 'arrayBuffer', { value: () => contents });
  return file;
}

function open() {
  const hook = renderHook(useParserWorker);
  const worker = workers.instances[0];
  if (!worker) throw new Error('Worker de teste não criado');
  return { ...hook, worker };
}

describe('leitura assíncrona de arquivos de importação', () => {
  beforeEach(() => { workers.instances.length = 0; });

  it('mantém respostas simultâneas ligadas ao arquivo correto e preserva o saldo final', async () => {
    const { result, worker } = open();
    const first = result.current.parseFile(fakeFile());
    const second = result.current.parseFileWithMapping(fakeFile('amostra.csv'), { dateIdx: 0, descIdx: 1, valueIdx: 2 });
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledTimes(2));
    const firstMsg = worker.postMessage.mock.calls[0]?.[0];
    const secondMsg = worker.postMessage.mock.calls[1]?.[0];
    expect(firstMsg).toMatchObject({ type: 'ofx', fileName: 'extrato-ficticio.ofx' });
    expect(secondMsg).toMatchObject({ type: 'csv', mapping: { dateIdx: 0, descIdx: 1, valueIdx: 2 } });
    expect(worker.postMessage.mock.calls[0]?.[1]).toEqual([firstMsg?.buffer]);
    worker.onmessage?.({ data: { id: secondMsg?.id, success: true, transactions: [] } });
    const statementBalance = { cents: 32105, date: '2026-12-10' };
    worker.onmessage?.({ data: { id: firstMsg?.id, success: true, transactions: [], statementBalance } });
    expect((await first).statementBalance).toEqual(statementBalance);
    expect((await second).statementBalance).toBeNull();
  });

  it('prepara nova tentativa de PDF preservando PASSWORD_REQUIRED, sem esconder falha', async () => {
    const { result, worker } = open();
    const parse = result.current.parseFile(fakeFile('fatura-ficticia.pdf'));
    const resultCheck = expect(parse).rejects.toThrow('PASSWORD_REQUIRED');
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    worker.onmessage?.({ data: { id: worker.postMessage.mock.calls[0]?.[0].id, success: false, error: 'PASSWORD_REQUIRED' } });
    await resultCheck;
  });

  it('preserva o código e as amostras quando o CSV precisa de mapear colunas', async () => {
    const { result, worker } = open();
    const parse = result.current.parseFile(fakeFile('ficticio.csv'));
    const metadata = {
      code: 'COLUMNS_NOT_FOUND', headers: ['Dia', 'Nome', 'Reais'],
      separator: ';', previewRows: [['01/12/2026', 'Mercado fictício', '-15,10']],
      autoMap: { dateIdx: -1, descIdx: -1, valueIdx: -1 },
    };
    const resultCheck = expect(parse).rejects.toMatchObject(metadata);
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    worker.onmessage?.({ data: {
      id: worker.postMessage.mock.calls[0]?.[0].id, success: false,
      error: 'Colunas não identificadas', ...metadata,
    } });
    await resultCheck;
  });

  it('recusa arquivo acima do limite sem ler nem enviar ao leitor', async () => {
    const { result, worker } = open();
    const read = vi.fn();
    const file = Object.defineProperties(new File([], 'enorme.pdf'), {
      size: { value: MAX_IMPORT_BYTES + 1 }, arrayBuffer: { value: read },
    });
    await expect(result.current.parseFile(file)).rejects.toMatchObject({ code: FILE_TOO_LARGE });
    expect(read).not.toHaveBeenCalled();
    expect(worker.postMessage).not.toHaveBeenCalled();
  });

  it('encerra a leitura pendente ao desmontar, mesmo antes de o arquivo ser lido', async () => {
    const { result, worker, unmount } = open();
    let finishRead: (buffer: ArrayBuffer) => void = () => {};
    const read = new Promise<ArrayBuffer>(resolve => { finishRead = resolve; });
    const settled = vi.fn();
    void result.current.parseFile(fakeFile('lento.csv', read)).catch(settled);
    unmount();
    await Promise.resolve();
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
    finishRead(new ArrayBuffer(1));
    await Promise.resolve();
    expect(worker.postMessage).not.toHaveBeenCalled();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });

  it('rejeita solicitações já enviadas ao encerrar o leitor e ignora eventos atrasados', async () => {
    const { result, worker } = open();
    const settled = vi.fn();
    void result.current.parseFile(fakeFile()).catch(settled);
    await vi.waitFor(() => expect(worker.postMessage).toHaveBeenCalledOnce());
    result.current.terminateWorker();
    await Promise.resolve();
    expect(settled).toHaveBeenCalledWith(expect.objectContaining({ name: 'AbortError' }));
    expect(worker.onmessage).toBeNull();
    expect(worker.terminate).toHaveBeenCalledOnce();
  });
});
