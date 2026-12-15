import { describe, it, expect } from 'vitest';
import {
  extractOFXStatementBalance, hasMultipleOFXStatements, defaultImportAccount, bankAccountsForImport, earliestDate, NEW_IMPORT_ACCOUNT,
} from '../ofxStatementBalance';

const wrap = (body: string) => `OFXHEADER:100
DATA:OFXSGML
<OFX><BANKMSGSRSV1><STMTTRNRS><STMTRS>
<CURDEF>BRL
<BANKTRANLIST>
<DTSTART>20241204
<DTEND>20261123
<STMTTRN><TRNTYPE>DEBIT<DTPOSTED>20261123<TRNAMT>-10.00<FITID>1<MEMO>PIX</STMTTRN>
</BANKTRANLIST>
${body}
</STMTRS></STMTTRNRS></BANKMSGSRSV1></OFX>`;

describe('extractOFXStatementBalance', () => {
  it('lê saldo e data no formato SGML (sem fechar BALAMT/DTASOF)', () => {
    const r = extractOFXStatementBalance(wrap('<LEDGERBAL>\n<BALAMT>2345.67\n<DTASOF>20261123000000[-3:BRT]\n</LEDGERBAL>'));
    expect(r).toEqual({ cents: 234567, date: '2026-11-23' });
  });

  it('aceita formato XML com tags fechadas', () => {
    const r = extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>100.5</BALAMT><DTASOF>20261201</DTASOF></LEDGERBAL>'));
    expect(r).toEqual({ cents: 10050, date: '2026-12-01' });
  });

  it('mantém saldo negativo (cheque especial)', () => {
    const r = extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>-1500.00<DTASOF>20261130</LEDGERBAL>'));
    expect(r).toEqual({ cents: -150000, date: '2026-11-30' });
  });

  it('aceita vírgula decimal e milhar com ponto', () => {
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>1.234,56<DTASOF>20261130</LEDGERBAL>'))?.cents).toBe(123456);
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>99,90<DTASOF>20261130</LEDGERBAL>'))?.cents).toBe(9990);
  });

  it.each([
    ['1,200.00', 120000],
    ['-12,345,678.90', -1234567890],
    ['+12.345.678,90', 1234567890],
  ])('conserva o valor de saldo com agrupamento válido %s', (raw, cents) => {
    expect(extractOFXStatementBalance(wrap(
      `<LEDGERBAL><BALAMT>${raw}<DTASOF>20261130</LEDGERBAL>`,
    ))).toEqual({ cents, date: '2026-11-30' });
  });

  it.each(['1.2,34', '12,00.00', '1 200.00', '12.34.567,89'])(
    'omite saldo sem agrupamento verificável: %s', raw => {
      expect(extractOFXStatementBalance(wrap(
        `<LEDGERBAL><BALAMT>${raw}<DTASOF>20261130</LEDGERBAL>`,
      ))).toBeNull();
    },
  );

  it('ignora o saldo disponível (AVAILBAL) e usa o contábil', () => {
    const r = extractOFXStatementBalance(wrap(
      '<LEDGERBAL><BALAMT>500.00<DTASOF>20261130\n<AVAILBAL><BALAMT>9999.00<DTASOF>20261130</AVAILBAL>',
    ));
    expect(r).toEqual({ cents: 50000, date: '2026-11-30' });
  });

  it('devolve null sem saldo, com valor ou data inválidos', () => {
    expect(extractOFXStatementBalance(wrap(''))).toBeNull();
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>abc<DTASOF>20261130</LEDGERBAL>'))).toBeNull();
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>10.00<DTASOF>20261340</LEDGERBAL>'))).toBeNull();
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL><BALAMT>10.001<DTASOF>20261130</LEDGERBAL>'))).toBeNull();
  });

  it.each(['texto20261130', '2026-1X1-30', '20261130extra', '202611301200', '20261130259999', '20261130120000[inválido]'])(
    'não fabrica data de saldo com parte inválida: %s', raw => {
      expect(extractOFXStatementBalance(wrap(
        '<LEDGERBAL><BALAMT>120.00<DTASOF>' + raw + '</LEDGERBAL>',
      ))).toBeNull();
    },
  );

  it.each([
    '<BALAMT>120.00<BALAMT>999.00<DTASOF>20261130',
    '<BALAMT>120.00<DTASOF>20261130<DTASOF>20261201',
    '<BALAMT><BALAMT>120.00<DTASOF>20261130',
  ])('não escolhe entre dois valores de referência no mesmo bloco: %s', fields => {
    expect(extractOFXStatementBalance(wrap('<LEDGERBAL>' + fields + '</LEDGERBAL>'))).toBeNull();
  });

  it('devolve null quando o arquivo tem mais de uma conta', () => {
    const two = wrap('<LEDGERBAL><BALAMT>1.00<DTASOF>20261130</LEDGERBAL>') +
      wrap('<LEDGERBAL><BALAMT>2.00<DTASOF>20261130</LEDGERBAL>');
    expect(extractOFXStatementBalance(two)).toBeNull();
  });
});

describe('conta e período da importação', () => {
  const acc = (id: string, type: string) => ({ id, type });

  it('sugere a única conta bancária, ignorando cartão e dívida', () => {
    expect(defaultImportAccount([acc('c1', 'corrente'), acc('k', 'cartao'), acc('d', 'divida')], true)).toBe('c1');
  });

  it('sem conta bancária: cria nova só quando o extrato traz saldo', () => {
    expect(defaultImportAccount([acc('k', 'cartao')], true)).toBe(NEW_IMPORT_ACCOUNT);
    expect(defaultImportAccount([], false)).toBe('');
  });

  it('com várias contas bancárias o usuário escolhe', () => {
    expect(defaultImportAccount([acc('a', 'corrente'), acc('b', 'poupanca')], true)).toBe('');
    expect(bankAccountsForImport([acc('a', 'corrente'), acc('b', 'investimento'), acc('k', 'cartao')]).map(a => a.id)).toEqual(['a', 'b']);
  });

  it('earliestDate acha o primeiro dia e ignora datas inválidas', () => {
    expect(earliestDate([{ date: '2025-01-10' }, { date: '2024-12-04' }, { date: 'x' }, { date: null }])).toBe('2024-12-04');
    expect(earliestDate([])).toBeNull();
  });
});

describe('escopo de um extrato OFX', () => {
  it.each([
    '<STMTRS></STMTRS><CCSTMTRS></CCSTMTRS>',
    '<STMTRS><BANKACCTFROM/><CCACCTFROM/></STMTRS>',
    '<BANKTRANLIST/><ofx:BANKTRANLIST id="outro"/>',
    '<bankacctfrom/><bankacctfrom/>',
    '<LEDGERBAL/><LEDGERBAL/>',
  ])('reconhece seções múltiplas em %s', body => {
    expect(hasMultipleOFXStatements(`<OFX>${body}</OFX>`)).toBe(true);
  });

  it('aceita um extrato com várias linhas e ignora comentários e CDATA', () => {
    const ofx = '<OFX><!-- <STMTRS><LEDGERBAL> --><STMTRS><BANKACCTFROM/>' +
      '<BANKTRANLIST><STMTTRN/><STMTTRN/></BANKTRANLIST><![CDATA[<STMTRS>]]>' +
      '<LEDGERBAL><BALAMT>120.05<DTASOF>20261201</LEDGERBAL></STMTRS></OFX>';
    expect(hasMultipleOFXStatements(ofx)).toBe(false);
    expect(extractOFXStatementBalance(ofx)).toEqual({ cents: 12005, date: '2026-12-01' });
  });

  it('não oferece saldo de um extrato quando outro bloco não informa saldo', () => {
    const mixed = '<OFX><STMTRS><BANKACCTFROM><ACCTID>A</BANKACCTFROM>' +
      '<LEDGERBAL><BALAMT>120.05<DTASOF>20261201</LEDGERBAL></STMTRS>' +
      '<STMTRS><BANKACCTFROM><ACCTID>B</BANKACCTFROM></STMTRS></OFX>';
    expect(extractOFXStatementBalance(mixed)).toBeNull();
    expect(extractOFXStatementBalance('<OFX><!--<LEDGERBAL><BALAMT>1<DTASOF>20261201</LEDGERBAL>--></OFX>')).toBeNull();
  });
});
