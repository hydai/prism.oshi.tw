import { useCallback, useEffect, useRef, useState } from 'react';
import type { AuroraSong } from '../components/SongListEditor';
import type { LoadedListRevision } from './useAuroraSongEditor';
import { loadNovaVideoInfo, NOVA_ORIGIN, submitOutcome, type VideoInfo } from '../lib/nova';
import { TURNSTILE_SITE_KEY } from '../lib/origins';

interface UseNovaSubmissionOptions {
  selectedStreamer: string;
  /** The name of the selected VTuber. */
  vtuberName: string;
  songs: AuroraSong[];
  videoId: string | null;
  vodUrl: string;
  /** The revision of the list the editor was loaded from, as the editor keeps it with the video's session, or null. */
  loadedRevision: LoadedListRevision | null;
}

/** An answer that is not a receipt, or what a press that sent nothing is told. */
interface SubmitStatus {
  type: 'notice' | 'error';
  message: string;
  /** For a press without Turnstile's token: how many such presses there have been in a row. */
  asked?: number;
  /** For a press while no song has a name: how many of those. */
  nameless?: number;
  /**
   * For an answer to a submission: what was sent. It is named once the page shows another video or VTuber. The revision is
   * that of the list which the page held for it as the answer came, or of the one sent, if the page showed something else
   * by then: once a list of another revision has been loaded there, the answer is gone.
   */
  about?: { streamerSlug: string; videoId: string; vtuberName: string; videoName: string; baseRevision: string | undefined };
}

/** The revision of the editor's list, if that was loaded for this streamer and video: it goes with a submission. */
function revisionFor(loaded: LoadedListRevision | null, streamerSlug: string, videoId: string | null): string | undefined {
  return loaded !== null && loaded.streamerSlug === streamerSlug && loaded.videoId === videoId ? loaded.revision : undefined;
}

/** The status without the ask for Turnstile's check, once that has been made. */
const withoutAsk = (status: SubmitStatus | null) => (status?.asked === undefined ? status : null);

/** Nova's answer alone: what a press that sent nothing was told is of use only in the form. */
const novasAnswer = (status: SubmitStatus | null) => (status?.about === undefined ? null : status);

/** What was sent and taken. The receipt names it, whatever the page shows by the time the answer is in. */
export interface SubmitReceipt {
  id: string;
  correction: boolean;
  vtuberName: string;
  /** The video's title, or its ID when Nova gave none. */
  videoName: string;
  songCount: number;
}

const NO_VIDEO_INFO: VideoInfo = { title: null, date: null };

// Turnstile's script loads async (index.html), so a form that comes before it asks this often whether it is there.
const TURNSTILE_WAIT_MS = 100;
// The full widget is 300 px wide and the frame of the form takes 62 px of the window from it, so a window narrower than
// this has no place for it. The compact one is 150 px by 140 px.
const FULL_WIDGET_WINDOW = 362;

type TurnstileWindow = Window & {
  turnstile?: {
    render: (element: HTMLElement, options: Record<string, unknown>) => string;
    remove: (widgetId: string) => void;
    reset: (widgetId: string) => void;
  };
};

// A Turnstile token works once, and Nova verifies it before it looks at the video or compares the lists: after
// a submission that did not succeed it is spent (or, for a request with no answer, forgotten), and the widget
// issues no other until it is reset. A form that closed has removed its widget, so there is nothing to reset.
function resetTurnstileWidget(widgetId: string | null) {
  const turnstile = (window as TurnstileWindow).turnstile;
  if (!turnstile || !widgetId) return;
  try {
    turnstile.reset(widgetId);
  } catch {
    // The Turnstile script may have dropped the widget already.
  }
}

export function useNovaSubmission({
  selectedStreamer,
  vtuberName,
  songs,
  videoId,
  vodUrl,
  loadedRevision,
}: UseNovaSubmissionOptions) {
  const [status, setStatus] = useState<SubmitStatus | null>(null);
  const [receipt, setReceipt] = useState<SubmitReceipt | null>(null);
  const [submitting, setSubmitting] = useState(false);
  /** Whether the form is open; the receipt opens by itself. */
  const [isOpen, setIsOpen] = useState(false);
  // What Nova gives for the video, for the page to show. The date only starts streamDate, which the contributor edits.
  const [videoInfo, setVideoInfo] = useState(NO_VIDEO_INFO);
  const [streamDate, setStreamDate] = useState('');
  const [note, setNote] = useState('');
  const [turnstileToken, setTurnstileToken] = useState('');
  // Where the form has its widget drawn: it comes and goes with the form.
  const [turnstileSlot, setTurnstileSlot] = useState<HTMLDivElement | null>(null);
  const [compactWidget, setCompactWidget] = useState(false);
  const turnstileWidgetIdRef = useRef<string | null>(null);
  // A second press can come before the button is drawn as waiting.
  const sendingRef = useRef(false);
  // Which stay with a video this is: a success that comes after the video was left or changed leaves the date and the
  // note of the one that is there.
  const videoVisitRef = useRef(0);
  // What the page shows by the time an answer is in, with the revision that it holds there.
  const held = revisionFor(loadedRevision, selectedStreamer, videoId);
  const pageRef = useRef({ selectedStreamer, videoId, held });

  useEffect(() => {
    pageRef.current = { selectedStreamer, videoId, held };
  });

  useEffect(() => {
    videoVisitRef.current += 1;
  }, [videoId]);

  useEffect(() => {
    if (!videoId) return;
    const controller = new AbortController();
    setStreamDate('');
    const url = vodUrl || `https://youtube.com/watch?v=${videoId}`;
    loadNovaVideoInfo(url, controller.signal)
      .then((info) => {
        if (controller.signal.aborted) return;
        setVideoInfo(info);
        if (info.date) setStreamDate(info.date);
      })
      .catch(() => {});
    return () => {
      controller.abort();
      setVideoInfo(NO_VIDEO_INFO);
    };
  }, [videoId, vodUrl]);

  useEffect(() => {
    if (!isOpen || !turnstileSlot) return;
    const draw = () => {
      const turnstile = (window as TurnstileWindow).turnstile;
      if (!turnstile) return false;
      turnstileWidgetIdRef.current = turnstile.render(turnstileSlot, {
        sitekey: TURNSTILE_SITE_KEY,
        theme: document.documentElement.classList.contains('dark') ? 'dark' : 'light',
        ...(compactWidget && { size: 'compact' }),
        callback: (token: string) => {
          setTurnstileToken(token);
          setStatus(withoutAsk);
        },
        // A token lasts five minutes: one that ran out, or that a widget that failed leaves behind, is not sent.
        'expired-callback': () => setTurnstileToken(''),
        'error-callback': () => setTurnstileToken(''),
      });
      return true;
    };
    let wait: ReturnType<typeof setInterval> | undefined;
    if (!draw()) wait = setInterval(() => { if (draw()) clearInterval(wait); }, TURNSTILE_WAIT_MS);

    return () => {
      clearInterval(wait);
      const widgetId = turnstileWidgetIdRef.current;
      turnstileWidgetIdRef.current = null;
      if (widgetId) {
        try {
          (window as TurnstileWindow).turnstile?.remove(widgetId);
        } catch {
          // The Turnstile script may have dropped the widget already.
        }
      }
      setTurnstileToken('');
    };
  }, [isOpen, turnstileSlot, compactWidget]);

  // A press without a token brings the widget into view, which a short window may have scrolled away.
  useEffect(() => {
    if (status?.asked !== undefined) turnstileSlot?.scrollIntoView({ block: 'nearest' });
  }, [status, turnstileSlot]);

  // The form shows the answer to its own attempt: opening it must not show the last one's.
  const open = useCallback(() => {
    setStatus(null);
    // Chosen once for this form, by the shorter side of the window, so that the widget fits when a phone is turned.
    setCompactWidget(Math.min(window.innerWidth, window.innerHeight) < FULL_WIDGET_WINDOW);
    setIsOpen(true);
  }, []);

  // Nova's answer stays until the form opens again, the next press, 換一部影片 or a newer list, under the workspace head or
  // the landing's card. What was typed stays for the next form: this one may have been closed by mistake.
  const close = useCallback(() => {
    setIsOpen(false);
    setStatus(novasAnswer);
  }, []);

  const dismissReceipt = useCallback(() => setReceipt(null), []);

  // The open form, its note and Nova's last answer say nothing of the next video.
  const leaveVideo = useCallback(() => {
    close();
    setNote('');
    setStatus(null);
  }, [close]);

  const submit = useCallback(async () => {
    if (sendingRef.current || !selectedStreamer || songs.length === 0 || !videoId) return;
    // The button is not disabled for either: the press says what is missing, again each time. Rows with no name are left
    // out below, so without a named one there would be nothing to check for.
    if (songs.every((song) => song.name.trim() === '')) {
      setStatus((last) => ({ type: 'error', message: '沒有可以送出的歌曲，請先填寫歌名', nameless: (last?.nameless ?? 0) + 1 }));
      return;
    }
    if (!turnstileToken) {
      setStatus((last) => ({ type: 'error', message: '請完成人機驗證', asked: (last?.asked ?? 0) + 1 }));
      return;
    }

    sendingRef.current = true;
    setSubmitting(true);
    setStatus(null);
    const visit = videoVisitRef.current;
    const videoName = videoInfo.title ?? videoId;
    // The revision goes along only for the streamer and video the list was loaded for; otherwise the key is left out.
    // Nothing here forgets it: after a list_changed refusal the same list must be checked again, and after a success the
    // editor still holds the list it describes.
    const baseRevision = revisionFor(loadedRevision, selectedStreamer, videoId);
    const answer = (type: SubmitStatus['type'], message: string) => {
      // The page may hold another list by now. Nobody has read this yet, so only a list loaded from here on makes it old.
      // While the page shows something else, the list that it will hold on the way back is taken to be the one sent.
      const page = pageRef.current;
      const isHere = page.selectedStreamer === selectedStreamer && page.videoId === videoId;
      const about = { streamerSlug: selectedStreamer, videoId, vtuberName, videoName, baseRevision: isHere ? page.held : baseRevision };
      setStatus({ type, message, about });
    };
    let succeeded = false;

    try {
      const videoUrl = vodUrl || `https://youtube.com/watch?v=${videoId}`;
      const submittedSongs: Array<{
        song_title: string;
        original_artist: string;
        start_timestamp: number;
        end_timestamp: number | null;
      }> = [];
      // Nova refuses a list with a row that starts before the row above it, and the editor keeps its rows in the order
      // they were stamped or pasted in, so a song added at the bottom is one. The rows go in order of their start, a
      // copy sorted so the editor's own list is left as the curator arranged it; rows that start together keep their order.
      const inTimeOrder = [...songs].sort((a, b) => a.startSeconds - b.startSeconds);
      // The import ends each row where the next row starts, so a row with no name gives the end above it its start. That
      // row is left out below and no row sent starts there, so Nova would read the end as one the curator typed: a change
      // the curator never made. As Nova's route does when it drops such a row, a kept row whose end is the start of the
      // nameless row right below it, in the order the rows are sent, takes the next kept row's start instead, or none when
      // no kept row follows.
      let keptAt = -1;
      let refilled: (typeof submittedSongs)[number] | null = null;
      for (const [index, song] of inTimeOrder.entries()) {
        if (song.name.trim() === '') {
          const above = submittedSongs[submittedSongs.length - 1];
          if (above !== undefined && keptAt === index - 1 && above.end_timestamp === song.startSeconds) {
            above.end_timestamp = null;
            refilled = above;
          }
          continue;
        }
        if (refilled !== null) {
          refilled.end_timestamp = song.startSeconds;
          refilled = null;
        }
        submittedSongs.push({
          song_title: song.name,
          original_artist: song.artist,
          start_timestamp: song.startSeconds,
          end_timestamp: song.endSeconds,
        });
        keptAt = index;
      }

      // Nova's refusals explain themselves in the body, so it is read for every status; submitOutcome sorts on the status.
      // react-doctor-disable-next-line react-doctor/no-fetch-response-used-without-status-check
      const response = await fetch(`${NOVA_ORIGIN}/vod/api/submit`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          streamer_slug: selectedStreamer,
          video_url: videoUrl,
          songs: submittedSongs,
          turnstile_token: turnstileToken,
          stream_date: streamDate || undefined,
          submitter_note: note || undefined,
          base_revision: baseRevision,
        }),
      });
      const data: unknown = await response.json();

      const outcome = submitOutcome(response.status, data);
      if (outcome.type === 'receipt') {
        succeeded = true;
        setIsOpen(false);
        setReceipt({
          id: outcome.id,
          correction: outcome.correction,
          vtuberName,
          videoName,
          songCount: submittedSongs.length,
        });
        // The date and the note went with the submission. Another video has its own.
        if (videoVisitRef.current === visit) {
          setStreamDate('');
          setNote('');
        }
      } else {
        answer(outcome.type, outcome.message);
      }
    } catch {
      answer('error', '網路錯誤，請檢查連線後再試');
    } finally {
      sendingRef.current = false;
      setSubmitting(false);
      setTurnstileToken('');
      // The form stays open on a refusal: ask Turnstile for another token for the next press.
      if (!succeeded) resetTurnstileWidget(turnstileWidgetIdRef.current);
    }
  }, [loadedRevision, note, selectedStreamer, songs, streamDate, turnstileToken, videoId, videoInfo.title, vodUrl, vtuberName]);

  // What an answer is about is said once the page shows something else, and no longer once it shows that again. There,
  // an answer says nothing of what is on the page once another list has been loaded, and goes for good: it would ask for
  // that list again as soon as the editor is emptied. It goes while rendering, so that nobody sees it beside the list.
  // That a load found none, or that the editor was emptied, does not take back what Nova said.
  const about = status?.about;
  const elsewhere = about !== undefined && (about.streamerSlug !== selectedStreamer || about.videoId !== videoId);
  if (about !== undefined && !elsewhere && held !== undefined && held !== about.baseRevision) setStatus(null);

  return {
    status: status ? {
      type: status.type,
      message: elsewhere ? `${about.vtuberName} · ${about.videoName}：${status.message}` : status.message,
      ...(status.asked !== undefined && { asked: status.asked }),
      ...(status.nameless !== undefined && { nameless: status.nameless }),
    } : null,
    receipt,
    submitting,
    isOpen,
    videoTitle: videoInfo.title,
    videoDate: videoInfo.date,
    streamDate,
    note,
    turnstileToken,
    turnstileContainerRef: setTurnstileSlot,
    /** Whether the widget, and the room for it, is the compact one. */
    compactWidget,
    setStreamDate,
    setNote,
    open,
    close,
    dismissReceipt,
    leaveVideo,
    submit,
  };
}

export type NovaSubmissionController = ReturnType<typeof useNovaSubmission>;
