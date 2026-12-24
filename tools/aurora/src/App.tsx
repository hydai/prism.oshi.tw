import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import { shortcutKey } from '../../../lib/shortcut-key';
import AuroraAppView from './components/AuroraAppView';
import type { YouTubeEmbedHandle } from './components/YouTubeEmbed';
import { useArchivedCheck } from './hooks/useArchivedCheck';
import { useAuroraSongEditor } from './hooks/useAuroraSongEditor';
import { useConfirm, type Question } from './hooks/useConfirm';
import { useCurrentListLoader } from './hooks/useCurrentListLoader';
import { useNovaSubmission } from './hooks/useNovaSubmission';
import { loadNovaStreamers, streamerName, type StreamerOption } from './lib/nova';
import { pushRecentVideo } from './lib/recent';
import { extractVideoId, validateYoutubeUrl } from './lib/utils';
import { isPageCovered } from './lib/workbench';

// Where the focus is says which keys are left to the page. A field or a choice takes them all, and so does an open
// question: who is asked about the list does not mean to change it. A button or a link takes only Space.
const TAKES_EVERY_KEY = 'input, textarea, select, [role="slider"], [contenteditable="true"], [role="alertdialog"]';
const TAKES_SPACE = 'button, a[href], [role="button"]';
/** The keys that act once a press, however long they are held. */
const ONCE_A_PRESS = new Set(['a', 't', 'm', 'f', ' ']);

const LEAVE_QUESTION: Question = {
  place: 'video',
  message: '這份歌單沒有存進瀏覽器，換影片後就不見了。要換嗎？',
  confirmLabel: '換影片',
  cancelLabel: '取消',
};

function isFocusIn(selector: string): boolean {
  return Boolean(document.activeElement?.closest(selector));
}

export function App() {
  const [streamers, setStreamers] = useState<StreamerOption[]>([]);
  const [streamersFailed, setStreamersFailed] = useState(false);
  const [selectedStreamer, setSelectedStreamer] = useState('');
  const [vodUrl, setVodUrl] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [urlError, setUrlError] = useState('');
  const [activeDialog, setActiveDialog] = useState<'import' | 'export' | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const playerRef = useRef<YouTubeEmbedHandle>(null);

  const videoUrl = videoId ? vodUrl || `https://youtube.com/watch?v=${videoId}` : '';

  const editor = useAuroraSongEditor(videoId, playerRef);
  const submission = useNovaSubmission({
    selectedStreamer,
    vtuberName: streamerName(streamers, selectedStreamer),
    songs: editor.songs,
    videoId,
    vodUrl,
    loadedRevision: editor.listRevision,
  });
  const currentList = useCurrentListLoader({
    streamerSlug: selectedStreamer,
    videoId,
    videoUrl,
    hasSongs: editor.songs.length > 0,
    importSongs: editor.importSongs,
    forgetListRevision: editor.forgetListRevision,
  });
  const archived = useArchivedCheck({ streamerSlug: selectedStreamer, videoId, videoUrl });
  const confirm = useConfirm();

  useEffect(() => {
    const controller = new AbortController();
    loadNovaStreamers(controller.signal)
      .then(setStreamers)
      .catch(() => {
        if (!controller.signal.aborted) setStreamersFailed(true);
      });
    return () => controller.abort();
  }, []);

  const handleVodUrlChange = useCallback((url: string) => {
    setVodUrl(url);
    setUrlError('');
  }, []);

  const handleLoadVideo = useCallback(() => {
    const trimmed = vodUrl.trim();
    if (!validateYoutubeUrl(trimmed)) {
      setUrlError('請輸入有效的 YouTube 網址');
      return false;
    }

    const nextVideoId = extractVideoId(trimmed);
    if (!nextVideoId) {
      setUrlError('無法解析影片 ID');
      return false;
    }

    editor.loadVideoSession(nextVideoId);
    setUrlError('');
    setVideoId(nextVideoId);
    pushRecentVideo(nextVideoId);
    return true;
  }, [editor.loadVideoSession, vodUrl]);

  // Back to the landing. What speaks of the video goes with it, an open question too (a list that is loading and its
  // note go by themselves once there is no video); the address and the chosen VTuber stay. While the browser refuses the
  // list it would be lost, so that is asked first; until a yes the whole workspace stays as it is.
  const handleLeaveVideo = useCallback(async () => {
    if (!editor.leaveVideoSession()) {
      if (!await confirm.ask(LEAVE_QUESTION)) return;
      editor.leaveVideoSession({ evenUnsaved: true });
    }
    confirm.answer(false);
    submission.leaveVideo();
    setActiveDialog(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setDuration(0);
    setVideoId(null);
  }, [editor.leaveVideoSession, confirm.ask, confirm.answer, submission.leaveVideo]);

  const handleTogglePlay = useCallback(() => {
    playerRef.current?.togglePlay();
  }, []);

  const handleSeekBackward = useCallback(() => {
    const current = playerRef.current?.getCurrentTime() ?? 0;
    playerRef.current?.seekTo(Math.max(0, current - 5));
  }, []);

  const handleSeekForward = useCallback(() => {
    const current = playerRef.current?.getCurrentTime() ?? 0;
    playerRef.current?.seekTo(current + 5);
  }, []);

  const handleShortcutKeyDown = useEffectEvent((event: KeyboardEvent) => {
    // With Ctrl, Cmd or Alt it is a key of the browser: Cmd+F finds.
    if (event.defaultPrevented || event.ctrlKey || event.metaKey || event.altKey || isPageCovered()) return;
    const key = shortcutKey(event);
    // What has the focus by now, not what the key was sent to: the VTuber picker gives it up as it hears the key.
    if (isFocusIn(TAKES_EVERY_KEY) || (key === ' ' && isFocusIn(TAKES_SPACE))) return;
    if (event.repeat && ONCE_A_PRESS.has(key)) {
      // Taken all the same: the browser would scroll the page for a held Space.
      event.preventDefault();
      return;
    }

    switch (key) {
      case 't': editor.setStart(); break;
      case 'm': editor.setEnd(); break;
      case 's': editor.seekToStart(); break;
      case 'e': editor.seekToEnd(); break;
      case 'n': editor.selectNext(); break;
      case 'p': editor.selectPrevious(); break;
      case 'a': editor.addSong(); break;
      case ' ': handleTogglePlay(); break;
      case 'ArrowLeft': handleSeekBackward(); break;
      case 'ArrowRight': handleSeekForward(); break;
      case 'f':
        if (editor.selectedIndex !== null && editor.fillingIndex === null) {
          void editor.fillDuration(editor.selectedIndex);
        }
        break;
      default: return;
    }
    event.preventDefault();
  });

  useEffect(() => {
    if (!videoId) return;
    window.addEventListener('keydown', handleShortcutKeyDown);
    return () => window.removeEventListener('keydown', handleShortcutKeyDown);
  }, [videoId]);

  // The player does not say that it jumped, or that it knows the length by now, so it is asked, playing or not. Only
  // whole seconds are kept, since nothing shows less: a paused player then changes nothing, a playing one changes the
  // page once a second.
  useEffect(() => {
    if (!videoId) return;
    const timer = setInterval(() => {
      const player = playerRef.current;
      if (!player) return;
      setCurrentTime(Math.floor(player.getCurrentTime()));
      setDuration(Math.floor(player.getDuration()));
    }, 250);
    return () => clearInterval(timer);
  }, [videoId]);

  return (
    <AuroraAppView
      streamer={{
        options: streamers,
        failed: streamersFailed,
        selected: selectedStreamer,
        onChange: setSelectedStreamer,
      }}
      video={{
        url: vodUrl,
        id: videoId,
        error: urlError,
        archived,
        onUrlChange: handleVodUrlChange,
        onLoad: handleLoadVideo,
        onLeave: handleLeaveVideo,
      }}
      player={{
        ref: playerRef,
        isPlaying,
        currentTime,
        duration,
        onStateChange: setIsPlaying,
        onTogglePlay: handleTogglePlay,
        onSeekBackward: handleSeekBackward,
        onSeekForward: handleSeekForward,
      }}
      editor={editor}
      dialogs={{
        active: activeDialog,
        open: setActiveDialog,
        close: () => setActiveDialog(null),
      }}
      submission={submission}
      currentList={currentList}
      confirm={confirm}
    />
  );
}
