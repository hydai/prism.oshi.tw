import assert from 'node:assert/strict';
import { createElement, useEffect, act, type ComponentProps } from 'react';
import { Window } from 'happy-dom';
import type { AuroraSong } from '../src/components/SongListEditor';
import type { fetchItunesDuration } from '../src/lib/itunes';

// The card 歌單 on the editor's own hook: its head, the table with one row to write in, 新增下一首, and the bar that acts
// on the selected song. A press selects, the focus alone never does; after a press with the pointer the page has the
// focus again, where the keys work; and what goes while it has the focus hands it on.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
// An error thrown in a listener or a timer reaches the window or the process, not the test: printed, and the run fails.
const failUncaught = (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));
// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { default: SongCard } = await import('../src/components/SongCard');
const { useAuroraSongEditor } = await import('../src/hooks/useAuroraSongEditor');
const { useConfirm } = await import('../src/hooks/useConfirm');
const doc = win.document as unknown as Document;

type CardProps = ComponentProps<typeof SongCard>;
type Editor = ReturnType<typeof useAuroraSongEditor>;
const song = (songName: string, artist: string, startSeconds: number, endSeconds: number | null) => ({ songName, artist, startSeconds, endSeconds });
/** The drawing's list, with its last song still open. */
const DRAWN = [
  song('喜歡討厭你', '河仁傑', 880, 1171), song('잔소리 (嘮叨)', 'IU', 1370, 1585), song('你最珍貴', '張學友', 1791, 2060),
  song('屋頂', '周杰倫 (Jay Chou)', 2390, 2710), song('珊瑚海', '周杰倫 (Jay Chou)', 2839, 3093), song('PK', '梁靜茹', 3214, 3435),
  song('廣島之戀', '', 3777, null),
];
const many = (count: number) => Array.from({ length: count }, (_, index) => song(`Song ${index + 1}`, 'Artist', index * 240, index * 240 + 200));

/** Where the player was sent, and where it is. */
const seeks: number[] = [];
let playerTime = 0;
const player = { current: { getCurrentTime: () => playerTime, seekTo: (seconds: number) => { seeks.push(seconds); } } } as never;
/** The lookups that are out, each answered when the test says so. */
const lookups: Array<(durationSec: number | null) => void> = [];
const lookup: typeof fetchItunesDuration = () => new Promise((resolve) => {
  lookups.push((durationSec) => resolve({ durationSec } as Awaited<ReturnType<typeof fetchItunesDuration>>));
});

const idleList: CardProps['currentList'] = { load: async () => {}, loading: false, waits: false, message: null };
let editor!: Editor;
const dialogs: string[] = [];
function Page(props: Partial<CardProps>) {
  const value = useAuroraSongEditor('video-a', player, lookup);
  const confirm = useConfirm();
  useEffect(() => { editor = value; });
  return createElement(SongCard, {
    editor: value,
    archived: 'none',
    currentList: idleList,
    confirm,
    onOpenDialog: (dialog) => dialogs.push(dialog),
    ...props,
  });
}

let container!: HTMLElement;
let root!: ReturnType<typeof createRoot>;
/** The card on a page of its own, with these songs, the first of them selected. */
async function openCard(songs = DRAWN, props: Partial<CardProps> = {}) {
  win.localStorage.clear();
  playerTime = 0;
  seeks.length = 0;
  lookups.length = 0;
  dialogs.length = 0;
  doc.body.replaceChildren();
  container = doc.body.appendChild(doc.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(createElement(Page, props)));
  if (songs.length > 0) await act(async () => editor.importSongs(songs, 'replace'));
}
const closeCard = () => act(async () => root.unmount());

const get = <T extends Element = HTMLElement>(selector: string, part: ParentNode = container) => part.querySelector<T>(selector);
const need = <T extends Element = HTMLElement>(selector: string, part: ParentNode = container): T => {
  const found = get<T>(selector, part);
  assert.ok(found, `the card has ${selector}`);
  return found;
};
const byTestId = (testId: string) => need<HTMLButtonElement>(`[data-testid="${testId}"]`);
const buttons = (part: ParentNode = container) => Array.from(part.querySelectorAll('button'));
const button = (label: string, part: ParentNode = container) => {
  const found = buttons(part).find((one) => one.textContent === label);
  assert.ok(found, `there is a ${label} button`);
  return found;
};
const texts = (elements: Iterable<Element>) => Array.from(elements, (element) => element.textContent);
const waits = (one: Element) => one.getAttribute('aria-disabled') === 'true';

const rows = () => Array.from(container.querySelectorAll<HTMLElement>('[data-testid="song-row"]'));
/** The cells of the nth song: #, 歌名, 原唱, 開始, 結束. */
const cells = (n: number) => Array.from(rows()[n - 1]!.children) as HTMLElement[];
const cellButton = (n: number, column: number) => need<HTMLButtonElement>('button', cells(n)[column]!);
const numberOf = (n: number) => cellButton(n, 0);
const nameOf = (n: number) => cellButton(n, 1);
const artistOf = (n: number) => cellButton(n, 2);
const startOf = (n: number) => cellButton(n, 3);
const endOf = (n: number) => cellButton(n, 4);
const field = (label: string) => get<HTMLInputElement>(`input[aria-label="${label}"]`);
const selectedNumbers = () => rows().flatMap((_, index) => (numberOf(index + 1).getAttribute('aria-pressed') === 'true' ? [index + 1] : []));
const bar = () => Array.from(container.querySelectorAll<HTMLElement>('[role="group"]'))
  .find((group) => doc.getElementById(group.getAttribute('aria-labelledby') ?? '')?.textContent?.startsWith('已選取第'));
const barText = () => (bar() ? doc.getElementById(bar()!.getAttribute('aria-labelledby')!)!.textContent : undefined);
const question = () => get('[role="alertdialog"]');
/** What the open question says, or null. */
const asked = () => question() && need('p', question()!).textContent;
const names = () => editor.songs.map(({ name }) => name);
const ends = () => editor.songs.map(({ endSeconds }) => endSeconds);

/** When the last press came, in ms. Each comes a second after the one before, unless a test has it come sooner. */
let pressedAt = 0;
/** Sends an event as one of that time. */
const send = (element: HTMLElement, event: InstanceType<typeof win.Event>) => {
  Object.defineProperty(event, 'timeStamp', { value: pressedAt });
  element.dispatchEvent(event as unknown as Event);
};
/**
 * As Chrome does it: the press puts the focus on the button, then comes the click, whose `detail` is 0 for a key. Only one
 * with the pointer has a pointerdown, `held` ms before its click.
 */
const press = (element: HTMLElement, device: 'pointer' | 'keyboard' = 'pointer', { detail = 1, after = 1000, held = 0 } = {}) => act(async () => {
  pressedAt += after;
  if (device === 'pointer') send(element, new win.PointerEvent('pointerdown', { bubbles: true }));
  element.focus();
  pressedAt += held;
  send(element, new win.MouseEvent('click', { bubbles: true, detail: device === 'pointer' ? detail : 0 }));
});
/** Two quick presses in one place, on whatever is there by then. */
async function doublePress(target: () => HTMLElement) {
  await press(target());
  await press(target(), 'pointer', { detail: 2, after: 200 });
  await act(async () => target().dispatchEvent(new win.MouseEvent('dblclick', { bubbles: true, detail: 2 }) as unknown as Event));
}
/** A key goes to whatever has the focus; whether its default action was taken away. */
async function type(key: string, init: Record<string, unknown> = {}): Promise<boolean> {
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { doc.activeElement!.dispatchEvent(event as unknown as Event); });
  return event.defaultPrevented;
}
/** Types into the field that has the focus: React reads the value from the event that follows. */
async function write(value: string) {
  const input = doc.activeElement as HTMLInputElement;
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLInputElement.prototype, 'value')!.set!.call(input, value);
    input.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
  });
}
const onPage = () => doc.activeElement === doc.body;
const has = (element: Element | null) => element !== null && doc.activeElement === element;

// --- The card ---

async function testTheHead() {
  await openCard();
  const card = need('section.card');
  assert.equal(doc.getElementById(card.getAttribute('aria-labelledby')!)?.outerHTML.slice(0, 3), '<h2');
  assert.equal(need('h2').textContent, '歌單');
  assert.equal(need('h2 + .mono').textContent, '7 首');
  const inHead = () => buttons().slice(0, buttons().indexOf(numberOf(1)));
  assert.deepEqual(texts(inHead()), ['貼上匯入', '匯出文字', '填入時長', '清除']);
  await press(byTestId('import-button'));
  await press(byTestId('export-button'));
  assert.deepEqual(dialogs, ['import', 'export']);
  assert.deepEqual([byTestId('export-button').disabled, byTestId('fill-all-durations-button').disabled], [false, false]);
  await closeCard();

  await openCard([song('', '', 60, null)]);
  assert.deepEqual([byTestId('export-button').disabled, byTestId('fill-all-durations-button').disabled], [false, true], 'no name, no duration to look up');
  await closeCard();

  await openCard([]);
  assert.equal(need('h2 + .mono').textContent, '0 首');
  assert.deepEqual(texts(buttons()), ['貼上匯入', '匯出文字', '填入時長', '新增歌曲 a'], 'nothing to clear, and no bar');
  assert.deepEqual([byTestId('export-button').disabled, byTestId('fill-all-durations-button').disabled], [true, true]);
  assert.deepEqual(texts(byTestId('song-list-editor').children), ['尚未新增歌曲', '按「新增歌曲」記下現在的時間，或用「貼上匯入」']);
  assert.ok(get('.hint') === null, 'without a song there is no time to edit');
  playerTime = 83.4;
  await press(byTestId('add-song-button'));
  assert.deepEqual(editor.songs.map(({ startSeconds }) => startSeconds), [83]);
  assert.equal(byTestId('add-song-button').textContent, '新增下一首 a');
  await closeCard();
}

async function testLoadingTheCurrentList() {
  const loadButton = () => get<HTMLButtonElement>('[data-testid="load-current-button"]');
  const shown = async (archived: CardProps['archived']) => {
    await openCard(DRAWN, { archived });
    const button = loadButton();
    await closeCard();
    return button !== null;
  };
  // After a check that failed, loading says itself what is wrong. Without a VTuber there is no check.
  assert.deepEqual(
    [await shown('archived'), await shown('failed'), await shown('asking'), await shown('not-archived'), await shown('none')],
    [true, true, false, false, false],
  );

  const asks: Array<Parameters<CardProps['currentList']['load']>[0]> = [];
  const list = (state: Partial<CardProps['currentList']>): CardProps['currentList'] => ({
    ...idleList,
    load: async (confirmReplace) => { asks.push(confirmReplace); },
    ...state,
  });
  // The question of a list that is there says itself what it waits for.
  for (const [loading, label] of [[true, '載入中…'], [false, '載入目前歌單']] as const) {
    await openCard(DRAWN, { archived: 'archived', currentList: list({ loading, waits: true }) });
    assert.equal(loadButton()!.textContent, label);
    assert.ok(waits(loadButton()!) && !loadButton()!.disabled, 'it keeps the focus while it waits');
    await press(loadButton()!);
    assert.equal(asks.length, 0, 'and a press does nothing');
    await closeCard();
  }

  await openCard(DRAWN, { archived: 'archived', currentList: list({ message: '這支影片還沒有收錄的歌單' }) });
  assert.equal(need('[role="status"] > .note').textContent, '這支影片還沒有收錄的歌單');
  assert.equal(loadButton()!.textContent, '載入目前歌單');
  assert.ok(!waits(loadButton()!));
  await press(loadButton()!, 'keyboard');
  assert.equal(asks.length, 1);
  // The loader asks here before it replaces what the editor holds, and calls it off when the load is cancelled.
  const controller = new AbortController();
  let answer: boolean | undefined;
  const ask = () => act(async () => { void asks[0]!(controller.signal).then((yes) => { answer = yes; }); });
  await ask();
  assert.equal(asked(), '要用目前歌單取代編輯器裡的內容嗎？');
  assert.deepEqual(texts(buttons(question()!)), ['取消', '取代']);
  await press(button('取代', question()!), 'keyboard');
  assert.equal(answer, true);
  assert.ok(has(loadButton()), 'and the focus is back on the button');
  assert.equal(await type('Enter', { repeat: true }), true, 'where the Enter that is still down does not load again');
  assert.equal(await type('Enter'), false, 'a new one does');
  await ask();
  await act(async () => controller.abort());
  assert.deepEqual([asked(), answer], [null, false]);
  await closeCard();
}

async function testFillingTheDurations() {
  // An end of a song without a name stays as it is, so nothing is asked about it.
  await openCard([song('喜歡討厭你', '河仁傑', 880, null), song('잔소리 (嘮叨)', 'IU', 1370, null), song('', '', 1791, 2060)]);
  const fill = byTestId('fill-all-durations-button');
  const progress = need('[aria-live="polite"]');
  assert.equal(progress.textContent, '', 'a region that is there before it has something to say');
  await press(fill);
  assert.equal(asked(), null, 'no end is written over');
  assert.ok(onPage());
  assert.equal(progress.textContent, '填入中 1/2...');
  assert.equal(fill.textContent, '填入時長', 'the button says what it does, not how far it is');
  assert.ok(waits(fill) && !fill.disabled);
  assert.equal(byTestId('fill-duration-button').textContent, '查詢中…');
  assert.ok(waits(byTestId('fill-duration-button')));
  await press(fill);
  await press(byTestId('fill-duration-button'));
  assert.equal(lookups.length, 1, 'one lookup at a time');
  await act(async () => lookups[0]!(200));
  assert.equal(progress.textContent, '填入中 2/2...');
  await act(async () => lookups[1]!(null));
  assert.equal(progress.textContent, '完成：1 首填入，1 首未找到');
  assert.ok(progress === need('[aria-live="polite"]'));
  assert.ok(!waits(fill));
  assert.deepEqual(ends(), [880 + 200, null, 2060]);
  await closeCard();
}

// An end may have been stamped by hand, and there is no way back.
async function testFillingAsksBeforeItWritesOverAnEnd() {
  await openCard([...DRAWN.slice(0, 3), song('廣島之戀', '', 3777, null), song(' ', '', 4000, 4100)]);
  const fill = byTestId('fill-all-durations-button');
  const before = ends();
  await press(fill, 'keyboard');
  assert.equal(asked(), '有 3 首已經有結束時間，會換成查到的時長。要繼續嗎？', 'as many as have a name and an end');
  assert.deepEqual(texts(buttons(question()!)), ['取消', '填入']);
  await press(button('取消', question()!), 'keyboard');
  assert.deepEqual([asked(), lookups.length, ends()], [null, 0, before], 'nothing happens without a yes');
  assert.ok(has(fill), 'the focus is back on the button that asked');
  assert.equal(await type('Enter', { repeat: true }), true, 'where the Enter that is still down does not ask again');
  assert.equal(await type('Enter'), false, 'a new one does');

  // The page goes on around the question. What is filled in is the list as it is at the answer, and a lookup that is out
  // by then is called off: 填入時長 looks its song up as well.
  await press(fill);
  await press(numberOf(2));
  await press(button('刪除', bar()!));
  await act(async () => editor.updateSong(1, { name: '你最珍貴 (Live)' }));
  await press(byTestId('fill-duration-button'));
  assert.equal(lookups.length, 1);
  await press(button('填入', question()!));
  assert.equal(asked(), null);
  assert.ok(onPage());
  const progress = need('[aria-live="polite"]');
  assert.equal(progress.textContent, '填入中 1/3...');
  await act(async () => lookups[0]!(999));
  assert.deepEqual([lookups.length, progress.textContent, waits(fill)], [2, '填入中 1/3...', true], 'the one that was out does not end it');
  assert.deepEqual(ends(), [1171, 2060, null, 4100], 'nor is its answer taken');
  for (const [answered, length] of [200, 210, 220].entries()) await act(async () => lookups[answered + 1]!(length));
  assert.equal(progress.textContent, '完成：3 首填入，0 首未找到');
  assert.deepEqual(editor.songs.map(({ name, endSeconds }) => [name, endSeconds]), [
    ['喜歡討厭你', 880 + 200], ['你最珍貴 (Live)', 1791 + 210], ['廣島之戀', 3777 + 220], [' ', 4100],
  ]);
  await closeCard();
}

async function testClear() {
  await openCard();
  await press(button('清除'), 'keyboard');
  assert.equal(asked(), '確定要清除所有歌曲嗎？此操作無法復原。');
  assert.deepEqual(texts(buttons(question()!)), ['取消', '清除']);
  assert.equal(editor.songs.length, 7, 'nothing happens before the answer');
  await press(button('取消', question()!), 'keyboard');
  assert.equal(editor.songs.length, 7);
  assert.ok(has(button('清除')), 'the focus is back on the button that asked');
  assert.equal(await type('Enter', { repeat: true }), true, 'where the Enter that is still down does not ask again');
  assert.equal(await type('Enter'), false, 'a new one does');

  await press(button('清除'), 'keyboard');
  await press(button('清除', question()!), 'keyboard');
  assert.equal(editor.songs.length, 0);
  assert.ok(has(byTestId('add-song-button')), 'which is gone with the songs: 新增歌曲 has it');
  assert.equal(await type('Enter', { repeat: true }), true, 'where the Enter that is still down adds nothing');
  assert.equal(await type('Enter'), false);
  await closeCard();

  // The songs may also go after the question has, or while it is open.
  await openCard();
  button('清除').focus();
  await act(async () => editor.clearSongs());
  assert.ok(has(byTestId('add-song-button')), 'a button that goes with the focus hands it on');
  await closeCard();
  await openCard(DRAWN.slice(0, 1));
  await press(button('清除'), 'keyboard');
  await press(button('刪除', bar()!));
  await press(button('取消', question()!), 'keyboard');
  assert.ok(has(byTestId('add-song-button')), 'and so does a question whose button is gone');
  await closeCard();

  await openCard();
  await press(button('清除'));
  await press(button('清除', question()!));
  assert.equal(editor.songs.length, 0);
  assert.ok(onPage(), 'after the pointer the page has it');
  await closeCard();
}

async function testTheBarActsOnTheSelectedSong() {
  await openCard();
  await press(numberOf(3));
  assert.equal(barText(), '已選取第 3 首');
  assert.deepEqual(texts(buttons(bar()!)), ['上移', '下移', '查歌曲時長', '刪除']);
  const inBar = (label: string) => button(label, bar()!);

  await press(inBar('上移'));
  assert.deepEqual([names().slice(0, 3), barText()], [['喜歡討厭你', '你最珍貴', '잔소리 (嘮叨)'], '已選取第 2 首']);
  await press(inBar('下移'));
  assert.deepEqual([names().slice(0, 3), barText()], [['喜歡討厭你', '잔소리 (嘮叨)', '你最珍貴'], '已選取第 3 首']);

  // At the ends of the list the button just pressed waits, and keeps the focus.
  await press(numberOf(2));
  assert.deepEqual([waits(inBar('上移')), waits(inBar('下移'))], [false, false]);
  await press(inBar('上移'), 'keyboard');
  assert.deepEqual([barText(), waits(inBar('上移')), inBar('上移').disabled], ['已選取第 1 首', true, false]);
  assert.ok(has(inBar('上移')));
  const before = names();
  await press(inBar('上移'), 'keyboard');
  assert.deepEqual([names(), barText()], [before, '已選取第 1 首']);
  await press(numberOf(7));
  assert.deepEqual([waits(inBar('上移')), waits(inBar('下移'))], [false, true]);
  await press(inBar('下移'));
  assert.deepEqual([names(), barText()], [before, '已選取第 7 首']);

  // 查歌曲時長 looks up this one song.
  await press(numberOf(7));
  assert.ok(byTestId('fill-duration-button') === inBar('查歌曲時長'));
  await press(inBar('查歌曲時長'), 'keyboard');
  assert.ok(waits(inBar('查詢中…')) && has(inBar('查詢中…')));
  await act(async () => lookups[0]!(300));
  assert.equal(editor.songs[6]!.endSeconds, 3777 + 300);
  assert.ok(!waits(inBar('查歌曲時長')));
  await act(async () => editor.updateSong(6, { name: ' ' }));
  assert.ok(waits(inBar('查歌曲時長')), 'without a name there is nothing to look up');
  await press(inBar('查歌曲時長'));
  assert.equal(lookups.length, 1);
  await closeCard();
}

async function testDeleting() {
  await openCard(DRAWN.slice(0, 3));
  await press(numberOf(2));
  const remove = () => button('刪除', bar()!);
  await press(remove(), 'keyboard');
  assert.deepEqual([names(), barText()], [['喜歡討厭你', '你最珍貴'], '已選取第 1 首']);
  assert.ok(has(remove()));
  assert.equal(await type('Enter', { repeat: true }), true, 'a held Enter deletes one song');
  assert.equal(await type('Enter'), false, 'a new one the next');

  await press(remove(), 'keyboard');
  await press(remove(), 'keyboard');
  assert.deepEqual([names(), barText()], [[], undefined], 'with the last song the bar goes');
  assert.ok(has(byTestId('add-song-button')), 'and the focus that was in it is on 新增歌曲');
  await closeCard();

  await openCard(DRAWN.slice(0, 1));
  await press(remove());
  assert.ok(onPage(), 'a pointer leaves it on the page');
  await closeCard();
}

// The bar stays under the pointer, and another song is selected then: the second half of a double press would delete it.
async function testADoublePressDeletesOneSong() {
  await openCard(DRAWN);
  const remove = (after: number, device: 'pointer' | 'keyboard', held = 0) => press(button('刪除', bar()!), device, { after, held });
  for (const device of ['pointer', 'keyboard'] as const) {
    const left = names().length - 1;
    await remove(1000, device);
    await remove(200, device);
    await remove(299, device);
    assert.equal(names().length, left, `${device}: nothing more goes for half a second`);
    assert.ok(device === 'pointer' ? onPage() : has(button('刪除', bar()!)));
    await remove(1, device);
    assert.equal(names().length, left - 1, `${device}: a press after that deletes the next`);
  }
  // When it goes down counts: the second one may be slow, and come up later than that.
  const left = names().length;
  await remove(499, 'pointer', 200);
  assert.equal(names().length, left, 'down in time and up after it');
  await remove(1, 'pointer', 200);
  assert.equal(names().length, left - 1, 'down after it');
  // A click may have no pointerdown: then neither the press before it counts, nor one that came up elsewhere.
  pressedAt += 1000;
  await act(async () => send(button('刪除', bar()!), new win.MouseEvent('click', { bubbles: true, detail: 1 })));
  assert.equal(names().length, left - 2, 'one made by a script counts by itself');
  pressedAt += 100;
  await act(async () => send(button('刪除', bar()!), new win.PointerEvent('pointerdown', { bubbles: true })));
  await remove(1000, 'keyboard');
  assert.equal(names().length, left - 3, 'and so does one made by a key');
  await closeCard();
}

// Chrome gives a button that is clicked the focus, and Space would press it once more instead of playing.
async function testAPressWithThePointerGivesTheFocusBack() {
  await openCard(DRAWN, { archived: 'archived' });
  await press(numberOf(4));
  const inBar = (label: string) => () => button(label, bar()!);
  for (const [what, target] of [
    ['貼上匯入', () => byTestId('import-button')], ['匯出文字', () => byTestId('export-button')],
    ['載入目前歌單', () => byTestId('load-current-button')], ['填入時長', () => byTestId('fill-all-durations-button')], ['清除', () => button('清除')],
    ['the number', () => numberOf(4)], ['the start', () => startOf(4)], ['the end', () => endOf(4)],
    ['上移', inBar('上移')], ['下移', inBar('下移')], ['查歌曲時長', () => byTestId('fill-duration-button')],
    ['刪除', inBar('刪除')], ['新增下一首', () => byTestId('add-song-button')],
  ] as Array<[string, () => HTMLElement]>) {
    const pressed = target();
    await press(pressed);
    if (question()) await press(button('取消', question()!));
    assert.ok(onPage(), `${what}: the page has the focus`);
    await press(target(), 'keyboard');
    if (question()) await press(button('取消', question()!), 'keyboard');
    assert.ok(has(target()), `${what}: a press with a key keeps it`);
    (doc.activeElement as HTMLElement).blur();
  }
  await closeCard();
}

// --- The table ---

// A phone shows its rows as blocks, and a browser then forgets that they are a table.
async function testTheTableSaysThatItIsOne() {
  await openCard();
  const table = need('table.table.table-stack');
  assert.equal(table.getAttribute('role'), 'table');
  assert.deepEqual(Array.from(table.children, (part) => [part.tagName, part.getAttribute('role')]), [['THEAD', 'rowgroup'], ['TBODY', 'rowgroup']]);
  const lines = Array.from(table.querySelectorAll('tr'));
  assert.equal(lines.length, 8);
  for (const line of lines) assert.equal(line.getAttribute('role'), 'row');
  assert.deepEqual(
    Array.from(lines[0]!.children, (head) => [head.tagName, head.getAttribute('role'), head.getAttribute('scope'), head.textContent]),
    ['#', '歌名', '原唱', '開始', '結束'].map((text) => ['TH', 'columnheader', 'col', text]),
  );
  for (const line of lines.slice(1)) {
    assert.deepEqual(Array.from(line.children, (cell) => [cell.tagName, cell.getAttribute('role')]), Array(5).fill(['TD', 'cell']));
  }
  assert.ok(byTestId('song-list-editor').classList.contains('touch-manipulation'), 'two quick taps on a time do not zoom');
  await closeCard();
}

async function testARowReads() {
  await openCard([...DRAWN.slice(0, 1), song('', '', 0, null), song('<b>x</b>', '<i>y</i>', 36177, 36178)]);
  await press(numberOf(1));
  assert.deepEqual([numberOf(2).textContent, nameOf(2).textContent, artistOf(2).textContent, startOf(2).textContent, endOf(2).textContent], ['02', '歌名', '原唱', '0:00:00', '—']);
  assert.deepEqual(texts([nameOf(3), artistOf(3), startOf(3), endOf(3)]), ['<b>x</b>', '<i>y</i>', '10:02:57', '10:02:58'], 'a name is text');
  assert.deepEqual([1, 2, 3].map((n) => numberOf(n).getAttribute('aria-label')), ['選取第 1 首：喜歡討厭你', '選取第 2 首：未命名歌曲', '選取第 3 首：<b>x</b>']);
  assert.deepEqual([startOf(1), endOf(1), endOf(2)].map((time) => time.getAttribute('aria-label')), ['第 1 首開始時間 0:14:40', '第 1 首結束時間 0:19:31', '第 2 首結束時間，還沒有設定']);
  for (const time of [startOf(1), endOf(1), endOf(2)]) assert.equal(time.title, '點擊跳轉 / 雙擊編輯');
  assert.deepEqual(selectedNumbers(), [1]);
  await press(numberOf(3));
  assert.deepEqual(selectedNumbers(), [3]);
  await closeCard();
}

async function testAPressOnANameWritesInIt() {
  await openCard();
  assert.ok(!cells(1)[1]!.querySelector('button') && !cells(1)[2]!.querySelector('button'), 'the selected row has fields');
  assert.deepEqual([field('第 1 首歌曲名稱')!.value, field('第 1 首原唱')!.value], ['喜歡討厭你', '河仁傑']);
  assert.deepEqual([field('第 1 首歌曲名稱')!.placeholder, field('第 1 首原唱')!.placeholder], ['歌名', '原唱']);
  assert.equal(container.querySelectorAll('input').length, 2, 'and no other row');
  // A long name takes several lines in a row, and one in a field. If the row gave up that height, the rows below would
  // move with the selection, and the second press of a double press would open the time of another song.
  assert.deepEqual(texts([1, 2].map((n) => cells(1)[n]!.querySelector('.invisible')!)), ['喜歡討厭你', '河仁傑'], 'beside its text, unseen, which keeps the height of the row');

  for (const device of ['pointer', 'keyboard'] as const) {
    await press(numberOf(1));
    await press(nameOf(4), device);
    const name = field('第 4 首歌曲名稱');
    assert.deepEqual(selectedNumbers(), [4], device);
    assert.ok(has(name), `${device}: the field has the focus`);
    assert.deepEqual([name!.selectionStart, name!.selectionEnd], [2, 2], 'with the caret at its end');
    await press(artistOf(5), device);
    const artist = field('第 5 首原唱');
    assert.deepEqual(selectedNumbers(), [5]);
    assert.ok(has(artist));
    assert.deepEqual([artist!.selectionStart, artist!.selectionEnd], [14, 14]);
  }

  // Once it is taken, a press is over: the next selection leaves the focus alone.
  await press(numberOf(6));
  assert.ok(onPage());
  await closeCard();
}

async function testWhatIsTypedIsInTheSongAtOnce() {
  await openCard();
  await press(nameOf(7));
  await write('廣島之戀 (合唱)');
  assert.equal(editor.songs[6]!.name, '廣島之戀 (合唱)');
  field('第 7 首原唱')!.focus();
  await write('張洪量');
  assert.equal(editor.songs[6]!.artist, '張洪量');
  await write('張洪量/莫文蔚');
  await type('Escape');
  assert.equal(editor.songs[6]!.artist, '', 'Escape puts back what the field held when it got the focus');
  assert.ok(has(field('第 7 首原唱')), 'and stays in it');
  await write('張洪量/莫文蔚');
  await type('Enter');
  assert.ok(onPage(), 'Enter leaves it, so that the keys work again');
  assert.deepEqual([editor.songs[6]!.name, editor.songs[6]!.artist], ['廣島之戀 (合唱)', '張洪量/莫文蔚']);
  await act(async () => field('第 7 首原唱')!.focus());
  await write('');
  await type('Escape');
  assert.equal(editor.songs[6]!.artist, '張洪量/莫文蔚', 'each time what it held then');
  await closeCard();
}

// While an IME composes, Enter picks a word and Escape drops it. Safari sends the key that ends it with keyCode 229.
async function testAnImeKeepsItsKeys() {
  await openCard();
  await press(nameOf(7));
  await write('廣島');
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    await type('Escape', init);
    assert.equal(editor.songs[6]!.name, '廣島');
    await type('Enter', init);
    assert.ok(has(field('第 7 首歌曲名稱')));
  }
  // The Enter that pressed the name may still be down as the field appears.
  await type('Enter', { repeat: true });
  assert.ok(has(field('第 7 首歌曲名稱')));
  await type('Enter');
  assert.ok(onPage());

  await doublePress(() => startOf(7));
  await write('0:10');
  for (const init of [{ isComposing: true }, { keyCode: 229 }]) {
    await type('Escape', init);
    await type('Enter', init);
    assert.ok(has(field('第 7 首開始時間')), 'nor does a time');
  }
  await closeCard();
}

async function testTheFocusAloneSelectsNothing() {
  await openCard();
  const controls = () => Array.from(container.querySelectorAll<HTMLElement>('button, input'));
  assert.ok(controls().length > 40);
  for (let index = 0; index < controls().length; index += 1) {
    const control = controls()[index]!;
    await act(async () => control.focus());
    assert.ok(has(control));
    assert.deepEqual(selectedNumbers(), [1], control.getAttribute('aria-label') ?? control.textContent!);
  }
  await closeCard();
}

async function testAPressOnATimeJumps() {
  await openCard();
  await press(startOf(4));
  assert.deepEqual([selectedNumbers(), seeks], [[4], [2390]]);
  await press(endOf(2), 'keyboard');
  assert.deepEqual([selectedNumbers(), seeks], [[2], [2390, 1585]]);
  await press(endOf(7));
  assert.deepEqual([selectedNumbers(), seeks], [[7], [2390, 1585]], 'without an end there is nowhere to jump');
  await closeCard();
}

async function testATimeIsEditedInPlace() {
  await openCard();
  const start = () => field('第 4 首開始時間');
  await doublePress(() => startOf(4));
  assert.deepEqual(selectedNumbers(), [4]);
  assert.ok(has(start()));
  assert.deepEqual([start()!.value, start()!.selectionStart, start()!.selectionEnd], ['0:39:50', 0, 7], 'the time, to be typed over');
  await write('0:40:05');
  assert.equal(editor.songs[3]!.startSeconds, 2390, 'a half typed time is no time');
  await type('Enter');
  assert.equal(editor.songs[3]!.startSeconds, 2405);
  assert.ok(onPage(), 'the keys work again');

  // F2 is the way of the keyboard, and gives the focus back to the button.
  await act(async () => startOf(5).focus());
  assert.deepEqual(selectedNumbers(), [4]);
  assert.equal(await type('F2'), true);
  assert.deepEqual(selectedNumbers(), [5], 'the row that is edited is the selected one');
  await write('47:30');
  assert.equal(await type('Enter'), true, 'Enter ends the edit and no more: the browser would press the button that has the focus by then');
  assert.equal(editor.songs[4]!.startSeconds, 2850);
  assert.ok(has(startOf(5)));
  assert.equal(await type('Enter', { repeat: true }), true, 'nor does it press while it stays down');
  assert.equal(await type('Enter'), false, 'a new one does');
  await type('F2');
  await write('9:99:99');
  await type('Escape');
  assert.equal(editor.songs[4]!.startSeconds, 2850, 'Escape drops what was typed');
  assert.ok(has(startOf(5)));

  // What cannot be read changes nothing, however the field is left.
  for (const text of ['', '—', 'abc', '1:2:3:4']) {
    await type('F2');
    await write(text);
    await act(async () => numberOf(1).focus());
    assert.equal(editor.songs[4]!.startSeconds, 2850, text);
    assert.ok(has(numberOf(1)), 'and the focus stays where it went');
    await act(async () => startOf(5).focus());
  }
  await type('F2');
  await write('0:48:00');
  await act(async () => numberOf(1).focus());
  assert.equal(editor.songs[4]!.startSeconds, 2880, 'leaving the field keeps a time that can be read');
  assert.deepEqual(seeks, [2390, 2390], 'and nothing but the presses moved the player');
  await closeCard();
}

async function testAnEndCanBeSetAndCleared() {
  await openCard();
  const edit = async (n: number, text: string) => {
    await act(async () => endOf(n).focus());
    await type('F2');
    await write(text);
    await type('Enter');
    return editor.songs[n - 1]!.endSeconds;
  };
  assert.equal(await edit(7, '1:07:30'), 4050, 'an end where there was none');
  assert.equal(await edit(7, 'abc'), 4050);
  assert.equal(await edit(7, ''), null);
  assert.equal(await edit(6, '—'), null);
  assert.deepEqual([endOf(6).textContent, endOf(7).textContent], ['—', '—']);
  await act(async () => endOf(6).focus());
  await type('F2');
  assert.equal(field('第 6 首結束時間')!.value, '—');
  await type('Enter');
  assert.equal(editor.songs[5]!.endSeconds, null, 'left as it was');
  await closeCard();
}

// A tooltip says it too, but a phone has none, and nobody guesses F2.
async function testALineSaysHowATimeIsEdited() {
  await openCard(DRAWN.slice(0, 1));
  const line = need('[data-testid="song-list-editor"] + .hint');
  assert.equal(line.textContent, '點一下時間會跳到那裡，點兩下（或按 F2）可以修改');
  assert.equal(need('.max-sm\\:hidden', line).textContent, '（或按 F2）', 'a phone has no such key');
  await closeCard();
}

// The next key is usually `m`, which a field would swallow.
async function testANewSongTakesNoFocus() {
  await openCard();
  playerTime = 4100;
  await press(byTestId('add-song-button'));
  assert.deepEqual([selectedNumbers(), barText()], [[8], '已選取第 8 首']);
  assert.ok(onPage());
  await act(async () => editor.addSong());
  assert.deepEqual(selectedNumbers(), [9]);
  assert.ok(onPage());
  assert.equal(field('第 9 首歌曲名稱')!.value, '');
  await closeCard();
}

// happy-dom lays nothing out, so the page is put together here: a table whose head and rows are 44 px high each, in a
// box of 220 px that scrolls, further down a page that must stay where it is.
async function testTheSelectedRowComesIntoView() {
  // What of the box shows its rows, between its borders.
  const BOX_TOP = 300;
  const BOX_HEIGHT = 220;
  const BORDER = 1;
  const HIGH = 44;
  const prototype = win.HTMLElement.prototype as unknown as HTMLElement;
  const { getBoundingClientRect } = prototype;
  const inner = { clientTop: Object.getOwnPropertyDescriptor(prototype, 'clientTop')!, clientHeight: Object.getOwnPropertyDescriptor(prototype, 'clientHeight')! };
  const strayed: string[] = [];
  const own = { scrollIntoView: prototype.scrollIntoView, scrollTo: win.scrollTo, scrollBy: win.scrollBy };
  prototype.scrollIntoView = () => { strayed.push('scrollIntoView'); };
  Object.assign(win, { scrollTo: () => strayed.push('scrollTo'), scrollBy: () => strayed.push('scrollBy') });
  const box = () => byTestId('song-list-editor') as unknown as HTMLElement;
  const rect = (top: number, height: number) => ({ top, bottom: top + height, height, left: 0, right: 0, width: 0, x: 0, y: top }) as DOMRect;
  Object.defineProperties(prototype, {
    clientTop: { configurable: true, get(this: HTMLElement) { return this === box() ? BORDER : 0; } },
    clientHeight: { configurable: true, get(this: HTMLElement) { return this === box() ? BOX_HEIGHT : 0; } },
  });
  prototype.getBoundingClientRect = function (this: HTMLElement) {
    if (this === box()) return rect(BOX_TOP - BORDER, BOX_HEIGHT + 2 * BORDER);
    const top = BOX_TOP - box().scrollTop;
    if (this.tagName === 'TABLE') return rect(top, (rows().length + 1) * HIGH);
    const index = rows().indexOf(this);
    return index === -1 ? rect(0, 0) : rect(top + (index + 1) * HIGH, HIGH);
  };
  const isInView = (n: number) => {
    const { top, bottom } = rows()[n - 1]!.getBoundingClientRect();
    return top >= BOX_TOP && bottom <= BOX_TOP + BOX_HEIGHT;
  };
  try {
    await openCard(many(50));
    assert.equal(box().scrollTop, 0);
    await act(async () => editor.selectSong(2));
    assert.equal(box().scrollTop, 0, 'a row that is in view moves nothing');
    await act(async () => editor.selectSong(29));
    assert.ok(isInView(30), 'a row further down');
    assert.equal(box().scrollTop, 31 * HIGH - BOX_HEIGHT, 'no further than it takes');
    for (let n = 51; n <= 60; n += 1) {
      await act(async () => editor.addSong());
      assert.ok(isInView(n), `new song ${n}`);
    }
    await act(async () => editor.selectSong(9));
    assert.ok(isInView(10), 'a row further up');
    await act(async () => { for (let n = 0; n < 5; n += 1) editor.selectNext(); });
    assert.ok(isInView(15));
    for (let n = 15; n > 5; n -= 1) await press(button('上移', bar()!));
    assert.deepEqual(selectedNumbers(), [5]);
    assert.ok(isInView(5), 'and with the song as it moves');
    await act(async () => editor.selectSong(59));
    await act(async () => editor.importSongs(many(40), 'replace'));
    assert.deepEqual(selectedNumbers(), [1]);
    await act(async () => editor.selectSong(39));
    await act(async () => editor.selectSong(0));
    assert.equal(box().scrollTop, 0, 'with the first song comes the head of the table');
    await act(async () => { box().scrollTop = 900; });
    await act(async () => editor.importSongs(many(30), 'replace'));
    assert.deepEqual(selectedNumbers(), [1]);
    assert.ok(isInView(1), 'another list is another song, though it is the first again');
    await act(async () => { box().scrollTop = 900; });
    await act(async () => editor.updateSong(0, { name: 'Other' }));
    assert.equal(box().scrollTop, 900, 'whoever scrolls away is left alone until the selection changes');
    assert.deepEqual(strayed, [], 'the page is never scrolled');
    await closeCard();
  } finally {
    prototype.getBoundingClientRect = getBoundingClientRect;
    Object.defineProperties(prototype, inner);
    prototype.scrollIntoView = own.scrollIntoView;
    Object.assign(win, { scrollTo: own.scrollTo, scrollBy: own.scrollBy });
  }
}

const tests = [
  testTheHead,
  testLoadingTheCurrentList,
  testFillingTheDurations,
  testFillingAsksBeforeItWritesOverAnEnd,
  testClear,
  testTheBarActsOnTheSelectedSong,
  testDeleting,
  testADoublePressDeletesOneSong,
  testAPressWithThePointerGivesTheFocusBack,
  testTheTableSaysThatItIsOne,
  testARowReads,
  testAPressOnANameWritesInIt,
  testWhatIsTypedIsInTheSongAtOnce,
  testAnImeKeepsItsKeys,
  testTheFocusAloneSelectsNothing,
  testAPressOnATimeJumps,
  testATimeIsEditedInPlace,
  testAnEndCanBeSetAndCleared,
  testALineSaysHowATimeIsEdited,
  testANewSongTakesNoFocus,
  testTheSelectedRowComesIntoView,
];
let failed = 0;
for (const test of tests) {
  try {
    await test();
  } catch (error) {
    failed += 1;
    console.error(`✗ ${test.name}`);
    console.error(error);
    await closeCard();
  }
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${tests.length} tests of the song card failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ the song card says what it can do, asks before it clears or writes over an end, deletes one song at a time, keeps one row to write in and brings it into view, and a press selects, jumps or edits where the focus alone does nothing (${tests.length} tests)`);
}
