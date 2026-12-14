import { describe, it, expect, vi } from 'vitest';
import { parseOFX } from '../ofxParser';

vi.mock('pdfjs-dist', () => ({ GlobalWorkerOptions: {} }));
vi.mock('pdfjs-dist/build/pdf.worker.mjs?url', () => ({ default: '' }));

/** Monta um arquivo OFX mínimo contendo os blocos STMTTRN fornecidos. */
function makeOFXText(stmtTrnBlocks: string[], balance = '10.00'): string {
  const body = stmtTrnBlocks.join('\n');
  return `OFXHEADER:100\n<OFX>\n<BANKMSGSRSV1><STMTTRNRS><STMTRS>\n${body}\n<LEDGERBAL><BALAMT>${balance}<DTASOF>20261211</LEDGERBAL>\n</STMTRS></STMTTRNRS></BANKMSGSRSV1>\n</OFX>`;
}

function makeOFXFile(stmtTrnBlocks: string[]): File {
  return new File([makeOFXText(stmtTrnBlocks)], 'test.ofx', { type: 'text/plain' });
}

/** Monta um bloco <STMTTRN>…</STMTTRN> com os campos fornecidos. */
function stmtTrn(fields: Record<string, string>): string {
  const inner = Object.entries(fields)
    .map(([k, v]) => `<${k}>${v}`)
    .join('\n');
  return `<STMTTRN>\n${inner}\n</STMTTRN>`;
}

describe('parseOFX', () => {
  it('parseia transação de DÉBITO (TRNAMT negativo) como saida com value_cents positivo', async () => {
    const file = makeOFXFile([
      stmtTrn({ TRNTYPE: 'DEBIT', DTPOSTED: '20260715000000', TRNAMT: '-150.00', FITID: 'FIT001', MEMO: 'Netflix' }),
    ]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe('saida');
    expect(result[0]!.value_cents).toBe(15000);
    expect(result[0]!.description).toBe('Netflix');
    expect(result[0]!.date).toBe('2026-07-15');
  });

  it('parseia transação de CRÉDITO (TRNAMT positivo) como entrada', async () => {
    const file = makeOFXFile([
      stmtTrn({ TRNTYPE: 'CREDIT', DTPOSTED: '20260715', TRNAMT: '200.00', FITID: 'FIT002', MEMO: 'Salário' }),
    ]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
    expect(result[0]!.type).toBe('entrada');
    expect(result[0]!.value_cents).toBe(20000);
  });

  it('converte data OFX formato YYYYMMDD para YYYY-MM-DD', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260101', TRNAMT: '-50.00', FITID: 'FIT003' }),
    ]);
    const result = await parseOFX(file);
    expect(result[0]!.date).toBe('2026-01-01');
  });

  it('usa NAME como descrição quando MEMO está ausente', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-30.00', FITID: 'FIT004', NAME: 'Amazon Prime' }),
    ]);
    const result = await parseOFX(file);
    expect(result[0]!.description).toBe('Amazon Prime');
  });

  it('OFX sem blocos STMTTRN retorna array vazio', async () => {
    const content = `OFXHEADER:100\n<OFX>\n<BANKMSGSRSV1><STMTTRNRS><STMTRS></STMTRS></STMTTRNRS></BANKMSGSRSV1>\n</OFX>`;
    const file = new File([content], 'empty.ofx', { type: 'text/plain' });
    const result = await parseOFX(file);
    expect(result).toHaveLength(0);
  });

  it('deduplica transações com mesmo FITID', async () => {
    const block = stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-50.00', FITID: 'SAME_ID', MEMO: 'Duplicada' });
    const file = makeOFXFile([block, block]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
  });

  it('lança erro para conteúdo que não é OFX', async () => {
    const file = new File(['isso nao e ofx'], 'invalid.txt', { type: 'text/plain' });
    await expect(parseOFX(file)).rejects.toThrow();
  });

  it('recusa o arquivo completo antes de unir duas contas que reutilizam o mesmo FITID', async () => {
    const row = stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-50.00', FITID: 'REUTILIZADO' });
    const file = new File([
      '<OFX><STMTRS><BANKACCTFROM><ACCTID>A</BANKACCTFROM><BANKTRANLIST>', row,
      '</BANKTRANLIST></STMTRS><STMTRS><BANKACCTFROM><ACCTID>B</BANKACCTFROM><BANKTRANLIST>', row,
      '</BANKTRANLIST></STMTRS></OFX>',
    ], 'misto.ofx');
    await expect(parseOFX(file)).rejects.toMatchObject({ code: 'OFX_MULTIPLE_STATEMENTS' });
  });

  it('parseia múltiplas transações preservando a ordem', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260701', TRNAMT: '-100.00', FITID: 'A', MEMO: 'Primeira' }),
      stmtTrn({ DTPOSTED: '20260702', TRNAMT: '-200.00', FITID: 'B', MEMO: 'Segunda' }),
    ]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(2);
    expect(result[0]!.description).toBe('Primeira');
    expect(result[1]!.description).toBe('Segunda');
  });

  // ─── branches adicionais ───────────────────────────────────────────────────

  it('usa "Transação OFX" como descrição quando MEMO e NAME estão ausentes', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-50.00', FITID: 'FIT010' }),
    ]);
    const result = await parseOFX(file);
    expect(result[0]!.description).toBe('Transação OFX');
  });

  it('gera id automático quando FITID está ausente', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-75.00', MEMO: 'Sem FITID' }),
    ]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
    // id gerado automaticamente (não contém fitId da transação)
    expect(result[0]!.fitId).toBeNull();
    expect(result[0]!.id).toContain('ofx:');
  });

  it('pula transação com TRNAMT = 0', async () => {
    const file = makeOFXFile([
      stmtTrn({ DTPOSTED: '20260715', TRNAMT: '0.00', FITID: 'FIT011', MEMO: 'Zero' }),
      stmtTrn({ DTPOSTED: '20260715', TRNAMT: '-10.00', FITID: 'FIT012', MEMO: 'Valida' }),
    ]);
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
    expect(result[0]!.description).toBe('Valida');
  });

  it('reconhece OFX que contém <OFX> mas não OFXHEADER', async () => {
    // Cobre o segundo ramo da validação de formato: !includes(OFXHEADER) && !includes(<OFX>)
    // Se incluir <OFX>, não lança erro
    const content = `<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<STMTTRN>
<DTPOSTED>20260715
<TRNAMT>-50.00
<FITID>FITONLY
<MEMO>Sem header
</STMTTRN>
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;
    const file = new File([content], 'noheader.ofx', { type: 'text/plain' });
    const result = await parseOFX(file);
    expect(result).toHaveLength(1);
    expect(result[0]!.description).toBe('Sem header');
  });
});

describe('data civil de lançamento OFX no leitor e no Worker', () => {
  async function readWorker(rows: string[], balance?: string) {
    const postMessage = vi.fn();
    const worker = {
      postMessage,
      onmessage: undefined as ((e: { data: { id: string; type: string; buffer: ArrayBufferLike } }) => Promise<void>) | undefined,
    };
    vi.resetModules();
    vi.stubGlobal('self', worker);
    try {
      await import('../workers/parserWorker');
      await worker.onmessage!({
        data: { id: 'fixture', type: 'ofx', buffer: new TextEncoder().encode(makeOFXText(rows, balance)).buffer },
      });
      expect(postMessage).toHaveBeenCalledOnce();
      return postMessage.mock.calls[0]![0];
    } finally {
      vi.unstubAllGlobals();
    }
  }

  const goodRow = stmtTrn({ DTPOSTED: '20240229', TRNAMT: '10.00', FITID: 'A' });

  it('mantém os lançamentos quando o saldo tem agrupamento inválido', async () => {
    await expect(readWorker([goodRow], '1.2,34')).resolves.toMatchObject({
      success: true, transactions: [{ value_cents: 1000 }], statementBalance: null,
    });
  });

  it.each([undefined, '2026', '20260230', 'inválida 20260101'])(
    'recusa todo o extrato quando um lançamento tem DTPOSTED %s',
    async (date) => {
      const other = { TRNAMT: '-20.00', FITID: 'B', ...(date ? { DTPOSTED: date } : {}) };
      const rows = [goodRow, stmtTrn(other)];
      const results = await Promise.allSettled([parseOFX(makeOFXFile(rows)), readWorker(rows)]);
      expect(results).toMatchObject([
        { status: 'rejected', reason: { code: 'OFX_INVALID_TRANSACTION_DATE' } },
        { status: 'fulfilled', value: { id: 'fixture', success: false, code: 'OFX_INVALID_TRANSACTION_DATE' } },
      ]);
      expect(results[1]).not.toHaveProperty('value.transactions');
      expect(results[1]).not.toHaveProperty('value.statementBalance');
    },
  );

  it.each([undefined, 'abc', '0.001', '-1.234,56', '90071992547410.00'])(
    'rejeita o extrato inteiro, inclusive saldo informado, quando TRNAMT é %s',
    async (amount) => {
      const other = { DTPOSTED: '20240229', FITID: 'B', ...(amount === undefined ? {} : { TRNAMT: amount }) };
      const rows = [goodRow, stmtTrn(other)];
      const results = await Promise.allSettled([parseOFX(makeOFXFile(rows)), readWorker(rows)]);
      expect(results).toMatchObject([
        { status: 'rejected', reason: { code: 'OFX_INVALID_TRANSACTION_AMOUNT' } },
        { status: 'fulfilled', value: { id: 'fixture', success: false, code: 'OFX_INVALID_TRANSACTION_AMOUNT' } },
      ]);
      expect(results[1]).not.toHaveProperty('value.transactions');
      expect(results[1]).not.toHaveProperty('value.statementBalance');
    },
  );

  it('mantém o zero declarado separado de valores válidos com ponto ou vírgula', async () => {
    const rows = [goodRow,
      stmtTrn({ DTPOSTED: '20240229', TRNAMT: '-0,00', FITID: 'ZERO' }),
      stmtTrn({ DTPOSTED: '20240229', TRNAMT: '-12,34', FITID: 'C' }),
      stmtTrn({ DTPOSTED: '20240229', TRNAMT: '+8.1200', FITID: 'D' }),
    ];
    const direct = await parseOFX(makeOFXFile(rows));
    expect(direct).toMatchObject([
      { fitId: 'A', value_cents: 1000, type: 'entrada' },
      { fitId: 'C', value_cents: 1234, type: 'saida' },
      { fitId: 'D', value_cents: 812, type: 'entrada' },
    ]);
    expect(await readWorker(rows)).toMatchObject({ success: true, transactions: direct });
  });

  it.each([
    ['20240229', '12.34'],
    ['20240229', '-10.00'],
    ['20240228', '10.00'],
    ['20240229', '0.00'],
  ])('bloqueia o mesmo FITID com data %s e valor %s divergentes no extrato', async (date, amount) => {
    const rows = [goodRow, stmtTrn({ DTPOSTED: date, TRNAMT: amount, FITID: 'A' })];
    const results = await Promise.allSettled([parseOFX(makeOFXFile(rows)), readWorker(rows)]);
    expect(results).toMatchObject([
      { status: 'rejected', reason: { code: 'OFX_CONFLICTING_FITID' } },
      { status: 'fulfilled', value: { id: 'fixture', success: false, code: 'OFX_CONFLICTING_FITID' } },
    ]);
    expect(results[1]).not.toHaveProperty('value.transactions');
    expect(results[1]).not.toHaveProperty('value.statementBalance');
  });

  it('deduplica o mesmo FITID, data civil e centavos mesmo com formatação diferente', async () => {
    const rows = [
      goodRow,
      stmtTrn({ DTPOSTED: '20240229153000[-3:BRT]', TRNAMT: '+10,00', FITID: 'A' }),
      stmtTrn({ DTPOSTED: '20240229', TRNAMT: '10.00', FITID: 'B' }),
    ];
    const expected = [{ fitId: 'A', value_cents: 1000 }, { fitId: 'B', value_cents: 1000 }];
    const direct = await parseOFX(makeOFXFile(rows));
    expect(direct).toMatchObject(expected);
    expect(await readWorker(rows)).toMatchObject({ success: true, transactions: expected, statementBalance: { cents: 1000 } });
  });

  it('preserva dia bissexto e dia informado pelo banco com hora e fuso', async () => {
    const rows = [
      goodRow,
      stmtTrn({ DTPOSTED: '20261210223000.000[-3:BRT]', TRNAMT: '-20.00', FITID: 'B' }),
      stmtTrn({ TRNAMT: '0', FITID: 'ignorar' }),
    ];
    const expected = [
      { date: '2024-02-29', value_cents: 1000 },
      { date: '2026-12-10', value_cents: 2000 },
    ];
    await expect(parseOFX(makeOFXFile(rows))).resolves.toMatchObject(expected);
    await expect(readWorker(rows)).resolves.toMatchObject({ success: true, transactions: expected, statementBalance: { cents: 1000, date: '2026-12-11' } });
  });
});

describe('moeda do extrato OFX', () => {
  const fileText = (currency: string, override = '') => makeOFXText([
    stmtTrn({ DTPOSTED: '20261211', TRNAMT: '-10.00', FITID: 'ficticio' })
      .replace('</STMTTRN>', override + '</STMTTRN>'),
  ]).replace('<STMTRS>', '<STMTRS>' + currency);

  it.each([
    ['<CURDEF>USD', ''],
    ['<CURDEF>BRL', '<CURRENCY><CURRATE>5.00<CURSYM>USD</CURRENCY>'],
    ['<CURDEF>BRL<curdef>EUR', ''],
    ['<CURDEF>', ''],
    ['<CURDEF>BRL', '<CURRENCY><CURRATE>1</CURRENCY>'],
  ])('não importa valores em unidade não confirmada (%s / %s)', async (currency, override) => {
    await expect(parseOFX(new File([fileText(currency, override)], 'ficticio.ofx')))
      .rejects.toMatchObject({ code: 'OFX_UNSUPPORTED_CURRENCY' });
  });

  it.each([
    ['', ''],
    ['<CURDEF>BRL', '<ORIGCURRENCY><CURRATE>5.00<CURSYM>USD</ORIGCURRENCY>'],
    ['<CURDEF>BRL', '<CURRENCY><CURRATE>1<CURSYM>BRL</CURRENCY>'],
    ['<!-- <CURDEF>USD --><CURDEF>BRL', ''],
  ])('preserva o valor em reais nos formatos compatíveis (%s / %s)', async (currency, override) => {
    const result = await parseOFX(new File([fileText(currency, override)], 'ficticio.ofx'));
    expect(result[0]?.value_cents).toBe(1000);
  });

  it('o Worker real não devolve saldo nem lançamentos de USD e preserva os de BRL', async () => {
    const post = vi.fn();
    const worker = {
      postMessage: post,
      onmessage: undefined as ((e: { data: { id: string; type: string; buffer: ArrayBufferLike } }) => Promise<void>) | undefined,
    };
    vi.resetModules();
    vi.stubGlobal('self', worker);
    try {
      await import('../workers/parserWorker');
      const receive = worker.onmessage;
      expect(receive).toBeTypeOf('function');
      for (const [id, currency] of [['usd', 'USD'], ['brl', 'BRL']] as const) {
        const buffer = new TextEncoder().encode(fileText('<CURDEF>' + currency)).buffer;
        await receive?.({ data: { id, type: 'ofx', buffer } });
      }
      expect(post).toHaveBeenNthCalledWith(1, expect.objectContaining({
        id: 'usd', success: false, code: 'OFX_UNSUPPORTED_CURRENCY',
      }));
      expect(post.mock.calls[0]?.[0]).not.toHaveProperty('transactions');
      expect(post.mock.calls[0]?.[0]).not.toHaveProperty('statementBalance');
      expect(post).toHaveBeenNthCalledWith(2, expect.objectContaining({
        id: 'brl', success: true, transactions: [expect.objectContaining({ value_cents: 1000 })],
        statementBalance: { cents: 1000, date: '2026-12-11' },
      }));
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
