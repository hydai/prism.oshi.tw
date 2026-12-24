import assert from 'node:assert/strict';
import { createElement, Profiler, StrictMode, act } from 'react';
import { Window } from 'happy-dom';

// A video in the whole app, from loading it to leaving it and coming back: its list is never lost on the way, what
// speaks of it goes with it, and what does not (the VTuber, the address) stays. In between, the workbench follows the
// player, and its buttons and its keys work together. Nova, YouTube's player and Turnstile stand in.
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
let player!: Player;
/** What the player answers for the length of its video: 0 until it knows. */
let videoLength = 7800;
/** Whether the next player is ready at once. YouTube's takes a moment, and has none of its methods until then. */
let readyAtOnce = true;
class Player {
  time = 0;
  private state = 5;
  private ready = false;
  private readonly events: PlayerOptions['events'];
  constructor(_element: unknown, options: PlayerOptions) {
    this.events = options.events;
    player = this;
    if (readyAtOnce) this.getsReady();
  }
  getsReady() {
    this.ready = true;
    this.events.onReady();
  }
  plays() { return act(async () => this.playVideo()); }
  getCurrentTime() { return this.whenReady(this.time); }
  getDuration() { return this.whenReady(videoLength); }
  getPlayerState() { return this.whenReady(this.state); }
  playVideo() { this.changesTo(1); }
  pauseVideo() { this.changesTo(2); }
  seekTo(seconds: number) { this.time = seconds; }
  loadVideoById() { this.time = 0; }
  destroy() {}
  private changesTo(state: number) {
    this.state = state;
    this.events.onStateChange({ data: state });
  }
  private whenReady<T>(answer: T): T {
    if (!this.ready) throw new Error('The player was asked before it was ready.');
    return answer;
  }
}
const turnstile = {
  render: (_container: unknown, options: { callback: (token: string) => void }) => {
    options.callback('token');
    return 'widget';
  },
  remove() {},
  reset() {},
};
// happy-dom follows a click on a link and really asks the site, so no window opens here.
Object.assign(win, { YT: { Player }, turnstile, open: () => null });
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/App');
const doc = win.document as unknown as Document;

const VIDEO = 'lq82_VSEUGo';
const ADDRESS = `https://www.youtube.com/watch?v=${VIDEO}`;
const OTHER_ADDRESS = 'https://youtu.be/dQw4w9WgXcQ';

let container!: HTMLElement;
/** How often the page has changed. */
let commits = 0;
let closeApp: () => Promise<void> = async () => {};
// In StrictMode, as main.tsx has it: every effect runs, is cleaned up and runs again, so the first request of each is
// aborted and must not count as a failure.
async function openApp() {
  container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  const onRender = () => { commits += 1; };
  await act(async () => root.render(createElement(StrictMode, null, createElement(Profiler, { id: 'app', onRender }, createElement(App)))));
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
/** As Chrome does it: the press puts the focus on the button, then comes the click, whose `detail` is 0 for a key. */
const pressWith = (device: 'pointer' | 'keyboard', element: HTMLElement) => act(async () => {
  element.focus();
  element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail: device === 'pointer' ? 1 : 0 }) as unknown as Event);
});
/** A key goes to whatever has the focus; whether its default action was taken away. */
async function type(key: string, init: Record<string, unknown> = {}): Promise<boolean> {
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { doc.activeElement!.dispatchEvent(event as unknown as Event); });
  return event.defaultPrevented;
}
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
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
// Past the editor's 500 ms save.
const settle = () => pause(600);
/** Past the next time that the app asks the player, which it does every 250 ms. */
const clock = () => pause(300);
const timer = () => need('[data-testid="playback-timer"]').textContent;
/** The time and the length over the timeline, once the length is known. */
const readout = () => get('[data-testid="timeline-readout"]:not(.invisible)')?.textContent;
/** The start and the end of the selected song, as the console has them. */
const stamps = () => Array.from(container.querySelectorAll('[data-testid="aurora-stamp-controls"] [role="group"] .mono'), (time) => time.textContent).slice(1);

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
  assert.equal(timer(), '0:01:23');
  assert.equal(readout(), '0:01:23 / 2:10:00');
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-pause'));
  await press('換一部影片');
  await press('載入');
  assert.equal(timer(), '0:00:00', 'the time');
  assert.equal(readout(), undefined, 'the length');
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-play'), 'and the playing');
}

// The player says nothing when it jumps, or once it knows the length of its video: it is asked, whether it plays or not.
async function theWorkbenchFollowsThePlayer() {
  readyAtOnce = false;
  videoLength = 0;
  await openApp();
  await loadVideo(ADDRESS);
  await settle();
  assert.deepEqual([timer(), readout()], ['0:00:00', undefined], 'the player is not ready');
  player.getsReady();
  await clock();
  assert.equal(readout(), undefined, 'the length is not known yet');
  videoLength = 7800.6;
  await clock();
  assert.equal(readout(), '0:00:00 / 2:10:00');
  player.time = 4095.9;
  await clock();
  assert.equal(readout(), '1:08:15 / 2:10:00', 'a jump of a paused player shows');
  assert.equal(timer(), '1:08:15');

  // Whole seconds, since nothing here shows less: the page is not rendered four times a second for nothing. After a
  // change React looks at the state once more, which is let pass before counting.
  await clock();
  commits = 0;
  await settle();
  assert.equal(commits, 0, 'nothing changes while the player stands still');
  await player.plays();
  player.time = 4096.1;
  await clock();
  await clock();
  commits = 0;
  for (const time of [4096.4, 4096.7, 4096.9]) {
    player.time = time;
    await clock();
  }
  assert.equal(commits, 0, 'nor between two seconds while it plays');
  assert.equal(timer(), '1:08:16');
  player.time = 4097.1;
  await clock();
  assert.equal(timer(), '1:08:17');
}

async function theConsoleDoesWhatItSays() {
  /** Presses a button while the player is at a time, and gives the time it is at then. */
  const after = async (testId: string, seconds: number) => {
    player.time = seconds;
    await click(need(`[data-testid="${testId}"]`));
    return player.time;
  };
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B');
  assert.deepEqual(stamps(), ['0:01:00', '0:02:00']);

  assert.equal(await after('seek-backward-button', 100), 95);
  assert.equal(await after('seek-forward-button', 100), 105);
  assert.equal(await after('seek-to-start-button', 500), 60);
  assert.equal(await after('seek-to-end-button', 500), 120);
  await after('toggle-play-button', 500);
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-pause'));
  await after('toggle-play-button', 500);
  assert.ok(get('[data-testid="toggle-play-button"] .lucide-play'));

  await after('set-start-button', 70);
  assert.deepEqual(stamps(), ['0:01:10', '0:02:00']);
  await after('set-end-button', 110);
  assert.deepEqual(stamps(), ['0:01:10', '0:01:50']);
  await after('add-next-button', 300);
  assert.deepEqual(stamps(), ['0:05:00', '—'], 'the new song starts there, and is selected');
}

const plays = () => get('[data-testid="toggle-play-button"] .lucide-pause') !== null;

// Chrome gives a button that is clicked the focus, and Space would press it once more: after the pointer the page has
// the focus again.
async function theKeysWorkAfterAClick() {
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B');
  assert.deepEqual(stamps(), ['0:01:00', '0:02:00']);

  player.time = 83;
  await pressWith('pointer', need('[data-testid="set-start-button"]'));
  player.time = 200;
  await type('m');
  assert.deepEqual(stamps(), ['0:01:23', '0:03:20'], 'a button of the console, then a key');
  await type(' ');
  assert.ok(plays(), 'and Space');
  await type(' ');

  // Reached with the keyboard the button keeps the focus, and of the keys only Space, with which the browser presses it.
  const setStart = need('[data-testid="set-start-button"]');
  player.time = 90;
  await pressWith('keyboard', setStart);
  player.time = 300;
  await type('m');
  assert.deepEqual(stamps(), ['0:01:30', '0:05:00'], 'the other keys act');
  assert.ok(doc.activeElement === setStart, 'while the button has the focus');
  player.time = 95;
  assert.equal(await type(' '), false, 'Space is left to the browser');
  await pressWith('keyboard', setStart);
  assert.deepEqual(stamps(), ['0:01:35', '0:05:00'], 'which presses the button');
  assert.ok(!plays(), 'and the player hears nothing');

  await clock();
  await pressWith('pointer', container.querySelectorAll<HTMLElement>('[data-testid="timeline-block"]')[1]!);
  assert.equal(player.time, 120, 'a block of the timeline jumps to the start of its song');
  assert.deepEqual(stamps(), ['0:02:00', '—'], 'and selects it');
  player.time = 150;
  await type('m');
  assert.deepEqual(stamps(), ['0:02:00', '0:02:30']);

  for (const [testId, seconds] of [['add-song-button', 400], ['add-next-button', 500]] as const) {
    player.time = seconds;
    await pressWith('pointer', need(`[data-testid="${testId}"]`));
    player.time = seconds + 20;
    await type('m');
    assert.deepEqual(stamps(), seconds === 400 ? ['0:06:40', '0:07:00'] : ['0:08:20', '0:08:40'], testId);
  }
}

// Ctrl+F finds, Cmd+S saves, Alt+← goes back: with one of these a key is the browser's.
async function aKeyWithCtrlCmdOrAltIsNoKeyOfThePage() {
  answers = { ...NOVA, '/search': () => json({ resultCount: 1, results: [{ trackTimeMillis: 200_000 }] }) };
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B', 'Song C');
  await type('n');
  player.time = 500;
  const page = () => [rows(), stamps(), player.time, plays(), requests.length];
  const before = page();
  for (const modifier of ['ctrlKey', 'metaKey', 'altKey']) {
    for (const key of ['a', 't', 'm', 's', 'e', 'n', 'p', 'f', ' ', 'ArrowLeft', 'ArrowRight']) {
      assert.equal(await type(key, { [modifier]: true }), false, `${key} with ${modifier} is left to the browser`);
      assert.deepEqual(page(), before, `${key} with ${modifier} does nothing here`);
    }
  }
}

// What stamps, adds, plays or looks up does so once a press. The keys that go on through the list or the video repeat.
async function aHeldKeyStampsOnce() {
  answers = { ...NOVA, '/search': () => json({ resultCount: 1, results: [{ trackTimeMillis: 200_000 }] }) };
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B', 'Song C');
  /** Presses a key while the player is at a time, and holds it down while the player goes on. */
  const hold = async (key: string, seconds: number) => {
    for (const repeat of [false, true, true, true]) {
      player.time = seconds;
      assert.equal(await type(key, { repeat }), true, `${key} is taken each time: a held Space would scroll the page`);
      seconds += 10;
    }
  };
  await hold('a', 300);
  assert.deepEqual([rows().length, stamps()], [4, ['0:05:00', '—']], 'one song is added');
  await hold('t', 320);
  assert.deepEqual(stamps(), ['0:05:20', '—'], 'a start is set once');
  await hold('m', 400);
  assert.deepEqual(stamps(), ['0:05:20', '0:06:40'], 'and an end');
  await hold(' ', 500);
  assert.ok(plays(), 'the player starts, and is not stopped and started again');

  await hold('p', 500);
  assert.deepEqual(stamps(), ['0:01:00', '0:02:00'], 'p goes on to the first song');
  await hold('ArrowRight', 500);
  assert.equal(player.time, 535);
  await hold('ArrowLeft', 500);
  assert.equal(player.time, 525);
  await hold('s', 500);
  assert.equal(player.time, 60);
  await hold('e', 500);
  assert.equal(player.time, 120);

  // iTunes is asked once in three seconds at most, which have passed here.
  const now = Date.now;
  try {
    const lookUp = async (repeat: boolean) => {
      assert.equal(await type('f', { repeat }), true);
      await pause(50);
      Date.now = () => now() + 3000;
      return requests.filter(({ path }) => path === '/search').length;
    };
    assert.deepEqual([await lookUp(false), stamps()], [1, ['0:01:00', '0:04:20']]);
    assert.equal(await lookUp(true), 1, 'a length is looked up once');
  } finally {
    Date.now = now;
  }
  await hold('n', 500);
  assert.deepEqual(stamps(), ['0:05:20', '0:06:40'], 'n goes on to the last song');
}

// A closed select takes a letter as a search in its names: after a press on the picker `a` would choose a VTuber and
// start no song. So the pointer only lends it the focus; a keyboard finds it as every other control.
async function theKeysWorkAfterAVTuberIsChosen() {
  const onPage = () => doc.activeElement === doc.body;
  const onPicker = () => doc.activeElement === picker();
  // The mousedown of a press, or of a finger's tap, gives the picker the focus and opens its list. A finger that goes on
  // to scroll the page has none.
  const openList = () => act(async () => {
    picker().dispatchEvent(new win.PointerEvent('pointerdown', { bubbles: true }) as unknown as Event);
    picker().dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true }) as unknown as Event);
    picker().focus();
  });
  const swipe = () => act(async () => {
    for (const type of ['pointerdown', 'pointercancel']) picker().dispatchEvent(new win.PointerEvent(type, { bubbles: true }) as unknown as Event);
  });
  await openApp();
  await loadVideo(ADDRESS);
  await importList('Song A', 'Song B');

  await openList();
  assert.ok(onPicker());
  await choose('mizuki');
  assert.ok(onPage(), 'a choice with the pointer gives the focus back');
  player.time = 300;
  assert.equal(await type('a'), true);
  player.time = 320;
  await type('m');
  assert.deepEqual([picker().value, rows().length, stamps()], ['mizuki', 3, ['0:05:00', '0:05:20']]);

  // The list opened and closed again without a choice: the picker still has the focus, and gives it up as a key of the
  // page comes, which acts at once.
  const page = () => [rows().length, player.time, plays()];
  for (const [key, taken, expected] of [
    ['a', true, [4, 500, false]],
    [' ', true, [4, 500, true]],
    ['ArrowRight', true, [4, 505, true]],
    ['ArrowLeft', true, [4, 495, true]],
    ['Escape', false, [4, 500, true]],
    ['x', false, [4, 500, true]],
  ] as const) {
    await openList();
    player.time = 500;
    assert.equal(await type(key), taken, key);
    assert.ok(onPage(), `${key} takes the focus from the picker`);
    assert.deepEqual(page(), expected, key);
  }
  // Also when another window had the focus in between: the picker has it still when this one is back.
  await openList();
  await act(async () => { picker().dispatchEvent(new win.FocusEvent('focusout', { bubbles: true }) as unknown as Event); });
  assert.equal(await type('a'), true, 'the picker remembers the pointer');
  assert.ok(onPage());
  assert.equal(rows().length, 5);

  // With a key of its own the picker is used with the keyboard from then on, and so it is when Tab leads to it.
  const isUsedWithTheKeyboard = async (how: string) => {
    for (const key of ['a', ' ', 'ArrowRight']) assert.equal(await type(key), false, `${how}: ${key} is the picker's`);
    await choose(picker().value === 'mizuki' ? 'ichii' : 'mizuki');
    assert.ok(onPicker(), `${how}: it keeps the focus after a choice`);
    assert.equal(rows().length, 5, how);
    await act(async () => picker().blur());
  };
  for (const key of ['ArrowUp', 'ArrowDown', 'Enter', 'Home', 'End', 'PageUp', 'PageDown', 'F4']) {
    await openList();
    assert.equal(await type(key), false);
    await isUsedWithTheKeyboard(key);
  }
  await openList();
  await choose('mizuki');
  assert.ok(onPage());
  await act(async () => picker().focus());
  await isUsedWithTheKeyboard('Tab, after the pointer had chosen');

  // As its list closes, Firefox sends a whole press to the chosen option, also when a key chose it there.
  const chosen = picker().value === 'mizuki' ? 'ichii' : 'mizuki';
  const onTheOption = (type: string) => act(async () => {
    picker().querySelector(`option[value="${chosen}"]`)!.dispatchEvent(new win.MouseEvent(type, { bubbles: true }) as unknown as Event);
  });
  await act(async () => picker().focus());
  await onTheOption('mousedown');
  await onTheOption('mouseup');
  await enter(picker(), chosen, 'input');
  await choose(chosen);
  await onTheOption('click');
  assert.ok(onPicker(), 'chosen with a key in Firefox, it keeps the focus');
  await isUsedWithTheKeyboard('chosen with a key in Firefox');

  // A swipe over it is no use of it, and leaves it as it was.
  await swipe();
  await act(async () => picker().focus());
  await isUsedWithTheKeyboard('Tab, after a swipe');
  await openList();
  await swipe();
  assert.equal(await type('a'), true, 'after a swipe it still remembers the press before');
  assert.equal(rows().length, 6);
}

// Around the workbench stand the theme buttons and the links that open a tab and leave this page as it is.
async function theKeysWorkAfterAPressAroundTheWorkbench() {
  await openApp();
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await importList('Song A');
  const presses = {
    ...Object.fromEntries(['淺色', '深色', '系統'].map((label) => [label, () => need(`header.topbar button[aria-label="${label}"]`)])),
    '前往 Prism in the bar': () => need('header.topbar a[target="_blank"]'),
    '前往 Prism in the footer': () => need('footer a[target="_blank"]'),
    '在 Prism 中查看': () => need('h1 + p a[target="_blank"]'),
  };
  for (const [what, element] of Object.entries(presses)) {
    await pressWith('keyboard', element());
    assert.ok(doc.activeElement === element(), `${what}: a press with the keyboard keeps the focus`);
    await pressWith('pointer', element());
    assert.ok(doc.activeElement === doc.body, `${what}: one with the pointer gives it back`);
  }
  await type(' ');
  assert.ok(plays());
}

// In one column, as on a phone, the parts of the page follow each other in this order.
async function theSongsComeAfterTheWorkbench() {
  await openApp();
  await loadVideo(ADDRESS);
  const parts = ['.aspect-video', '[data-testid="aurora-timeline"]', '[data-testid="aurora-stamp-controls"]', '[data-testid="shortcut-hints"]', '[data-testid="add-song-button"]'];
  const found = Array.from(workspace()!.querySelectorAll(parts.join()));
  assert.deepEqual(found.map((part) => parts.find((selector) => part.matches(selector))), parts);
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
  assert.equal(timer(), '0:01:23');
  assert.equal(readout(), '0:01:23 / 2:10:00');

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
  theWorkbenchFollowsThePlayer,
  theConsoleDoesWhatItSays,
  theKeysWorkAfterAClick,
  aKeyWithCtrlCmdOrAltIsNoKeyOfThePage,
  aHeldKeyStampsOnce,
  theKeysWorkAfterAVTuberIsChosen,
  theKeysWorkAfterAPressAroundTheWorkbench,
  theSongsComeAfterTheWorkbench,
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
  videoLength = 7800;
  readyAtOnce = true;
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
  console.log(`✓ a list survives leaving its video or the page, a refused one keeps its video, what speaks of a video goes with it, the workbench follows the player, its keys work after a click, and the head says what is known (${scenarios.length} scenarios)`);
}
