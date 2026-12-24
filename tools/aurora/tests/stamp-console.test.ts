import assert from 'node:assert/strict';
import { createElement, act, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import type { AuroraSong } from '../src/components/SongListEditor';

// The console under the timeline: where the player is, the start and the end of the selected song, which of them comes
// next, and the keys.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// An error thrown in a listener reaches the window, not the test: printed, and the run fails.
const failUncaught = (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { default: AuroraStampConsole } = await import('../src/components/AuroraStampConsole');
const { default: ShortcutHints } = await import('../src/components/ShortcutHints');
const doc = win.document as unknown as Document;

type ConsoleProps = ComponentProps<typeof AuroraStampConsole>;
const row = (id: number, startSeconds: number, endSeconds: number | null): AuroraSong =>
  ({ id: `s${id}`, name: `Song ${id}`, artist: '', startSeconds, endSeconds });
const nothing = () => {};
const PRESSES = {
  onTogglePlay: nothing, onSeekBackward: nothing, onSeekForward: nothing, onAddSong: nothing,
  onSetStart: nothing, onSeekToStart: nothing, onSetEnd: nothing, onSeekToEnd: nothing,
};
/** The drawing's list, with its last song still open, and the player where the drawing has it. */
const DRAWN: ConsoleProps = {
  songs: [
    row(1, 880, 1171), row(2, 1370, 1585), row(3, 1791, 2060), row(4, 2390, 2710), row(5, 2839, 3093), row(6, 3214, 3435),
    row(7, 3777, null),
  ],
  selectedIndex: 6,
  currentTime: 4095,
  isPlaying: false,
  ...PRESSES,
};

function render(props: Partial<ConsoleProps> = {}): HTMLElement {
  const page = doc.createElement('div');
  page.innerHTML = renderToStaticMarkup(createElement(AuroraStampConsole, { ...DRAWN, ...props }));
  return page;
}
const find = <T extends Element = HTMLElement>(page: ParentNode, testId: string): T => {
  const found = page.querySelector<T>(`[data-testid="${testId}"]`);
  assert.ok(found, `there is a ${testId}`);
  return found;
};
/** Each slot by the label that names it, and the time under it. */
const slots = (page: ParentNode) => Array.from(page.querySelectorAll('[role="group"]'), (slot) => {
  const label = page.querySelector(`[id="${slot.getAttribute('aria-labelledby')}"]`);
  assert.ok(label && slot.contains(label), 'a slot is named by its own label');
  return [label.textContent, label.nextElementSibling?.textContent];
});
/** The one slot marked as next, and the one button that has the accent. */
const next = (page: ParentNode) => {
  const marked = page.querySelectorAll('[data-next="true"]');
  const accented = page.querySelectorAll('.btn-primary');
  assert.deepEqual([marked.length, accented.length], [1, 1], 'one slot is marked, and one button has the accent');
  assert.ok(marked[0]!.contains(accented[0]!), 'the button is in the slot');
  return accented[0]!.getAttribute('data-testid');
};
const disabled = (page: ParentNode) => Array.from(page.querySelectorAll('button:disabled'), (button) => button.getAttribute('data-testid'));
const keys = (page: ParentNode) => Array.from(page.querySelectorAll('kbd'), (key) => key.textContent);

function testAnOpenSongWaitsForItsEnd() {
  const page = render();
  assert.deepEqual(slots(page), [['現在', '1:08:15'], ['開始 · 第 7 首', '1:02:57'], ['結束 · 下一步', '—']]);
  assert.equal(next(page), 'set-end-button');
  assert.deepEqual(disabled(page), ['seek-to-end-button'], 'there is no end to jump to');
  assert.equal(find(page, 'playback-timer').textContent, '1:08:15');
}

// 設定開始 would overwrite the start of the song just finished, so it is never what comes next.
function testAfterAFinishedSongComesANewOne() {
  const page = render({ selectedIndex: 2 });
  assert.deepEqual(slots(page), [['現在 · 下一步', '1:08:15'], ['開始 · 第 3 首', '0:29:51'], ['結束', '0:34:20']]);
  assert.equal(next(page), 'add-next-button');
  assert.deepEqual(disabled(page), []);

  const atZero = render({ songs: [row(1, 0, 0)], selectedIndex: 0, currentTime: 0 });
  assert.deepEqual(slots(atZero), [['現在 · 下一步', '0:00:00'], ['開始 · 第 1 首', '0:00:00'], ['結束', '0:00:00']], 'zero is a time');
  assert.deepEqual(disabled(atZero), []);
}

function testWithoutASelectedSong() {
  const FOUR = ['set-start-button', 'seek-to-start-button', 'set-end-button', 'seek-to-end-button'];
  const none = render({ selectedIndex: null });
  assert.deepEqual(slots(none), [['現在 · 下一步', '1:08:15'], ['開始 · 第 8 首', '—'], ['結束', '—']], 'the number is the one of the song to come');
  assert.equal(next(none), 'add-next-button');
  assert.deepEqual(disabled(none), FOUR);

  // After the last song was deleted the selected index is still 0.
  for (const selectedIndex of [null, 0]) {
    const empty = render({ songs: [], selectedIndex });
    assert.deepEqual(slots(empty), [['現在 · 下一步', '1:08:15'], ['開始 · 第 1 首', '—'], ['結束', '—']]);
    assert.equal(next(empty), 'add-next-button');
    assert.deepEqual(disabled(empty), FOUR);
  }
}

function testTheButtonsSayWhatTheyDo() {
  const page = render();
  const label = (testId: string) => find(page, testId).textContent;
  assert.deepEqual(
    ['add-next-button', 'set-start-button', 'seek-to-start-button', 'set-end-button', 'seek-to-end-button'].map(label),
    ['新增下一首 a', '設定開始 t', '跳到開始 s', '設定結束 m', '跳到結束 e'],
  );
  assert.equal(find(render({ songs: [], selectedIndex: null }), 'add-next-button').textContent, '新增歌曲 a', 'there is no next one in an empty list');

  const player = (isPlaying: boolean) => ['seek-backward-button', 'toggle-play-button', 'seek-forward-button']
    .map((testId) => find(find(render({ isPlaying }), 'aurora-player-controls'), testId).getAttribute('aria-label'));
  assert.deepEqual(player(false), ['倒退 5 秒', '播放', '快轉 5 秒']);
  assert.deepEqual(player(true), ['倒退 5 秒', '暫停', '快轉 5 秒']);
}

// As App binds them: in lowercase, for `event.key` is an uppercase letter only with Shift, which does nothing.
function testTheKeysAreShownAsTheyAreTyped() {
  assert.deepEqual(keys(render()), ['a', 't', 's', 'm', 'e']);
  const hints = doc.createElement('div');
  hints.innerHTML = renderToStaticMarkup(createElement(ShortcutHints));
  assert.deepEqual(keys(hints), ['Space', '←', '→', 'n', 'p', 'a', 'f']);
  assert.deepEqual(Array.from(hints.firstElementChild!.children, (hint) => hint.textContent), [
    'Space 播放／暫停', '← → 5 秒', 'n 下一首', 'p 上一首', 'a 新增歌曲', 'f 查歌曲時長',
    '打字時不會生效。點過影片後，要先點一下頁面空白處。',
  ]);
}

// Its letter then reads as the label beside it does. A light fill under it would cost it contrast.
function testTheKeyOnTheAccentHasNoFill() {
  assert.ok(find(render(), 'set-end-button').querySelector('kbd')!.classList.contains('in-[.btn-primary]:bg-transparent'));
}

// On two columns the player has a line of its own. That is what holds until there are three: with `max-sm:` neither would
// hold between 639 and 640 px, a width that the zoom of a browser can give.
function testThePlayerFillsTheFirstLine() {
  const classes = find(render(), 'aurora-player-controls').classList;
  assert.ok(classes.contains('col-span-2') && classes.contains('sm:col-span-1'), `one line until there are three columns: ${classes}`);
}

function testTwoQuickTapsDoNotZoom() {
  assert.ok(find(render(), 'aurora-stamp-controls').classList.contains('touch-manipulation'));
}

async function testAPress() {
  const did: string[] = [];
  const container = doc.body.appendChild(doc.createElement('div'));
  const root = createRoot(container);
  const listening = Object.fromEntries(Object.keys(PRESSES).map((name) => [name, () => did.push(name)]));
  // A song with both times, so that nothing is disabled.
  await act(async () => root.render(createElement(AuroraStampConsole, { ...DRAWN, selectedIndex: 2, ...listening })));

  const BUTTONS = {
    'seek-backward-button': 'onSeekBackward', 'toggle-play-button': 'onTogglePlay', 'seek-forward-button': 'onSeekForward',
    'add-next-button': 'onAddSong', 'set-start-button': 'onSetStart', 'seek-to-start-button': 'onSeekToStart',
    'set-end-button': 'onSetEnd', 'seek-to-end-button': 'onSeekToEnd',
  };
  assert.equal(container.querySelectorAll('button').length, Object.keys(BUTTONS).length);
  for (const [testId, handler] of Object.entries(BUTTONS)) {
    const button = find(container, testId);
    // As Chrome does: the press puts the focus on the button, then comes the click.
    const press = (detail: number) => act(async () => {
      button.focus();
      button.dispatchEvent(new win.MouseEvent('click', { bubbles: true, detail }) as unknown as Event);
    });
    await press(1);
    assert.deepEqual(did.splice(0), [handler], testId);
    assert.ok(doc.activeElement === doc.body, `${testId}: after a click the focus is on the page again, where the keys work`);
    await press(0);
    assert.deepEqual(did.splice(0), [handler], testId);
    assert.ok(doc.activeElement === button, `${testId}: a press with the keyboard keeps it`);
  }
  await act(async () => root.unmount());
}

testAnOpenSongWaitsForItsEnd();
testAfterAFinishedSongComesANewOne();
testWithoutASelectedSong();
testTheButtonsSayWhatTheyDo();
testTheKeysAreShownAsTheyAreTyped();
testTheKeyOnTheAccentHasNoFill();
testThePlayerFillsTheFirstLine();
testTwoQuickTapsDoNotZoom();
await testAPress();
await win.happyDOM.close();
console.log('✓ the console shows the player and the selected song, says which stamp comes next, names its keys as they are typed, and a click leaves them working');
