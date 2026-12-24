import assert from 'node:assert/strict';
import { createElement, StrictMode, act } from 'react';
import { Window } from 'happy-dom';

// A video in the whole app, from loading it to leaving it and coming back: its list is never lost on the way, what
// speaks of it goes with it, and what does not (the VTuber, the address) stays. Nova, YouTube's player and Turnstile
// stand in.
const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
Object.defineProperty(win, 'confirm', { configurable: true, writable: true, value: () => true });
const storage = win.localStorage;
const storageWorks = () => Object.defineProperty(globalThis, 'localStorage', { value: storage, configurable: true, writable: true });
const storageRefuses = () => Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  get: () => { throw new DOMException('The storage is not available.', 'SecurityError'); },
});
// An error thrown outside a scenario's own steps, above all one that keeps the app from loading: printed, and the run
// fails. The runner also counts it against the scenario it came in.
const uncaught: string[] = [];
const failUncaught = (error: unknown) => {
  uncaught.push(String(error));
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));

// Nova's answers by path; a scenario replaces the one it is about. Like the real fetch, a request rejects once its
// signal aborts.
type Answer = (url: URL) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const never = () => new Promise<Response>(() => {});
const NOVA: Record<string, Answer> = {
  '/vod/api/streamers': () => json([{ slug: 'mizuki', display_name: 'Mizuki', avatar_url: '' }, { slug: 'ichii', display_name: 'Ichii', avatar_url: '' }]),
  '/vod/api/video-info': (url) => json({ title: `【歌回】${url.searchParams.get('url')}`, thumbnail: '', date: '' }),
  '/vod/api/check': (url) => json({ exists: true, archived: url.searchParams.get('streamer_slug') === 'mizuki' }),
  '/vod/api/current': () => json({ archived: false, text: '' }),
  '/vod/api/submit': () => json({ id: 'vod-1', kind: 'correction' }, 201),
};
let answers = NOVA;
let requests: Array<{ path: string; signal: AbortSignal | null }> = [];
globalThis.fetch = (input, init) => new Promise((resolve, reject) => {
  const url = new URL(String(input));
  const signal = init?.signal ?? null;
  requests.push({ path: url.pathname, signal });
  signal?.addEventListener('abort', () => reject(new DOMException('The operation was aborted.', 'AbortError')));
  Promise.resolve(answers[url.pathname]!(url)).then(resolve, reject);
});

interface PlayerOptions { events: { onReady: () => void; onStateChange: (event: { data: number }) => void } }
let player!: { time: number; plays: () => Promise<void> };
class Player {
  time = 0;
  readonly events: PlayerOptions['events'];
  constructor(_element: unknown, options: PlayerOptions) {
    this.events = options.events;
    this.events.onReady();
    player = this;
  }
  plays() { return act(async () => this.events.onStateChange({ data: 1 })); }
  getCurrentTime() { return this.time; }
  loadVideoById() { this.time = 0; }
  destroy() {}
}
const turnstile = {
  render: (_container: unknown, options: { callback: (token: string) => void }) => {
    options.callback('token');
    return 'widget';
  },
  remove() {},
  reset() {},
};
Object.assign(win, { YT: { Player }, turnstile });
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/App');
const doc = win.document as unknown as Document;

const VIDEO = 'lq82_VSEUGo';
const ADDRESS = `https://www.youtube.com/watch?v=${VIDEO}`;
const OTHER_ADDRESS = 'https://youtu.be/dQw4w9WgXcQ';

let container!: HTMLElement;
let closeApp: () => Promise<void> = async () => {};
// In StrictMode, as main.tsx has it: every effect runs, is cleaned up and runs again, so the first request of each is
// aborted and must not count as a failure.
async function openApp() {
  container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  await act(async () => root.render(createElement(StrictMode, null, createElement(App))));
  closeApp = async () => {
    await act(async () => root.unmount());
    container.remove();
    closeApp = async () => {};
  };
}

const get = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const need = <T extends Element = HTMLElement>(selector: string): T => {
  const found = get<T>(selector);
  assert.ok(found, `the page has ${selector}`);
  return found;
};
const field = () => need<HTMLInputElement>('[data-testid="vod-url-input"]');
const workspace = () => get('[data-testid="aurora-workspace"]');
const picker = () => need<HTMLSelectElement>('select[aria-label="選擇 VTuber"]');
const headLine = () => need('h1 + p').textContent;
const savedText = () => need('[aria-live="polite"]').textContent;
const SAVED = '已自動存在這個瀏覽器';
const REFUSED = '這個瀏覽器無法自動保存，離開前請先匯出文字。';
const importDialog = () => get('[data-testid="paste-import-textarea"]');
const answer = () => container.textContent!.includes('修正已送出！ID: vod-1');
const rows = () => Array.from(container.querySelectorAll('[data-testid="song-row"]'), (row) => /Song \w/.exec(row.textContent!)?.[0]);
const saved = () => {
  const raw = storage.getItem(`aurora:${VIDEO}`);
  return raw === null ? null : (JSON.parse(raw) as Array<{ name: string }>).map((song) => song.name);
};
const click = (element: HTMLElement) => act(async () => element.click());
const press = (label: string) => {
  const found = Array.from(container.querySelectorAll('button')).find((button) => button.textContent!.trim() === label);
  assert.ok(found, `there is a ${label} button`);
  return click(found);
};
/** Types or chooses as a browser does: React reads the value from the event that follows. */
async function enter(control: HTMLElement, value: string, type: 'input' | 'change') {
  const prototype = { INPUT: win.HTMLInputElement, TEXTAREA: win.HTMLTextAreaElement, SELECT: win.HTMLSelectElement }[control.tagName]!.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(control, value);
    control.dispatchEvent(new win.Event(type, { bubbles: true }) as unknown as Event);
  });
}
async function loadVideo(address: string) {
  await enter(field(), address, 'input');
  await press('載入');
  assert.ok(workspace(), `${address} is loaded`);
}
const choose = (slug: string) => enter(picker(), slug, 'change');
async function importList(...names: string[]) {
  await click(need('[data-testid="import-button"]'));
  await enter(need('[data-testid="paste-import-textarea"]'), names.map((name, index) => `0:0${index + 1}:00 ${name} / Artist`).join('\n'), 'input');
  await click(need('[data-testid="import-confirm-button"]'));
  assert.deepEqual(rows(), names);
}
// Past the editor's 500 ms save, and a round of the player's clock.
const settle = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 600)); });

async function aListIsThereAgainAfterLeavingItsVideo() {
  await openApp();
  assert.ok(doc.activeElement === doc.body, 'the field does not take the focus on a first visit: a phone would open its keyboard');
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await importList('Song A', 'Song B');
  assert.equal(saved(), null, 'the save still waits');

  await press('換一部影片');
  assert.ok(!workspace(), 'the landing is back');
  assert.deepEqual(saved(), ['Song A', 'Song B'], 'the list was saved first');
  assert.equal(field().value, ADDRESS, 'the address is still there');
  assert.ok(doc.activeElement === field(), 'the field has the focus');
  assert.deepEqual([field().selectionStart, field().selectionEnd], [0, ADDRESS.length], 'and its text is selected');
  await settle();
  assert.deepEqual(saved(), ['Song A', 'Song B'], 'the emptied editor was not saved over the list');

  await press('載入');
  assert.deepEqual(rows(), ['Song A', 'Song B'], 'the changed list is back');
  assert.equal(picker().value, 'mizuki', 'the VTuber stayed chosen');
}

async function aListIsSavedAsThePageGoes() {
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B');
  assert.equal(saved(), null, 'the save still waits');
  await act(async () => win.dispatchEvent(new win.Event('pagehide')));
  assert.deepEqual(saved(), ['Song A', 'Song B']);
}

async function whatSpeaksOfTheVideoGoesWithIt() {
  const submitDialog = () => Array.from(container.querySelectorAll('h3')).some((heading) => heading.textContent === '提交到 Nova');
  const note = () => get('[data-testid="load-current-message"]')?.textContent;
  await openApp();
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await importList('Song A');

  await click(need('[data-testid="import-button"]'));
  assert.ok(importDialog());
  await press('換一部影片');
  assert.ok(!importDialog(), 'an open dialog');
  await loadVideo(OTHER_ADDRESS);
  assert.ok(!importDialog());
  assert.deepEqual(rows(), [], "another video has none of the last one's songs");

  await press('換一部影片');
  await loadVideo(ADDRESS);
  await click(need('[data-testid="submit-to-nova-button"]'));
  assert.ok(submitDialog());
  await press('換一部影片');
  assert.ok(!submitDialog(), '提交到 Nova, too');
  await press('載入');
  assert.ok(!submitDialog());

  await click(need('[data-testid="submit-to-nova-button"]'));
  await press('確認提交');
  assert.ok(answer());
  await press('換一部影片');
  await loadVideo(OTHER_ADDRESS);
  assert.ok(!answer(), "Nova's last answer");

  await click(need('[data-testid="load-current-button"]'));
  assert.equal(note(), '這支影片還沒有收錄的歌單');
  await press('換一部影片');
  await loadVideo(ADDRESS);
  assert.equal(note(), undefined, 'why no list was loaded');

  answers = { ...NOVA, '/vod/api/current': never };
  await click(need('[data-testid="load-current-button"]'));
  const load = requests.findLast(({ path }) => path === '/vod/api/current')!;
  assert.equal(load.signal!.aborted, false);
  await press('換一部影片');
  assert.equal(load.signal!.aborted, true, 'a list that is loading');

  await press('載入');
  player.time = 83;
  await player.plays();
  await settle();
  assert.equal(need('[data-testid="playback-timer"]').textContent, '1:23');
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-pause'));
  await press('換一部影片');
  await press('載入');
  assert.equal(need('[data-testid="playback-timer"]').textContent, '0:00', 'the time');
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-play'), 'and the playing');
}

async function theHeadSaysWhatIsKnown() {
  // Until the list of VTubers is there, or is known not to come, there is nothing to say of it.
  answers = { ...NOVA, '/vod/api/streamers': never };
  await openApp();
  await loadVideo(ADDRESS);
  assert.equal(headLine(), `${VIDEO} · 換一部影片`);
  await closeApp();

  answers = { ...NOVA, '/vod/api/streamers': () => json({ error: 'boom' }, 500) };
  await openApp();
  await loadVideo(ADDRESS);
  assert.equal(headLine(), `${VIDEO} · 無法載入 VTuber 名單，請重新整理 · 換一部影片`);
  await closeApp();

  answers = NOVA;
  await openApp();
  await loadVideo(ADDRESS);
  assert.equal(need('h1').textContent, `【歌回】${ADDRESS}`);
  assert.equal(headLine(), `${VIDEO} · 請先選擇 VTuber · 換一部影片`);
  await choose('mizuki');
  assert.equal(headLine(), `${VIDEO} · 已收錄 · 在 Prism 中查看 · 換一部影片`);
  await choose('ichii');
  assert.equal(headLine(), `${VIDEO} · 尚未收錄 · 在 Prism 中查看 · 換一部影片`);
}

async function aBrowserThatRefusesToSaveSaysSo() {
  storageRefuses();
  await openApp();
  await loadVideo(ADDRESS);
  const first = need('[aria-live="polite"]');
  assert.equal(savedText(), SAVED);
  await importList('Song A');
  await settle();
  assert.equal(savedText(), REFUSED);
  assert.ok(first === need('[aria-live="polite"]'), 'in the region that was there before');
  assert.deepEqual(rows(), ['Song A'], 'and the editor goes on');
  const leaving = new win.Event('beforeunload', { cancelable: true });
  await act(async () => win.dispatchEvent(leaving));
  assert.ok(leaving.defaultPrevented, 'leaving the page asks first');
  // Leaving the video would empty the editor, and nothing else has the list.
  await press('換一部影片');
  assert.ok(workspace(), 'the video stays');
  assert.deepEqual(rows(), ['Song A'], 'with its list');
  assert.equal(savedText(), REFUSED, 'and the warning');
}

async function aListTheBrowserRefusesKeepsItsVideo() {
  await openApp();
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await importList('Song A');
  await click(need('[data-testid="submit-to-nova-button"]'));
  await press('確認提交');
  player.time = 83;
  await player.plays();
  await settle();
  assert.deepEqual(saved(), ['Song A']);

  // The browser refuses from here on, and 換一部影片 comes before the next save is tried: the head knows nothing yet.
  storageRefuses();
  await importList('Song A', 'Song B');
  await click(need('[data-testid="import-button"]'));
  const region = need('[aria-live="polite"]');
  assert.equal(savedText(), SAVED);
  await press('換一部影片');
  assert.ok(workspace(), 'the video stays');
  assert.deepEqual(rows(), ['Song A', 'Song B'], 'with its list');
  assert.equal(savedText(), REFUSED, 'the head says why');
  assert.ok(region === need('[aria-live="polite"]'), 'in the region that was there before');
  assert.ok(importDialog(), 'the open dialog stays');
  assert.ok(answer(), "Nova's last answer, too");
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-pause'), 'the player plays on');
  assert.equal(need('[data-testid="playback-timer"]').textContent, '1:23');

  storageWorks();
  await press('換一部影片');
  assert.ok(!workspace(), 'once the browser takes the list the same press leaves');
  assert.deepEqual(saved(), ['Song A', 'Song B']);
  await press('載入');
  assert.deepEqual(rows(), ['Song A', 'Song B']);
  assert.equal(savedText(), SAVED);
  assert.ok(!importDialog() && !answer(), 'and what spoke of the video has gone');
}

const scenarios = [
  aListIsThereAgainAfterLeavingItsVideo,
  aListIsSavedAsThePageGoes,
  whatSpeaksOfTheVideoGoesWithIt,
  theHeadSaysWhatIsKnown,
  aBrowserThatRefusesToSaveSaysSo,
  aListTheBrowserRefusesKeepsItsVideo,
];
let failed = 0;
for (const scenario of scenarios) {
  storageWorks();
  storage.clear();
  answers = NOVA;
  requests = [];
  uncaught.length = 0;
  try {
    await scenario();
    await closeApp();
    assert.deepEqual(uncaught, [], 'nothing threw outside the scenario');
  } catch (error) {
    failed += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(error);
  }
  await closeApp();
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${scenarios.length} scenarios of the whole app failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ a list survives leaving its video or the page, a refused one keeps its video, what speaks of a video goes with it, and the head says what is known (${scenarios.length} scenarios)`);
}
