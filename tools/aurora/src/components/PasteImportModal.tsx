import { useId, useRef, useState } from 'react';
import { FileText, Plus, Replace } from 'lucide-react';
import { parseTextToSongsByStart, parsedSongKey, toHMS, type ParsedSong } from '../lib/parse';
import { ignoreHeldEnter } from '../lib/workbench';
import AuroraDialog from './AuroraDialog';

const MODES = [
  { value: 'replace', label: '取代', Icon: Replace },
  { value: 'append', label: '附加', Icon: Plus },
] as const;

const NO_SONG_FOUND = '還沒有認出歌曲。每行一首：時間、歌名 / 原唱。';

// Narrower than the shell's cells: five columns have to fit in a phone's dialog.
const CELL = 'px-2.5 py-1.5 max-sm:px-1.5';

interface Props {
  open: boolean;
  onClose: () => void;
  onImport: (songs: ParsedSong[], mode: 'replace' | 'append') => void;
  /** How many songs the editor holds, those without a name too: 取代 takes them all. */
  songCount: number;
  /** The editor's rows the submission sends: an append fills a missing end from them too (parseTextToSongsByStart). */
  existingSongs: ReadonlyArray<{ startSeconds: number }>;
}

export default function PasteImportModal({ open, onClose, onImport, songCount, existingSongs }: Props) {
  // Here, above the dialog: what was typed is still there when it is opened again.
  const [text, setText] = useState('');
  const [mode, setMode] = useState<'replace' | 'append'>('replace');
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const textareaId = useId();

  if (!open) return null;

  // What the preview shows is what the import carries: an append reads the missing ends against the editor's rows.
  const parsed = text.trim() ? parseTextToSongsByStart(text, mode === 'append' ? existingSongs : undefined) : [];
  const replaces = mode === 'replace' && songCount > 0 ? `，會取代編輯器裡的 ${songCount} 首` : '';

  const handleImport = () => {
    if (parsed.length === 0) return;
    onImport(parsed, mode);
    setText('');
    onClose();
  };

  return (
    <AuroraDialog
      icon={FileText}
      title="匯入時間戳"
      closeLabel="關閉匯入時間戳對話框"
      dimLabel="關閉匯入視窗背景"
      onClose={onClose}
      initialFocusRef={textareaRef}
      actions={
        <>
          {/* With the actions it stays in sight, where under the field a short window or a phone's keyboard would hide it.
              It is there before it says something, so that what it comes to say is heard, and takes no room until then. */}
          <p role="status" className="mr-auto text-[12.5px] text-fg-muted empty:sr-only max-sm:basis-full">
            {text.trim() !== '' && (parsed.length > 0 ? `預覽 — 識別到 ${parsed.length} 首歌曲${replaces}` : NO_SONG_FOUND)}
          </p>
          <button type="button" className="btn btn-ghost" onClick={onClose} onKeyDown={ignoreHeldEnter}>
            取消
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleImport}
            onKeyDown={ignoreHeldEnter}
            disabled={parsed.length === 0}
            data-testid="import-confirm-button"
          >
            匯入 {parsed.length > 0 ? `(${parsed.length})` : ''}
          </button>
        </>
      }
    >
      <div className="seg flex w-fit" role="group" aria-label="匯入方式">
        {MODES.map(({ value, label, Icon }) => (
          <button key={value} type="button" aria-pressed={mode === value} onClick={() => setMode(value)} onKeyDown={ignoreHeldEnter}>
            <Icon size={14} />
            {label}
          </button>
        ))}
      </div>

      {/* The Enter that opened the dialog may still be down as the field takes the focus: it types no blank lines. */}
      <div className="field mt-3">
        <label htmlFor={textareaId}>時間戳文字</label>
        <textarea
          ref={textareaRef}
          id={textareaId}
          className="textarea mono"
          rows={10}
          placeholder={'貼上時間戳文字...\n例如:\n0:00 歌名 / 原唱\n5:30 另一首歌 - 歌手'}
          value={text}
          onChange={(event) => setText(event.target.value)}
          onKeyDown={ignoreHeldEnter}
          data-testid="paste-import-textarea"
        />
      </div>

      {parsed.length > 0 && (
        <div className="mt-3 max-h-48 overflow-auto overscroll-contain rounded-[14px] border border-line-soft bg-field text-[13px]">
          <table className="table">
            <thead>
              <tr>
                {['#', '歌名', '原唱', '開始', '結束'].map((name) => (
                  <th key={name} scope="col" className={CELL}>{name}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {parsed.map((song, index) => (
                <tr key={parsedSongKey(song)} data-testid="import-preview-row">
                  <td className={`${CELL} mono text-fg-subtle`}>{String(index + 1).padStart(2, '0')}</td>
                  {song.songName.trim() === ''
                    ? <td className={`${CELL} text-tone-warn-fg`}>這行沒有歌名，送出時會略過</td>
                    : <td className={`${CELL} wrap-anywhere`}>{song.songName}</td>}
                  <td className={`${CELL} wrap-anywhere text-fg-muted`}>{song.artist || '—'}</td>
                  <td className={`${CELL} mono whitespace-nowrap text-tone-ok-fg`}>{toHMS(song.startSeconds)}</td>
                  <td className={`${CELL} mono whitespace-nowrap text-tone-warn-fg`}>
                    {song.endSeconds !== null ? toHMS(song.endSeconds) : '—'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AuroraDialog>
  );
}
