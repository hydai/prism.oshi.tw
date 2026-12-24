import { ChevronDown, ExternalLink, Send } from 'lucide-react';
import { PRISM_URL } from '../../../shared/web/tool-nav';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { StreamerOption } from '../lib/nova';

export interface StreamerSelection {
  options: StreamerOption[];
  /** The list could not be loaded: there is no one to choose until the page is loaded again. */
  failed: boolean;
  selected: string;
  onChange: (slug: string) => void;
}

// The select is the whole control, so a press anywhere opens it and its focus ring goes round all of it. The tile and
// the chevron only lie on it, and let the press through.
function StreamerPicker({ streamer }: { streamer: StreamerSelection }) {
  const name = streamer.options.find((option) => option.slug === streamer.selected)?.display_name;
  return (
    <div className="relative w-fit max-w-full">
      <select
        aria-label="選擇 VTuber"
        value={streamer.selected}
        onChange={(event) => streamer.onChange(event.target.value)}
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
  onLeaveVideo,
  onSubmit,
}: WorkspaceHeadProps) {
  const state = archivedText(archived, streamer);
  return (
    <header className="flex flex-wrap items-center gap-x-4 gap-y-3 max-sm:flex-col max-sm:items-stretch">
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
              <a className={LINE_ACTION} href={`${PRISM_URL}/${streamer.selected}`} target="_blank" rel="noopener noreferrer">
                在 Prism 中查看
                <ExternalLink size={13} />
              </a>
            </>
          )}
          {' · '}
          <button type="button" className={LINE_ACTION} onClick={onLeaveVideo}>換一部影片</button>
        </p>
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
        <button
          type="button"
          className="btn btn-primary shrink-0"
          onClick={onSubmit}
          disabled={!streamer.selected || !hasSongs || submitting}
          title={!streamer.selected ? '請先選擇 VTuber' : !hasSongs ? '請先新增歌曲' : '提交到 Nova'}
          data-testid="submit-to-nova-button"
        >
          <Send size={16} />
          提交到 Nova
        </button>
      </div>
    </header>
  );
}
