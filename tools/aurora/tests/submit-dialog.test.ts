import assert from 'node:assert/strict';
import { createElement, StrictMode, act } from 'react';
import { Window } from 'happy-dom';
import { later } from './clock';

// 提交到 Nova in the whole app: the form in the page's dialog frame, what a press does in each state, where the answers
// show and how long, and the receipt that takes the form's place, also when it comes after the dialog was closed, after
// the video was left, or while a dialog of the list is open. Nova, YouTube's player and Turnstile stand in.

const win = new Window({ url: 'http://localhost/' });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const failUncaught = (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));

const VIDEO = 'lq82_VSEUGo';
const OTHER = 'dQw4w9WgXcQ';
const ADDRESS = `https://www.youtube.com/watch?v=${VIDEO}`;
const OTHER_ADDRESS = `https://www.youtube.com/watch?v=${OTHER}`;
const RECEIPT_ID = 'vod-2b3c4d5e';
const NO_CHANGES = '與目前歌單相同，沒有需要修正的地方';
const NONE_NAMED = '沒有可以送出的歌曲，請先填寫歌名';
const LIST_CHANGED = '目前歌單在你載入之後更新過了。請按「載入目前歌單」重新載入（會取代編輯器裡的內容），再修正一次。';

// Nova's answers by path; a scenario replaces the one it is about.
type Answer = (url: URL) => Response | Promise<Response>;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const taken = (kind = 'new') => json({ id: RECEIPT_ID, kind }, 201);
const NOVA: Record<string, Answer> = {
  '/vod/api/streamers': () => json([{ slug: 'mizuki', display_name: 'Mizuki', avatar_url: '' }, { slug: 'gabu', display_name: 'Gabu', avatar_url: '' }]),
  '/vod/api/video-info': (url) => {
    const id = new URL(url.searchParams.get('url')!).searchParams.get('v');
    return json({ title: `【歌回】${id}`, thumbnail: '', date: id === VIDEO ? '2026-01-01' : '2026-02-02' });
  },
  '/vod/api/check': () => json({ exists: false, archived: false }),
  '/vod/api/current': () => json({ archived: false, text: '' }),
  '/vod/api/submit': () => taken(),
};
let answers = NOVA;
let submitted: Array<Record<string, unknown>> = [];
globalThis.fetch = async (input, init) => {
  const url = new URL(String(input));
  if (url.pathname === '/vod/api/submit') submitted.push(JSON.parse(String(init!.body)));
  return answers[url.pathname]!(url);
};

class Player {
  constructor(_element: unknown, options: { events: { onReady: () => void } }) { options.events.onReady(); }
  getCurrentTime() { return 0; }
  getDuration() { return 7800; }
  getPlayerState() { return 5; }
  playVideo() {}
  pauseVideo() {}
  seekTo() {}
  loadVideoById() {}
  destroy() {}
}

/** Whether Turnstile gives a token as soon as the widget is drawn. */
let tokenAtOnce = true;
const widgets: Array<{ element: unknown; options: Record<string, unknown>; issue: (token: string) => void }> = [];
let removed = 0;
const turnstile = {
  render: (element: unknown, options: Record<string, unknown> & { callback: (token: string) => void }) => {
    widgets.push({ element, options, issue: options.callback });
    if (tokenAtOnce) options.callback(`token-${widgets.length}`);
    return `widget-${widgets.length}`;
  },
  remove: () => { removed += 1; },
  reset: () => { if (tokenAtOnce) widgets[widgets.length - 1]!.issue('token-reset'); },
};
const setTurnstile = (value: unknown) => Object.defineProperty(win, 'turnstile', { configurable: true, writable: true, value });
Object.assign(win, { YT: { Player } });

const scrolled: Array<[element: unknown, options: unknown]> = [];
win.HTMLElement.prototype.scrollIntoView = function (this: unknown, options?: unknown) {
  scrolled.push([this, options]);
} as typeof win.HTMLElement.prototype.scrollIntoView;

/** The dialogs in the order they were shown, which is the order they lie on each other. */
const shown: unknown[] = [];
const { showModal } = win.HTMLDialogElement.prototype;
win.HTMLDialogElement.prototype.showModal = function (this: InstanceType<typeof win.HTMLDialogElement>) {
  shown.push(this);
  showModal.call(this);
};

// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const { App } = await import('../src/App');
const doc = win.document as unknown as Document;

let container!: HTMLElement;
let closeApp: () => Promise<void> = async () => {};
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
const dialogs = () => Array.from(container.querySelectorAll<HTMLDialogElement>('dialog'));
/** The dialog on top, the one that takes the keys and presses. */
const top = () => {
  const open = dialogs().sort((a, b) => shown.lastIndexOf(a) - shown.lastIndexOf(b));
  return open[open.length - 1] ?? null;
};
const heading = () => top()?.querySelector('h2') ?? null;
const inTop = <T extends Element = HTMLElement>(selector: string): T => {
  const found = top()!.querySelector<T>(selector);
  assert.ok(found, `the dialog has ${selector}`);
  return found;
};
const buttonIn = (part: ParentNode, label: string) => {
  const found = Array.from(part.querySelectorAll('button')).find((one) => one.textContent!.trim() === label);
  assert.ok(found, `there is a ${label} button`);
  return found;
};
const confirmButton = () => inTop<HTMLButtonElement>('button[type="submit"]');
const headButton = () => need<HTMLButtonElement>('[data-testid="submit-to-nova-button"]');
/** The named terms of the dialog and what they say. */
const facts = () => Array.from(top()!.querySelectorAll('dt'), (term) => [term.textContent, term.nextElementSibling!.textContent]);
/** How many songs it says it will send. */
const songsLine = () => inTop('form p').textContent;
const alertText = () => container.querySelector('[role="alert"]')?.textContent ?? null;
const noticeText = () => container.querySelector('.note.tone-warn')?.textContent ?? null;
const onPage = () => doc.activeElement === doc.body;

/**
 * As Chrome does it: the press puts the focus on the button, then comes the click, whose `detail` is 0 for a key. On the
 * page a press comes a while after the last one, as a hand's does: one that closed a dialog holds its place for a time.
 */
const pressWith = (device: 'pointer' | 'keyboard', element: HTMLElement) => act(async () => {
  if (!element.closest('dialog')) later();
  element.focus();
  element.dispatchEvent(new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: device === 'pointer' ? 1 : 0 }) as unknown as Event);
});
const press = (element: HTMLElement) => pressWith('pointer', element);
/** Whether the default action of a key on the focused element was taken away. */
async function type(element: HTMLElement, key: string, init: Record<string, unknown> = {}): Promise<boolean> {
  element.focus();
  const event = new win.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...init });
  await act(async () => { element.dispatchEvent(event as unknown as Event); });
  return event.defaultPrevented;
}
async function enter(control: HTMLElement, value: string, type: 'input' | 'change' = 'input') {
  const prototype = { INPUT: win.HTMLInputElement, TEXTAREA: win.HTMLTextAreaElement, SELECT: win.HTMLSelectElement }[control.tagName]!.prototype;
  await act(async () => {
    Object.getOwnPropertyDescriptor(prototype, 'value')!.set!.call(control, value);
    control.dispatchEvent(new win.Event(type, { bubbles: true }) as unknown as Event);
  });
}
const pause = (ms: number) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });

async function loadVideo(address: string) {
  await enter(need('[data-testid="vod-url-input"]'), address);
  await press(buttonIn(container, '載入'));
}
const choose = (slug: string) => enter(need('select[aria-label="選擇 VTuber"]'), slug, 'change');
async function importText(text: string) {
  await press(need('[data-testid="import-button"]'));
  later();
  await enter(need('[data-testid="paste-import-textarea"]'), text);
  await press(need('[data-testid="import-confirm-button"]'));
}
/** A video loaded for a VTuber, with two named songs and a row without a name. */
async function openWorkspace() {
  await openApp();
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await importText('0:01:00 Song A / Artist\n0:02:00 Song B / Artist');
  await press(need('[data-testid="add-song-button"]'));
}
/** Opens the form, or presses the head button where that opens none; the form has been there a while then. */
async function openForm(device: 'pointer' | 'keyboard' = 'keyboard') {
  await pressWith(device, headButton());
  later();
}

/** The next submissions stay out until the answer is given. */
function holdAnswer() {
  let release!: (response: Response) => void;
  answers = { ...NOVA, '/vod/api/submit': () => new Promise<Response>((resolve) => { release = resolve; }) };
  return (response: Response) => act(async () => release(response));
}

async function theFormOpensOnItsHeading() {
  await openWorkspace();
  for (const device of ['keyboard', 'pointer'] as const) {
    await openForm(device);
    assert.equal(heading()!.textContent, '提交到 Nova');
    assert.ok(doc.activeElement === heading(), 'not on a field, which would open a phone keyboard, nor on 確認提交');
    assert.equal(top()!.getAttribute('aria-labelledby'), heading()!.id);
    assert.deepEqual(facts(), [['VTuber', 'Mizuki'], ['影片', `【歌回】${VIDEO}`]]);
    assert.equal(songsLine(), '2 首歌曲的時間戳，另有 1 首沒有歌名，送出時會略過');
    assert.equal(inTop<HTMLInputElement>('input[type="date"]').value, '2026-01-01', 'the date Nova gave');
    await press(buttonIn(top()!, '取消'));
    assert.equal(dialogs().length, 0);
    // The focus goes back to the button after a press with the keyboard, to the page after one with the pointer.
    assert.ok(device === 'keyboard' ? doc.activeElement === headButton() : onPage(), device);
  }
  await openForm('keyboard');
  assert.equal(await type(headButton(), 'Enter', { repeat: true }), true, 'a held Enter opens it once');
}

async function aPressWithoutATokenSaysSo() {
  tokenAtOnce = false;
  await openWorkspace();
  await openForm();
  const button = confirmButton();
  assert.ok(!button.disabled && button.getAttribute('aria-disabled') === null, 'never disabled');
  scrolled.length = 0;
  await press(button);
  assert.equal(alertText(), '請完成人機驗證');
  assert.ok(inTop('.dialog-box').children[2]!.textContent!.includes('請完成人機驗證'), 'with the actions, in sight');
  assert.ok(scrolled.length === 1 && scrolled[0]![0] === widgets[widgets.length - 1]!.element, 'the widget is brought into view');
  assert.deepEqual(scrolled[0]![1], { block: 'nearest' });
  assert.equal(submitted.length, 0);
  const first = need('[role="alert"]');
  await press(button);
  assert.ok(need('[role="alert"]') !== first, 'a new alert, which is announced again');
  assert.equal(scrolled.length, 2);
  await act(async () => widgets[widgets.length - 1]!.issue('by-hand'));
  await press(confirmButton());
  assert.equal(submitted[0]!.turnstile_token, 'by-hand');
}

// Rows without a name are not sent: with no other there is nothing to check for, so the press speaks of the names first.
async function aListWithoutNamesIsNotSent() {
  tokenAtOnce = false;
  await openApp();
  await loadVideo(ADDRESS);
  await choose('mizuki');
  await press(need('[data-testid="add-song-button"]'));
  await openForm();
  assert.equal(songsLine(), '0 首歌曲的時間戳，另有 1 首沒有歌名，送出時會略過');
  scrolled.length = 0;
  await press(confirmButton());
  assert.equal(alertText(), NONE_NAMED);
  assert.ok(inTop('.dialog-box').children[2]!.contains(need('[role="alert"]')), 'with the actions, in sight');
  await act(async () => widgets[widgets.length - 1]!.issue('by-hand'));
  assert.equal(alertText(), NONE_NAMED, 'the check does not answer it');
  const first = need('[role="alert"]');
  await press(confirmButton());
  assert.ok(need('[role="alert"]') !== first, 'a new alert, which is announced again');
  assert.deepEqual([scrolled.length, submitted.length], [0, 0], 'the widget is not brought into view, and nothing is sent');
  await press(buttonIn(top()!, '取消'));
  assert.equal(alertText(), null, 'it goes with the form');

  await enter(need('[aria-label="第 1 首歌曲名稱"]'), 'Song A');
  await openForm();
  assert.equal(songsLine(), '1 首歌曲的時間戳');
  await act(async () => widgets[widgets.length - 1]!.issue('by-hand'));
  await press(confirmButton());
  assert.equal(submitted.length, 1, 'with a name it is sent');
}

async function whileItIsOutTheButtonWaits() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  const button = confirmButton();
  await pressWith('keyboard', button);
  assert.deepEqual([button.textContent, button.getAttribute('aria-disabled'), button.disabled], ['提交中...', 'true', false]);
  assert.ok(doc.activeElement === button, 'it keeps the focus');
  assert.equal(inTop('span[role="status"]').textContent, '提交中...', 'and says so politely');
  await press(button);
  await act(async () => inTop<HTMLFormElement>('form').requestSubmit());
  assert.equal(submitted.length, 1, 'a press on it does nothing');
  await release(json({ error: 'no_changes' }, 422));
  assert.deepEqual([button.textContent, button.getAttribute('aria-disabled')], ['確認提交', null]);
  assert.equal(noticeText(), NO_CHANGES);
}

async function twoPressesInOneTickSendOnce() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  const button = confirmButton();
  await act(async () => {
    button.click();
    button.click();
  });
  assert.equal(submitted.length, 1);
  await release(json({ error: 'no_changes' }, 422));
}

// The first repeat after a refusal would send again.
async function aHeldEnterSendsOnce() {
  await openWorkspace();
  await openForm();
  const fields = [confirmButton(), buttonIn(top()!, '取消'), inTop<HTMLInputElement>('input[type="date"]'), inTop<HTMLInputElement>('input[type="text"]')];
  for (const element of fields) {
    assert.equal(await type(element, 'Enter', { repeat: true }), true, `a repeat on ${element.textContent || element.getAttribute('type')} does nothing`);
    assert.equal(await type(element, 'Enter'), false, 'a new press does');
  }
}

async function theFieldsAreAFormOfTheButton() {
  await openWorkspace();
  await openForm();
  const form = inTop<HTMLFormElement>('form');
  assert.ok(confirmButton().form === form, 'so that Enter in a field sends');
  assert.ok(inTop('input[type="date"]').closest('form') === form && inTop('input[type="text"]').closest('form') === form);
  await enter(inTop('input[type="date"]'), '2025-12-31');
  await enter(inTop('input[type="text"]'), 'a note');
  const submits: Event[] = [];
  form.addEventListener('submit', (event) => submits.push(event));
  await act(async () => form.requestSubmit());
  assert.equal(submits[0]!.defaultPrevented, true, 'the page stays');
  assert.equal(submitted.length, 1);
  assert.deepEqual([submitted[0]!.stream_date, submitted[0]!.submitter_note], ['2025-12-31', 'a note']);
}

async function theWidgetWaitsForItsScript() {
  setTurnstile(undefined);
  await openWorkspace();
  await openForm();
  const before = widgets.length;
  await pause(250);
  assert.equal(widgets.length, before);
  setTurnstile(turnstile);
  await pause(250);
  assert.equal(widgets.length, before + 1, 'drawn once the script is there');
  assert.ok((widgets[widgets.length - 1]!.element as Element).closest('dialog') === top());
  await press(confirmButton());
  assert.equal(submitted[0]!.turnstile_token, `token-${widgets.length}`);
}

async function theReceiptTakesTheFormsPlace() {
  await openWorkspace();
  await openForm('keyboard');
  const before = removed;
  await press(confirmButton());
  assert.equal(dialogs().length, 1);
  assert.equal(heading()!.textContent, '已送出，等待審核');
  assert.ok(doc.activeElement === heading(), 'the receipt opens on its heading');
  assert.ok(!top()!.querySelector('form'), 'the form is gone');
  assert.equal(removed, before + 1, 'with its widget');
  assert.equal(inTop('code').textContent, RECEIPT_ID);
  assert.deepEqual(facts(), [['VTuber', 'Mizuki'], ['影片', `【歌回】${VIDEO}`], ['歌曲', '2 首']]);
  assert.equal(inTop('a.btn-primary').getAttribute('href'), `https://nova.oshi.tw/status?track=${RECEIPT_ID}`);
  later();
  await press(buttonIn(top()!, '關閉'));
  assert.equal(dialogs().length, 0);
  assert.ok(doc.activeElement === headButton(), 'back on the button that opened the form');
  // A new form, with the date cleared and the songs still there.
  await openForm();
  assert.equal(heading()!.textContent, '提交到 Nova');
  assert.equal(inTop<HTMLInputElement>('input[type="date"]').value, '');
  assert.equal(songsLine(), '2 首歌曲的時間戳，另有 1 首沒有歌名，送出時會略過');
}

// A form can be closed by mistake, so the next one has its note. It ends with the video, and with a submission.
async function theNoteStaysForTheNextForm() {
  const note = () => inTop<HTMLInputElement>('input[type="text"]');
  await openWorkspace();
  await openForm();
  await enter(note(), 'the second song was off');
  await press(inTop('[aria-label="關閉提交視窗背景"]'));
  assert.equal(dialogs().length, 0);
  await openForm();
  assert.equal(note().value, 'the second song was off');
  await press(buttonIn(top()!, '取消'));
  await press(buttonIn(container, '換一部影片'));
  await press(buttonIn(container, '載入'));
  await openForm();
  assert.equal(note().value, '', '換一部影片 ends it');

  await enter(note(), 'sent');
  await press(confirmButton());
  assert.equal(submitted[0]!.submitter_note, 'sent');
  later();
  await press(buttonIn(top()!, '關閉'));
  await openForm();
  assert.equal(note().value, '', 'and so does a submission that went in');
}

async function theReceiptComesAfterTheDialogWasClosed() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  assert.equal(dialogs().length, 0);
  await release(taken('correction'));
  assert.equal(heading()!.textContent, '修正已送出，等待審核', 'the dialog opens again: the ID is shown nowhere else');
  assert.ok(doc.activeElement === heading());
}

async function theReceiptNamesWhatWasSent() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(buttonIn(container, '換一部影片'));
  await loadVideo(OTHER_ADDRESS);
  await choose('gabu');
  await importText('0:05:00 Song C / Artist');
  await openForm();
  assert.equal(dialogs().length, 0, 'the head button does nothing while a submission is out');
  await release(taken());
  assert.deepEqual(facts(), [['VTuber', 'Mizuki'], ['影片', `【歌回】${VIDEO}`], ['歌曲', '2 首']]);
  later();
  await press(buttonIn(top()!, '關閉'));
  await openForm();
  assert.deepEqual(facts(), [['VTuber', 'Gabu'], ['影片', `【歌回】${OTHER}`]]);
  assert.equal(inTop<HTMLInputElement>('input[type="date"]').value, '2026-02-02', "the next video's date stays");
}

async function theReceiptStandsOverAnOpenDialog() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(need('[data-testid="import-button"]'));
  const field = need<HTMLTextAreaElement>('[data-testid="paste-import-textarea"]');
  await enter(field, '0:09:00 Typed / Meanwhile');
  field.focus();
  await release(taken());
  assert.equal(dialogs().length, 2);
  assert.equal(heading()!.textContent, '已送出，等待審核', 'on top');
  assert.ok(doc.activeElement === heading());
  later();
  await press(buttonIn(top()!, '關閉'));
  assert.equal(dialogs().length, 1, 'the import dialog is there');
  assert.equal(field.value, '0:09:00 Typed / Meanwhile');
  assert.ok(doc.activeElement === field, 'where one was');
}

async function anAnswerAfterLeavingNamesItsVideo() {
  let release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(buttonIn(container, '換一部影片'));
  await release(json({ error: 'no_changes' }, 422));
  assert.equal(dialogs().length, 0);
  const landing = need('[data-testid="load-video-button"]').closest('.card')!;
  assert.equal(noticeText(), `Mizuki · 【歌回】${VIDEO}：${NO_CHANGES}`);
  assert.ok(landing.compareDocumentPosition(need('.note.tone-warn')) & 4, "under the landing's card");

  release = holdAnswer();
  await press(buttonIn(container, '載入'));
  assert.equal(noticeText(), NO_CHANGES, 'the same video again: it is about what the page shows');
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(buttonIn(container, '換一部影片'));
  await loadVideo(OTHER_ADDRESS);
  await release(json({ error: '提交太頻繁了' }, 429));
  assert.equal(alertText(), `Mizuki · 【歌回】${VIDEO}：提交太頻繁了`, "under another video's head");
}

async function aRefusalStaysUntilTheFormOpensAgain() {
  answers = { ...NOVA, '/vod/api/submit': () => json({ error: 'list_changed' }, 409) };
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  assert.ok(alertText()!.startsWith('目前歌單在你載入之後更新過了。'));
  assert.ok(inTop('.dialog-box').children[2]!.contains(need('[role="alert"]')), 'with the actions');
  await press(buttonIn(top()!, '取消'));
  assert.ok(alertText()!.startsWith('目前歌單在你載入之後更新過了。'), 'under the head once the form is closed');
  await openForm();
  assert.equal(alertText(), null, 'a new form starts clean');
}

async function anAnswerNamesWhatItIsAboutOnceThePageShowsSomethingElse() {
  answers = { ...NOVA, '/vod/api/submit': () => json({ error: '提交太頻繁了' }, 429) };
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  assert.equal(alertText(), '提交太頻繁了', 'of the video and the VTuber on the page');
  await choose('gabu');
  assert.equal(alertText(), `Mizuki · 【歌回】${VIDEO}：提交太頻繁了`, 'another VTuber was chosen');
  await choose('mizuki');
  assert.equal(alertText(), '提交太頻繁了', 'the one it was sent for again');
  await press(buttonIn(container, '換一部影片'));
  assert.equal(alertText(), null, '換一部影片 ends it');
}

async function aListLoadedSinceAnswersWhatNovaSaid() {
  let revision = 'a'.repeat(64);
  answers = {
    ...NOVA,
    '/vod/api/check': () => json({ exists: true, archived: true }),
    '/vod/api/current': () => json({ archived: true, text: '0:09:00 Song X / Artist', revision }),
    '/vod/api/submit': () => json({ error: 'list_changed' }, 409),
  };
  await openWorkspace();
  const load = async () => {
    await press(need('[data-testid="load-current-button"]'));
    await press(buttonIn(container, '取代'));
  };
  await load();
  await openForm();
  await press(confirmButton());
  assert.equal(submitted[0]!.base_revision, revision);
  await press(buttonIn(top()!, '取消'));
  assert.ok(alertText()!.startsWith('目前歌單在你載入之後更新過了。'));
  revision = 'b'.repeat(64);
  await load();
  assert.equal(alertText(), null, 'it has been done, so it is not asked for any more');
}

// 載入目前歌單 may be out while the form sends. Whatever it brings, somebody has yet to read what Nova said.
async function aLoadThatWasOutTakesNoRefusalAway() {
  const list = (letter: string) => json({ archived: true, text: '0:09:00 Song X / Artist', revision: letter.repeat(64) });
  const loadButton = () => need('[data-testid="load-current-button"]');
  answers = { ...NOVA, '/vod/api/check': () => json({ exists: true, archived: true }), '/vod/api/current': () => list('a') };
  await openWorkspace();
  await press(loadButton());
  await press(buttonIn(container, '取代'));

  // It finds no list, and the revision that went along is dropped.
  let arrives!: (response: Response) => void;
  answers = { ...answers, '/vod/api/current': () => new Promise<Response>((resolve) => { arrives = resolve; }), '/vod/api/submit': () => json({ error: 'list_changed' }, 409) };
  await press(loadButton());
  await openForm();
  await press(confirmButton());
  assert.equal(submitted[0]!.base_revision, 'a'.repeat(64));
  assert.equal(alertText(), LIST_CHANGED);
  await act(async () => arrives(json({ archived: false, text: '' })));
  assert.equal(alertText(), LIST_CHANGED, 'in the open form');
  await press(buttonIn(top()!, '取消'));
  assert.equal(alertText(), LIST_CHANGED, 'and under the head');

  // It brings another list before Nova has answered.
  let refuses!: (response: Response) => void;
  answers = { ...answers, '/vod/api/current': () => list('b'), '/vod/api/submit': () => new Promise<Response>((resolve) => { refuses = resolve; }) };
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(loadButton());
  await press(buttonIn(container, '取代'));
  await act(async () => refuses(json({ error: 'list_changed' }, 409)));
  assert.equal(alertText(), LIST_CHANGED, 'what was sent was refused, and nothing else says so');
  answers = { ...answers, '/vod/api/current': () => list('c') };
  await press(loadButton());
  await press(buttonIn(container, '取代'));
  assert.equal(alertText(), null, 'a list loaded after that answers it');
}

async function anAnswerWaitsWhileADialogIsOpen() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  await press(need('[data-testid="import-button"]'));
  later();
  await release(json({ error: '提交太頻繁了' }, 429));
  assert.equal(alertText(), null, 'behind a dialog it is neither seen nor heard');
  await press(inTop('[aria-label="關閉匯入時間戳對話框"]'));
  assert.equal(alertText(), '提交太頻繁了', 'inserted as the dialog closes');
  await press(need('[data-testid="export-button"]'));
  later();
  assert.equal(alertText(), null);
  await press(inTop('[aria-label="關閉匯出時間戳對話框"]'));
  assert.equal(alertText(), '提交太頻繁了');
}

// A press on 確認提交, Nova's answer, and a second press by somebody who was not sure that the first one took.
async function aSecondPressAfterTheAnswerDoesNothing() {
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  assert.equal(heading()!.textContent, '已送出，等待審核');
  const receipt = top();
  const link = inTop<HTMLAnchorElement>('a.btn-primary');
  let followed = 0;
  link.addEventListener('click', (event) => {
    followed += 1;
    event.preventDefault();
  });
  await press(buttonIn(top()!, '關閉'));
  await press(inTop('[aria-label="關閉提交視窗背景"]'));
  await press(link);
  assert.ok(top() === receipt, 'the receipt stays');
  assert.equal(followed, 0, 'and its link is not followed');
  assert.equal(inTop('code').textContent, RECEIPT_ID);
  later();
  await press(link);
  assert.equal(followed, 1);
  await press(buttonIn(top()!, '關閉'));
  assert.equal(dialogs().length, 0);
}

// The second press of a double click on 提交到 Nova falls on the dim, or on 確認提交.
async function aNewFormTakesNoPress() {
  await openWorkspace();
  await pressWith('pointer', headButton());
  await press(inTop('[aria-label="關閉提交視窗背景"]'));
  await press(confirmButton());
  assert.equal(heading()?.textContent, '提交到 Nova');
  assert.equal(submitted.length, 0, 'and nothing is sent');
  later();
  await press(confirmButton());
  assert.equal(submitted.length, 1);
}

async function theHeadSaysThatASendIsOut() {
  const release = holdAnswer();
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  await press(buttonIn(top()!, '取消'));
  assert.equal(headButton().textContent, '提交中...', 'in words, once the form is closed');
  await release(json({ error: 'no_changes' }, 422));
  assert.equal(headButton().textContent, '提交到 Nova');
}

// The size is chosen once, by the shorter side of the window, so that it fits when a phone is turned.
async function theWidgetIsSizedAsTheFormOpens() {
  await openWorkspace();
  const slot = () => ['h-[65px]', 'w-[300px]', 'h-[140px]', 'w-[150px]'].filter((name) => inTop('[data-testid="turnstile-slot"]').classList.contains(name));
  const asked = () => widgets[widgets.length - 1]!.options.size;
  const FULL = [['h-[65px]', 'w-[300px]'], undefined];
  const COMPACT = [['h-[140px]', 'w-[150px]'], 'compact'];
  for (const [width, height, expected] of [[360, 640, COMPACT], [640, 360, COMPACT], [844, 390, FULL], [361, 800, COMPACT], [362, 800, FULL]] as const) {
    win.happyDOM.setViewport({ width, height });
    await openForm();
    assert.deepEqual([slot(), asked()], expected, `${width}×${height}`);
    const drawn = widgets.length;
    win.happyDOM.setViewport({ width: height, height: width });
    await enter(inTop('input[type="text"]'), 'turned');
    assert.deepEqual([slot(), asked(), widgets.length], [...expected, drawn], `${width}×${height} turned`);
    // Nor does a window of the other class change it: it was chosen once.
    win.happyDOM.setViewport(expected === FULL ? { width: 330, height: 700 } : { width: 1024, height: 768 });
    await enter(inTop('input[type="text"]'), 'resized');
    assert.deepEqual([slot(), asked(), widgets.length], [...expected, drawn], `${width}×${height} resized`);
    await press(buttonIn(top()!, '取消'));
  }
}

// A token lasts five minutes, and a widget can fail: what is left is not sent.
async function aTokenThatEndsIsNotSent() {
  await openWorkspace();
  await openForm();
  const widget = () => widgets[widgets.length - 1]!;
  for (const ending of ['expired-callback', 'error-callback']) {
    await act(async () => (widget().options[ending] as () => void)());
    await press(confirmButton());
    assert.equal(alertText(), '請完成人機驗證', ending);
    await act(async () => widget().issue(`after-${ending}`));
    assert.equal(alertText(), null, 'gone once the token has come');
  }
  assert.equal(submitted.length, 0);
  await press(confirmButton());
  assert.equal(submitted[0]!.turnstile_token, 'after-error-callback');
}

// What only the form can answer goes with it.
async function theAskForTheCheckGoesWithTheForm() {
  tokenAtOnce = false;
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  assert.equal(alertText(), '請完成人機驗證');
  await press(buttonIn(top()!, '取消'));
  assert.equal(alertText(), null);
}

// Nova has the submission when it answers 201: its ID is shown, whatever it looks like.
async function anyIdOfA201IsAReceipt() {
  answers = { ...NOVA, '/vod/api/submit': () => json({ id: 'vod 1&2#3', kind: 'new' }, 201) };
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  assert.equal(inTop('code').textContent, 'vod 1&2#3');
  assert.equal(inTop('a.btn-primary').getAttribute('href'), 'https://nova.oshi.tw/status?track=vod%201%262%233');
}

async function a201WithoutAnIdIsNoReceipt() {
  answers = { ...NOVA, '/vod/api/submit': () => json({ id: '', kind: 'new' }, 201) };
  await openWorkspace();
  await openForm();
  await press(confirmButton());
  assert.equal(heading()!.textContent, '提交到 Nova');
  assert.equal(alertText(), '提交失敗，請稍後再試');
}

const scenarios = [
  theFormOpensOnItsHeading,
  aPressWithoutATokenSaysSo,
  aListWithoutNamesIsNotSent,
  whileItIsOutTheButtonWaits,
  twoPressesInOneTickSendOnce,
  aHeldEnterSendsOnce,
  theFieldsAreAFormOfTheButton,
  theWidgetWaitsForItsScript,
  theReceiptTakesTheFormsPlace,
  theNoteStaysForTheNextForm,
  theReceiptComesAfterTheDialogWasClosed,
  theReceiptNamesWhatWasSent,
  theReceiptStandsOverAnOpenDialog,
  anAnswerAfterLeavingNamesItsVideo,
  aRefusalStaysUntilTheFormOpensAgain,
  anAnswerNamesWhatItIsAboutOnceThePageShowsSomethingElse,
  aListLoadedSinceAnswersWhatNovaSaid,
  aLoadThatWasOutTakesNoRefusalAway,
  anAnswerWaitsWhileADialogIsOpen,
  aSecondPressAfterTheAnswerDoesNothing,
  aNewFormTakesNoPress,
  theHeadSaysThatASendIsOut,
  theWidgetIsSizedAsTheFormOpens,
  aTokenThatEndsIsNotSent,
  theAskForTheCheckGoesWithTheForm,
  anyIdOfA201IsAReceipt,
  a201WithoutAnIdIsNoReceipt,
];
let failed = 0;
for (const scenario of scenarios) {
  win.localStorage.clear();
  answers = NOVA;
  submitted = [];
  tokenAtOnce = true;
  setTurnstile(turnstile);
  win.happyDOM.setViewport({ width: 1024, height: 768 });
  try {
    await scenario();
  } catch (error) {
    failed += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(error);
  }
  await closeApp();
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${scenarios.length} scenarios of 提交到 Nova failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ 提交到 Nova opens a form on its heading that is never disabled, counts what it sends and what it leaves out, keeps its note until it is sent, sends once, waits for Turnstile in the size that fits the window and drops a token that ends, and turns into a receipt that also comes after the dialog, the video or another dialog and takes no press at first; answers stay, wait for dialogs to close and name what they are about once the page shows something else (${scenarios.length} scenarios)`);
}
