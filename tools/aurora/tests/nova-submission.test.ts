import assert from 'node:assert/strict';
import { createElement, useEffect, act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useNovaSubmission } from '../src/hooks/useNovaSubmission';
import type { LoadedListRevision } from '../src/hooks/useAuroraSongEditor';
import type { AuroraSong } from '../src/components/SongListEditor';

const NO_CHANGES = '與目前歌單相同，沒有需要修正的地方';
const NETWORK_ERROR = '網路錯誤，請檢查連線後再試';
const NOT_VERIFIED = '請完成人機驗證';
const NONE_NAMED = '沒有可以送出的歌曲，請先填寫歌名';
const FAILED = '提交失敗，請稍後再試';
const LIST_CHANGED = '目前歌單在你載入之後更新過了。請按「載入目前歌單」重新載入（會取代編輯器裡的內容），再修正一次。';

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

// The Turnstile script is stubbed. It numbers the widgets the hook renders and records what the hook asks of
// them; a token exists only when a test says Turnstile issued one, through the callback the hook registered.
interface Widget {
  id: string;
  issueToken: (token: string) => void;
  options: Record<string, unknown>;
}
const widgets: Widget[] = [];
const resets: string[] = [];
const removes: string[] = [];
let resetThrows = false;
Object.defineProperty(win, 'turnstile', {
  configurable: true,
  writable: true,
  value: {
    render: (_element: unknown, options: { callback: (token: string) => void }) => {
      const id = `widget-${widgets.length + 1}`;
      widgets.push({ id, issueToken: options.callback, options });
      return id;
    },
    remove: (id: string) => { removes.push(id); },
    reset: (id: string) => {
      if (resetThrows) throw new Error('the widget is gone');
      resets.push(id);
    },
  },
});

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}
// Nova's video-info lookup answers by itself until the tests at the end say otherwise; each test says how
// /vod/api/submit answers.
let videoInfo: (signal: AbortSignal) => Promise<Response> = async () => json({ date: '2026-09-25' });
const submitted: Array<{ url: string; body: Record<string, unknown> }> = [];
let answer: () => Promise<Response> = async () => json({ error: 'unset' }, 500);
Object.defineProperty(globalThis, 'fetch', {
  configurable: true,
  writable: true,
  value: async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url.startsWith('https://nova.oshi.tw/vod/api/video-info')) return videoInfo(init?.signal as AbortSignal);
    submitted.push({ url, body: JSON.parse(String(init?.body)) });
    return answer();
  },
});

/** What was scrolled into view, and how. */
const scrolled: Array<[element: unknown, options: unknown]> = [];
win.HTMLElement.prototype.scrollIntoView = function (this: unknown, options?: unknown) {
  scrolled.push([this, options]);
} as typeof win.HTMLElement.prototype.scrollIntoView;

// No answer goes away by itself: a timer of a second or more would be how one did, and is counted.
const longTimers: number[] = [];
const { setTimeout: schedule } = globalThis;
globalThis.setTimeout = ((run: () => void, delay?: number) => {
  if (delay !== undefined && delay >= 1000) longTimers.push(delay);
  return schedule(run, delay);
}) as typeof setTimeout;

const songs: AuroraSong[] = [{ id: 'a', name: 'Song A', artist: 'Artist A', startSeconds: 60, endSeconds: 270 }];
interface ProbeProps {
  selectedStreamer: string;
  videoId: string | null;
  loadedRevision: LoadedListRevision | null;
  songs: AuroraSong[];
}
let probeProps: ProbeProps = { selectedStreamer: 'mizuki', videoId: 'x', loadedRevision: null, songs };
let submission!: ReturnType<typeof useNovaSubmission>;
/** The message that each commit had to show. */
const said: Array<string | undefined> = [];
const NAMES: Record<string, string> = { mizuki: 'Mizuki', gabu: 'Gabu' };
function Probe(props: ProbeProps) {
  const value = useNovaSubmission({ ...props, vtuberName: NAMES[props.selectedStreamer]!, vodUrl: 'https://youtu.be/x' });
  useEffect(() => {
    submission = value;
    said.push(value.status?.message);
  });
  return createElement('div', { ref: value.turnstileContainerRef });
}

const container = win.document.createElement('div') as unknown as HTMLElement;
const root = createRoot(container);
async function render(next: Partial<ProbeProps> = {}) {
  probeProps = { ...probeProps, ...next };
  await act(async () => root.render(createElement(Probe, probeProps)));
}
await render();
// Let the video-date lookup land before any test types a date of its own.
await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
assert.equal(submission.streamDate, '2026-09-25');

async function openModal(token: string) {
  await act(async () => submission.open());
  await act(async () => widgets[widgets.length - 1]!.issueToken(token));
}
async function submit(next: () => Promise<Response>) {
  answer = next;
  await act(async () => { await submission.submit(); });
}

// Nova verifies the Turnstile token before it compares the lists, so a no_changes answer has spent it.
// The modal stays open with the answer and what was typed, and Turnstile is asked for a fresh token.
await openModal('token-1');
assert.equal(widgets.length, 1);
await act(async () => {
  submission.setNote('the second song was off by a minute');
  submission.setStreamDate('2026-10-01');
});
await submit(async () => json({ error: 'no_changes' }, 422));
assert.equal(submitted[0]!.url, 'https://nova.oshi.tw/vod/api/submit');
assert.equal(submitted[0]!.body.turnstile_token, 'token-1');
assert.deepEqual(resets, ['widget-1'], 'the spent widget is reset');
assert.equal(submission.turnstileToken, '', 'the spent token is forgotten');
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES }, 'a notice, not an error');
assert.equal(submission.isOpen, true, 'the modal stays open to show the answer');
assert.equal(submission.submitting, false);
assert.equal(submission.note, 'the second song was off by a minute');
assert.equal(submission.streamDate, '2026-10-01');

// The fresh token comes back through the same widget, and the same modal submits again with it.
await act(async () => widgets[0]!.issueToken('token-2'));
assert.equal(submission.turnstileToken, 'token-2');
await submit(async () => json({ id: 'vod-00000007', kind: 'correction' }, 201));
assert.equal(submitted[1]!.body.turnstile_token, 'token-2');
assert.equal(submitted[1]!.body.submitter_note, 'the second song was off by a minute');
assert.equal(submitted[1]!.body.stream_date, '2026-10-01');
assert.equal(submission.status, null, 'a submission that is in says nothing but its receipt');
// The receipt keeps what was sent, named by the video's ID while there is no title.
assert.deepEqual(submission.receipt, { id: 'vod-00000007', correction: true, vtuberName: 'Mizuki', videoName: 'x', songCount: 1 });
assert.equal(submission.isOpen, false);
assert.equal(submission.note, '');
assert.equal(submission.streamDate, '');
assert.deepEqual(resets, ['widget-1'], 'a success closes the form, which removes its widget instead of resetting it');
assert.deepEqual(removes, ['widget-1']);
await act(async () => submission.dismissReceipt());
assert.equal(submission.receipt, null);

// A new attempt starts without the last answer. Any other refusal is the same dead end, so it resets too:
// here Nova's own words tell the contributor to retry.
await openModal('token-3');
assert.equal(submission.status, null, 'opening the modal does not show the last attempt\'s answer');
await submit(async () => json({ error: '人機驗證失敗，請重試' }, 403));
assert.deepEqual(submission.status, { type: 'error', message: '人機驗證失敗，請重試' });
assert.deepEqual(resets, ['widget-1', 'widget-2']);
assert.equal(submission.turnstileToken, '');
assert.equal(submission.isOpen, true);

// A request that never got an answer forgets the token just the same, so it resets as well.
await act(async () => widgets[1]!.issueToken('token-4'));
await submit(async () => { throw new TypeError('Failed to fetch'); });
assert.deepEqual(submission.status, { type: 'error', message: NETWORK_ERROR });
assert.deepEqual(resets, ['widget-1', 'widget-2', 'widget-2']);
assert.equal(submission.turnstileToken, '');
assert.equal(submission.isOpen, true);

// A widget the Turnstile script already dropped makes reset throw: the submission still settles.
await act(async () => widgets[1]!.issueToken('token-5'));
resetThrows = true;
await submit(async () => json({ error: 'no_changes' }, 422));
resetThrows = false;
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES });
assert.equal(submission.submitting, false);
assert.equal(submission.isOpen, true);

// Closing the modal while the request is in flight removes the widget; the answer then has no widget to
// reset and lands under the toolbar.
await act(async () => widgets[1]!.issueToken('token-6'));
let release!: (response: Response) => void;
answer = () => new Promise<Response>((resolve) => { release = resolve; });
let pending!: Promise<void>;
await act(async () => { pending = submission.submit(); });
await act(async () => submission.close());
assert.equal(submission.isOpen, false);
assert.deepEqual(removes, ['widget-1', 'widget-2']);
const resetsBefore = resets.length;
await act(async () => {
  release(json({ error: 'no_changes' }, 422));
  await pending;
});
assert.equal(resets.length, resetsBefore, 'a widget that is gone is not reset');
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES });
assert.equal(submission.isOpen, false);

await act(async () => submission.open());
assert.equal(submission.status, null, 'and the next modal starts clean');

// --- The revision of the list the editor was loaded from ---------------------------------------------------------
// It goes along as base_revision only for the streamer and video id it was loaded for. Nova answers 409
// list_changed when that list changed since; the revision stays, so a resubmit is checked again, and a success
// keeps it too, for the editor keeps its list.
const REVISION = 'a'.repeat(64);
const lastBody = () => submitted[submitted.length - 1]!.body;
async function submitWithToken(token: string, next: () => Promise<Response>) {
  await act(async () => widgets[widgets.length - 1]!.issueToken(token));
  await submit(next);
}
assert.equal('base_revision' in lastBody(), false, 'nothing was loaded: no base_revision');
await render({ loadedRevision: { streamerSlug: 'mizuki', videoId: 'x', revision: REVISION } });
const resetsBeforeRevision = resets.length;
await submitWithToken('token-r1', async () => json({ error: 'list_changed' }, 409));
assert.equal(lastBody().base_revision, REVISION);
assert.deepEqual(submission.status, { type: 'error', message: LIST_CHANGED });
assert.equal(submission.isOpen, true, 'the modal stays open to say why');
assert.equal(resets.length, resetsBeforeRevision + 1, 'and Turnstile is asked for a fresh token');
await submitWithToken('token-r2', async () => json({ id: 'vod-00000008', kind: 'correction' }, 201));
assert.equal(lastBody().base_revision, REVISION, 'a resubmit after list_changed still carries it');
assert.equal(submission.isOpen, false);
await act(async () => submission.dismissReceipt());
await openModal('token-r3');
await submit(async () => json({ error: 'no_changes' }, 422));
assert.equal(lastBody().base_revision, REVISION, 'so does the next one after a success');

// Under another streamer or another video it is not sent; back on its own, it is.
await render({ selectedStreamer: 'gabu' });
await submitWithToken('token-r4', async () => json({ error: 'no_changes' }, 422));
assert.equal(lastBody().streamer_slug, 'gabu');
assert.equal('base_revision' in lastBody(), false, 'another streamer');
await render({ selectedStreamer: 'mizuki', videoId: 'y' });
await submitWithToken('token-r5', async () => json({ error: 'no_changes' }, 422));
assert.equal('base_revision' in lastBody(), false, 'another video id');
await render({ videoId: 'x' });
await submitWithToken('token-r6', async () => json({ error: 'no_changes' }, 422));
assert.equal(lastBody().base_revision, REVISION, 'its own streamer and video again');
await render({ loadedRevision: null });
await submitWithToken('token-r7', async () => json({ error: 'no_changes' }, 422));
assert.equal('base_revision' in lastBody(), false, 'no revision kept, none sent');

// --- A list that is not there any more ---------------------------------------------------------------------------------
// The answer is about the list that was sent, and stands while the page holds no other one that was loaded for that VTuber
// and video: neither a load that finds none nor an editor that is emptied, or takes a pasted list, answers anything.
const NEWER = 'b'.repeat(64);
const loaded = (revision: string, streamerSlug = 'mizuki') => ({ streamerSlug, videoId: 'x', revision });
const changedList = { type: 'error', message: LIST_CHANGED };
const namedElsewhere = { type: 'error', message: `Mizuki · x：${LIST_CHANGED}` };
await render({ loadedRevision: loaded(REVISION) });
await submitWithToken('token-s1', async () => json({ error: 'list_changed' }, 409));
assert.deepEqual(submission.status, changedList);
await render({ loadedRevision: null });
assert.deepEqual(submission.status, changedList, 'with no list loaded there it is still to be read');
await render({ selectedStreamer: 'gabu' });
assert.deepEqual(submission.status, namedElsewhere, 'under another VTuber it stands, named');
await render({ selectedStreamer: 'mizuki', videoId: 'y' });
assert.deepEqual(submission.status, namedElsewhere, 'and on another video');
await render({ videoId: null });
assert.deepEqual(submission.status, namedElsewhere, 'and on the landing');
await render({ videoId: 'x', loadedRevision: loaded(REVISION) });
assert.deepEqual(submission.status, changedList, 'the list that was sent, again');

// Once another one has been loaded there, the answer says nothing of what is there any more. It goes at once and for
// good, whatever becomes of that list, and elsewhere too.
said.length = 0;
await render({ loadedRevision: loaded(NEWER) });
assert.deepEqual([submission.status, said], [null, [undefined]], 'it has been loaded again');
for (const [where, next] of [
  ['with no list loaded there', { loadedRevision: null }],
  ['with the list that was sent', { loadedRevision: loaded(REVISION) }],
  ['under another VTuber', { selectedStreamer: 'gabu' }],
  ['on another video', { selectedStreamer: 'mizuki', videoId: 'y' }],
  ['on the landing', { videoId: null }],
] as Array<[string, Partial<ProbeProps>]>) {
  await render(next);
  assert.equal(submission.status, null, `it does not come back ${where}`);
}

// Sent with no revision, one that is loaded is another. What is kept for another VTuber did not go along.
await render({ videoId: 'x', loadedRevision: loaded(REVISION, 'gabu') });
await submitWithToken('token-s2', async () => json({ error: 'no_changes' }, 422));
assert.equal('base_revision' in lastBody(), false);
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES });
await render({ loadedRevision: loaded(NEWER) });
assert.equal(submission.status, null, 'a list was loaded');
await render({ loadedRevision: null });
assert.equal(submission.status, null, 'and it is gone for good');

// --- The rows go in time order -----------------------------------------------------------------------------------------
// Nova refuses a list with a row that starts before the row above it, and the editor keeps its rows in the order they
// were stamped or pasted in, so a song added at the bottom is submitted below the rows it comes before. The submission
// sorts a copy of the editor's rows by start; rows that start together keep the editor's order, a nameless row is still
// left out, and the editor's own list is not touched.
const songA: AuroraSong = { id: 'a', name: 'Song A', artist: 'Artist A', startSeconds: 100, endSeconds: 200 };
const songB: AuroraSong = { id: 'b', name: 'Song B', artist: 'Artist B', startSeconds: 300, endSeconds: 400 };
const sent = (song: AuroraSong) => ({ song_title: song.name, original_artist: song.artist, start_timestamp: song.startSeconds, end_timestamp: song.endSeconds });
const editorRows = [songB, songA];
await render({ songs: editorRows });
await submitWithToken('token-o1', async () => json({ error: 'no_changes' }, 422));
assert.deepEqual(lastBody().songs, [sent(songA), sent(songB)], 'a row typed below a later one is submitted above it');
assert.deepEqual(editorRows, [songB, songA], 'the editor keeps its own order');

const songZ: AuroraSong = { id: 'z', name: 'Song Z', artist: 'Artist Z', startSeconds: 100, endSeconds: 150 };
const nameless: AuroraSong = { id: 'n', name: '  ', artist: '', startSeconds: 50, endSeconds: 60 };
await render({ songs: [songB, songZ, nameless, songA] });
await submitWithToken('token-o2', async () => json({ error: 'no_changes' }, 422));
assert.deepEqual(lastBody().songs, [sent(songZ), sent(songA), sent(songB)], 'rows that start together stay as the editor has them');

// --- The end a nameless row filled ---------------------------------------------------------------------------------------
// A row with no name is left out of the submission, but the import ends the row above it where it starts, and Nova reads
// an end as the parsers' fill only where the next row it is sent starts: with the nameless row gone, that end would read
// as typed (r3 #8). Nova's route re-fills such an end when it drops the row (R3-5), and so does the submission, in the order
// the rows are sent: a kept row whose end is the start of the nameless row right below it takes the next kept row's
// start instead, or none when no kept row follows. The editor's own rows are not touched.
const row = (id: string, name: string, start: number, end: number | null): AuroraSong => ({ id, name, artist: 'X', startSeconds: start, endSeconds: end });
const sentWith = (song: AuroraSong, end: number | null = song.endSeconds) => ({ ...sent(song), end_timestamp: end });
async function rowsSent(token: string, editor: AuroraSong[]) {
  await render({ songs: editor });
  await submitWithToken(token, async () => json({ error: 'no_changes' }, 422));
  return lastBody().songs;
}

const filledA = row('a', 'A', 100, 250);
const blankAt250 = row('n', '  ', 250, 300);
const startOnlyB = row('b', 'B', 300, null);
const filledEditor = [filledA, blankAt250, startOnlyB];
const filledBefore = structuredClone(filledEditor);
assert.deepEqual(await rowsSent('token-f1', filledEditor), [sentWith(filledA, 300), sentWith(startOnlyB)], 'A 100-250 takes B\'s start, and the nameless row is not sent');
assert.deepEqual(filledEditor, filledBefore, 'the editor keeps its own rows and ends');

// The rows are read in the order they are sent, not the editor's.
assert.deepEqual(await rowsSent('token-f2', [startOnlyB, filledA, blankAt250]), [sentWith(filledA, 300), sentWith(startOnlyB)], 'in time order');
// No kept row follows: the end is none.
assert.deepEqual(await rowsSent('token-f3', [filledA, row('n', '', 250, null)]), [sentWith(filledA, null)], 'a nameless row last');
// An end that is not the nameless row's start is the curator's, and a row with no end has none to give back.
const typedA = row('a', 'A', 100, 230);
assert.deepEqual(await rowsSent('token-f4', [typedA, blankAt250, startOnlyB]), [sentWith(typedA), sentWith(startOnlyB)], 'a typed end stays');
const openA = row('a', 'A', 100, null);
assert.deepEqual(await rowsSent('token-f5', [openA, blankAt250, startOnlyB]), [sentWith(openA), sentWith(startOnlyB)], 'a missing end stays missing');
// Two nameless rows in a row: the one right below the kept row is the one that counts.
const firstNameless = row('n1', '', 250, 270);
const secondNameless = row('n2', ' ', 270, 300);
assert.deepEqual(await rowsSent('token-f6', [filledA, firstNameless, secondNameless, startOnlyB]), [sentWith(filledA, 300), sentWith(startOnlyB)], 'across two nameless rows');
const endsAtSecond = row('a', 'A', 100, 270);
assert.deepEqual(await rowsSent('token-f7', [endsAtSecond, firstNameless, secondNameless, startOnlyB]), [sentWith(endsAtSecond), sentWith(startOnlyB)], 'an end at the second nameless row\'s start is the curator\'s');

// --- The video is left ---------------------------------------------------------------------------------------------------
// Its dialog goes with it, and so does Nova's last answer: neither says anything of the next video.
await act(async () => submission.close());
await openModal('token-l1');
await act(async () => submission.setNote('about this video'));
await submit(async () => json({ error: 'no_changes' }, 422));
assert.deepEqual([submission.isOpen, submission.status?.message], [true, NO_CHANGES]);
await act(async () => submission.leaveVideo());
assert.deepEqual([submission.isOpen, submission.status, submission.note, submission.turnstileToken], [false, null, '', '']);

// --- What Nova gives for the video ---------------------------------------------------------------------------------------
// The page shows the video's title and date. Both are null until Nova answers for that very video, also when the
// answer for the last one comes late. streamDate, which the contributor edits in the dialog, starts from the date.
interface InfoRequest { signal: AbortSignal; answer: (body: unknown, status?: number) => Promise<void> }
const infoRequests: InfoRequest[] = [];
// This lookup goes on after its signal has aborted, unlike the real one, to show that a late answer is dropped.
videoInfo = (signal) => new Promise((resolve) => {
  infoRequests.push({ signal, answer: (body, status) => act(async () => resolve(json(body, status))) });
});
const shown = () => [submission.videoTitle, submission.videoDate, submission.streamDate];

await render({ videoId: 'first' });
assert.deepEqual(shown(), [null, null, ''], 'nothing before the answer');
await infoRequests[0]!.answer({ title: '【歌回】第一場', date: '2026-01-12' });
assert.deepEqual(shown(), ['【歌回】第一場', '2026-01-12', '2026-01-12']);
await act(async () => submission.setStreamDate('2026-01-13'));
assert.deepEqual(shown(), ['【歌回】第一場', '2026-01-12', '2026-01-13'], "the contributor's date is not the video's");

await render({ videoId: 'second' });
assert.deepEqual(shown(), [null, null, ''], 'another video has none of it');
await render({ videoId: 'third' });
assert.equal(infoRequests[1]!.signal.aborted, true);
await infoRequests[1]!.answer({ title: '第二場', date: '2026-02-02' });
assert.deepEqual(shown(), [null, null, ''], "the second video's late answer is not the third's");
await infoRequests[2]!.answer({ title: '第三場', date: '' });
assert.deepEqual(shown(), ['第三場', null, ''], 'a title without a date');

await render({ videoId: null });
assert.deepEqual(shown().slice(0, 2), [null, null], 'and with no video there is nothing to show');
await render({ videoId: 'fourth' });
await infoRequests[3]!.answer({ error: 'Failed to fetch video info' }, 502);
assert.deepEqual(shown(), [null, null, ''], 'nor after a failure');

// --- A press without Turnstile's token -----------------------------------------------------------------------------------
// The button is never disabled: a press says what is missing and brings the widget into view, and sends nothing.
videoInfo = async () => json({ title: '第一場', date: '2026-01-01' });
await render({ videoId: 'x', selectedStreamer: 'mizuki', loadedRevision: null, songs });
await act(async () => submission.open());
const sentSoFar = submitted.length;
const resetsSoFar = resets.length;
scrolled.length = 0;
await act(async () => { await submission.submit(); });
assert.deepEqual(submission.status, { type: 'error', message: NOT_VERIFIED, asked: 1 });
assert.ok(scrolled.length === 1 && scrolled[0]![0] === container.firstElementChild, "the widget's slot is brought into view");
assert.deepEqual(scrolled[0]![1], { block: 'nearest' }, 'no further than needed');
await act(async () => { await submission.submit(); });
assert.equal(submission.status?.asked, 2, 'asked for again, it is said again');
assert.equal(scrolled.length, 2);
assert.deepEqual([submitted.length, resets.length], [sentSoFar, resetsSoFar], 'and nothing is sent');

// --- A press while no song has a name ------------------------------------------------------------------------------------
// Rows without a name are left out, so there is nothing to send: said before the check is asked for, which would not help.
await render({ songs: [nameless, row('n2', '', 300, null)] });
scrolled.length = 0;
await act(async () => { await submission.submit(); });
assert.deepEqual(submission.status, { type: 'error', message: NONE_NAMED, nameless: 1 });
await act(async () => widgets[widgets.length - 1]!.issueToken('token-n1'));
assert.deepEqual(submission.status, { type: 'error', message: NONE_NAMED, nameless: 1 }, 'a token does not answer it');
await act(async () => { await submission.submit(); });
assert.deepEqual(submission.status, { type: 'error', message: NONE_NAMED, nameless: 2 }, 'pressed again, it is said again');
assert.deepEqual([scrolled.length, submitted.length, resets.length], [0, sentSoFar, resetsSoFar], 'the widget stays where it is, and nothing is sent');
assert.equal(submission.turnstileToken, 'token-n1', 'nor is the token spent');
await act(async () => submission.close());
assert.equal(submission.status, null, 'it goes with the form');
await render({ songs });
await act(async () => submission.open());

// --- Two presses before the button is drawn as waiting -------------------------------------------------------------------
async function sendAndWait(token: string) {
  await act(async () => widgets[widgets.length - 1]!.issueToken(token));
  let release!: (response: Response) => void;
  let fail!: (error: Error) => void;
  answer = () => new Promise<Response>((resolve, reject) => { release = resolve; fail = reject; });
  let sending!: Promise<void>;
  await act(async () => { sending = submission.submit(); });
  return {
    release: (response: Response) => act(async () => { release(response); await sending; }),
    fail: () => act(async () => { fail(new TypeError('Failed to fetch')); await sending; }),
  };
}
await act(async () => widgets[widgets.length - 1]!.issueToken('token-d1'));
let releaseTwice!: (response: Response) => void;
answer = () => new Promise<Response>((resolve) => { releaseTwice = resolve; });
let pressedTwice!: Promise<unknown>;
await act(async () => { pressedTwice = Promise.all([submission.submit(), submission.submit()]); });
assert.equal(submitted.length, sentSoFar + 1, 'two presses in one tick send once');
await act(async () => { await submission.submit(); });
assert.equal(submitted.length, sentSoFar + 1, 'and a press while it is out sends nothing');
await act(async () => { releaseTwice(json({ error: 'no_changes' }, 422)); await pressedTwice; });
await submitWithToken('token-d2', async () => json({ error: 'no_changes' }, 422));
assert.equal(submitted.length, sentSoFar + 2, 'once the answer is in, the next press sends again');

// --- A 201 with no ID ------------------------------------------------------------------------------------------------------
await act(async () => submission.setNote('kept'));
const resetsBeforeMalformed = resets.length;
await submitWithToken('token-m1', async () => json({ kind: 'new' }, 201));
assert.deepEqual(submission.status, { type: 'error', message: FAILED });
assert.deepEqual([submission.receipt, submission.isOpen, submission.note], [null, true, 'kept']);
assert.equal(resets.length, resetsBeforeMalformed + 1, 'the token is spent all the same');

// --- How long an answer stays --------------------------------------------------------------------------------------------
// None goes by itself: whoever closed the form reads somewhere else, and a refusal gone by then would read as a success.
// It stays until the form opens again, the next press, 換一部影片, or a newer list (above).
await act(async () => submission.close());
assert.deepEqual(submission.status, { type: 'error', message: FAILED }, 'closing the form does not take it');
await act(async () => submission.open());
assert.equal(submission.status, null, 'a new form starts without it');
assert.equal(submission.note, 'kept', 'and with the note of the one that was closed');
const late = await sendAndWait('token-k1');
await act(async () => submission.close());
await late.release(json({ error: 'no_changes' }, 422));
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES });
assert.deepEqual(longTimers, [], 'no time runs on an answer');
await act(async () => submission.open());

// --- What an answer is about -----------------------------------------------------------------------------------------------
// Once the page shows another video or VTuber than the ones that were sent, the answer names what was sent: by then
// another one's head, or the landing, may be where it shows. It is a matter of what the page shows now.
const left = await sendAndWait('token-v1');
await act(async () => submission.leaveVideo());
await render({ videoId: null });
await left.release(json({ error: 'no_changes' }, 422));
assert.deepEqual(submission.status, { type: 'notice', message: `Mizuki · 第一場：${NO_CHANGES}` }, 'left');

await render({ videoId: 'x' });
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES }, 'the same video again');
await render({ selectedStreamer: 'gabu' });
assert.deepEqual(submission.status, { type: 'notice', message: `Mizuki · 第一場：${NO_CHANGES}` }, 'another VTuber chosen afterwards');
await render({ selectedStreamer: 'mizuki' });
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES }, 'the one it was sent for chosen again');

await act(async () => submission.open());
const changed = await sendAndWait('token-v2');
await render({ videoId: 'y' });
await changed.release(json({ error: '人機驗證失敗，請重試' }, 403));
assert.deepEqual(submission.status, { type: 'error', message: 'Mizuki · 第一場：人機驗證失敗，請重試' }, 'changed');

// Left and loaded again before the answer, it is about what the page shows; one without a title is named by its ID.
videoInfo = async () => json({ date: '2026-02-02' });
await render({ videoId: 'z' });
await act(async () => submission.open());
const again = await sendAndWait('token-v3');
await act(async () => submission.leaveVideo());
await render({ videoId: null });
await render({ videoId: 'z' });
await again.fail();
assert.deepEqual(submission.status, { type: 'error', message: NETWORK_ERROR });
await render({ videoId: null });
assert.deepEqual(submission.status, { type: 'error', message: `Mizuki · z：${NETWORK_ERROR}` });

// An answer that comes after another list was loaded for what was sent has still to be read: only the next one loaded
// makes it old. One that comes elsewhere is measured by the list that was sent, which is there on the way back.
await render({ videoId: 'x', loadedRevision: loaded(REVISION) });
await act(async () => submission.open());
const overtaken = await sendAndWait('token-v4');
await act(async () => submission.close());
await render({ loadedRevision: loaded(NEWER) });
await overtaken.release(json({ error: 'list_changed' }, 409));
assert.deepEqual(submission.status, changedList, 'another list was loaded before it came');
await render({ loadedRevision: loaded('c'.repeat(64)) });
assert.equal(submission.status, null, 'and one after it');

await render({ loadedRevision: loaded(REVISION) });
await act(async () => submission.open());
const emptied = await sendAndWait('token-v5');
await render({ loadedRevision: null });
await emptied.release(json({ error: 'list_changed' }, 409));
assert.deepEqual(submission.status, changedList, 'a load found no list before it came');
await render({ loadedRevision: loaded(NEWER) });
assert.equal(submission.status, null, 'the first one loaded after that');

await render({ loadedRevision: loaded(REVISION) });
for (const elsewhere of [{ selectedStreamer: 'gabu' }, { videoId: 'y' }]) {
  await act(async () => submission.open());
  const away = await sendAndWait('token-v6');
  await render(elsewhere);
  await away.release(json({ error: 'list_changed' }, 409));
  await render({ selectedStreamer: 'mizuki', videoId: 'x' });
  assert.deepEqual(submission.status, changedList, `back from ${Object.values(elsewhere)[0]}, where the list that was sent is`);
}
// Nor does the list that has been loaded for the other VTuber make it old: nobody has read it yet.
await act(async () => submission.open());
const unread = await sendAndWait('token-v9');
await render({ selectedStreamer: 'gabu', loadedRevision: loaded(NEWER, 'gabu') });
await unread.release(json({ error: 'list_changed' }, 409));
assert.deepEqual(submission.status, namedElsewhere, "beside the other VTuber's own list");
await render({ selectedStreamer: 'mizuki' });
assert.deepEqual(submission.status, changedList, 'and once the one it was sent for is chosen again');
await render({ videoId: null, loadedRevision: null });

// The receipt names what was sent, whatever the page shows by then, and the date of the video there now stays.
videoInfo = async () => json({ title: '第一場', date: '2026-01-01' });
await render({ videoId: 'x' });
await act(async () => submission.open());
const taken = await sendAndWait('token-v7');
await act(async () => submission.leaveVideo());
await render({ videoId: null });
videoInfo = async () => json({ title: '第二場', date: '2026-03-03' });
await render({ videoId: 'second', selectedStreamer: 'gabu', songs: [songA, songB] });
await act(async () => submission.setNote('about the second'));
await taken.release(json({ id: 'vod-0000000a', kind: 'new' }, 201));
assert.deepEqual(submission.receipt, { id: 'vod-0000000a', correction: false, vtuberName: 'Mizuki', videoName: '第一場', songCount: 1 });
assert.deepEqual([submission.streamDate, submission.note], ['2026-03-03', 'about the second']);
await act(async () => submission.dismissReceipt());

// A dialog closed while the submission was out does not keep the receipt away, and the date and note are cleared.
await render({ videoId: 'x', selectedStreamer: 'mizuki', songs: [songB, songA] });
await act(async () => submission.open());
await act(async () => submission.setNote('the note'));
const closedMeanwhile = await sendAndWait('token-v8');
await act(async () => submission.close());
await closedMeanwhile.release(json({ id: 'vod-0000000b', kind: 'correction' }, 201));
assert.deepEqual(submission.receipt, { id: 'vod-0000000b', correction: true, vtuberName: 'Mizuki', videoName: '第二場', songCount: 2 });
assert.deepEqual([submission.isOpen, submission.note, submission.streamDate], [false, '', '']);
await act(async () => submission.dismissReceipt());

// --- The widget ------------------------------------------------------------------------------------------------------------
// Turnstile's script loads async: a form that comes first gets its widget as soon as the script is there, once.
const script = (win as unknown as { turnstile: unknown }).turnstile;
const setScript = (value: unknown) => Object.defineProperty(win, 'turnstile', { configurable: true, writable: true, value });
const wait = () => act(async () => { await new Promise((resolve) => schedule(resolve, 250)); });
setScript(undefined);
let drawn = widgets.length;
await act(async () => submission.open());
await wait();
assert.equal(widgets.length, drawn, 'nothing to draw it with yet');
setScript(script);
await wait();
assert.equal(widgets.length, drawn + 1, 'drawn once the script is there');
await wait();
assert.equal(widgets.length, drawn + 1, 'and only once');
await act(async () => widgets[widgets.length - 1]!.issueToken('token-w1'));
assert.equal(submission.turnstileToken, 'token-w1');
await act(async () => submission.close());
assert.equal(removes[removes.length - 1], widgets[widgets.length - 1]!.id);
assert.equal(submission.turnstileToken, '', 'the token goes with the widget');
// A form closed before the script came gets none later.
setScript(undefined);
drawn = widgets.length;
await act(async () => submission.open());
await act(async () => submission.close());
setScript(script);
await wait();
assert.equal(widgets.length, drawn);

// The compact widget where the full one, 300 px wide, has no place: chosen as the form opens, by the shorter side of the
// window, so that it fits when a phone is turned. Its theme is the page's as it is drawn.
const view = (width: number, height: number) => win.happyDOM.setViewport({ width, height });
for (const [width, height, size] of [[361, 800, 'compact'], [362, 800, undefined], [800, 361, 'compact'], [800, 362, undefined], [390, 844, undefined]] as const) {
  view(width, height);
  await act(async () => submission.open());
  assert.equal(widgets[widgets.length - 1]!.options.size, size, `${width}×${height}`);
  assert.equal(submission.compactWidget, size === 'compact');
  await act(async () => submission.close());
}
view(360, 640);
await act(async () => submission.open());
drawn = widgets.length;
view(640, 700);
await render();
assert.deepEqual([submission.compactWidget, widgets.length], [true, drawn], 'kept while the form is open');
await act(async () => submission.close());
view(1024, 768);
assert.equal(widgets[widgets.length - 1]!.options.theme, 'light');
win.document.documentElement.classList.add('dark');
await act(async () => submission.open());
assert.equal(widgets[widgets.length - 1]!.options.theme, 'dark');
assert.equal(widgets[widgets.length - 1]!.options.sitekey, '0x4AAAAAAClisXs99lkojH74');
await act(async () => submission.close());

// --- A token that ends -------------------------------------------------------------------------------------------------------
// One that ran out, or that a failed widget leaves behind, is not sent; the ask for another goes once one has come.
const last = () => widgets[widgets.length - 1]!;
await render({ videoId: 'x', selectedStreamer: 'mizuki', songs });
await act(async () => submission.open());
const sentBeforeEnding = submitted.length;
for (const ending of ['expired-callback', 'error-callback']) {
  await act(async () => last().issueToken(`token-before-${ending}`));
  assert.equal(typeof last().options[ending], 'function', `the widget is given an ${ending}`);
  await act(async () => (last().options[ending] as () => void)());
  assert.equal(submission.turnstileToken, '', ending);
  await act(async () => { await submission.submit(); });
  assert.deepEqual(submission.status, { type: 'error', message: NOT_VERIFIED, asked: 1 }, ending);
  await act(async () => last().issueToken(`token-after-${ending}`));
  assert.equal(submission.status, null, `${ending}: the ask goes once the token has come`);
}
assert.equal(submitted.length, sentBeforeEnding);
// Nova's answer stays when a token comes.
await submit(async () => json({ error: 'no_changes' }, 422));
await act(async () => last().issueToken('token-e3'));
assert.deepEqual(submission.status, { type: 'notice', message: NO_CHANGES });
// What only the form can answer goes with it.
await act(async () => (last().options['expired-callback'] as () => void)());
await act(async () => { await submission.submit(); });
assert.equal(submission.status?.message, NOT_VERIFIED);
await act(async () => submission.close());
assert.equal(submission.status, null);

await act(async () => root.unmount());
await win.happyDOM.close();
console.log('✓ a refused submission keeps the dialog open, shows why and gets a fresh Turnstile token; a press without a token or without a named song says so and two presses send once; a taken one gives a receipt of what was sent, also after the dialog closed; answers stay until another list is loaded, name what was sent once the page shows something else, and leave the note to the next form; the widget waits for its script, is sized as the form opens and its token is dropped once it ends; the loaded revision, the rows in time order and their ends as before');
