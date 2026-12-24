import { useCallback, useEffect, useEffectEvent, useRef, useState } from 'react';
import AuroraAppView from './components/AuroraAppView';
import type { YouTubeEmbedHandle } from './components/YouTubeEmbed';
import { useArchivedCheck } from './hooks/useArchivedCheck';
import { useAuroraSongEditor } from './hooks/useAuroraSongEditor';
import { useCurrentListLoader } from './hooks/useCurrentListLoader';
import { useNovaSubmission } from './hooks/useNovaSubmission';
import { loadNovaStreamers, type StreamerOption } from './lib/nova';
import { pushRecentVideo } from './lib/recent';
import { extractVideoId, validateYoutubeUrl } from './lib/utils';

const SHORTCUT_INTERACTIVE_SELECTOR =
  'input, textarea, select, button, a[href], [role="button"], [role="slider"], [contenteditable="true"]';

function isInteractiveShortcutTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest(SHORTCUT_INTERACTIVE_SELECTOR) !== null;
}

export function App() {
  const [streamers, setStreamers] = useState<StreamerOption[]>([]);
  const [streamersFailed, setStreamersFailed] = useState(false);
  const [selectedStreamer, setSelectedStreamer] = useState('');
  const [vodUrl, setVodUrl] = useState('');
  const [videoId, setVideoId] = useState<string | null>(null);
  const [urlError, setUrlError] = useState('');
  const [activeDialog, setActiveDialog] = useState<'import' | 'export' | null>(null);
  const [showShortcuts, setShowShortcuts] = useState(false);
  const [isPlaying, setIsPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const playerRef = useRef<YouTubeEmbedHandle>(null);

  const videoUrl = videoId ? vodUrl || `https://youtube.com/watch?v=${videoId}` : '';

  const editor = useAuroraSongEditor(videoId, playerRef);
  const submission = useNovaSubmission({
    selectedStreamer,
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

  // Back to the landing. What speaks of the video goes with it (a list that is loading and its note go by themselves
  // once there is no video); the address and the chosen VTuber stay. While the browser refuses the list the editor
  // keeps it, so the whole workspace stays as it is, and its head says why.
  const handleLeaveVideo = useCallback(() => {
    if (!editor.leaveVideoSession()) return;
    submission.leaveVideo();
    setActiveDialog(null);
    setIsPlaying(false);
    setCurrentTime(0);
    setVideoId(null);
  }, [editor.leaveVideoSession, submission.leaveVideo]);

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
    if (event.defaultPrevented || isInteractiveShortcutTarget(event.target)) return;

    switch (event.key) {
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

  useEffect(() => {
    if (!isPlaying) return;
    const timer = setInterval(() => {
      const nextTime = playerRef.current?.getCurrentTime();
      if (nextTime !== undefined) setCurrentTime(nextTime);
    }, 250);
    return () => clearInterval(timer);
  }, [isPlaying]);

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
        onStateChange: setIsPlaying,
        onTogglePlay: handleTogglePlay,
        onSeekBackward: handleSeekBackward,
        onSeekForward: handleSeekForward,
      }}
      editor={editor}
      shortcuts={{
        visible: showShortcuts,
        onToggle: () => setShowShortcuts((visible) => !visible),
      }}
      dialogs={{
        active: activeDialog,
        open: setActiveDialog,
        close: () => setActiveDialog(null),
      }}
      submission={submission}
      currentList={currentList}
    />
  );
}
