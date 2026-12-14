import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import NfceQrCamera from '../components/NfceQrCamera';

const decode = vi.hoisted(() => vi.fn<() => string | null>());
vi.mock('../lib/nfceQrImage', () => ({ decodeNfceQrPixels: decode }));

const KEY = '52260711222333000181650010000001231123456780'; // fixture fictícia
const QR = 'https://nfe.sefaz.go.gov.br/nfeweb/sites/nfce/danfeNFCe?p=' + KEY + '%7C3%7C1';
const media = Object.getOwnPropertyDescriptor(navigator, 'mediaDevices');
const getUserMedia = vi.fn<(constraints: MediaStreamConstraints) => Promise<MediaStream>>();
const stop = vi.fn();
const draw = vi.fn();
const pixels = new Uint8ClampedArray(4);
const track = { stop, readyState: 'live' };
const stream = { getTracks: () => [track], getVideoTracks: () => [track] } as unknown as MediaStream;

beforeEach(() => {
  getUserMedia.mockReset().mockResolvedValue(stream);
  stop.mockClear();
  draw.mockClear();
  decode.mockReset().mockReturnValue(null);
  Object.defineProperty(navigator, 'mediaDevices', { configurable: true, value: { getUserMedia } });
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue();
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
    drawImage: draw, getImageData: () => ({ data: pixels }),
  } as unknown as CanvasRenderingContext2D);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  if (media) Object.defineProperty(navigator, 'mediaDevices', media);
  else Reflect.deleteProperty(navigator, 'mediaDevices');
});

function mount() {
  const onRead = vi.fn();
  const view = render(<NfceQrCamera onRead={onRead} />);
  const video = screen.getByLabelText('Prévia da câmera') as HTMLVideoElement;
  Object.defineProperties(video, {
    readyState: { value: 2 }, videoWidth: { value: 1920 }, videoHeight: { value: 1080 },
  });
  return { ...view, onRead, video };
}
const start = () => fireEvent.click(screen.getByRole('button', { name: 'Escanear QR com a câmera' }));

describe('câmera de NFC-e', () => {
  it('só pede vídeo após clique, reduz o quadro e libera a câmera ao ler o QR oficial', async () => {
    decode.mockReturnValueOnce(QR);
    const { onRead, video } = mount();
    expect(getUserMedia).not.toHaveBeenCalled();
    start();
    expect(getUserMedia).toHaveBeenCalledWith({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } } });
    await waitFor(() => expect(onRead).toHaveBeenCalledTimes(1));
    expect(onRead).toHaveBeenCalledWith(QR.replace('://nfe.sefaz', '://nfeweb.sefaz'));
    expect(draw).toHaveBeenCalledWith(video, 0, 0, 960, 540);
    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
  });

  it('não entrega QR de fora do portal; continua lendo até fechar', async () => {
    decode.mockReturnValue('https://example.invalid/?p=' + KEY);
    const { onRead } = mount();
    start();
    await screen.findByText(/não é de uma NFC-e oficial/);
    expect(onRead).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar câmera' }));
    expect(stop).toHaveBeenCalledTimes(1);
  });

  it('libera uma permissão que chega depois de fechar, sem iniciar vídeo', async () => {
    let grant: (value: MediaStream) => void = () => {};
    getUserMedia.mockReturnValueOnce(new Promise((resolve) => { grant = resolve; }));
    const { onRead, video } = mount();
    start();
    fireEvent.click(screen.getByRole('button', { name: 'Fechar câmera' }));
    await act(async () => { grant(stream); });
    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.play).not.toHaveBeenCalled();
    expect(onRead).not.toHaveBeenCalled();
  });

  it('libera a câmera quando sai do importador', async () => {
    const { unmount, video } = mount();
    start();
    await waitFor(() => expect(video.srcObject).toBe(stream));
    unmount();
    expect(stop).toHaveBeenCalledTimes(1);
    expect(video.srcObject).toBeNull();
  });

  it('oferece alternativa quando o acesso é negado', async () => {
    getUserMedia.mockRejectedValueOnce(new DOMException('Denied', 'NotAllowedError'));
    const { onRead } = mount();
    start();
    await screen.findByText(/Use uma foto do QR Code ou cole o link oficial/);
    expect(onRead).not.toHaveBeenCalled();
  });

  it('libera a câmera ao esconder a página', async () => {
    const { video } = mount();
    start();
    await waitFor(() => expect(video.srcObject).toBe(stream));
    vi.spyOn(document, 'hidden', 'get').mockReturnValue(true);
    fireEvent(document, new Event('visibilitychange'));
    expect(stop).toHaveBeenCalledTimes(1);
  });
});
