import { useId, useRef, useState } from 'react';
import { FileText, Paperclip, X } from 'lucide-react';
import {
  getReceiptUrl,
  isAllowedReceiptType,
  RECEIPT_MAX_BYTES,
} from '../../shared/services/supabase/receiptStorage';

export const NOTES_MAX_LENGTH = 500;

/** O que a pessoa fez com o comprovante no formulário, antes de salvar. */
export interface ReceiptDraft {
  existingPath?: string | undefined;
  file?: File | undefined;
  removed: boolean;
}

export interface ReceiptCommit {
  /** Caminho a gravar: novo, '' para tirar, ou ausente se nada mudou. */
  receiptPath?: string | undefined;
  /** Arquivo que deixa de ser usado. Fica guardado: só a gravação confirmada poderia apagá-lo. */
  oldPath?: string | undefined;
  /** Arquivo novo já enviado; apagar se o lançamento não for salvo. */
  uploadedPath?: string | undefined;
}

/** Envia o comprovante novo (se houver) e diz o que gravar e o que apagar. */
export async function commitReceiptDraft(
  uid: string,
  draft: ReceiptDraft,
  upload: (uid: string, file: File) => Promise<string>,
): Promise<ReceiptCommit> {
  if (draft.file) {
    const path = await upload(uid, draft.file);
    return { receiptPath: path, uploadedPath: path, oldPath: draft.existingPath };
  }
  if (draft.removed && draft.existingPath) {
    return { receiptPath: '', oldPath: draft.existingPath };
  }
  return {};
}

interface Props {
  notes: string;
  onNotesChange: (notes: string) => void;
  receipt: ReceiptDraft;
  onReceiptChange: (draft: ReceiptDraft) => void;
  /** Comprovante só existe com o banco Supabase (armazenamento grátis). */
  receiptEnabled: boolean;
  disabled?: boolean;
}

const ACCEPT = 'image/jpeg,image/png,image/webp,application/pdf';

export default function NotesReceiptField({
  notes, onNotesChange, receipt, onReceiptChange, receiptEnabled, disabled = false,
}: Props) {
  const notesId = useId();
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [message, setMessage] = useState('');
  const [opening, setOpening] = useState(false);

  const hasExisting = Boolean(receipt.existingPath) && !receipt.removed && !receipt.file;

  const pickFile = (file: File | undefined) => {
    if (!file) return;
    if (!isAllowedReceiptType(file.type)) {
      setMessage('Envie uma foto (JPG, PNG ou WebP) ou um PDF.');
      return;
    }
    if (file.type === 'application/pdf' && file.size > RECEIPT_MAX_BYTES) {
      setMessage('O PDF passa de 2 MB. Envie uma versão menor ou uma foto.');
      return;
    }
    setMessage('');
    onReceiptChange({ ...receipt, file, removed: false });
  };

  const clearReceipt = () => {
    setMessage('');
    onReceiptChange({ existingPath: receipt.existingPath, removed: Boolean(receipt.existingPath) });
  };

  const openExisting = async () => {
    if (!receipt.existingPath) return;
    // Abre a aba antes de esperar o link, para o navegador não bloquear.
    const win = window.open('', '_blank');
    setOpening(true);
    try {
      const url = await getReceiptUrl(receipt.existingPath);
      if (win) {
        win.opener = null;
        win.location.href = url;
      }
      setMessage('');
    } catch (err) {
      win?.close();
      setMessage(err instanceof Error ? err.message : 'Não foi possível abrir o comprovante.');
    } finally {
      setOpening(false);
    }
  };

  return (
    <div className="space-y-4">
      <div className="space-y-2">
        <label htmlFor={notesId} className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted">
          <FileText className="w-3.5 h-3.5" aria-hidden="true" />
          Observação <span className="font-normal">(opcional)</span>
        </label>
        <textarea
          id={notesId}
          value={notes}
          disabled={disabled}
          maxLength={NOTES_MAX_LENGTH}
          rows={2}
          placeholder="Ex.: garantia até março, pago em dinheiro"
          onChange={e => onNotesChange(e.target.value)}
          className="input-quantum w-full resize-y disabled:opacity-60"
        />
        {notes.length > NOTES_MAX_LENGTH - 50 && (
          <p className="text-[11px] text-quantum-fgMuted text-right">
            {notes.length}/{NOTES_MAX_LENGTH}
          </p>
        )}
      </div>

      {receiptEnabled && (
        <div className="space-y-2">
          <p className="flex items-center gap-1.5 text-xs font-semibold text-quantum-fgMuted">
            <Paperclip className="w-3.5 h-3.5" aria-hidden="true" />
            Comprovante <span className="font-normal">(opcional, até 2 MB)</span>
          </p>
          <input
            ref={fileInputRef}
            type="file"
            accept={ACCEPT}
            className="hidden"
            data-testid="receipt-file-input"
            onChange={e => {
              pickFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
          <div className="flex flex-wrap items-center gap-2">
            {receipt.file && (
              <span className="inline-flex max-w-full items-center gap-1 truncate rounded-md border border-quantum-border bg-quantum-bgSecondary px-2 py-1 text-[11px] font-semibold text-quantum-fg">
                {receipt.file.name}
              </span>
            )}
            {hasExisting && (
              <button
                type="button"
                onClick={() => void openExisting()}
                disabled={disabled || opening}
                className="btn-quantum-secondary px-3 py-1.5 text-xs disabled:opacity-60"
              >
                {opening ? 'Abrindo…' : 'Ver comprovante'}
              </button>
            )}
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              disabled={disabled}
              className="btn-quantum-secondary px-3 py-1.5 text-xs disabled:opacity-60"
            >
              {receipt.file || hasExisting ? 'Trocar' : 'Anexar comprovante'}
            </button>
            {(receipt.file || hasExisting) && (
              <button
                type="button"
                onClick={clearReceipt}
                disabled={disabled}
                aria-label="Tirar comprovante"
                className="inline-flex items-center gap-1 rounded-lg px-2 py-1.5 text-xs text-quantum-fgMuted hover:text-quantum-fg disabled:opacity-60"
              >
                <X className="w-3.5 h-3.5" aria-hidden="true" /> Tirar
              </button>
            )}
          </div>
          {receipt.removed && !receipt.file && (
            <p className="text-[11px] text-quantum-fgMuted">O comprovante sai quando você salvar.</p>
          )}
          {message && <p role="alert" className="text-[11px] text-red-300">{message}</p>}
        </div>
      )}
    </div>
  );
}
