import { beforeEach, describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { batchOf } from './priceBatch';
import NfceImportPanel from '../components/NfceImportPanel';

vi.mock('react-hot-toast', () => ({ default: Object.assign(vi.fn(), { success: vi.fn(), error: vi.fn() }) }));

const CHAVE = '52260711222333000181650010000001231123456780';
const XML = `<nfeProc><NFe><infNFe Id="NFe${CHAVE}"><ide><mod>65</mod><dhEmi>2026-07-04T10:30:00-03:00</dhEmi></ide>
<emit><CNPJ>11222333000181</CNPJ><xNome>LOJA FICTICIA</xNome></emit>
<det nItem="1"><prod><cProd>1</cProd><xProd>ARROZ</xProd><uCom>UN</uCom><qCom>1</qCom><vUnCom>10.00</vUnCom><vProd>10.00</vProd></prod></det>
<total><ICMSTot><vNF>10.00</vNF></ICMSTot></total></infNFe></NFe></nfeProc>`;

function setup(onRecordNota = vi.fn().mockResolvedValue('guardada'), notasGuardadas?: ReadonlySet<string>) {
  const onRecord = vi.fn().mockResolvedValue('id');
  const onClose = vi.fn();
  render(<NfceImportPanel onClose={onClose} onRecordObservations={batchOf(onRecord)} onRecordNota={onRecordNota} {...(notasGuardadas ? { notasGuardadas } : {})} />);
  fireEvent.change(screen.getByLabelText('Conteúdo da NFC-e'), { target: { value: XML } });
  fireEvent.click(screen.getByRole('button', { name: 'Analisar' }));
  return { onRecordNota, onRecord, onClose };
}

beforeEach(() => vi.clearAllMocks());

describe('guardar a nota na importação', () => {
  it('guarda a nota mesmo sem nenhum preço escolhido', async () => {
    const { onRecordNota, onRecord, onClose } = setup();
    fireEvent.click(screen.getByRole('checkbox'));
    fireEvent.click(screen.getByRole('button', { name: 'Guardar só a nota' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRecordNota).toHaveBeenCalledWith(expect.objectContaining({ chaveAcesso: CHAVE }), 'xml', expect.any(Date));
    expect(onRecord).not.toHaveBeenCalled();
  });

  it('nota já guardada não é enviada de novo', async () => {
    const { onRecordNota, onRecord, onClose } = setup(undefined, new Set([CHAVE]));
    expect(screen.getByTestId('nfce-guardar')).toHaveTextContent('já está guardada');
    fireEvent.click(screen.getByRole('button', { name: 'Registrar 1 preço' }));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRecord).toHaveBeenCalledTimes(1);
    expect(onRecordNota).not.toHaveBeenCalled();
  });

  it('falha ao guardar mantém a tela aberta e tenta de novo só a nota', async () => {
    const { onRecordNota, onRecord, onClose } = setup(vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue('guardada'));
    fireEvent.click(screen.getByRole('button', { name: 'Registrar 1 preço' }));
    const retry = await screen.findByRole('button', { name: 'Guardar só a nota' });
    expect(screen.getByTestId('nfce-guardar')).toHaveTextContent('ainda não foi guardada');
    expect(onClose).not.toHaveBeenCalled();
    fireEvent.click(retry);
    await waitFor(() => expect(onClose).toHaveBeenCalled());
    expect(onRecordNota).toHaveBeenCalledTimes(2);
    expect(onRecord).toHaveBeenCalledTimes(1);
  });
});
