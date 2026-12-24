import assert from 'node:assert/strict';
import { createElement, useEffect, act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { useArchivedCheck, type ArchivedCheck } from '../src/hooks/useArchivedCheck';

// Whether the video is in the archive for the VTuber. The page says it beside the VTuber's name, so an answer must
// never stand beside another VTuber or another video than the one it was given for, not even for one commit.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}

// A request waits until the test answers it. Like the real fetch, it rejects when its signal aborts, unless a scenario
// switches that off to prove the answer is dropped even by a fetch that ignores it.
interface PendingRequest {
  url: string;
  signal: AbortSignal;
  answer: (body: unknown, status?: number) => Promise<void>;
  /** Fails the request the way a lost connection does. */
  fail: () => Promise<void>;
}
const requests: PendingRequest[] = [];
let ignoreAbort = false;
function fakeFetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response> {
  return new Promise((resolve, reject) => {
    const signal = init?.signal as AbortSignal;
    requests.push({
      url: String(input),
      signal,
      answer: (body, status = 200) => act(async () => resolve(new Response(JSON.stringify(body), {
        status,
        headers: { 'content-type': 'application/json' },
      }))),
      fail: () => act(async () => reject(new TypeError('Failed to fetch'))),
    });
    if (!ignoreAbort) {
      signal.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
    }
  });
}
Object.defineProperty(globalThis, 'fetch', { value: fakeFetch, configurable: true, writable: true });

interface Question {
  streamerSlug: string;
  videoId: string | null;
  videoUrl: string;
}
// What each commit since the last render() said, and of whom.
let commits: Array<[streamerSlug: string, videoId: string | null, check: ArchivedCheck]> = [];
function Probe(props: Question) {
  const check = useArchivedCheck(props);
  useEffect(() => { commits.push([props.streamerSlug, props.videoId, check]); });
  return null;
}
const root = createRoot(win.document.createElement('div') as unknown as HTMLElement);
let question: Question = { streamerSlug: '', videoId: null, videoUrl: '' };
async function render(next: Partial<Question>) {
  question = { ...question, ...next };
  commits = [];
  await act(async () => root.render(createElement(Probe, question)));
}
const now = () => commits[commits.length - 1]![2];

// Without a VTuber or a video there is nothing to ask.
await render({});
assert.equal(now(), 'none');
await render({ streamerSlug: 'mizuki' });
assert.equal(now(), 'none');
await render({ streamerSlug: '', videoId: 'x', videoUrl: 'https://youtu.be/x' });
assert.equal(now(), 'none');
assert.equal(requests.length, 0);

// With both, Nova is asked once, about that VTuber and that address.
await render({ streamerSlug: 'mizuki' });
assert.equal(now(), 'asking');
assert.deepEqual(requests.map(({ url }) => url), ['https://nova.oshi.tw/vod/api/check?streamer_slug=mizuki&url=https%3A%2F%2Fyoutu.be%2Fx']);
await requests[0]!.answer({ exists: false, archived: true });
assert.equal(now(), 'archived');
assert.equal(requests.length, 1);

// Another VTuber: the answer is forgotten in the very commit that names them, and theirs is asked for. Back before that
// is answered, the first one is asked about again, not remembered.
const answersShown = () => commits.filter(([, , check]) => check !== 'asking');
await render({ streamerSlug: 'ichii' });
assert.deepEqual(answersShown(), [], "the last VTuber's answer never stands beside the new one");
await render({ streamerSlug: 'mizuki' });
assert.deepEqual(answersShown(), [], 'nor is it remembered');
assert.deepEqual(requests.map(({ url }) => new URL(url).searchParams.get('streamer_slug')), ['mizuki', 'ichii', 'mizuki']);

// The switch cancelled the request that was out, which is no failure; only the newest one's answer counts.
assert.deepEqual(requests.map(({ signal }) => signal.aborted), [true, true, false]);
await requests[2]!.answer({ exists: true, archived: false });
assert.equal(now(), 'not-archived');

// The same for another video, even when the fetch ignores its signal and ends late, there and back again included.
ignoreAbort = true;
await render({ videoId: 'y', videoUrl: 'https://youtu.be/y' });
assert.deepEqual(answersShown(), []);
const [first] = requests.slice(-1);
await render({ videoId: 'z', videoUrl: 'https://youtu.be/z' });
const [between] = requests.slice(-1);
await render({ videoId: 'y', videoUrl: 'https://youtu.be/y' });
const [newest] = requests.slice(-1);
await between!.answer({ exists: true, archived: true });
assert.equal(now(), 'asking', "another video's late answer is dropped");
await first!.fail();
assert.equal(now(), 'asking', "and so is the late failure of this one's cancelled request");
await newest!.answer({ exists: true, archived: true });
assert.equal(now(), 'archived');
ignoreAbort = false;

// A failure is told apart from an answer: a refusal, a server error, a body without the answer, a lost connection.
let videoNumber = 0;
for (const fail of [
  (request: PendingRequest) => request.answer({ error: 'Forbidden' }, 403),
  (request: PendingRequest) => request.answer({ error: 'boom' }, 500),
  (request: PendingRequest) => request.answer({ exists: false }),
  (request: PendingRequest) => request.fail(),
]) {
  videoNumber += 1;
  await render({ videoId: `v${videoNumber}`, videoUrl: `https://youtu.be/v${videoNumber}` });
  assert.equal(now(), 'asking');
  await fail(requests[requests.length - 1]!);
  assert.equal(now(), 'failed');
}

// The video is left: nothing to ask any more, at once, and the request that is out is cancelled.
await render({ videoId: 'x', videoUrl: 'https://youtu.be/x' });
await render({ videoId: null, videoUrl: '' });
assert.deepEqual(commits.map(([, , check]) => check).filter((check) => check !== 'none'), []);
assert.equal(requests[requests.length - 1]!.signal.aborted, true);

// So is it when the page goes.
await render({ videoId: 'x', videoUrl: 'https://youtu.be/x' });
const last = requests[requests.length - 1]!;
assert.equal(last.signal.aborted, false);
await act(async () => root.unmount());
assert.equal(last.signal.aborted, true);

await win.happyDOM.close();
console.log('✓ whether the video is archived is asked for each VTuber and video, and no answer ever stands beside another');
