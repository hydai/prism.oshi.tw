import { useRef } from 'react';
import { ChevronDown, ExternalLink, Send } from 'lucide-react';
import { PRISM_URL } from '../../../shared/web/tool-nav';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { ConfirmController } from '../hooks/useConfirm';
import type { StreamerOption } from '../lib/nova';
import { giveFocusBack, ignoreHeldEnter, thenGiveFocusBack } from '../lib/workbench';
import { OpenQuestion } from './ConfirmPopover';

export interface StreamerSelection {
  options: StreamerOption[];
  /** The list could not be loaded: there is no one to choose until the page is loaded again. */
  failed: boolean;
  selected: string;
  onChange: (slug: string) => void;
}

/** The keys that go through the names, or open their list. */
const PICKER_KEYS = new Set(['ArrowUp', 'ArrowDown', 'Enter', 'Home', 'End', 'PageUp', 'PageDown', 'F4']);
/** What the page has beside the letters and Space. */
const PAGE_KEYS = new Set(['Escape', 'ArrowLeft', 'ArrowRight']);

// The select is the whole control, so a press anywhere opens it and its focus ring goes round all of it. The tile and
// the chevron only lie on it, and let the press through.
//
// A closed select takes a letter as a search in its names: after a press on it, `a` would choose another VTuber and add
// no song. So the pointer only lends it the focus, which it gives back once a VTuber is chosen, or, when none was, as a
// key of the page comes: that key acts already. Used with the keyboard it keeps the focus, as every control does. The
// mousedown tells a use with the pointer: by it a browser gives the picker the focus and opens its list. A finger's tap
// has one too; one that scrolls the page from here has only a pointerdown. A mousedown on an option does not count: as
// the list closes, Firefox sends one to the chosen option, also after a choice with the keyboard.
function StreamerPicker({ streamer }: { streamer: StreamerSelection }) {
  const name = streamer.options.find((option) => option.slug === streamer.selected)?.display_name;
  const byPointerRef = useRef(false);
  return (
    <div className="relative w-fit max-w-full">
      <select
        aria-label="選擇 VTuber"
        value={streamer.selected}
        onMouseDown={(event) => { if (event.target === event.currentTarget) byPointerRef.current = true; }}
        onChange={(event) => {
          streamer.onChange(event.target.value);
          if (byPointerRef.current) event.currentTarget.blur();
        }}
        onKeyDown={(event) => {
          if (!byPointerRef.current) return;
          if (PICKER_KEYS.has(event.key)) byPointerRef.current = false;
          else if (event.key.length === 1 || PAGE_KEYS.has(event.key)) event.currentTarget.blur();
        }}
        onBlur={(event) => {
          // While only the window is without the focus, the picker has it for when the window is back.
          if (document.activeElement !== event.currentTarget) byPointerRef.current = false;
        }}
        className={`input min-h-12 w-auto max-w-full cursor-pointer appearance-none truncate pr-9 font-bold field-sizing-content ${name ? 'pl-12' : 'pl-4'}`}
      >
        <option value="">選擇 VTuber...</option>
        {streamer.options.map((option) => (
          <option key={option.slug} value={option.slug}>{option.display_name}</option>
        ))}
      </select>
      {name && (
        <span className="avatar pointer-events-none absolute top-1/2 left-[7px] size-[34px] -translate-y-1/2" aria-hidden="true">
          {Array.from(name.trim())[0]}
        </span>
      )}
      <ChevronDown size={15} className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2" />
    </div>
  );
}

/** Whether the video is in the archive, or what has to happen before that can be asked; nothing while it is not known. */
function archivedText(archived: ArchivedCheck, streamer: StreamerSelection): string | null {
  if (archived === 'archived') return '已收錄';
  if (archived === 'not-archived') return '尚未收錄';
  if (archived !== 'none') return null;
  if (streamer.options.length > 0) return '請先選擇 VTuber';
  return streamer.failed ? '無法載入 VTuber 名單，請重新整理' : null;
}

const SUBMIT = '提交到 Nova';

// 44 px high to press; the negative margins take the height beyond the text back, so that the line stays a line.
const LINE_ACTION = '-my-3 inline-flex min-h-11 cursor-pointer items-center gap-1 text-fg underline underline-offset-3 hover:decoration-2';

interface WorkspaceHeadProps {
  streamer: StreamerSelection;
  videoId: string;
  /** What Nova gives for the video, each null when it gave none. */
  videoTitle: string | null;
  videoDate: string | null;
  archived: ArchivedCheck;
  /** The browser refused the last save of the list. */
  saveFailed: boolean;
  hasSongs: boolean;
  submitting: boolean;
  confirm: ConfirmController;
  /** Back to the landing. It asks here first when the list would be lost. */
  onLeaveVideo: () => void;
  onSubmit: () => void;
}

/** Above the workspace: whose archive, which video, what is known of it, whether the list is saved, and 提交到 Nova. */
export default function WorkspaceHead({
  streamer,
  videoId,
  videoTitle,
  videoDate,
  archived,
  saveFailed,
  hasSongs,
  submitting,
  confirm,
  onLeaveVideo,
  onSubmit,
}: WorkspaceHeadProps) {
  const state = archivedText(archived, streamer);
  // What stands beside the line keeps its place while a question stands under it.
  const align = confirm.question?.place === 'video' ? 'items-start' : 'items-center';
  return (
    <header className={`flex flex-wrap gap-x-4 gap-y-3 max-sm:flex-col max-sm:items-stretch ${align}`}>
      {streamer.options.length > 0 && <StreamerPicker streamer={streamer} />}

      <div className="min-w-0 flex-[1_1_360px] max-sm:flex-auto">
        <h1 className="text-[18px] leading-[1.35] font-[750] wrap-anywhere">{videoTitle ?? '時間戳編輯器'}</h1>
        <p className="text-[12.5px] text-fg-muted">
          <span className="mono wrap-anywhere">{videoId}</span>
          {videoDate && <> · {videoDate}</>}
          {state && <> · {state}</>}
          {streamer.selected && (
            <>
              {' · '}
              <a className={LINE_ACTION} href={`${PRISM_URL}/${streamer.selected}`} target="_blank" rel="noopener noreferrer" onClick={giveFocusBack}>
                在 Prism 中查看
                <ExternalLink size={13} />
              </a>
            </>
          )}
          {' · '}
          <button type="button" className={LINE_ACTION} onClick={thenGiveFocusBack(onLeaveVideo)} onKeyDown={ignoreHeldEnter}>
            換一部影片
          </button>
        </p>
        <OpenQuestion confirm={confirm} place="video" />
      </div>

      <div className="ml-auto flex min-w-0 items-center gap-4 max-sm:ml-0 max-sm:flex-col max-sm:items-stretch max-sm:gap-3">
        {/* Always here, so that a screen reader hears it when the text changes. */}
        <div aria-live="polite" className="min-w-0 text-[12.5px] text-fg-muted">
          {saveFailed ? (
            <div className="note tone-warn"><span>這個瀏覽器無法自動保存，離開前請先匯出文字。</span></div>
          ) : (
            '已自動存在這個瀏覽器'
          )}
        </div>
        {/* While a submission is out it waits without being disabled, so that the focus can come back to it, and it says
            so: with the form closed nothing else on the page does. */}
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={thenGiveFocusBack(() => {
            if (!submitting) onSubmit();
          })}
          onKeyDown={ignoreHeldEnter}
          disabled={!streamer.selected || !hasSongs}
          aria-disabled={submitting || undefined}
          title={!streamer.selected ? '請先選擇 VTuber' : !hasSongs ? '請先新增歌曲' : SUBMIT}
          data-testid="submit-to-nova-button"
        >
          <Send size={16} />
          {/* An unseen copy of the longer label lies under the label, so that the button keeps its width. */}
          <span data-room={SUBMIT} className="grid justify-items-center *:col-start-1 *:row-start-1 after:invisible after:col-start-1 after:row-start-1 after:content-[attr(data-room)]">
            <span>{submitting ? '提交中...' : SUBMIT}</span>
          </span>
        </button>
      </div>
    </header>
  );
}
