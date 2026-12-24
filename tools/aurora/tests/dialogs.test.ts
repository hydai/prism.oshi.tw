import assert from 'node:assert/strict';
import { createElement, Fragment, StrictMode, useEffect, useState, act } from 'react';
import { Window } from 'happy-dom';
import { later } from './clock';

// The page's two dialogs of the list, 貼上匯入 and 匯出文字, opened as the page opens them, from the card 歌單: the frame
// that they share (the ways out, the half second in which it takes no press, the place that the press which closed it
// holds, where the focus is then, the part of the window it keeps to and the room of the page's scrollbar, which it keeps)
// and what each does in it. A submission's receipt can come to stand over either.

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

/** The part of the window that can be seen, which a phone's keyboard makes lower. happy-dom has none of its own. */
const viewport = Object.assign(new win.EventTarget(), { height: 768, offsetTop: 0, scale: 1 });
const viewportListeners = new Set<unknown>();
{
  const add = viewport.addEventListener.bind(viewport) as (type: string, listener: unknown) => void;
  const remove = viewport.removeEventListener.bind(viewport) as typeof add;
  Object.assign(viewport, {
    addEventListener: (type: string, listener: unknown) => { viewportListeners.add(listener); add(type, listener); },
    removeEventListener: (type: string, listener: unknown) => { viewportListeners.delete(listener); remove(type, listener); },
  });
}
Object.defineProperty(win, 'visualViewport', { configurable: true, value: viewport });

// A dialog that is opened with showModal() makes the rest of the page inert; one that is only given `open` does not.
const modal = new Set<unknown>();
const showModal = win.HTMLDialogElement.prototype.showModal;
win.HTMLDialogElement.prototype.showModal = function (this: InstanceType<typeof win.HTMLDialogElement>) {
  modal.add(this);
  showModal.call(this);
};

/** What the clipboard answers to the next copies. */
let writeText: (text: string) => Promise<void> = async () => {};
const copies: string[] = [];
Object.defineProperty(win.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: (text: string) => { copies.push(text); return writeText(text); } },
});

// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { default: SongCard } = await import('../src/components/SongCard');
const { default: PasteImportModal } = await import('../src/components/PasteImportModal');
const { default: ExportModal } = await import('../src/components/ExportModal');
const { default: AuroraReceipt } = await import('../src/components/AuroraReceipt');
const { useAuroraSongEditor } = await import('../src/hooks/useAuroraSongEditor');
const { useConfirm } = await import('../src/hooks/useConfirm');
const doc = win.document as unknown as Document;

type Editor = ReturnType<typeof useAuroraSongEditor>;
type Name = 'import' | 'export';
const VOD = 'https://youtu.be/lq82_VSEUGo';
const DRAWN = [
  { songName: '喜歡討厭你', artist: '河仁傑', startSeconds: 880, endSeconds: 1171 },
  { songName: '廣島之戀', artist: '', startSeconds: 3777, endSeconds: null },
];
const player = { current: { getCurrentTime: () => 0, seekTo: () => {} } } as never;
const idleList = { load: async () => {}, loading: false, waits: false, message: null };

let editor!: Editor;
/** Opens or closes a receipt over the page, and the dialog of the list under it. */
let setReceipt!: (shown: boolean) => void;
let setList!: (open: Name | null) => void;
/** The card with the two dialogs, as AuroraAppView mounts them, and a receipt that can come over them. */
function Page() {
  const value = useAuroraSongEditor('video-a', player);
  const confirm = useConfirm();
  const [open, setOpen] = useState<Name | null>(null);
  const [receipt, showReceipt] = useState(false);
  useEffect(() => {
    editor = value;
    setReceipt = showReceipt;
    setList = setOpen;
  });
  return createElement(Fragment, null,
    createElement(SongCard, { editor: value, archived: 'none', currentList: idleList, confirm, onOpenDialog: setOpen }),
    createElement(PasteImportModal, { open: open === 'import', onClose: () => setOpen(null), onImport: value.importSongs, songCount: value.songs.length, existingSongs: value.songs }),
    createElement(ExportModal, { open: open === 'export', onClose: () => setOpen(null), songs: value.songs, vodUrl: VOD }),
    receipt && createElement(AuroraReceipt, { id: 'vod-0123abcd', correction: false, vtuberName: 'V', videoTitle: 'T', songCount: 1, onClose: () => showReceipt(false) }));
}

let container!: HTMLElement;
let root!: ReturnType<typeof createRoot>;
/** A page with these songs. In StrictMode, as main.tsx has it: every effect runs, is cleaned up and runs again. */
async function openPage(songs = DRAWN) {
  win.localStorage.clear();
  copies.length = 0;
  writeText = async () => {};
  Object.assign(viewport, { height: 768, offsetTop: 0, scale: 1 });
  doc.body.replaceChildren();
  container = doc.body.appendChild(doc.createElement('div'));
  root = createRoot(container);
  await act(async () => root.render(createElement(StrictMode, null, createElement(Page))));
  if (songs.length > 0) await act(async () => editor.importSongs(songs, 'replace'));
}
const closePage = () => act(async () => root.unmount());

const get = <T extends Element = HTMLElement>(selector: string) => container.querySelector<T>(selector);
const need = <T extends Element = HTMLElement>(selector: string): T => {
  const found = get<T>(selector);
  assert.ok(found, `the page has ${selector}`);
  return found;
};
const byTestId = <T extends Element = HTMLButtonElement>(testId: string) => need<T>(`[data-testid="${testId}"]`);
const dialog = () => get<HTMLDialogElement>('dialog');
const inDialog = () => Array.from(need('dialog').querySelectorAll('button'));
const button = (label: string) => {
  const found = inDialog().find((one) => one.textContent!.trim() === label);
  assert.ok(found, `the dialog has a ${label} button`);
  return found;
};
/** × and the dim are named, not written. */
const named = (name: string) => {
  const found = inDialog().find((one) => one.getAttribute('aria-label') === name);
  assert.ok(found, `the dialog has a button named ${name}`);
  return found;
};
const CLOSE: Record<Name, string> = { import: '關閉匯入時間戳對話框', export: '關閉匯出時間戳對話框' };
const DIM: Record<Name, string> = { import: '關閉匯入視窗背景', export: '關閉匯出視窗背景' };
const textarea = (which: Name) => byTestId<HTMLTextAreaElement>(which === 'import' ? 'paste-import-textarea' : 'export-textarea');
const has = (element: Element | null) => element !== null && doc.activeElement === element;
const onPage = () => doc.activeElement === doc.body;

/**
 * As Chrome does it: the press puts the focus on the button, then comes the click, whose `detail` is 0 for a key. On the
 * page a press comes a while after the last one, as a hand's does: one that closed a dialog holds its place for a time.
 */
const press = (element: HTMLElement, device: 'pointer' | 'keyboard' = 'pointer') => act(async () => {
  if (!element.closest('dialog')) later();
  element.focus();
  element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: device === 'pointer' ? 1 : 0 }) as unknown as Event);
});
const mouse = (type: 'mousedown' | 'mouseup' | 'click') => new win.MouseEvent(type, { bubbles: true, cancelable: true, detail: 1 }) as unknown as Event;
/** What a browser does with a press that begins on one element and ends on another: the click goes to what holds both. */
async function drag(from: Element, to: Element) {
  let holds: Element = from;
  while (!holds.contains(to)) holds = holds.parentElement!;
  await act(async () => {
    from.dispatchEvent(mouse('mousedown'));
    to.dispatchEvent(mouse('mouseup'));
    holds.dispatchEvent(mouse('click'));
  });
}
/** A press on the dim, which gives it the focus unless it says no. */
async function pressDim(which: Name) {
  const dim = named(DIM[which]);
  const down = mouse('mousedown');
  await act(async () => {
    dim.dispatchEvent(down);
    if (!down.defaultPrevented) dim.focus();
    dim.dispatchEvent(mouse('mouseup'));
    dim.dispatchEvent(mouse('click'));
  });
}
/** What a browser sends the dialog for Escape. */
async function pressEscape() {
  const cancel = new win.Event('cancel', { cancelable: true }) as unknown as Event;
  await act(async () => { need('dialog').dispatchEvent(cancel); });
  return cancel.defaultPrevented;
}
/** A key goes to whatever has the focus; whether its default action was taken away. */
async function type(key: string, init: Record<string, unknown> = {}): Promise<boolean> {
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { doc.activeElement!.dispatchEvent(event as unknown as Event); });
  return event.defaultPrevented;
}
/** Types as a browser does: React reads the value from the event that follows. */
async function write(element: HTMLTextAreaElement, value: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(win.HTMLTextAreaElement.prototype, 'value')!.set!.call(element, value);
    element.dispatchEvent(new win.Event('input', { bubbles: true }) as unknown as Event);
  });
}
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

/** What a browser sends for a press at a point, in its order: the last with the second press of a double click. */
const PRESS = ['pointerdown', 'mousedown', 'pointerup', 'mouseup', 'click', 'dblclick'];
const at = (type: string, x: number, y: number) => new win.MouseEvent(type, { bubbles: true, cancelable: true, detail: 1, clientX: x, clientY: y }) as unknown as Event;
/** A press at a point, on an element of a dialog: whether its mousedown was refused, so that the focus stays. */
async function tap(element: HTMLElement, x = 300, y = 500) {
  const down = at('mousedown', x, y);
  await act(async () => {
    element.dispatchEvent(at('pointerdown', x, y));
    element.dispatchEvent(down);
    if (!down.defaultPrevented) element.focus();
    element.dispatchEvent(at('mouseup', x, y));
    element.dispatchEvent(at('click', x, y));
  });
  return down.defaultPrevented;
}
/** A press at a point of the page: what of it was heard there, and what of it was refused. */
async function pressPage(under: Element, x = 300, y = 500, events = PRESS.map((type) => at(type, x, y))) {
  const heard: string[] = [];
  const hear = (event: Event) => heard.push(event.type);
  for (const type of PRESS) under.addEventListener(type, hear);
  await act(async () => { for (const event of events) under.dispatchEvent(event); });
  for (const type of PRESS) under.removeEventListener(type, hear);
  return { heard, refused: events.filter((event) => event.defaultPrevented).map((event) => event.type) };
}
const DROPPED = { heard: [] as string[], refused: PRESS };
const TAKEN = { heard: PRESS, refused: [] as string[] };
/** The events of a press that is down for 160 ms, as somebody makes it who does not hurry. */
function slowPress([downX, downY]: readonly [number, number] = [300, 500], [upX, upY]: readonly [number, number] = [downX, downY]) {
  const down = PRESS.slice(0, 2).map((type) => at(type, downX, downY));
  later(160);
  return [...down, ...PRESS.slice(2).map((type) => at(type, upX, upY))];
}
/** The click that Enter or Space makes of a button: it has no press before it, and names the corner of the window. */
const keyClick = () => new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 0 }) as unknown as Event;

const OPENER: Record<Name, string> = { import: 'import-button', export: 'export-button' };
/** Opens one, and nothing more: it takes no press yet. */
async function openFresh(which: Name, device: 'pointer' | 'keyboard' = 'keyboard') {
  await press(byTestId(OPENER[which]), device);
  assert.ok(dialog(), `${which} is open`);
}
/** Opens one that has been there a while, so that it takes presses. */
async function openDialog(which: Name, device: 'pointer' | 'keyboard' = 'keyboard') {
  await openFresh(which, device);
  later();
}

// --- The frame ---

async function testEachDialogIsAModalDialogNamedByItsHeading() {
  await openPage();
  assert.ok(dialog() === null, 'none is there before it is asked for');
  for (const [which, title] of [['import', '匯入時間戳'], ['export', '匯出時間戳']] as const) {
    await openDialog(which);
    const open = dialog()!;
    assert.ok(open.open && modal.has(open), `${title} is shown with showModal()`);
    const heading = doc.getElementById(open.getAttribute('aria-labelledby')!)!;
    assert.deepEqual([heading.tagName, heading.textContent], ['H2', title]);
    // A press on a blank part of the box gives the focus to the dialog itself, which is as large as the window.
    assert.ok(open.classList.contains('outline-none'), 'so no ring is drawn around it');
    await pressEscape();
    assert.ok(dialog() === null, 'and gone once it closes');
  }
  await closePage();
}

const WAYS_OUT: Record<Name, Array<[how: string, close: () => Promise<unknown>]>> = {
  import: [
    ['Escape', pressEscape],
    ['×', () => press(named(CLOSE.import))],
    ['the dim', () => pressDim('import')],
    ['取消', () => press(button('取消'))],
    ['匯入', async () => {
      await write(textarea('import'), '0:01:00 New / Artist');
      await press(byTestId('import-confirm-button'));
    }],
  ],
  export: [
    ['Escape', pressEscape],
    ['×', () => press(named(CLOSE.export))],
    ['the dim', () => pressDim('export')],
    ['關閉', () => press(button('關閉'))],
  ],
};

// The focus goes back where it was: to the button that opened the dialog after a press with the keyboard, and to the page
// after one with the pointer, where the keys work at once.
async function testEveryWayOutGivesTheFocusBack() {
  await openPage();
  for (const which of ['import', 'export'] as const) {
    for (const [how, close] of WAYS_OUT[which]) {
      for (const device of ['keyboard', 'pointer'] as const) {
        await openDialog(which, device);
        await close();
        assert.ok(dialog() === null, `${which}: ${how} closes it`);
        const opener = byTestId(OPENER[which]);
        assert.ok(device === 'keyboard' ? has(opener) : onPage(), `${which}: after ${how}, opened with the ${device}`);
      }
    }
  }
  await closePage();
}

async function testEscapeKeepsTheBrowserFromClosingIt() {
  await openPage();
  await openDialog('import');
  assert.equal(await pressEscape(), true, 'the page closes it itself, so that its state goes too');
  await closePage();
}

// Selecting text ends on the dim often enough; that is no press on the dim.
async function testAPressThatBeganInTheBoxDoesNotCloseIt() {
  await openPage();
  for (const which of ['import', 'export'] as const) {
    await openDialog(which);
    const field = textarea(which);
    const dim = named(DIM[which]);
    await drag(field, dim);
    assert.ok(dialog(), `${which}: from the field to the dim`);
    await drag(dim, field);
    assert.ok(dialog(), `${which}: from the dim to the field`);
    await press(need('h2'));
    assert.ok(dialog(), `${which}: a press on the box`);
    await drag(dim, dim);
    assert.ok(dialog() === null, `${which}: a press on the dim itself`);
  }
  await closePage();
}

// The dim is a button for the pointer alone: Escape and × are the keyboard's.
async function testTheDimIsNoStopForTheKeyboard() {
  await openPage();
  for (const which of ['import', 'export'] as const) {
    await openDialog(which);
    assert.equal(named(DIM[which]).getAttribute('tabindex'), '-1');
    const focused = doc.activeElement;
    await act(async () => {
      const down = mouse('mousedown');
      named(DIM[which]).dispatchEvent(down);
      assert.ok(down.defaultPrevented, 'and the focus stays where it is as it is pressed');
    });
    assert.ok(doc.activeElement === focused);
    await pressEscape();
  }
  await closePage();
}

async function testTheFocusOnOpening() {
  await openPage();
  for (const device of ['keyboard', 'pointer'] as const) {
    await openDialog('import', device);
    assert.ok(has(textarea('import')), 'pasting is what one comes for');
    await pressEscape();
    await openDialog('export', device);
    assert.ok(has(byTestId('copy-export-button')), 'and copying');
    await pressEscape();
  }
  await closePage();
}

// On a phone on its side the field is taller than the body: a focus that scrolls would hide what stands above it.
async function testOpeningDoesNotScrollTheBody() {
  await openPage();
  const asked: Array<[Element, boolean]> = [];
  const { focus } = win.HTMLElement.prototype;
  win.HTMLElement.prototype.focus = function (this: InstanceType<typeof win.HTMLElement>, options?: { preventScroll?: boolean }) {
    asked.push([this as unknown as Element, options?.preventScroll === true]);
    focus.call(this, options);
  };
  try {
    for (const which of ['import', 'export'] as const) {
      await openDialog(which);
      const target = which === 'import' ? textarea('import') : byTestId('copy-export-button');
      const calls = asked.filter(([element]) => element === target);
      assert.ok(calls.length > 0 && calls.every(([, still]) => still), `${which}: the focus asks for no scroll`);
      await pressEscape();
    }
  } finally {
    win.HTMLElement.prototype.focus = focus;
  }
  await closePage();
}

// The Enter that opened a dialog is still down as the focus moves into it, and the one that closed it as the focus goes
// back to the button that opened it.
async function testAHeldEnterDoesOneThing() {
  await openPage();
  const repeats = async (element: HTMLElement, label: string) => {
    element.focus();
    assert.equal(await type('Enter', { repeat: true }), true, `${label}: a repeat of a held Enter presses nothing`);
    assert.equal(await type('Enter'), false, `${label}: a new one does`);
  };
  await repeats(byTestId(OPENER.import), '貼上匯入');
  await repeats(byTestId(OPENER.export), '匯出文字');
  for (const which of ['import', 'export'] as const) {
    await openDialog(which);
    // 匯入 is disabled until there is a song to import.
    if (which === 'import') {
      await write(textarea('import'), '0:01:00 New / Artist');
      // The Enter that opened the dialog is still down in the field, where it would type blank lines.
      await repeats(textarea('import'), '時間戳文字');
    }
    const buttons = inDialog();
    assert.ok(buttons.every((one) => !one.disabled));
    assert.equal(buttons.length, which === 'import' ? 6 : 4, `${which}: the dim, ×, and its own buttons`);
    for (const one of buttons) await repeats(one, one.getAttribute('aria-label') ?? one.textContent!.trim());
    await pressEscape();
  }
  await closePage();
}

async function testItKeepsToThePartOfTheWindowThatCanBeSeen() {
  await openPage();
  assert.equal(viewportListeners.size, 0);
  await openDialog('import');
  const box = dialog()!;
  const change = (part: Partial<typeof viewport>, type = 'resize') => act(async () => {
    Object.assign(viewport, part);
    viewport.dispatchEvent(new win.Event(type));
  });
  assert.deepEqual([box.style.top, box.style.height], ['0px', '768px']);
  // A phone's keyboard, which can also move the part that is seen.
  await change({ height: 430 });
  assert.deepEqual([box.style.top, box.style.height], ['0px', '430px']);
  await change({ offsetTop: 40 }, 'scroll');
  assert.deepEqual([box.style.top, box.style.height], ['40px', '430px']);
  // Pinched to look closer, the dialog stays as the page made it.
  await change({ scale: 2.5, height: 200 });
  assert.deepEqual([box.style.top, box.style.height], ['', '']);
  await pressEscape();
  assert.equal(viewportListeners.size, 0, 'nothing listens once it is gone');
  await closePage();
}

// A scrollbar that takes room goes as the page stops scrolling, and the page would be laid out wider and jump: it keeps
// the room while a dialog is open. It gives the room up before close(), which lays the page out with the scrollbar back.
async function testThePageKeepsTheRoomOfItsScrollbar() {
  await openPage();
  const page = doc.documentElement;
  let bar = 0;
  Object.defineProperty(page, 'clientWidth', { configurable: true, get: () => win.innerWidth - bar });
  const calls: string[] = [];
  const { showModal, close } = win.HTMLDialogElement.prototype;
  win.HTMLDialogElement.prototype.showModal = function (this: InstanceType<typeof win.HTMLDialogElement>) {
    calls.push(`showModal ${page.style.paddingRight}`);
    showModal.call(this);
  };
  win.HTMLDialogElement.prototype.close = function (this: InstanceType<typeof win.HTMLDialogElement>) {
    calls.push(`close ${page.style.paddingRight}`);
    close.call(this);
  };
  try {
    // A scrollbar of 15 px, and one that lies over the page.
    for (const width of [15, 0]) {
      bar = width;
      calls.length = 0;
      await openDialog('import');
      assert.equal(page.style.paddingRight, `${width}px`);
      await pressEscape();
      assert.equal(page.style.paddingRight, '');
      assert.deepEqual([...new Set(calls)].sort(), ['close ', `showModal ${width}px`], 'there before showModal(), gone before close()');
    }
  } finally {
    Object.assign(win.HTMLDialogElement.prototype, { showModal, close });
    delete (page as { clientWidth?: number }).clientWidth;
  }
  await closePage();
}

// The receipt of a submission can come while a dialog of the list is open: it stands over it, the page keeps the room
// that the first one took, and closing the receipt leads back to where one was.
async function testADialogOverAnother() {
  await openPage();
  const page = doc.documentElement;
  let bar = 15;
  Object.defineProperty(page, 'clientWidth', { configurable: true, get: () => win.innerWidth - bar });
  try {
    await openDialog('import');
    await write(textarea('import'), '0:01:00 New / Artist');
    textarea('import').focus();
    // The page no longer scrolls, so the second dialog finds no scrollbar.
    bar = 0;
    await act(async () => setReceipt(true));
    const [below, over] = Array.from(container.querySelectorAll('dialog'));
    const shown = Array.from(modal);
    assert.ok(over!.open && below!.open && shown.indexOf(over) > shown.indexOf(below), 'over it, in the top layer');
    assert.equal(page.style.paddingRight, '15px', "the first one's room stays");
    assert.ok(has(over!.querySelector('h2')), 'with the focus on what has happened');
    const close = Array.from(over!.querySelectorAll('button')).find((one) => one.textContent!.trim() === '關閉')!;
    // It counts from its own opening, however long the dialog under it has been there.
    await press(close);
    assert.equal(container.querySelectorAll('dialog').length, 2, 'the receipt takes no press yet');
    assert.equal(await type('Escape'), true, 'nor an Escape');
    later(500);
    await tap(close);
    assert.equal(container.querySelectorAll('dialog').length, 1, 'the receipt is gone');
    // The second press of a double click comes to the dialog under it, which hears nothing of it: nothing is imported.
    await pause(20);
    assert.equal(await tap(byTestId('import-confirm-button')), true, 'nor does the focus move');
    assert.equal(container.querySelectorAll('dialog').length, 1, 'the dialog under it did not hear it');
    assert.equal(page.style.paddingRight, '15px', 'the first dialog is still open');
    assert.ok(has(textarea('import')), 'back where one was');
    assert.equal(textarea('import').value, '0:01:00 New / Artist', 'with what was typed');
    await pressEscape();
    assert.equal(page.style.paddingRight, '');

    // Whichever goes first, the room goes with the last.
    bar = 15;
    await openDialog('export');
    bar = 0;
    await act(async () => setReceipt(true));
    await act(async () => setList(null));
    assert.equal(page.style.paddingRight, '15px', 'the receipt is still open');
    await act(async () => setReceipt(false));
    assert.equal(page.style.paddingRight, '');
  } finally {
    delete (page as { clientWidth?: number }).clientWidth;
  }
  await closePage();
}

// --- The first half second ----------------------------------------------------------------------------------------------

// The second press of a double click, or of somebody who was not sure that the first one took, lands on what has just
// come under the pointer: the dim, a button, a link.
async function testANewDialogTakesNoPress() {
  await openPage();
  for (const which of ['import', 'export'] as const) {
    await openFresh(which);
    const open = dialog()!;
    if (which === 'import') await write(textarea('import'), '0:01:00 New / Artist');
    const reached: string[] = [];
    for (const [how, close] of WAYS_OUT[which]) {
      await close();
      assert.ok(dialog() === open, `${which}: ${how} is not taken`);
    }
    if (which === 'import') {
      await press(button('附加'));
      assert.equal(button('取代').getAttribute('aria-pressed'), 'true', 'no press on the mode either');
    } else {
      const copy = byTestId('copy-export-button');
      copy.addEventListener('click', () => reached.push('copy'));
      await press(copy, 'keyboard');
      assert.deepEqual([reached, copies], [[], []], 'the press does not even reach the button');
    }
    assert.deepEqual(editor.songs.map(({ name }) => name), DRAWN.map(({ songName }) => songName), 'and nothing was imported');
    later(499);
    await press(named(CLOSE[which]));
    assert.ok(dialog() === open, `${which}: not at 499 ms`);
    later(1);
    await press(named(CLOSE[which]));
    assert.ok(dialog() === null, `${which}: at 500 ms it does`);
  }
  await closePage();
}

// A busy page comes to a press later than it was made.
async function testAPressCountsFromWhenItWasMade() {
  await openPage();
  const click = () => new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }) as unknown as Event;
  const cancel = () => new win.Event('cancel', { cancelable: true }) as unknown as Event;
  const dispatch = (element: Element, event: Event) => act(async () => { element.dispatchEvent(event); });

  // Made before the dialog was there, as the second press of a double click on a busy page can be.
  const before = click();
  later(100);
  await openFresh('import');
  later(1000);
  await dispatch(named(CLOSE.import), before);
  assert.ok(dialog(), 'made before it opened');
  await press(named(CLOSE.import));
  assert.ok(dialog() === null);

  await openFresh('import');
  later(100);
  const early = click();
  const wish = cancel();
  later(1000);
  await dispatch(named(CLOSE.import), early);
  assert.ok(dialog(), 'made in its first half second');
  await dispatch(need('dialog'), wish);
  assert.ok(dialog(), 'and so for a wish to close it');
  await press(named(CLOSE.import));
  assert.ok(dialog() === null);
  await closePage();
}

// A press is more than its click: its mousedown moves the focus, and a phone may bring up a picker for the field that
// gets it.
async function testADroppedPressMovesNoFocus() {
  await openPage();
  await openFresh('import');
  for (const target of [named(CLOSE.import), button('取消'), button('附加'), need('dialog h2')]) {
    assert.equal(await tap(target), true, 'its mousedown is refused');
    assert.ok(has(textarea('import')), 'and the field keeps the focus that it was given');
  }
  // As a click, it counts from when it was made.
  const early = at('mousedown', 300, 500);
  later(500);
  await act(async () => { need('dialog h2').dispatchEvent(early); });
  assert.equal(early.defaultPrevented, true);
  assert.equal(await tap(button('附加')), false, 'from then on a press moves it');
  assert.ok(has(button('附加')));
  await closePage();
}

// A press that goes down in that time and comes up after it is dropped whole: its click would press what lies there.
async function testAPressInANewDialogIsDroppedWhole() {
  await openPage();
  await openFresh('import');
  const append = button('附加');
  const isAppending = () => append.getAttribute('aria-pressed') === 'true';
  later(400);
  assert.deepEqual((await pressPage(append, 300, 500, slowPress())).refused, ['mousedown', 'click'], 'down at 400 ms, up at 560');
  assert.ok(!isAppending() && has(textarea('import')), 'nothing is pressed, and the field keeps the focus');
  // A key's click has no press that went down before it, so it counts from when it was made itself.
  await press(append, 'keyboard');
  assert.ok(isAppending(), 'a key at 560 ms');
  await press(named(CLOSE.import), 'keyboard');
  assert.ok(dialog() === null);
  await closePage();
}

// Chrome closes a <dialog> by itself on a second Escape with no press in between, whatever `cancel` said, unless the
// keydown of the Escape was refused. Typing is not held back.
async function testEscapeAndTypingInTheFirstHalfSecond() {
  await openPage();
  await openFresh('import');
  const field = textarea('import');
  field.focus();
  assert.equal(await type('Escape'), true, 'Escape does not get as far as the browser');
  for (const key of ['a', 'Enter', 'Process']) assert.equal(await type(key), false, key);
  const paste = new win.Event('paste', { bubbles: true, cancelable: true }) as unknown as Event;
  await act(async () => { field.dispatchEvent(paste); });
  assert.equal(paste.defaultPrevented, false, 'a paste');
  await write(field, '0:01:00 New / Artist');
  assert.ok(need('dialog').textContent!.includes('預覽 — 識別到 1 首歌曲'), 'taken from the first moment');
  // A focused element that goes leaves the keys to the page.
  field.blur();
  assert.equal(await type('Escape'), true, 'wherever the focus is');
  later(500);
  assert.equal(await type('Escape'), false, 'from then on the browser hears it, and sends cancel');
  await closePage();
}

// A second back gesture on a phone closes it whatever the page said: what it shows and what it holds open stay the same.
async function testADialogThatTheBrowserCloses() {
  await openPage();
  await openFresh('import');
  const open = dialog()!;
  // A browser gives the focus back to the opener as it closes a dialog.
  textarea('import').blur();
  await act(async () => open.close());
  assert.ok(dialog() === open && open.open, 'in its first half second it comes back');
  assert.ok(has(textarea('import')), 'with the focus where it opens');
  later(500);
  await act(async () => open.close());
  assert.ok(dialog() === null, 'from then on the page closes it too');
  await closePage();
}

// --- Where a dialog was -------------------------------------------------------------------------------------------------

const CLOSERS: Record<Name, Array<[how: string, closer: () => HTMLElement]>> = {
  import: [
    ['×', () => named(CLOSE.import)],
    ['the dim', () => named(DIM.import)],
    ['取消', () => button('取消')],
    ['匯入', () => byTestId('import-confirm-button')],
  ],
  export: [
    ['×', () => named(CLOSE.export)],
    ['the dim', () => named(DIM.export)],
    ['關閉', () => button('關閉')],
  ],
};

// The second press of a double click on what closes a dialog comes to the page under it: a song, 新增下一首.
async function testASecondPressWhereADialogClosed() {
  await openPage();
  const under = doc.body.appendChild(doc.createElement('button'));
  for (const which of ['import', 'export'] as const) {
    for (const [how, closer] of CLOSERS[which]) {
      await openDialog(which);
      if (which === 'import') await write(textarea('import'), '0:01:00 New / Artist');
      await tap(closer());
      assert.ok(dialog() === null, `${which}: ${how} closes it`);
      await pause(20);
      later(499);
      assert.deepEqual(await pressPage(under), DROPPED, `${which}: after ${how}`);
      later(1);
      assert.deepEqual(await pressPage(under), TAKEN, `${which}: half a second after ${how}`);
    }
  }
  await closePage();
}

// By the place and the time alone, not by `detail`, which a phone's second tap need not count.
async function testOnlyAPressInThatPlaceIsHeld() {
  await openPage();
  const under = doc.body.appendChild(doc.createElement('button'));
  await openDialog('export');
  await tap(button('關閉'), 300, 500);
  await pause(20);
  for (const [x, y] of [[324, 500], [300, 476], [316, 516]] as const) assert.deepEqual(await pressPage(under, x, y), DROPPED, `${x},${y}`);
  for (const [x, y] of [[325, 500], [317, 517], [100, 100]] as const) assert.deepEqual(await pressPage(under, x, y), TAKEN, `${x},${y}`);
  // It counts from when it was made, as a press in a dialog does.
  const early = PRESS.map((type) => at(type, 300, 500));
  later(600);
  assert.deepEqual(await pressPage(under, 300, 500, early), DROPPED, 'made in time, heard late');
  await closePage();
}

// The page listens for the held press no longer than until the first one that is made after its time.
async function testTheHoldEnds() {
  await openPage();
  const under = doc.body.appendChild(doc.createElement('button'));
  const listening: string[] = [];
  const { addEventListener, removeEventListener } = win;
  win.addEventListener = function (this: typeof win, ...args: Parameters<typeof addEventListener>) {
    if (PRESS.includes(args[0])) listening.push(args[0]);
    addEventListener.apply(this, args);
  };
  win.removeEventListener = function (this: typeof win, ...args: Parameters<typeof removeEventListener>) {
    if (listening.includes(args[0])) listening.splice(listening.indexOf(args[0]), 1);
    removeEventListener.apply(this, args);
  };
  try {
    await openDialog('export');
    await tap(button('關閉'));
    await pause(20);
    await pressPage(under);
    await pressPage(under, 100, 100);
    assert.deepEqual(listening, PRESS, 'a press in that time does not end it');
    later(500);
    await pressPage(under, 100, 100);
    assert.deepEqual(listening, [], 'one after it does, wherever it is');
  } finally {
    Object.assign(win, { addEventListener, removeEventListener });
  }
  await closePage();
}

// A press is held whole or not at all: where and when it goes down decides, however long it is then down.
async function testAPressIsHeldWhole() {
  await openPage();
  const under = doc.body.appendChild(doc.createElement('button'));
  const PLACE = [300, 500] as const;
  const ELSEWHERE = [400, 500] as const;
  for (const [what, after, down, up, expected] of [
    ['down in time and up after it', 400, PLACE, PLACE, DROPPED],
    ['up in another place', 100, PLACE, ELSEWHERE, DROPPED],
    ['down in another place and up in this one', 100, ELSEWHERE, PLACE, TAKEN],
    ['down once the time is over', 500, PLACE, PLACE, TAKEN],
  ] as const) {
    await openDialog('export');
    await tap(button('關閉'), ...PLACE);
    await pause(20);
    later(after);
    assert.deepEqual(await pressPage(under, ...PLACE, slowPress(down, up)), expected, what);
  }

  // Not a key's click, neither at once nor once a press has been held: no press went down for it.
  await openDialog('export');
  await tap(button('關閉'), 0, 0);
  await pause(20);
  const byKey = { heard: ['click'], refused: [] as string[] };
  assert.deepEqual(await pressPage(under, 0, 0, [keyClick()]), byKey);
  assert.deepEqual(await pressPage(under, 0, 0), DROPPED);
  assert.deepEqual(await pressPage(under, 0, 0, [keyClick()]), byKey, 'after a press that was held');
  await closePage();
}

// Escape, and what the page does by itself (as Nova's answer closes the form), hold no place; neither does a key.
async function testADialogThatClosesWithoutAPressHoldsNoPlace() {
  await openPage();
  const under = doc.body.appendChild(doc.createElement('button'));
  const cases = [
    ['Escape', 'import', () => button('附加'), pressEscape],
    ['the page itself', 'export', () => byTestId('copy-export-button'), () => act(async () => setList(null))],
  ] as const;
  for (const [how, which, pressed, close] of cases) {
    await openDialog(which);
    await tap(pressed());
    await pause(10); // What follows comes in a task of its own, as in a browser.
    await close();
    assert.ok(dialog() === null, how);
    assert.deepEqual(await pressPage(under), TAKEN, how);
  }
  // A key's click names the corner of the window: by a key, not even that is held.
  await openDialog('export');
  await press(named(CLOSE.export), 'keyboard');
  assert.ok(dialog() === null);
  assert.deepEqual(await pressPage(under, 0, 0), TAKEN, 'by a key');
  await closePage();
}

// --- 匯入時間戳 ---

async function testTheModeIsASegmentedGroup() {
  await openPage();
  await openDialog('import');
  const group = need('[role="group"][aria-label="匯入方式"]');
  assert.ok(group.classList.contains('seg'));
  const pressed = () => Array.from(group.querySelectorAll('button'), (one) => [one.textContent!.trim(), one.getAttribute('aria-pressed')]);
  assert.deepEqual(pressed(), [['取代', 'true'], ['附加', 'false']]);
  await press(button('附加'));
  assert.deepEqual(pressed(), [['取代', 'false'], ['附加', 'true']]);
  await closePage();
}

async function testTheFieldAndThePreview() {
  await openPage([]);
  await openDialog('import');
  const field = textarea('import');
  assert.equal(field.getAttribute('rows'), '10');
  assert.equal(doc.querySelector(`label[for="${field.id}"]`)?.textContent, '時間戳文字');
  assert.ok(field.classList.contains('textarea') && field.classList.contains('mono'));

  const said = need('dialog [role="status"]');
  // Under the field it would be out of sight on a short window. It stands with the actions, left of the buttons and on a
  // line of its own on a narrow window, and takes no room while it has nothing to say, though it stays in the page.
  const [, body, actions] = Array.from(need('dialog .dialog-box').children);
  assert.ok(actions.contains(said) && !body.contains(said), 'with the actions, always in sight');
  assert.ok(actions.firstElementChild === said, 'before the buttons');
  for (const name of ['mr-auto', 'max-sm:basis-full', 'empty:sr-only']) assert.ok(said.classList.contains(name), name);
  const rows = () => Array.from(container.querySelectorAll('[data-testid="import-preview-row"]'), (row) => Array.from(row.querySelectorAll('td'), (cell) => cell.textContent));
  const confirm = byTestId('import-confirm-button');
  assert.deepEqual([said.textContent, rows(), confirm.disabled], ['', [], true], 'nothing is said of an empty field');

  await write(field, '歌單\n  \n哈囉');
  assert.deepEqual([said.textContent, rows(), confirm.disabled], ['還沒有認出歌曲。每行一首：時間、歌名 / 原唱。', [], true]);
  assert.ok(get('table') === null, 'no table without a song');

  await write(field, '0:01:05 A / a\n1:00:00 B');
  assert.deepEqual([said.textContent, confirm.disabled], ['預覽 — 識別到 2 首歌曲', false]);
  assert.deepEqual(rows(), [['01', 'A', 'a', '0:01:05', '1:00:00'], ['02', 'B', '—', '1:00:00', '—']]);
  assert.equal(confirm.textContent!.trim(), '匯入 (2)');
  assert.ok(said === need('dialog [role="status"]'), 'in the region that was there before');

  await write(field, ' ');
  assert.deepEqual([said.textContent, rows(), confirm.disabled], ['', [], true]);
  await closePage();
}

// 取代 is what the dialog opens with, and there is no way back from it: it says how much goes.
async function testTheStatusSaysWhatIsReplaced() {
  await openPage([...DRAWN, { songName: '', artist: '', startSeconds: 4000, endSeconds: null }]);
  await openDialog('import');
  const said = () => need('dialog [role="status"]').textContent;
  await write(textarea('import'), '哈囉');
  assert.equal(said(), '還沒有認出歌曲。每行一首：時間、歌名 / 原唱。', 'with nothing to import nothing goes');
  await write(textarea('import'), '0:01:00 A\n0:02:00 B');
  assert.equal(said(), '預覽 — 識別到 2 首歌曲，會取代編輯器裡的 3 首', 'the one without a name goes as well');
  await press(button('附加'));
  assert.equal(said(), '預覽 — 識別到 2 首歌曲');
  await press(button('取代'));
  assert.equal(said(), '預覽 — 識別到 2 首歌曲，會取代編輯器裡的 3 首');
  await closePage();
}

async function testImporting() {
  await openPage();
  await openDialog('import');
  await write(textarea('import'), '0:01:00 New / Artist');
  await press(button('取消'));
  await openDialog('import');
  assert.equal(textarea('import').value, '0:01:00 New / Artist', 'what was typed is still there');
  await press(byTestId('import-confirm-button'));
  assert.deepEqual(editor.songs.map(({ name }) => name), ['New']);
  await openDialog('import');
  assert.equal(textarea('import').value, '', 'and gone once it was imported');
  await closePage();
}

// --- 匯出時間戳 ---

/** What stands under the text. */
const hints = () => Array.from(container.querySelectorAll('dialog .hint'), (hint) => hint.textContent);

async function testTheExportedText() {
  await openPage();
  await openDialog('export');
  const field = textarea('export');
  assert.ok(field.readOnly && field.classList.contains('textarea') && field.classList.contains('mono'));
  assert.equal(doc.querySelector(`label[for="${field.id}"]`)?.textContent, '匯出內容');
  assert.equal(field.value, `${VOD}\n\n01. 0:14:40 ~ 0:19:31 喜歡討厭你 / 河仁傑\n02. 1:02:57 廣島之戀`);
  assert.deepEqual(hints(), ['2 首歌曲 — 可直接貼到 YouTube 留言或傳給策展人匯入']);
  await closePage();
}

// The text is what is left of a list that the browser refuses to save, and what a curator imports.
async function testTheExportedTextReadsBack() {
  await openPage([
    { songName: '喜歡討厭你', artist: '河仁傑', startSeconds: 880, endSeconds: 1171 },
    { songName: '잔소리 (嘮叨)', artist: 'IU', startSeconds: 1370, endSeconds: null },
    { songName: '屋頂', artist: '周杰倫 (Jay Chou)', startSeconds: 1791, endSeconds: 2060 },
    { songName: '', artist: '張洪量', startSeconds: 2390, endSeconds: 2710 },
    { songName: '', artist: '', startSeconds: 2839, endSeconds: 3093 },
    { songName: ' ', artist: '', startSeconds: 3214, endSeconds: null },
    { songName: '廣島之戀', artist: '', startSeconds: 36177, endSeconds: null },
  ]);
  await openDialog('export');
  const text = textarea('export').value;
  assert.deepEqual(hints(), ['7 首歌曲 — 可直接貼到 YouTube 留言或傳給策展人匯入', '其中 2 首還沒有歌名，匯入時會略過']);
  await press(button('關閉'));
  await openDialog('import');
  await write(textarea('import'), text);
  await press(byTestId('import-confirm-button'));
  assert.deepEqual(editor.songs.map(({ name, artist, startSeconds, endSeconds }) => [name, artist, startSeconds, endSeconds]), [
    ['喜歡討厭你', '河仁傑', 880, 1171],
    // Without an end in the text, the import ends it where the next one starts.
    ['잔소리 (嘮叨)', 'IU', 1370, 1791],
    ['屋頂', '周杰倫 (Jay Chou)', 1791, 2060],
    ['', '張洪量', 2390, 2710],
    ['廣島之戀', '', 36177, null],
  ]);
  await closePage();
}

async function testACopy() {
  await openPage();
  await openDialog('export');
  const copy = byTestId('copy-export-button');
  const said = need('dialog [role="status"]');
  assert.deepEqual([copy.textContent, said.textContent], ['複製到剪貼簿', '']);
  await press(copy, 'keyboard');
  assert.equal(copies.length, 1);
  assert.equal(copies[0], textarea('export').value);
  assert.deepEqual([copy.textContent, said.textContent], ['已複製', '已複製']);
  assert.ok(said === need('dialog [role="status"]'), 'said once, in the region that was there before');
  await pause(1500);
  assert.equal(copy.textContent, '已複製');
  await pause(700);
  assert.deepEqual([copy.textContent, said.textContent], ['複製到剪貼簿', '']);
  assert.equal(copies.length, 1);
  await closePage();
}

const REFUSED = '無法複製，文字已經選取，請自行複製。';

async function testARefusedCopy() {
  await openPage();
  await openDialog('export');
  const copy = byTestId('copy-export-button');
  const field = textarea('export');
  const said = need('dialog [role="status"]');
  const selected = () => has(field) && field.selectionStart === 0 && field.selectionEnd === field.value.length;

  writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  await press(copy, 'keyboard');
  assert.ok(selected(), 'the text is selected, to be copied by hand');
  assert.deepEqual([copy.textContent, said.textContent], ['複製到剪貼簿', REFUSED]);
  assert.ok(said.classList.contains('note') && !said.classList.contains('sr-only'), 'and the line shows');
  assert.ok(said === need('dialog [role="status"]'), 'in the region that was there before');

  // A browser without a clipboard, as over plain HTTP, throws at once.
  const clipboard = win.navigator.clipboard;
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: undefined });
  copy.focus();
  await press(copy, 'keyboard');
  assert.ok(selected());
  assert.equal(said.textContent, REFUSED);
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: clipboard });

  writeText = async () => {};
  await press(copy, 'keyboard');
  assert.deepEqual([copy.textContent, said.textContent], ['已複製', '已複製']);

  writeText = () => Promise.reject(new Error('denied'));
  await press(copy, 'keyboard');
  assert.deepEqual([copy.textContent, said.textContent], ['複製到剪貼簿', REFUSED]);
  // The line is empty while the next answer is out, so that the same line as before is heard again.
  writeText = () => new Promise(() => {});
  await press(copy, 'keyboard');
  assert.equal(said.textContent, '');
  await pressEscape();
  await openDialog('export');
  assert.equal(need('dialog [role="status"]').textContent, '', 'and nothing of it is left the next time');
  await closePage();
}

async function testTheLatestCopyCounts() {
  await openPage();
  await openDialog('export');
  const copy = byTestId('copy-export-button');
  const said = need('dialog [role="status"]');
  let refuse!: () => void;
  writeText = () => new Promise((_, reject) => { refuse = () => reject(new Error('late')); });
  await press(copy, 'keyboard');
  writeText = async () => {};
  await press(copy, 'keyboard');
  await act(async () => refuse());
  assert.equal(said.textContent, '已複製', 'an answer to an earlier press says nothing');

  // Nor does one that comes after the dialog was closed.
  writeText = () => new Promise((_, reject) => { refuse = () => reject(new Error('late')); });
  await press(copy, 'keyboard');
  await press(named(CLOSE.export), 'keyboard');
  await act(async () => refuse());
  assert.ok(has(byTestId(OPENER.export)), 'the focus stays on the button that opened the dialog');

  // A copy that succeeds that late sets no timer to take back what nobody sees.
  await openDialog('export');
  let accept!: () => void;
  writeText = () => new Promise((resolve) => { accept = resolve; });
  await press(byTestId('copy-export-button'), 'keyboard');
  await press(named(CLOSE.export), 'keyboard');
  const delays: unknown[] = [];
  const schedule = globalThis.setTimeout;
  globalThis.setTimeout = ((run: () => void, delay?: number) => { delays.push(delay); return schedule(run, delay); }) as typeof setTimeout;
  try {
    await act(async () => accept());
  } finally {
    globalThis.setTimeout = schedule;
  }
  assert.ok(!delays.includes(2000));
  await closePage();
}

const scenarios = [
  testEachDialogIsAModalDialogNamedByItsHeading,
  testEveryWayOutGivesTheFocusBack,
  testEscapeKeepsTheBrowserFromClosingIt,
  testAPressThatBeganInTheBoxDoesNotCloseIt,
  testTheDimIsNoStopForTheKeyboard,
  testTheFocusOnOpening,
  testOpeningDoesNotScrollTheBody,
  testAHeldEnterDoesOneThing,
  testItKeepsToThePartOfTheWindowThatCanBeSeen,
  testThePageKeepsTheRoomOfItsScrollbar,
  testADialogOverAnother,
  testADroppedPressMovesNoFocus,
  testAPressInANewDialogIsDroppedWhole,
  testASecondPressWhereADialogClosed,
  testOnlyAPressInThatPlaceIsHeld,
  testTheHoldEnds,
  testAPressIsHeldWhole,
  testADialogThatClosesWithoutAPressHoldsNoPlace,
  testANewDialogTakesNoPress,
  testAPressCountsFromWhenItWasMade,
  testEscapeAndTypingInTheFirstHalfSecond,
  testADialogThatTheBrowserCloses,
  testTheModeIsASegmentedGroup,
  testTheFieldAndThePreview,
  testTheStatusSaysWhatIsReplaced,
  testImporting,
  testTheExportedText,
  testTheExportedTextReadsBack,
  testACopy,
  testARefusedCopy,
  testTheLatestCopyCounts,
];
let failed = 0;
for (const scenario of scenarios) {
  try {
    await scenario();
  } catch (error) {
    failed += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(error);
  }
  await closePage();
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${scenarios.length} scenarios of the dialogs failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ the two dialogs open modal, focus what one comes for, take no press and no wish to close in their first half second while typing goes on, hold the place of the press that closed them for as long, close by Escape, × and a press on the dim alone, give the focus back where it was, keep to the part of the window that can be seen, keep the room of the page's scrollbar; the import previews what it reads and says when it reads nothing and what it replaces, the export reads back and says when it copied and when it could not (${scenarios.length} scenarios)`);
}
