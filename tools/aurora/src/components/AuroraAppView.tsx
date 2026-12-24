import type { RefObject } from 'react';
import type { ArchivedCheck } from '../hooks/useArchivedCheck';
import type { AuroraSongEditorController } from '../hooks/useAuroraSongEditor';
import type { ConfirmController } from '../hooks/useConfirm';
import type { CurrentListLoaderController } from '../hooks/useCurrentListLoader';
import type { NovaSubmissionController } from '../hooks/useNovaSubmission';
import { streamerName } from '../lib/nova';
import AuroraFooter from './AuroraFooter';
import AuroraLanding from './AuroraLanding';
import AuroraReceipt from './AuroraReceipt';
import AuroraStampConsole from './AuroraStampConsole';
import AuroraTimeline from './AuroraTimeline';
import AuroraTopBar from './AuroraTopBar';
import ExportModal from './ExportModal';
import PasteImportModal from './PasteImportModal';
import ShortcutHints from './ShortcutHints';
import SongCard from './SongCard';
import SubmitDialog, { SubmitStatusBanner } from './SubmitDialog';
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

interface NovaSubmissionViewProps {
  streamer: StreamerSelection;
  videoId: string | null;
  editor: AuroraSongEditorController;
  submission: NovaSubmissionController;
}

// The form of 提交到 Nova, and the receipt that takes its place once Nova has the submission. The receipt comes also when
// the form was closed meanwhile, or the video left.
function NovaSubmissionDialog({ streamer, videoId, editor, submission }: NovaSubmissionViewProps) {
  const { receipt } = submission;

  if (receipt) {
    return (
      <AuroraReceipt
        id={receipt.id}
        correction={receipt.correction}
        vtuberName={receipt.vtuberName}
        videoTitle={receipt.videoName}
        songCount={receipt.songCount}
        onClose={submission.dismissReceipt}
      />
    );
  }
  if (!submission.isOpen || !videoId) return null;
  const songCount = editor.songs.filter((song) => song.name.trim() !== '').length;
  return (
    <SubmitDialog
      submission={submission}
      vtuberName={streamerName(streamer.options, streamer.selected)}
      videoId={videoId}
      songCount={songCount}
      namelessCount={editor.songs.length - songCount}
    />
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
  // Behind a modal dialog an answer is neither seen nor heard: the page shows it once none is open.
  const dialogOpen = dialogs.active !== null || submission.isOpen || submission.receipt !== null;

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
              <SubmitStatusBanner status={submission.status} shown={!dialogOpen} className="mt-3" />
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
          <AuroraLanding video={video}>
            {/* The answer to a submission whose video has been left shows here. */}
            <SubmitStatusBanner status={submission.status} shown={!dialogOpen} className="max-w-[672px]" />
          </AuroraLanding>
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
      <NovaSubmissionDialog streamer={streamer} videoId={video.id} editor={editor} submission={submission} />
    </>
  );
}
