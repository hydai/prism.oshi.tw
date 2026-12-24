import { useEffect, useId, useRef, useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { songListText } from '../lib/parse';
import { ignoreHeldEnter } from '../lib/workbench';
import AuroraDialog from './AuroraDialog';
import type { AuroraSong } from './SongListEditor';

const COPY_REFUSED = '無法複製，文字已經選取，請自行複製。';

interface Props {
  open: boolean;
  onClose: () => void;
  songs: AuroraSong[];
  vodUrl: string;
}

// Mounted only while it is open, so that what it says of a copy goes with it.
export default function ExportModal({ open, ...props }: Props) {
  return open ? <ExportDialog {...props} /> : null;
}

function ExportDialog({ onClose, songs, vodUrl }: Omit<Props, 'open'>) {
  const [copy, setCopy] = useState<'copied' | 'refused' | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const copyButtonRef = useRef<HTMLButtonElement>(null);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout>>(undefined);
  // The latest press. An answer to an earlier one, or one that comes after the dialog has gone, says nothing.
  const attemptRef = useRef(0);
  const textareaId = useId();

  useEffect(() => () => {
    attemptRef.current += 1;
    clearTimeout(feedbackTimerRef.current);
  }, []);

  const list = songListText(songs);
  const output = vodUrl ? `${vodUrl}\n\n${list}` : list;
  // The import reads no line that has neither. One with an artist alone comes back, as a song without a name.
  const unread = songs.filter((song) => `${song.name}${song.artist}`.trim() === '').length;

  const handleCopy = async () => {
    const attempt = ++attemptRef.current;
    clearTimeout(feedbackTimerRef.current);
    // Empty until the answer, so that the same one as before is said again.
    setCopy(null);
    try {
      await navigator.clipboard.writeText(output);
    } catch {
      if (attempt !== attemptRef.current) return;
      // Selected, for the reader to copy with the keys or the menu of the browser.
      textareaRef.current?.focus();
      textareaRef.current?.select();
      setCopy('refused');
      return;
    }
    if (attempt !== attemptRef.current) return;
    setCopy('copied');
    feedbackTimerRef.current = setTimeout(() => setCopy(null), 2000);
  };

  return (
    <AuroraDialog
      icon={Download}
      title="匯出時間戳"
      closeLabel="關閉匯出時間戳對話框"
      dimLabel="關閉匯出視窗背景"
      onClose={onClose}
      initialFocusRef={copyButtonRef}
      actions={
        <>
          {/* There before it says anything, so that it is heard. 已複製 is on the button for the eye. */}
          <p role="status" className={copy === 'refused' ? 'note tone-warn w-full' : 'sr-only'}>
            {copy === 'copied' && '已複製'}
            {copy === 'refused' && COPY_REFUSED}
          </p>
          <button type="button" className="btn btn-ghost" onClick={onClose} onKeyDown={ignoreHeldEnter}>
            關閉
          </button>
          <button
            ref={copyButtonRef}
            type="button"
            className="btn btn-primary min-w-[164px]"
            onClick={() => { void handleCopy(); }}
            onKeyDown={ignoreHeldEnter}
            data-testid="copy-export-button"
          >
            {copy === 'copied' ? <Check size={16} /> : <Copy size={16} />}
            {copy === 'copied' ? '已複製' : '複製到剪貼簿'}
          </button>
        </>
      }
    >
      <div className="field">
        <label htmlFor={textareaId}>匯出內容</label>
        <textarea ref={textareaRef} id={textareaId} readOnly className="textarea mono" rows={12} value={output} data-testid="export-textarea" />
        <p className="hint">{songs.length} 首歌曲 — 可直接貼到 YouTube 留言或傳給策展人匯入</p>
        {unread > 0 && <p className="hint">其中 {unread} 首還沒有歌名，匯入時會略過</p>}
      </div>
    </AuroraDialog>
  );
}
