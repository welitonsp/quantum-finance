import { useEffect, useRef, useState } from 'react';
import { parseGoNfceAccessEntry } from '../lib/nfceAccessEntry';

const CHECK_INTERVAL = 180;
const MAX_FRAME_EDGE = 960;
const SESSION_LIMIT = 45_000;

const fallback = 'Use uma foto do QR Code ou cole o link oficial.';
const cameraError = 'Não foi possível usar a câmera. ' + fallback;

interface Props {
  onRead: (url: string) => void;
}

/** O vídeo e seus quadros são usados apenas localmente e não são gravados. */
export default function NfceQrCamera({ onRead }: Props) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const disposeRef = useRef<(() => void) | null>(null);
  const [phase, setPhase] = useState<'idle' | 'requesting' | 'reading'>('idle');
  const [message, setMessage] = useState('');
  const active = phase !== 'idle';

  useEffect(() => {
    const stop = () => {
      if (!disposeRef.current) return;
      disposeRef.current();
      setPhase('idle');
      setMessage('');
    };
    const stopWhenHidden = () => {
      if (document.hidden) stop();
    };
    document.addEventListener('visibilitychange', stopWhenHidden);
    window.addEventListener('pagehide', stop);
    return () => {
      document.removeEventListener('visibilitychange', stopWhenHidden);
      window.removeEventListener('pagehide', stop);
      disposeRef.current?.();
    };
  }, []);

  const open = async () => {
    const video = videoRef.current;
    if (!video || disposeRef.current) return;
    if (!navigator.mediaDevices?.getUserMedia) {
      setMessage(cameraError);
      return;
    }

    let stream: MediaStream | undefined;
    let nextCheck: number | undefined;
    let timeout: number | undefined;
    let done = false;
    const dispose = () => {
      if (done) return;
      done = true;
      window.clearTimeout(nextCheck);
      window.clearTimeout(timeout);
      stream?.getTracks().forEach((track) => track.stop());
      video.srcObject = null;
      disposeRef.current = null;
    };
    disposeRef.current = dispose;

    const finish = (status: string) => {
      dispose();
      setPhase('idle');
      setMessage(status);
    };

    setPhase('requesting');
    setMessage('');
    timeout = window.setTimeout(() => finish('Tempo de leitura encerrado. ' + fallback), SESSION_LIMIT);

    try {
      const granted = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 } },
      });
      if (done) {
        granted.getTracks().forEach((track) => track.stop());
        return;
      }
      stream = granted;
      const { decodeNfceQrPixels } = await import('../lib/nfceQrImage');
      if (done) return;
      video.srcObject = stream;
      await video.play();
      if (done) return;

      const canvas = document.createElement('canvas');
      const context = canvas.getContext('2d', { willReadFrequently: true });
      if (!context || !stream.getVideoTracks().length) {
        finish(cameraError);
        return;
      }
      setPhase('reading');
      const scan = () => {
        if (done) return;
        if (!stream?.getVideoTracks().some((track) => track.readyState === 'live')) {
          finish(cameraError);
          return;
        }
        try {
          if (video.readyState >= 2 && video.videoWidth > 0 && video.videoHeight > 0) {
            const scale = Math.min(1, MAX_FRAME_EDGE / Math.max(video.videoWidth, video.videoHeight));
            const width = Math.max(1, Math.round(video.videoWidth * scale));
            const height = Math.max(1, Math.round(video.videoHeight * scale));
            if (canvas.width !== width || canvas.height !== height) {
              canvas.width = width;
              canvas.height = height;
            }
            context.drawImage(video, 0, 0, width, height);
            const qr = decodeNfceQrPixels(context.getImageData(0, 0, width, height).data, width, height);
            if (qr) {
              const entry = parseGoNfceAccessEntry(qr);
              if (entry?.mode === 'qr') {
                finish('');
                onRead(entry.consultationUrl);
                return;
              }
              setMessage('Este QR não é de uma NFC-e oficial de Goiás. Aponte para o QR fiscal.');
            }
          }
          nextCheck = window.setTimeout(scan, CHECK_INTERVAL);
        } catch {
          finish(cameraError);
        }
      };
      nextCheck = window.setTimeout(scan, CHECK_INTERVAL);
    } catch {
      if (!done) finish(cameraError);
    }
  };

  return (
    <div className="space-y-2">
      <button type="button"
        onClick={() => {
          if (active) {
            disposeRef.current?.();
            setPhase('idle');
            setMessage('');
          } else {
            void open();
          }
        }}
        className="rounded-lg border border-quantum-border px-3 py-2 text-sm text-quantum-fg">
        {active ? 'Fechar câmera' : 'Escanear QR com a câmera'}
      </button>
      <video ref={videoRef} playsInline muted hidden={!active} aria-label="Prévia da câmera"
        className="max-h-64 w-full rounded-lg bg-black object-contain" />
      {(active || message) && (
        <p role="status" className="text-xs text-quantum-muted">
          {message || (phase === 'requesting' ? 'Aguardando acesso à câmera…'
            : 'Aponte para o QR Code da nota. A imagem não é enviada.')}
        </p>
      )}
    </div>
  );
}
