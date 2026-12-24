import type { RefObject } from 'react';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { AuroraSongEditorController } from '../hooks/useAuroraSongEditor';
import type { ConfirmController } from '../hooks/useConfirm';
import type { CurrentListLoaderController } from '../hooks/useCurrentListLoader';
import type { NovaSubmissionController } from '../hooks/useNovaSubmission';
import AuroraFooter from './AuroraFooter';
import AuroraLanding from './AuroraLanding';
import AuroraStampConsole from './AuroraStampConsole';
import AuroraTimeline from './AuroraTimeline';
import AuroraTopBar from './AuroraTopBar';
import ExportModal from './ExportModal';
import PasteImportModal from './PasteImportModal';
import ShortcutHints from './ShortcutHints';
import SongCard from './SongCard';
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
  confirm: ConfirmController;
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

interface WorkspaceProps {
  videoId: string;
  archived: ArchivedCheck;
  player: PlayerController;
  editor: AuroraSongEditorController;
  dialogs: DialogController;
  currentList: CurrentListLoaderController;
  confirm: ConfirmController;
}

// Side by side from 1024 px, where the songs keep the width that their rows need, and are never taller than the
// workbench: their column asks for no height and fills the row, so a long list scrolls in its card and the player stays
// in reach. Below that they come after the workbench.
function AuroraWorkspace(props: WorkspaceProps) {
  return (
    <div
      className="grid grid-cols-1 gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(min(480px,46%),2fr)] lg:items-start"
      data-testid="aurora-workspace"
    >
      <AuroraWorkbench videoId={props.videoId} player={props.player} editor={props.editor} />
      <div className="min-w-0 lg:h-0 lg:min-h-full">
        <SongCard
          editor={props.editor}
          archived={props.archived}
          currentList={props.currentList}
          confirm={props.confirm}
          onOpenDialog={props.dialogs.open}
        />
      </div>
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
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-sm" data-covers-page>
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
  confirm,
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
                confirm={confirm}
                onLeaveVideo={video.onLeave}
                onSubmit={submission.open}
              />
              <SubmitStatusBanner status={submission.status} shown={!submission.isOpen} className="mt-3" />
            </div>
            <AuroraWorkspace
              videoId={video.id}
              archived={video.archived}
              player={player}
              editor={editor}
              dialogs={dialogs}
              currentList={currentList}
              confirm={confirm}
            />
          </>
        ) : (
          <AuroraLanding video={video} />
        )}
      </main>
      <AuroraFooter />

      {/* A pasted list carries no revision, so a replacing import leaves the session without the loaded list's. An
          append fills a missing end only from the rows the submission sends, which skips a row with no name.
          By its key it starts anew with another video: a text pasted for the last one would replace this one's list. */}
      <PasteImportModal
        key={video.id}
        open={dialogs.active === 'import'}
        onClose={dialogs.close}
        onImport={editor.importSongs}
        songCount={editor.songs.length}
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
