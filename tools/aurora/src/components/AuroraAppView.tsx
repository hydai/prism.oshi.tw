import type { RefObject } from 'react';
import {
  Clock,
  CloudDownload,
  Download,
  FileText,
  Plus,
  Trash2,
} from 'lucide-react';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { AuroraSongEditorController } from '../hooks/useAuroraSongEditor';
import type { CurrentListLoaderController } from '../hooks/useCurrentListLoader';
import type { NovaSubmissionController } from '../hooks/useNovaSubmission';
import { thenGiveFocusBack } from '../lib/workbench';
import AuroraFooter from './AuroraFooter';
import AuroraLanding from './AuroraLanding';
import AuroraStampConsole from './AuroraStampConsole';
import AuroraTimeline from './AuroraTimeline';
import AuroraTopBar from './AuroraTopBar';
import ExportModal from './ExportModal';
import PasteImportModal from './PasteImportModal';
import ShortcutHints from './ShortcutHints';
import SongListEditor from './SongListEditor';
import WorkspaceHead, { type StreamerSelection } from './WorkspaceHead';
import { YouTubeEmbed, type YouTubeEmbedHandle } from './YouTubeEmbed';

type SecondaryDialog = 'import' | 'export' | null;

interface VideoController {
  url: string;
  id: string | null;
  error: string;
  /** Whether it is in the archive for the chosen VTuber. */
  archived: ArchivedCheck;
  onUrlChange: (url: string) => void;
  /** Loads the address in the field; false when it was refused, and `error` says why. */
  onLoad: () => boolean;
  /** Back to the landing. */
  onLeave: () => void;
}

interface PlayerController {
  ref: RefObject<YouTubeEmbedHandle | null>;
  isPlaying: boolean;
  /** Its time and the length of the video, in whole seconds. The length is 0 until it is known. */
  currentTime: number;
  duration: number;
  onStateChange: (playing: boolean) => void;
  onTogglePlay: () => void;
  onSeekBackward: () => void;
  onSeekForward: () => void;
}

interface DialogController {
  active: SecondaryDialog;
  open: (dialog: Exclude<SecondaryDialog, null>) => void;
  close: () => void;
}

export interface AuroraAppViewProps {
  streamer: StreamerSelection;
  video: VideoController;
  player: PlayerController;
  editor: AuroraSongEditorController;
  dialogs: DialogController;
  submission: NovaSubmissionController;
  currentList: CurrentListLoaderController;
}

interface WorkbenchProps {
  videoId: string;
  player: PlayerController;
  editor: AuroraSongEditorController;
}

/** The player, and under it what stamps the songs with its time. */
function AuroraWorkbench({ videoId, player, editor }: WorkbenchProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3.5">
      <YouTubeEmbed ref={player.ref} videoId={videoId} onStateChange={player.onStateChange} />
      <AuroraTimeline
        songs={editor.songs}
        selectedIndex={editor.selectedIndex}
        currentTime={player.currentTime}
        duration={player.duration}
        onSelect={editor.selectSong}
        onSeekTo={editor.seekTo}
      />
      <section className="card gap-3.5 sm:p-4" aria-label="打點控制台">
        <AuroraStampConsole
          songs={editor.songs}
          selectedIndex={editor.selectedIndex}
          currentTime={player.currentTime}
          isPlaying={player.isPlaying}
          onTogglePlay={player.onTogglePlay}
          onSeekBackward={player.onSeekBackward}
          onSeekForward={player.onSeekForward}
          onAddSong={editor.addSong}
          onSetStart={editor.setStart}
          onSeekToStart={editor.seekToStart}
          onSetEnd={editor.setEnd}
          onSeekToEnd={editor.seekToEnd}
        />
        <ShortcutHints />
      </section>
    </div>
  );
}

interface SubmitStatusBannerProps {
  status: NovaSubmissionController['status'];
  /** Whether the answer shows here; where it does not, the live region stays mounted, empty. */
  shown: boolean;
  className?: string;
}

// Each answer's colours. A notice (the list repeats the archived one, nothing to fix) is amber like Nova's own
// warning for it, not an error's red, and it does not interrupt as an alert does.
const STATUS_TONES = {
  success: 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400',
  notice: 'bg-amber-50 text-amber-800 dark:bg-amber-500/10 dark:text-amber-300',
  error: 'bg-red-50 text-red-700 dark:bg-red-500/10 dark:text-red-400',
} as const;

// Nova's answer to a submission, shown where the curator is looking: in the modal while it is open (the head
// with its button is behind the backdrop), under the head once it is closed. A screen reader may not announce
// a live region that mounts with its text already in it, so a success or a notice fills a polite region that is
// mounted before the answer arrives: the modal's mounts with the modal, the head's stays mounted while the
// modal is open, so a success that closes the modal fills it. An error is an alert, announced as it appears.
function SubmitStatusBanner({ status, shown, className = '' }: SubmitStatusBannerProps) {
  const answer = shown ? status : null;
  return (
    <>
      <div role="status">
        {answer && answer.type !== 'error' && (
          <div className={`text-[13px] px-3 py-2 rounded-lg ${STATUS_TONES[answer.type]} ${className}`}>
            {answer.message}
          </div>
        )}
      </div>
      {answer?.type === 'error' && (
        <div role="alert" className={`text-[13px] px-3 py-2 rounded-lg ${STATUS_TONES.error} ${className}`}>
          {answer.message}
        </div>
      )}
    </>
  );
}

interface LoadCurrentListButtonProps {
  selectedStreamer: string;
  currentList: CurrentListLoaderController;
}

// The workspace only renders once a video is loaded, so a streamer is the one thing left to wait for.
function LoadCurrentListButton({ selectedStreamer, currentList }: LoadCurrentListButtonProps) {
  return (
    <button
      onClick={currentList.load}
      disabled={!selectedStreamer || currentList.loading}
      className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-[var(--border-default)] text-[var(--text-secondary)] text-[13px] font-medium hover:bg-white/80 dark:hover:bg-white/[0.10] disabled:opacity-40"
      title={!selectedStreamer ? '請先選擇 VTuber' : '載入目前歌單'}
      data-testid="load-current-button"
    >
      <CloudDownload size={14} className={currentList.loading ? 'animate-pulse' : ''} />
      <span className="hidden sm:inline">載入目前歌單</span>
    </button>
  );
}

// Why nothing was loaded (not archived yet, or the request failed). It is information, so it is neutral, and
// it fills a polite region that stays mounted, so a screen reader announces it as it arrives.
function CurrentListNote({ message }: { message: string | null }) {
  return (
    <div role="status">
      {message && (
        <div
          className="mt-3 text-[13px] px-3 py-2 rounded-lg border border-[var(--border-default)] bg-white/60 dark:bg-white/[0.06] text-[var(--text-secondary)]"
          data-testid="load-current-message"
        >
          {message}
        </div>
      )}
    </div>
  );
}

interface SongEditorPanelProps {
  selectedStreamer: string;
  editor: AuroraSongEditorController;
  dialogs: DialogController;
  currentList: CurrentListLoaderController;
}

function AuroraSongEditorPanel({
  selectedStreamer,
  editor,
  dialogs,
  currentList,
}: SongEditorPanelProps) {
  return (
    <div className="flex min-w-0 flex-col gap-3">
      <div className="flex items-center gap-2 flex-wrap">
        <button
          onClick={thenGiveFocusBack(editor.addSong)}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[var(--accent-purple)] text-white text-[13px] font-medium hover:opacity-90"
          data-testid="add-song-button"
        >
          <Plus size={14} />
          新增歌曲
        </button>
        <button
          onClick={() => dialogs.open('import')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-[var(--border-default)] text-[var(--text-secondary)] text-[13px] font-medium hover:bg-white/80 dark:hover:bg-white/[0.10]"
          data-testid="import-button"
        >
          <FileText size={14} />
          <span className="hidden sm:inline">匯入</span>
        </button>
        <LoadCurrentListButton selectedStreamer={selectedStreamer} currentList={currentList} />
        <button
          onClick={() => dialogs.open('export')}
          disabled={editor.songs.length === 0}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-[var(--border-default)] text-[var(--text-secondary)] text-[13px] font-medium hover:bg-white/80 dark:hover:bg-white/[0.10] disabled:opacity-40"
          data-testid="export-button"
        >
          <Download size={14} />
          <span className="hidden sm:inline">匯出</span>
        </button>
        <button
          onClick={editor.fillAllDurations}
          disabled={editor.fillingIndex !== null || !editor.songs.some((song) => song.name.trim() !== '')}
          className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-[var(--border-default)] text-[var(--text-secondary)] text-[13px] font-medium hover:bg-white/80 dark:hover:bg-white/[0.10] disabled:opacity-40"
          data-testid="fill-all-durations-button"
        >
          <Clock size={14} className={editor.fillingIndex !== null ? 'animate-spin' : ''} />
          <span className="hidden sm:inline">{editor.bulkFillStatus ?? '填入時長'}</span>
        </button>
        <div className="flex-1" />
        {editor.songs.length > 0 && (
          <button
            onClick={editor.clearSongs}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-red-400 hover:text-red-600 hover:bg-red-50 dark:hover:bg-red-500/10 text-[13px] font-medium"
          >
            <Trash2 size={14} />
            <span className="hidden sm:inline">清除</span>
          </button>
        )}
      </div>

      {/* The live region stays mounted, empty until it has something to say. While empty it would add the column's
          gap, which -mt-3 takes back; the message spaces itself with mt-3. */}
      <div className="-mt-3">
        <CurrentListNote message={currentList.message} />
      </div>

      <div
        className="flex-1 rounded-xl border border-[var(--border-default)] p-2 min-h-[300px]"
        style={{ background: 'var(--bg-surface-frosted)', backdropFilter: 'blur(8px)' }}
      >
        <SongListEditor
          songs={editor.songs}
          selectedIndex={editor.selectedIndex}
          onSelect={editor.selectSong}
          onUpdate={editor.updateSong}
          onDelete={editor.deleteSong}
          onMove={editor.moveSong}
          onSeekTo={editor.seekTo}
          onFillDuration={editor.fillDuration}
          fillingIndex={editor.fillingIndex}
        />
      </div>

      <p className="text-[11px] text-[var(--text-tertiary)]">
        {editor.songs.length} 首歌曲 {editor.selectedIndex !== null ? `· 已選取 #${editor.selectedIndex + 1}` : ''}
      </p>
    </div>
  );
}

interface WorkspaceProps {
  videoId: string;
  selectedStreamer: string;
  player: PlayerController;
  editor: AuroraSongEditorController;
  dialogs: DialogController;
  currentList: CurrentListLoaderController;
}

// Side by side from 1024 px, where the songs keep the width that their rows need. Below that they come after the
// workbench.
function AuroraWorkspace(props: WorkspaceProps) {
  return (
    <div
      className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(min(480px,46%),2fr)] lg:items-start"
      data-testid="aurora-workspace"
    >
      <AuroraWorkbench videoId={props.videoId} player={props.player} editor={props.editor} />
      <AuroraSongEditorPanel
        selectedStreamer={props.selectedStreamer}
        editor={props.editor}
        dialogs={props.dialogs}
        currentList={props.currentList}
      />
    </div>
  );
}

interface SubmitModalProps {
  streamer: StreamerSelection;
  editor: AuroraSongEditorController;
  submission: NovaSubmissionController;
}

function NovaSubmitModal({ streamer, editor, submission }: SubmitModalProps) {
  if (!submission.isOpen) return null;

  const streamerName = streamer.options.find((option) => option.slug === streamer.selected)?.display_name
    ?? streamer.selected;
  const songCount = editor.songs.filter((song) => song.name.trim() !== '').length;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm">
      <button
        type="button"
        className="absolute inset-0"
        onClick={submission.close}
        aria-label="關閉提交到 Nova 對話框"
      />
      <div
        className="relative mx-4 w-full max-w-sm rounded-2xl border border-[var(--border-default)] p-5 shadow-xl"
        style={{ background: 'var(--bg-surface)' }}
      >
        <h3 className="text-[15px] font-semibold mb-2 text-[var(--text-primary)]">提交到 Nova</h3>
        <p className="text-[13px] text-[var(--text-secondary)] mb-1">
          VTuber: <strong>{streamerName}</strong>
        </p>
        <p className="text-[13px] text-[var(--text-secondary)] mb-4">
          {songCount} 首歌曲的時間戳
        </p>

        <div className="flex flex-col gap-3 mb-4">
          <div>
            <label htmlFor="aurora-submit-stream-date" className="block text-[13px] text-[var(--text-secondary)] mb-1">
              直播日期
            </label>
            <input
              id="aurora-submit-stream-date"
              type="date"
              value={submission.streamDate}
              onChange={(event) => submission.setStreamDate(event.target.value)}
              className="w-full rounded-lg border border-[var(--border-default)] bg-white/60 dark:bg-white/[0.06] px-3 py-1.5 text-[13px] outline-none focus:border-[var(--accent-purple)]"
            />
          </div>
          <div>
            <label htmlFor="aurora-submit-note" className="block text-[13px] text-[var(--text-secondary)] mb-1">
              備註（選填）
            </label>
            <input
              id="aurora-submit-note"
              type="text"
              value={submission.note}
              onChange={(event) => submission.setNote(event.target.value)}
              placeholder="任何補充說明（選填）"
              className="w-full rounded-lg border border-[var(--border-default)] bg-white/60 dark:bg-white/[0.06] px-3 py-1.5 text-[13px] outline-none focus:border-[var(--accent-purple)] placeholder:text-[var(--text-tertiary)]"
            />
          </div>
        </div>

        <div className="flex justify-center mb-4">
          <div ref={submission.turnstileContainerRef} />
        </div>

        <SubmitStatusBanner status={submission.status} shown className="mb-4" />

        <div className="flex gap-2">
          <button
            onClick={submission.close}
            className="flex-1 px-4 py-2 rounded-lg bg-white/60 dark:bg-white/[0.06] border border-[var(--border-default)] text-[var(--text-secondary)] text-[13px] font-medium hover:bg-white/80 dark:hover:bg-white/[0.10]"
          >
            取消
          </button>
          <button
            onClick={submission.submit}
            disabled={!submission.turnstileToken || submission.submitting}
            className="flex-1 px-4 py-2 rounded-lg bg-emerald-500 dark:bg-emerald-600 text-white text-[13px] font-medium hover:opacity-90 disabled:opacity-40"
          >
            {submission.submitting ? '提交中...' : '確認提交'}
          </button>
        </div>
      </div>
    </div>
  );
}

export default function AuroraAppView({
  streamer,
  video,
  player,
  editor,
  dialogs,
  submission,
  currentList,
}: AuroraAppViewProps) {
  return (
    // With #root set aside (globals.css), these are the flex items of <body class="studio-page">.
    <>
      <AuroraTopBar />
      <main id="main" className="studio-main">
        {video.id ? (
          <>
            {/* One item of the page's column with the head: an empty region of its own would add the column's gap. */}
            <div>
              <WorkspaceHead
                streamer={streamer}
                videoId={video.id}
                videoTitle={submission.videoTitle}
                videoDate={submission.videoDate}
                archived={video.archived}
                saveFailed={editor.saveFailed}
                hasSongs={editor.songs.length > 0}
                submitting={submission.submitting}
                onLeaveVideo={video.onLeave}
                onSubmit={submission.open}
              />
              <SubmitStatusBanner status={submission.status} shown={!submission.isOpen} className="mt-3" />
            </div>
            <AuroraWorkspace
              videoId={video.id}
              selectedStreamer={streamer.selected}
              player={player}
              editor={editor}
              dialogs={dialogs}
              currentList={currentList}
            />
          </>
        ) : (
          <AuroraLanding video={video} />
        )}
      </main>
      <AuroraFooter />

      {/* A pasted list carries no revision, so a replacing import leaves the session without the loaded list's. An
          append fills a missing end only from the rows the submission sends, which skips a row with no name. */}
      <PasteImportModal
        open={dialogs.active === 'import'}
        onClose={dialogs.close}
        onImport={editor.importSongs}
        existingSongs={editor.songs.filter((song) => song.name.trim() !== '')}
      />
      <ExportModal
        open={dialogs.active === 'export'}
        onClose={dialogs.close}
        songs={editor.songs}
        vodUrl={video.url || (video.id ? `https://youtube.com/watch?v=${video.id}` : '')}
      />
      <NovaSubmitModal streamer={streamer} editor={editor} submission={submission} />
    </>
  );
}
