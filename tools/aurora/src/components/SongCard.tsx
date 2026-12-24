import { useCallback, useEffect, useId, useRef, type ComponentProps, type MouseEvent } from 'react';
import { Plus } from 'lucide-react';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { AuroraSongEditorController } from '../hooks/useAuroraSongEditor';
import type { ConfirmController, Question } from '../hooks/useConfirm';
import { REPLACE_CONFIRM_MESSAGE, type CurrentListLoaderController } from '../hooks/useCurrentListLoader';
import { ignoreHeldEnter, thenGiveFocusBack } from '../lib/workbench';
import { OpenQuestion } from './ConfirmPopover';
import Kbd from './Kbd';
import SongListEditor, { type AuroraSong } from './SongListEditor';

const CLEAR_QUESTION: Question = {
  place: 'songs',
  message: '確定要清除所有歌曲嗎？此操作無法復原。',
  confirmLabel: '清除',
  cancelLabel: '取消',
};
const REPLACE_QUESTION: Question = {
  place: 'songs',
  message: REPLACE_CONFIRM_MESSAGE,
  confirmLabel: '取代',
  cancelLabel: '取消',
};
/** For as many songs as have an end to be written over. It may have been stamped by hand. */
const fillQuestion = (count: number): Question => ({
  place: 'songs',
  message: `有 ${count} 首已經有結束時間，會換成查到的時長。要繼續嗎？`,
  confirmLabel: '填入',
  cancelLabel: '取消',
});

/** How long after a 刪除 that deleted the next press on it is taken for the second half of a double press. */
const DOUBLE_PRESS_MS = 500;

const isNamed = (song: AuroraSong) => song.name.trim() !== '';

interface CardButtonProps extends Omit<ComponentProps<'button'>, 'onClick'> {
  /** Nothing to act on for now: a press does nothing. `disabled` would take the focus from the button just pressed. */
  waits?: boolean;
  onPress: (event: MouseEvent<HTMLElement>) => void;
}

function CardButton({ waits = false, onPress, ...button }: CardButtonProps) {
  return (
    <button
      type="button"
      aria-disabled={waits || undefined}
      onClick={thenGiveFocusBack((event) => {
        if (!waits) onPress(event);
      })}
      {...button}
    />
  );
}

const HEAD_BUTTON = 'btn rounded-xl bg-transparent px-3 font-semibold';
const BAR_BUTTON = 'btn btn-ghost rounded-[10px] px-2.5 text-[12.5px] font-semibold';
const BAR_ACTION = `${BAR_BUTTON} text-fg-muted hover:text-fg`;

// Why nothing was loaded (not archived yet, or the request failed). It is information, so it is neutral, and
// it fills a polite region that stays mounted, so a screen reader announces it as it arrives.
function CurrentListNote({ message }: { message: string | null }) {
  return (
    <div role="status">
      {message && (
        <div className="note mt-2" data-testid="load-current-message">
          {message}
        </div>
      )}
    </div>
  );
}

interface SongCardProps {
  editor: AuroraSongEditorController;
  /** Whether the video is in the archive, and so has a list to load. */
  archived: ArchivedCheck;
  currentList: CurrentListLoaderController;
  confirm: ConfirmController;
  onOpenDialog: (dialog: 'import' | 'export') => void;
}

/** 歌單: what can be done with the whole list, the songs, and what can be done with the selected one. */
export default function SongCard({ editor, archived, currentList, confirm, onOpenDialog }: SongCardProps) {
  const headingId = useId();
  const selectionId = useId();
  const addRef = useRef<HTMLButtonElement>(null);
  // For the parts that go with the last song. One that has the focus as it goes hands it on to 新增歌曲: without that
  // a keyboard would start over at the top of the page.
  const handsFocusOn = useCallback((part: HTMLElement | null) => () => {
    if (part?.contains(document.activeElement)) addRef.current?.focus();
  }, []);

  const { songs, selectedIndex, fillingIndex } = editor;
  const selected = selectedIndex === null ? undefined : songs[selectedIndex];
  const isLookingUp = fillingIndex !== null;

  const clear = async () => {
    if (await confirm.ask(CLEAR_QUESTION)) editor.clearSongs();
  };

  // The page goes on while the question is open: what is filled in is the list as it is at the answer.
  const editorRef = useRef(editor);
  useEffect(() => {
    editorRef.current = editor;
  });
  const fillAll = async () => {
    const withAnEnd = songs.filter((song) => isNamed(song) && song.endSeconds !== null).length;
    if (withAnEnd > 0 && !(await confirm.ask(fillQuestion(withAnEnd)))) return;
    await editorRef.current.fillAllDurations();
  };

  // The bar stays under the pointer, and another song is selected by then: a double press deletes one. It is told by the
  // time, since a phone's second tap need not count as a second click, and by when it goes down: a slow one comes up late.
  const deletedAtRef = useRef(-Infinity);
  const downAtRef = useRef<number | null>(null);
  const deleteSelected = ({ detail, timeStamp }: MouseEvent) => {
    // A click made by a key (its `detail` is 0) or by a script has no pointerdown, and counts by its own time.
    const pressedAt = detail === 0 ? timeStamp : downAtRef.current ?? timeStamp;
    downAtRef.current = null;
    if (selectedIndex === null || pressedAt - deletedAtRef.current < DOUBLE_PRESS_MS) return;
    deletedAtRef.current = timeStamp;
    editor.deleteSong(selectedIndex);
  };

  return (
    <section className="card gap-3 sm:p-4 lg:max-h-full" aria-labelledby={headingId}>
      <div>
        <div className="flex flex-wrap items-center gap-2">
          <h2 id={headingId} className="card-title">歌單</h2>
          <span className="mono text-[12.5px] text-fg-subtle">{songs.length} 首</span>
          <div className="ml-auto flex flex-wrap gap-2">
            <CardButton className={HEAD_BUTTON} onPress={() => onOpenDialog('import')} onKeyDown={ignoreHeldEnter} data-testid="import-button">
              貼上匯入
            </CardButton>
            <CardButton className={HEAD_BUTTON} disabled={songs.length === 0} onPress={() => onOpenDialog('export')} onKeyDown={ignoreHeldEnter} data-testid="export-button">
              匯出文字
            </CardButton>
          </div>
        </div>
        <div className="mt-2 flex flex-wrap gap-2">
          {/* Also after a check that failed: loading says itself what is wrong. */}
          {(archived === 'archived' || archived === 'failed') && (
            <CardButton
              className={`${HEAD_BUTTON} min-w-28`}
              waits={currentList.waits}
              onPress={() => { void currentList.load((signal) => confirm.ask(REPLACE_QUESTION, signal)); }}
              onKeyDown={ignoreHeldEnter}
              data-testid="load-current-button"
            >
              {currentList.loading ? '載入中…' : '載入目前歌單'}
            </CardButton>
          )}
          <CardButton
            className={HEAD_BUTTON}
            disabled={!songs.some(isNamed)}
            waits={isLookingUp}
            onPress={() => { void fillAll(); }}
            onKeyDown={ignoreHeldEnter}
            data-testid="fill-all-durations-button"
          >
            填入時長
          </CardButton>
          {songs.length > 0 && (
            <CardButton
              ref={handsFocusOn}
              className={`${HEAD_BUTTON} ml-auto text-tone-danger-fg`}
              onPress={() => { void clear(); }}
              onKeyDown={ignoreHeldEnter}
            >
              清除
            </CardButton>
          )}
        </div>
        <OpenQuestion confirm={confirm} place="songs" fallbackRef={addRef} />
        {/* How far 填入時長 is, said as it changes: the region is there before it. */}
        <div aria-live="polite">
          {editor.bulkFillStatus && <p className="mt-2 text-[12.5px] text-fg-muted">{editor.bulkFillStatus}</p>}
        </div>
        <CurrentListNote message={currentList.message} />
      </div>

      <SongListEditor
        songs={songs}
        selectedIndex={selectedIndex}
        onSelect={editor.selectSong}
        onUpdate={editor.updateSong}
        onSeekTo={editor.seekTo}
      />
      {songs.length > 0 && (
        <p className="hint">點一下時間會跳到那裡，點兩下<span className="max-sm:hidden">（或按 F2）</span>可以修改</p>
      )}

      <CardButton
        ref={addRef}
        className="btn w-full gap-1.5 rounded-[14px] border-dashed bg-transparent font-[650] text-fg-muted"
        onPress={editor.addSong}
        onKeyDown={ignoreHeldEnter}
        data-testid="add-song-button"
      >
        <Plus size={15} />
        {songs.length === 0 ? '新增歌曲' : '新增下一首'} <span className="max-sm:hidden"><Kbd>a</Kbd></span>
      </CardButton>

      {selected && selectedIndex !== null && (
        <div
          ref={handsFocusOn}
          role="group"
          aria-labelledby={selectionId}
          className="flex flex-wrap items-center gap-1.5 border-t border-line-soft pt-3 text-[12.5px]"
        >
          <span id={selectionId} className="text-fg-muted">已選取第 {selectedIndex + 1} 首</span>
          {/* They stay together: on a narrow phone the last one would stand alone on a line. */}
          <div className="ml-auto flex gap-1.5 max-sm:gap-1">
            <CardButton className={BAR_ACTION} waits={selectedIndex === 0} onPress={() => editor.moveSong(selectedIndex, 'up')}>
              上移
            </CardButton>
            <CardButton className={BAR_ACTION} waits={selectedIndex === songs.length - 1} onPress={() => editor.moveSong(selectedIndex, 'down')}>
              下移
            </CardButton>
            <CardButton
              className={`${BAR_ACTION} min-w-[85px]`}
              waits={isLookingUp || !isNamed(selected)}
              onPress={() => { void editor.fillDuration(selectedIndex); }}
              title="從 iTunes 自動填入結束時間"
              data-testid="fill-duration-button"
            >
              {isLookingUp ? '查詢中…' : '查歌曲時長'}
            </CardButton>
            <CardButton
              className={`${BAR_BUTTON} text-tone-danger-fg`}
              onPointerDown={({ timeStamp }) => { downAtRef.current = timeStamp; }}
              onPress={deleteSelected}
              onKeyDown={ignoreHeldEnter}
            >
              刪除
            </CardButton>
          </div>
        </div>
      )}
    </section>
  );
}
