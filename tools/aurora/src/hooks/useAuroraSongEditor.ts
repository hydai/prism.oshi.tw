import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import type { ParsedSong } from '../lib/parse';
import { fetchItunesDuration } from '../lib/itunes';
import type { AuroraSong } from '../components/SongListEditor';
import type { YouTubeEmbedHandle } from '../components/YouTubeEmbed';
import { createAsyncScope } from '../../../../lib/async-scope';
import { applyDuration } from '../lib/duration-update';

/**
 * The revision Nova gave with the list the editor was loaded from, and the streamer and video id it was loaded for.
 * The submission sends it as `base_revision` while those two still match, so Nova can refuse a correction made
 * against a list that changed since (409 `list_changed`). The key is the video id, not the URL text: that field can
 * change before a video is loaded.
 */
export interface LoadedListRevision {
  streamerSlug: string;
  videoId: string;
  revision: string;
}

// A video's session is its list and the revision of the list it was loaded from. The list keeps its record
// (`aurora:${videoId}`, the array of songs it has always been, so a session saved before revisions still loads), and the
// revision is saved beside it (`aurora:revision:${videoId}`, { streamerSlug, revision, list }) by the same save, where
// `list` is a digest of the very list record it was saved with. A session comes back with its revision only beside that
// list, so a restored list is never paired with a revision it was not saved with: not after a tab closed inside the
// save window, nor after a save cut short, nor when anything else rewrote the list (another tab, an older Aurora).
interface Session {
  songs: AuroraSong[];
  listRevision: LoadedListRevision | null;
}

// cyrb53, a 53-bit string hash: enough to tell one saved list from another.
function listDigest(text: string): string {
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < text.length; i += 1) {
    const code = text.charCodeAt(i);
    h1 = Math.imul(h1 ^ code, 2654435761);
    h2 = Math.imul(h2 ^ code, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

// A list revision as Nova gives one (publicListRevision): a SHA-256 digest in lowercase hex.
const LIST_REVISION = /^[0-9a-f]{64}$/;

// The revision saved with this very list, or none: a storage that cannot be read, a revision saved with another list,
// and a value that is not a revision all give none. A revision is 64 lowercase hex characters for a streamer with a
// name; a record that holds anything else (written by a later build, or edited by hand) is not sent to Nova to be
// refused, and its list comes back without it.
function loadListRevision(videoId: string, listRecord: string): LoadedListRevision | null {
  try {
    const raw = localStorage.getItem(`aurora:revision:${videoId}`);
    const saved: unknown = raw ? JSON.parse(raw) : null;
    if (!saved || typeof saved !== 'object') return null;
    const { streamerSlug, revision, list } = saved as Record<string, unknown>;
    if (typeof streamerSlug !== 'string' || streamerSlug === '') return null;
    if (typeof revision !== 'string' || !LIST_REVISION.test(revision)) return null;
    if (list !== listDigest(listRecord)) return null;
    return { streamerSlug, videoId, revision };
  } catch {
    return null;
  }
}

function loadSession(videoId: string): Session {
  let raw: string | null;
  let songs: AuroraSong[];
  try {
    raw = localStorage.getItem(`aurora:${videoId}`);
    songs = raw ? JSON.parse(raw) : [];
  } catch {
    return { songs: [], listRevision: null };
  }
  return { songs, listRevision: raw ? loadListRevision(videoId, raw) : null };
}

// One save writes the list and the revision that goes with it, and tells whether the browser took it. A storage that
// refuses keeps the session in memory only, revision included, and is never allowed to break an edit, a load or a
// submission.
function saveSession(videoId: string, session: Session): boolean {
  try {
    const listRecord = JSON.stringify(session.songs);
    localStorage.setItem(`aurora:${videoId}`, listRecord);
    const { listRevision } = session;
    if (listRevision) {
      localStorage.setItem(`aurora:revision:${videoId}`, JSON.stringify({
        streamerSlug: listRevision.streamerSlug,
        revision: listRevision.revision,
        list: listDigest(listRecord),
      }));
    } else {
      localStorage.removeItem(`aurora:revision:${videoId}`);
    }
    return true;
  } catch {
    // A full or blocked storage: a reload then finds what was saved before, or nothing.
    return false;
  }
}

export function useAuroraSongEditor(
  videoId: string | null,
  playerRef: RefObject<YouTubeEmbedHandle | null>,
  lookupDuration = fetchItunesDuration,
) {
  const [songs, setSongs] = useState<AuroraSong[]>([]);
  // The revision of the list the editor holds was loaded from: part of the session, so it lives for the session in
  // memory whatever the storage does, and is saved and restored with the list.
  const [listRevision, setListRevision] = useState<LoadedListRevision | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(null);
  const [fillingSongId, setFillingSongId] = useState<string | null>(null);
  const fillingIndex = fillingSongId === null ? null : songs.findIndex((song) => song.id === fillingSongId);
  const [scope] = useState(createAsyncScope);
  const [bulkFillStatus, setBulkFillStatus] = useState<string | null>(null);
  const pendingSaveRef = useRef<{ videoId: string; session: Session } | null>(null);
  // The session last saved, or loaded, for the video in the editor, and whether the browser has it.
  const [lastSave, setLastSave] = useState<{ session: Session; taken: boolean } | null>(null);
  const saveFailed = lastSave !== null && !lastSave.taken;
  const isSaved = lastSave !== null && lastSave.taken
    && lastSave.session.songs === songs && lastSave.session.listRevision === listRevision;
  // From leaving a video to loading the next: the emptied editor is no video's list.
  const [hasLeft, setHasLeft] = useState(false);
  const bulkFillStatusTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const clearBulkFillStatusTimer = useCallback(() => {
    if (bulkFillStatusTimerRef.current === null) return;
    clearTimeout(bulkFillStatusTimerRef.current);
    bulkFillStatusTimerRef.current = null;
  }, []);

  useEffect(() => clearBulkFillStatusTimer, [clearBulkFillStatusTimer]);
  useEffect(() => () => scope.invalidate(), [scope]);

  const cancelDurationLookup = useCallback(() => {
    scope.invalidate();
    clearBulkFillStatusTimer();
    setFillingSongId(null);
    setBulkFillStatus(null);
  }, [scope, clearBulkFillStatusTimer]);

  // Writes the save that waits, if one does, and tells whether the browser has the list then. A refused list waits on:
  // whatever comes to save next tries it again. A refused save without songs is dropped: the browser may hold a list
  // for the video all the same, one it could not read at the load or one another tab saved since, and tried again later
  // the save would empty it. For a list emptied with 清除 this only means that the old one comes back.
  const savePending = useCallback((): boolean => {
    const pendingSave = pendingSaveRef.current;
    if (!pendingSave) return true;
    const taken = saveSession(pendingSave.videoId, pendingSave.session);
    if (taken || pendingSave.session.songs.length === 0) pendingSaveRef.current = null;
    setLastSave({ session: pendingSave.session, taken });
    return taken;
  }, []);

  useEffect(() => {
    if (!videoId || hasLeft) return;
    pendingSaveRef.current = { videoId, session: { songs, listRevision } };
    const timer = setTimeout(savePending, 500);
    return () => clearTimeout(timer);
  }, [videoId, hasLeft, songs, listRevision, savePending]);

  useEffect(() => () => { savePending(); }, [savePending]);

  // The links of the top bar leave the page in this tab, and a phone may never bring a page back from the background:
  // what waits is written as the page goes. The page may also come back as it was, so nothing else changes.
  useEffect(() => {
    const saveWhenHidden = () => {
      if (document.visibilityState === 'hidden') savePending();
    };
    window.addEventListener('pagehide', savePending);
    document.addEventListener('visibilitychange', saveWhenHidden);
    return () => {
      window.removeEventListener('pagehide', savePending);
      document.removeEventListener('visibilitychange', saveWhenHidden);
    };
  }, [savePending]);

  // A list the browser refuses is lost with the page, so leaving asks first. pagehide is too late to ask: while a save
  // waits it is tried here, and only a refusal asks. Once the list is saved nothing listens, since a beforeunload
  // listener that stays can keep the page out of the back/forward cache.
  const wouldBeLost = songs.length > 0 && !isSaved;
  useEffect(() => {
    if (!wouldBeLost) return;
    const askUnlessSaved = (event: BeforeUnloadEvent) => {
      if (savePending()) return;
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', askUnlessSaved);
    return () => window.removeEventListener('beforeunload', askUnlessSaved);
  }, [wouldBeLost, savePending]);

  const updateSongs = useCallback((updater: (previous: AuroraSong[]) => AuroraSong[]) => {
    setSongs(updater);
  }, []);

  const loadVideoSession = useCallback((nextVideoId: string) => {
    cancelDurationLookup();
    savePending();

    const saved = loadSession(nextVideoId);
    setSongs(saved.songs);
    setSelectedIndex(saved.songs.length > 0 ? 0 : null);
    setListRevision(saved.listRevision);
    setLastSave({ session: saved, taken: true });
    setHasLeft(false);
  }, [cancelDurationLookup, savePending]);

  // Empties the editor, and tells whether it did: a list the browser does not have would be lost, so then nothing
  // changes, unless that is what the contributor wants (`evenUnsaved`). Without songs there is nothing to lose.
  const leaveVideoSession = useCallback(({ evenUnsaved = false } = {}): boolean => {
    if (!savePending() && songs.length > 0 && !evenUnsaved) return false;
    // A list that was given up waits no longer: saved later, it could take the place of a newer one.
    pendingSaveRef.current = null;
    cancelDurationLookup();

    setSongs([]);
    setSelectedIndex(null);
    setListRevision(null);
    setLastSave(null);
    setHasLeft(true);
    return true;
  }, [cancelDurationLookup, savePending, songs.length]);

  const addSong = useCallback(() => {
    const currentTime = playerRef.current?.getCurrentTime() ?? 0;
    const newSong: AuroraSong = {
      id: crypto.randomUUID(),
      name: '',
      artist: '',
      startSeconds: Math.floor(currentTime),
      endSeconds: null,
    };
    updateSongs((previous) => [...previous, newSong]);
    setSelectedIndex(songs.length);
  }, [playerRef, songs.length, updateSongs]);

  const updateSong = useCallback((index: number, patch: Partial<AuroraSong>) => {
    updateSongs((previous) => previous.map((song, songIndex) => (
      songIndex === index ? { ...song, ...patch } : song
    )));
  }, [updateSongs]);

  const deleteSong = useCallback((index: number) => {
    updateSongs((previous) => previous.filter((_, songIndex) => songIndex !== index));
    setSelectedIndex((previous) => {
      if (previous === null) return null;
      if (previous >= index && previous > 0) return previous - 1;
      return previous;
    });
  }, [updateSongs]);

  const moveSong = useCallback((index: number, direction: 'up' | 'down') => {
    updateSongs((previous) => {
      const target = direction === 'up' ? index - 1 : index + 1;
      if (target < 0 || target >= previous.length) return previous;
      const next = [...previous];
      [next[index], next[target]] = [next[target]!, next[index]!];
      return next;
    });
    setSelectedIndex((previous) => {
      if (previous === index) return direction === 'up' ? index - 1 : index + 1;
      return previous;
    });
  }, [updateSongs]);

  // A replace leaves the editor holding exactly the imported list, so the session takes the revision that list came
  // with: a loaded list's (useCurrentListLoader), or none for a pasted one. An append keeps the revision: the rows it
  // adds are edits of the list the editor holds.
  const importSongs = useCallback((parsed: ParsedSong[], mode: 'replace' | 'append', revision: LoadedListRevision | null = null) => {
    const importedSongs: AuroraSong[] = parsed.map((song) => ({
      id: crypto.randomUUID(),
      name: song.songName,
      artist: song.artist,
      startSeconds: song.startSeconds,
      endSeconds: song.endSeconds,
    }));

    if (mode === 'replace') {
      cancelDurationLookup();
      updateSongs(() => importedSongs);
      setSelectedIndex(importedSongs.length > 0 ? 0 : null);
      setListRevision(revision);
      return;
    }

    updateSongs((previous) => [...previous, ...importedSongs]);
    const lastIndex = songs.length + importedSongs.length - 1;
    setSelectedIndex(lastIndex >= 0 ? lastIndex : null);
  }, [songs.length, updateSongs, cancelDurationLookup]);

  // A load that found no list for this streamer and video: the session's revision, if it is theirs, could only be refused
  // now. Another streamer's revision of the video is left as it is.
  const forgetListRevision = useCallback((streamerSlug: string, forVideoId: string) => {
    setListRevision((kept) => (kept !== null && kept.streamerSlug === streamerSlug && kept.videoId === forVideoId ? null : kept));
  }, []);

  // 清除 empties the editor, so the revision of the list it was loaded from describes nothing any more: rows stamped by
  // hand afterwards are no correction of that list, and sent with its revision they would be refused (409) once the
  // archive changed, again after every reload. The session is saved without it, like the list.
  const clearSongs = useCallback(() => {
    cancelDurationLookup();
    updateSongs(() => []);
    setSelectedIndex(null);
    setListRevision(null);
  }, [updateSongs, cancelDurationLookup]);

  const seekTo = useCallback((seconds: number) => {
    playerRef.current?.seekTo(seconds);
  }, [playerRef]);

  const setStart = useCallback(() => {
    if (selectedIndex === null) return;
    const time = Math.floor(playerRef.current?.getCurrentTime() ?? 0);
    updateSong(selectedIndex, { startSeconds: time });
  }, [playerRef, selectedIndex, updateSong]);

  const setEnd = useCallback(() => {
    if (selectedIndex === null) return;
    const time = Math.floor(playerRef.current?.getCurrentTime() ?? 0);
    updateSong(selectedIndex, { endSeconds: time });
  }, [playerRef, selectedIndex, updateSong]);

  const seekToStart = useCallback(() => {
    if (selectedIndex === null || !songs[selectedIndex]) return;
    playerRef.current?.seekTo(songs[selectedIndex].startSeconds);
  }, [playerRef, selectedIndex, songs]);

  const seekToEnd = useCallback(() => {
    if (selectedIndex === null || !songs[selectedIndex]) return;
    const end = songs[selectedIndex].endSeconds;
    if (end !== null) playerRef.current?.seekTo(end);
  }, [playerRef, selectedIndex, songs]);

  const selectPrevious = useCallback(() => {
    if (songs.length === 0) return;
    setSelectedIndex((previous) => previous === null ? 0 : Math.max(previous - 1, 0));
  }, [songs.length]);

  const selectNext = useCallback(() => {
    if (songs.length === 0) return;
    setSelectedIndex((previous) => (
      previous === null ? 0 : Math.min(previous + 1, songs.length - 1)
    ));
  }, [songs.length]);

  const fillDuration = useCallback(async (index: number) => {
    const song = songs[index];
    if (!song || !song.name) return;
    const isCurrent = scope.capture();
    setFillingSongId(song.id);
    try {
      const { durationSec } = await lookupDuration(song.artist, song.name);
      if (isCurrent() && durationSec !== null) {
        updateSongs((previous) => isCurrent() ? applyDuration(previous, song, durationSec) : previous);
      }
    } finally {
      if (isCurrent()) setFillingSongId(null);
    }
  }, [songs, updateSongs, scope, lookupDuration]);

  const fillAllDurations = useCallback(async () => {
    const targets: { song: AuroraSong; index: number }[] = [];
    for (let index = 0; index < songs.length; index++) {
      const song = songs[index]!;
      if (song.name.trim() !== '') targets.push({ song, index });
    }
    if (targets.length === 0) return;
    clearBulkFillStatusTimer();
    // A single look-up may be out. It would end this one's 查詢中… as it comes back, and its song is among these.
    scope.invalidate();
    const isCurrent = scope.capture();

    let filled = 0;
    let noMatch = 0;
    for (let targetIndex = 0; targetIndex < targets.length; targetIndex++) {
      if (!isCurrent()) return;
      const { song } = targets[targetIndex]!;
      setFillingSongId(song.id);
      setBulkFillStatus(`填入中 ${targetIndex + 1}/${targets.length}...`);
      try {
        // The shared iTunes limiter is stateful; preserve its three-second request spacing.
        // react-doctor-disable-next-line react-doctor/async-await-in-loop
        const { durationSec } = await lookupDuration(song.artist, song.name);
        if (!isCurrent()) return;
        if (durationSec !== null) {
          updateSongs((previous) => isCurrent() ? applyDuration(previous, song, durationSec) : previous);
          filled++;
        } else {
          noMatch++;
        }
      } catch {
        noMatch++;
      }
    }
    if (!isCurrent()) return;
    setFillingSongId(null);
    setBulkFillStatus(`完成：${filled} 首填入，${noMatch} 首未找到`);
    bulkFillStatusTimerRef.current = setTimeout(() => {
      bulkFillStatusTimerRef.current = null;
      setBulkFillStatus(null);
    }, 5000);
  }, [songs, updateSongs, clearBulkFillStatusTimer, scope, lookupDuration]);

  return {
    songs,
    listRevision,
    selectedIndex,
    fillingIndex,
    bulkFillStatus,
    saveFailed,
    loadVideoSession,
    leaveVideoSession,
    addSong,
    updateSong,
    deleteSong,
    moveSong,
    importSongs,
    forgetListRevision,
    clearSongs,
    seekTo,
    setStart,
    setEnd,
    seekToStart,
    seekToEnd,
    selectPrevious,
    selectNext,
    fillDuration,
    fillAllDurations,
    selectSong: setSelectedIndex,
  };
}

export type AuroraSongEditorController = ReturnType<typeof useAuroraSongEditor>;
