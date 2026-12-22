// Unsent drafts (DRAFTS_JS), tested on a rendered page in happy-dom: what typing saves and leaves out,
// what coming back restores, the 清除草稿 Note, and the leave prompt that stands in when storage cannot
// be written. The pure store and the date format are tested in tools/shared/web/client/drafts.test.ts.
import { DRAFTS_JS } from '../../shared/web/client/drafts';
import { studioShell } from '../../shared/web/studio-shell';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import {
  all,
  assert,
  buttonLabelled,
  byId,
  must,
  pageRunner,
  recordTimers,
  runTests,
  type Doc,
  type El,
} from './dom-helpers';
import type { PageWindow } from './page-dom';

const PAGE_URL = 'https://crystal.oshi.tw/';
const KEY = 't:draft';

/** A form control as the tests use it. */
type Field = El & { value: string; checked: boolean };

/** The plain form: a field, the skipped 聯絡方式 and the Turnstile token the widget would add. */
const SIMPLE_FIELDS =
  '<div class="field"><label for="a">A</label><input id="a" name="a"></div>' +
  '<div class="field"><label for="contact">C</label><input id="contact" name="contact"></div>' +
  '<input id="tok" name="cf-turnstile-response" value="tok">';
const SIMPLE_FORM = `<form id="f">${SIMPLE_FIELDS}<button id="go">go</button></form>`;

/**
 * The same, with defaults that are not empty, as Crystal's form has: a checkbox that starts checked, a
 * radio group with one radio checked, and one with none checked (its name is missing from the start).
 * The skipped `contact` starts filled in too.
 */
const DEFAULTS_FORM =
  `<form id="f">${SIMPLE_FIELDS.replace('name="contact"', 'name="contact" value="me@example.com"')}` +
  '<input type="checkbox" id="pub" name="pub" checked>' +
  '<input type="radio" name="kind" value="bug" checked><input type="radio" name="kind" value="feat">' +
  '<input type="radio" name="size" value="s"><input type="radio" name="size" value="l">' +
  '<input type="radio" name="size" value=""><button id="go">go</button></form>';

/** Every kind of control a draft has to carry, behind a hidden input that must not take focus. */
const KINDS_FORM =
  '<form id="f"><input type="hidden" name="flag" value="1"><input id="t" name="t">' +
  '<textarea id="body" name="body"></textarea>' +
  '<input type="radio" name="type" value="bug" checked><input type="radio" name="type" value="feat"><input type="radio" name="type" value="ui">' +
  '<input type="radio" name="size" value="s"><input type="radio" name="size" value="l">' +
  '<input type="checkbox" id="agree" name="agree"><input type="checkbox" id="news" name="news" checked>' +
  '<input type="checkbox" id="opt" name="opt" value="yes">' +
  '<select id="pick" name="pick"><option value="x">X</option><option value="y">Y</option></select>' +
  '<input type="password" name="pw"><input type="submit" name="send" value="Send"><input id="nameless">' +
  '<input name="cf-turnstile-response" value="tok"><input id="contact" name="contact"></form>';

/** The first field sits in a closed popup, as a picker's search box does, ahead of the one that shows. */
const POPUP_FORM = '<form id="f"><div hidden><label><input id="q" name="q"></label></div><input id="a" name="a"></form>';

/** A field and the skipped 聯絡方式, beside two controls without a name, such as a picker's search box. */
const SEARCH_FORM =
  '<form id="f"><input id="a" name="a"><input id="contact" name="contact">' +
  '<input id="q" aria-label="search"><textarea id="scratch"></textarea><button id="go">go</button></form>';

const INIT =
  "var draft = initFormDraft({ win: window, doc: document, form: document.getElementById('f'), key: 't:draft', " +
  "skip: ['contact'], noteHost: document.getElementById('f') });";

/**
 * Callbacks for the extra, the restore hook and a way to set what `getExtra` returns. The restore log
 * records the form's field `a` at each call, so the order (filled, then handed the extra, then the hook)
 * shows in it.
 */
const INIT_WITH_CALLBACKS = `
var extraToSave = null;
var restoreLog = [];
function setExtraToSave(value) { extraToSave = value; }
var draft = initFormDraft({
  win: window, doc: document, form: document.getElementById('f'), key: 't:draft', skip: ['contact'],
  noteHost: document.getElementById('f'),
  getExtra: function () { return extraToSave; },
  setExtra: function (extra) { restoreLog.push('setExtra ' + JSON.stringify(extra) + ' a=' + document.getElementById('a').value); },
  onRestore: function () { restoreLog.push('onRestore a=' + document.getElementById('a').value); }
});`;

/** A restore hook that re-runs the page's own handlers by firing a `change`, which does not bubble. */
const INIT_NOISY_RESTORE = `
var draft = initFormDraft({
  win: window, doc: document, form: document.getElementById('f'), key: 't:draft', skip: ['contact'],
  noteHost: document.getElementById('f'),
  onRestore: function () {
    // A page that re-runs its handlers: it fills in a field of its own, and says so with a change event.
    var a = document.getElementById('a');
    if (a.value === '') a.value = 'set by the hook';
    a.dispatchEvent(new Event('change'));
  }
});`;

/** The note goes into its own host, which already holds other things. */
const HOSTED_FORM = '<section id="host"><h2 id="heading">Form</h2><form id="f"><input id="a" name="a"></form></section>';
const INIT_HOSTED =
  "var draft = initFormDraft({ win: window, doc: document, form: document.getElementById('f'), key: 't:draft', " +
  "noteHost: document.getElementById('host') });";

/**
 * The plain form on a page that keeps track of its own `beforeunload` listeners: `leaveListeners` holds
 * what has been attached and not removed, each listener once, as a browser keeps them. It wraps the two
 * methods before `initFormDraft` runs, so a listener attached at load counts too.
 */
const INIT_COUNTING_LEAVE_LISTENERS = `
var leaveListeners = [];
var nativeAdd = window.addEventListener.bind(window);
var nativeRemove = window.removeEventListener.bind(window);
window.addEventListener = function (type, listener, options) {
  if (type === 'beforeunload' && leaveListeners.indexOf(listener) === -1) leaveListeners.push(listener);
  nativeAdd(type, listener, options);
};
window.removeEventListener = function (type, listener, options) {
  var at = type === 'beforeunload' ? leaveListeners.indexOf(listener) : -1;
  if (at !== -1) leaveListeners.splice(at, 1);
  nativeRemove(type, listener, options);
};
${INIT}`;

function pageOf(body: string, init: string): string {
  return studioShell({
    title: 'Prism Crystal — 回報 / 建議',
    page: 'crystal-report',
    origins: DEFAULT_TOOL_ORIGINS,
    eyebrow: 'Crystal · 回報',
    heading: '回報與建議',
    description: '回報問題或建議新功能，幫助我們讓 Prism 更好',
    body,
    // The script ends in a line comment on purpose: the runner must still expose the names above it.
    script: `${DRAFTS_JS}\n${init}\n// the page script ends in a comment`,
    nonce: 'N',
  });
}

const withPage = pageRunner(pageOf(SIMPLE_FORM, INIT), PAGE_URL);
const withKindsPage = pageRunner(pageOf(KINDS_FORM, INIT), PAGE_URL);
const withCallbacksPage = pageRunner(pageOf(SIMPLE_FORM, INIT_WITH_CALLBACKS), PAGE_URL);
const withHostedPage = pageRunner(pageOf(HOSTED_FORM, INIT_HOSTED), PAGE_URL);
const withDefaultsPage = pageRunner(pageOf(DEFAULTS_FORM, INIT), PAGE_URL);
const withDefaultsCallbacksPage = pageRunner(pageOf(DEFAULTS_FORM, INIT_WITH_CALLBACKS), PAGE_URL);
const withNoisyRestorePage = pageRunner(pageOf(DEFAULTS_FORM, INIT_NOISY_RESTORE), PAGE_URL);
const withLeaveListenersPage = pageRunner(pageOf(SIMPLE_FORM, INIT_COUNTING_LEAVE_LISTENERS), PAGE_URL);
const withPopupPage = pageRunner(pageOf(POPUP_FORM, INIT), PAGE_URL);
const withSearchPage = pageRunner(pageOf(SEARCH_FORM, INIT_COUNTING_LEAVE_LISTENERS), PAGE_URL);

const NOTE_TEXT = /^已還原你上次沒送出的內容（\d{1,2}\/\d{1,2} \d\d:\d\d 存在這個瀏覽器，不會上傳）清除草稿$/;

const field = (doc: Doc, selector: string): Field => must(doc.querySelector(selector) as Field | null, selector);
const formOf = (doc: Doc): El => byId(doc, 'f');
const noteOf = (doc: Doc): El | null => doc.querySelector('.note');
const same = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);

interface StoredDraft {
  v: number;
  savedAt: number;
  fields: Record<string, string>;
  extra: unknown;
}

/** The draft in `localStorage`, as written (`null` when there is none). */
function storedDraft(win: PageWindow): StoredDraft | null {
  const raw: string | null = win.localStorage.getItem(KEY);
  return raw === null ? null : (JSON.parse(raw) as StoredDraft);
}

/** Types `text` into `target`: sets the value, then fires the `input` event a browser would. */
function type(win: PageWindow, target: El, text: string): void {
  (target as Field).value = text;
  target.dispatchEvent(new win.Event('input', { bubbles: true }));
}

/** Fires a cancelable `beforeunload` at the page, as a browser does on the way out, and says what the page did. */
function leaving(win: PageWindow): { prevented: boolean; returnValue: unknown; preventCalls: number } {
  const event = new win.Event('beforeunload', { cancelable: true });
  let preventCalls = 0;
  const preventDefault = event.preventDefault.bind(event);
  event.preventDefault = (): void => {
    preventCalls += 1;
    preventDefault();
  };
  win.dispatchEvent(event);
  return { prevented: event.defaultPrevented, returnValue: (event as unknown as { returnValue: unknown }).returnValue, preventCalls };
}

/** The page is on its way out: the browser fires `pagehide` at the window. */
function pagehide(win: PageWindow): void {
  win.dispatchEvent(new win.Event('pagehide'));
}

/**
 * The tab goes to the background. happy-dom keeps `visibilityState` at 'visible', so the test sets it,
 * then fires the `visibilitychange` that goes with it.
 */
function hideTab(win: PageWindow, doc: Doc): void {
  Object.defineProperty(doc, 'visibilityState', { configurable: true, value: 'hidden' });
  doc.dispatchEvent(new win.Event('visibilitychange'));
}

/**
 * From now on every `localStorage.setItem` throws, like a store that has filled up or been revoked.
 * happy-dom's Storage ignores a plain assignment to a method, so the override is defined.
 */
function refuseWrites(win: PageWindow): void {
  Object.defineProperty(win.localStorage, 'setItem', {
    configurable: true,
    value: (): never => {
      throw new Error('QuotaExceededError: the quota has been exceeded');
    },
  });
}

/** Records every `clearTimeout` the page makes; a recorded timer never runs, so cancelling it is the only trace. */
function recordClears(win: PageWindow): unknown[] {
  const cleared: unknown[] = [];
  Object.defineProperty(win, 'clearTimeout', {
    value: (id: unknown): void => {
      cleared.push(id);
    },
    configurable: true,
    writable: true,
  });
  return cleared;
}

// --- Saving ----------------------------------------------------------------------------------------

async function testTypingSavesAfterTheDelay(): Promise<void> {
  await withPage({}, async ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'hello');
    type(win, byId(doc, 'contact'), 'me@example.com');
    assert(win.localStorage.getItem(KEY) === null, 'nothing is written while the contributor is typing');

    await win.happyDOM.waitUntilComplete();
    const saved = must(storedDraft(win), 'the draft that is written once the delay has passed');
    assert(saved.v === 1 && typeof saved.savedAt === 'number' && saved.extra === null, 'in the v:1 shape, with no extra');
    assert(same(saved.fields, { a: 'hello' }), `it holds a, and neither contact nor the Turnstile token (saw ${JSON.stringify(saved.fields)})`);
  });
  console.log('typing saves the draft after the delay, without 聯絡方式 or the Turnstile token');
}

async function testSavingWaitsForTheLastEdit(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    type(win, byId(doc, 'a'), 'h');
    assert(timers.length === 1 && timers[0].delay === 400, 'the first edit arms one 400 ms timer');
    type(win, byId(doc, 'a'), 'he');
    assert(timers.length === 2 && timers[1].delay === 400, 'the next edit arms a fresh 400 ms timer');
    assert(cleared.join() === '1', 'and cancels the old one, so the save waits for the last edit');
    byId(doc, 'a').dispatchEvent(new win.Event('change', { bubbles: true }));
    assert(timers.length === 3 && cleared.join() === '1,2', 'a change event counts as an edit too');
    // Crystal's reply switch fires a `change` that does not bubble; the form still hears it.
    byId(doc, 'a').dispatchEvent(new win.Event('change'));
    assert(timers.length === 4 && cleared.join() === '1,2,3', 'even one that does not bubble');
    assert(win.localStorage.getItem(KEY) === null, 'nothing has been written yet');

    timers[3].run();
    assert(storedDraft(win)?.fields.a === 'he', 'the last timer writes the form as it is then');
  });
  console.log('every input or change restarts the 400 ms wait, bubbling or not');
}

async function testSaveNowSavesAtOnce(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    type(win, byId(doc, 'a'), 'now');
    assert(win.draft.saveNow() === true, 'saveNow reports that it saved');
    assert(storedDraft(win)?.fields.a === 'now', 'the draft is there without waiting');
    assert(timers.length === 1 && cleared.join() === '1', 'and the pending save is cancelled, not repeated');
    assert(leaving(win).prevented === false, 'a draft that saves needs no leave prompt');
  });
  console.log('saveNow writes the draft at once and cancels the pending save');
}

async function testEveryFieldKindRoundTrips(): Promise<void> {
  const expected = { flag: '1', t: 'hello', body: 'line 1\nline 2', type: 'feat', agree: 'on', news: '', opt: 'on', pick: 'y' };
  let saved = null as string | null;

  await withKindsPage({}, async ({ win, doc }) => {
    assert(same(win.collectDraftFields(formOf(doc), []), { flag: '1', t: '', body: '', type: 'bug', agree: '', news: 'on', opt: '', pick: 'x', contact: '' }),
      'the page as rendered: text, hidden and select as they stand, the checked radio only, checkboxes on or empty');

    type(win, field(doc, '#t'), 'hello');
    type(win, field(doc, '#body'), 'line 1\nline 2');
    field(doc, 'input[name=type][value=feat]').checked = true;
    field(doc, '#agree').checked = true;
    field(doc, '#news').checked = false;
    field(doc, '#opt').checked = true;
    field(doc, '#pick').value = 'y';
    field(doc, 'input[name=pw]').value = 'secret';
    field(doc, '#nameless').value = 'nobody';
    type(win, field(doc, '#contact'), 'me@example.com');
    formOf(doc).dispatchEvent(new win.Event('change', { bubbles: true }));
    await win.happyDOM.waitUntilComplete();

    const fields = storedDraft(win)?.fields;
    assert(same(fields, expected), `radio by value, checkbox as on or empty; no password, button, unnamed field, token or contact (saw ${JSON.stringify(fields)})`);
    saved = win.localStorage.getItem(KEY);
  });

  await withKindsPage({ storage: { [KEY]: must(saved, 'the saved draft') } }, ({ win, doc }) => {
    assert(field(doc, '#t').value === 'hello' && field(doc, '#body').value === 'line 1\nline 2', 'text and textarea come back');
    assert(field(doc, 'input[name=type][value=feat]').checked && !field(doc, 'input[name=type][value=bug]').checked, 'the radio goes to the saved value, off the default');
    assert(field(doc, '#agree').checked === true && field(doc, '#news').checked === false, 'checkboxes come back on and off');
    assert(field(doc, '#opt').checked === true, 'a checkbox with a value of its own is saved as on, and comes back checked');
    assert(field(doc, '#pick').value === 'y', 'the select comes back');
    assert(!field(doc, 'input[name=size][value=s]').checked && !field(doc, 'input[name=size][value=l]').checked, 'a radio group with nothing checked stays unchecked');
    assert(field(doc, 'input[name=cf-turnstile-response]').value === 'tok' && field(doc, '#contact').value === '', 'the token and 聯絡方式 are left alone');

    // fillDraftFields on its own: unknown names, and values nothing matches, change nothing.
    const form = formOf(doc);
    win.fillDraftFields(form, { t: 'again', nope: 'x', type: 'zzz', pick: 'zzz', agree: '', size: 'l', flag: '2', pw: 'x', send: 'x' });
    assert(field(doc, '#t').value === 'again', 'a named field is filled');
    assert(field(doc, 'input[name=type][value=feat]').checked, 'a radio value no radio has leaves the group as it was');
    assert(field(doc, '#pick').value === 'y', 'a select value no option has leaves the select as it was');
    assert(field(doc, '#agree').checked === false, 'a checkbox is checked only by on');
    assert(field(doc, 'input[name=size][value=l]').checked, 'a radio is checked by its value');
    assert(field(doc, 'input[name=flag]').value === '2', 'a hidden input is filled');
    assert(field(doc, 'input[name=pw]').value === '' && field(doc, 'input[name=send]').value === 'Send', 'a password and a button are never filled');
    assert(all(doc, 'input[name=nope]').length === 0, 'and an unknown name adds nothing');
  });
  console.log('text, textarea, radio, checkbox, select and hidden fields round-trip; passwords, buttons and unnamed fields stay out');
}

async function testLeavingFlushesAWaitingSave(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'typed just before the click');
    assert(win.localStorage.getItem(KEY) === null, 'the save is still waiting');
    pagehide(win);
    // Read at once, with no wait in between: the page does not get one.
    assert(storedDraft(win)?.fields.a === 'typed just before the click', 'pagehide saves what is waiting, there and then');
  });
  await withPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    type(win, byId(doc, 'a'), 'x');
    pagehide(win);
    assert(timers.length === 1 && cleared.join() === '1', 'the waiting timer is cancelled, not left to save a second time');
  });
  console.log('pagehide saves a waiting save at once and cancels its timer');
}

async function testHidingTheTabFlushesAWaitingSave(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'typed');
    doc.dispatchEvent(new win.Event('visibilitychange'));
    assert(win.localStorage.getItem(KEY) === null, 'a visibilitychange to visible saves nothing early');
    hideTab(win, doc);
    assert(storedDraft(win)?.fields.a === 'typed', 'a visibilitychange to hidden saves what is waiting, there and then');
  });
  console.log('the tab going hidden saves a waiting save at once; becoming visible does not');
}

async function testLeavingWithNothingWaitingWritesNothing(): Promise<void> {
  const stored = '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept"},"extra":null}';
  await withPage({ storage: { [KEY]: stored } }, ({ win, doc }) => {
    pagehide(win);
    hideTab(win, doc);
    assert(win.localStorage.getItem(KEY) === stored, 'with nothing waiting the stored draft is left exactly as it was');

    // A save that has already landed is not written again on the way out.
    type(win, byId(doc, 'a'), 'typed');
    win.draft.saveNow();
    const sentinel = '{"v":1,"savedAt":1,"fields":{"a":"sentinel"},"extra":null}';
    win.localStorage.setItem(KEY, sentinel);
    pagehide(win);
    assert(win.localStorage.getItem(KEY) === sentinel, 'nor one that is already saved');
  });
  console.log('leaving with no save waiting writes nothing');
}

async function testUnloadIsNotListenedTo(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'typed');
    win.dispatchEvent(new win.Event('unload'));
    assert(win.localStorage.getItem(KEY) === null, 'unload flushes nothing: a page with an unload listener cannot enter the back/forward cache');
  });
  console.log('unload is not listened to');
}

async function testARefusedFlushArmsTheLeavePrompt(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    refuseWrites(win);
    type(win, byId(doc, 'a'), 'unsent');
    pagehide(win);
    assert(win.localStorage.getItem(KEY) === null, 'the refused write stored nothing');
    const leave = leaving(win);
    assert(leave.prevented === true && leave.returnValue === '', 'the refusal arms the leave prompt, as a debounced save would');
  });
  console.log('a save refused on the way out arms the leave prompt like any other refused save');
}

// --- The starting state is not a draft --------------------------------------------------------------

async function testAFormAtItsStartingStateIsNotADraft(): Promise<void> {
  await withDefaultsPage({}, async ({ win, doc }) => {
    assert(field(doc, '#contact').value === 'me@example.com', 'the skipped field starts filled in');
    assert(win.draft.saveNow() === true && win.localStorage.getItem(KEY) === null, 'a form nobody touched has no draft, whatever a skipped field starts with');
    type(win, byId(doc, 'contact'), 'someone@example.com');
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'and a skipped field, edited, does not make one');

    // Typed and erased inside one wait: the one save that runs finds the form as it began.
    type(win, byId(doc, 'a'), 'typed');
    type(win, byId(doc, 'a'), '');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'a form back at its starting state, defaults and all, is not saved');

    // Typed and saved, then erased: the draft goes again.
    type(win, byId(doc, 'a'), 'typed');
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win)?.fields.a === 'typed', 'typing something saves a draft');
    type(win, byId(doc, 'a'), '');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null && win.draft.hasDraft() === false, 'erasing it removes the draft');

    // Moving a control off its default is a draft; moving it back is not.
    const feat = field(doc, 'input[name=kind][value=feat]');
    feat.checked = true;
    feat.dispatchEvent(new win.Event('change', { bubbles: true }));
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win)?.fields.kind === 'feat', 'a radio moved off its default is saved after the wait');
    field(doc, 'input[name=kind][value=bug]').checked = true;
    assert(win.draft.saveNow() === true && win.localStorage.getItem(KEY) === null, 'and moved back it is not');
    field(doc, 'input[name=kind][value=bug]').checked = false;
    win.draft.saveNow();
    assert(storedDraft(win) !== null, 'a group left with nothing checked, though it started with a radio checked, is a change');
    field(doc, 'input[name=kind][value=bug]').checked = true;
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'and checked again it is not');

    field(doc, '#pub').checked = false;
    win.draft.saveNow();
    assert(storedDraft(win)?.fields.pub === '', 'a checkbox that starts checked and is unchecked is saved');
    field(doc, '#pub').checked = true;
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'and checked again it is not');

    // A radio group with nothing checked at the start has no name in it: that counts as empty.
    field(doc, 'input[name=size][value=l]').checked = true;
    win.draft.saveNow();
    assert(storedDraft(win)?.fields.size === 'l', 'a radio checked in a group that started with none is saved');
    field(doc, 'input[name=size][value=l]').checked = false;
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'and unchecked again it is not');
    field(doc, 'input[name=size][value=""]').checked = true;
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, "an option whose value is '' says what a missing name says: nothing");
  });
  console.log('a form at the state it started in saves no draft, however it got there; a change from it does');
}

async function testAnExtraMakesTheStartingStateADraft(): Promise<void> {
  await withDefaultsCallbacksPage({}, ({ win }) => {
    win.setExtraToSave({ revision: 'r1' });
    assert(win.draft.saveNow() === true, 'saving with an extra works');
    assert(same(storedDraft(win)?.extra, { revision: 'r1' }), 'a form at its starting state with an extra is still a draft');
    win.setExtraToSave(undefined);
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'without the extra (undefined) it is not');
    win.setExtraToSave({ revision: 'r2' });
    win.draft.saveNow();
    win.setExtraToSave(null);
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'nor with a null one');
  });
  console.log('an extra that is not null keeps the starting state a draft');
}

async function testStartingStateIsTakenBeforeTheRestore(): Promise<void> {
  const stored = '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept","kind":"feat","pub":""},"extra":null}';
  await withDefaultsPage({ storage: { [KEY]: stored } }, ({ win, doc }) => {
    assert(field(doc, '#a').value === 'kept' && field(doc, 'input[name=kind][value=feat]').checked, 'the draft is restored');
    // Back to what the form was before the draft was filled in: that, not the draft, is the starting state.
    type(win, byId(doc, 'a'), '');
    field(doc, 'input[name=kind][value=bug]').checked = true;
    field(doc, '#pub').checked = true;
    win.draft.saveNow();
    assert(win.localStorage.getItem(KEY) === null, 'a restored draft emptied back to the starting state is removed');
  });
  console.log('the starting state is the form as it was before a stored draft was filled in');
}

// --- Coming back -----------------------------------------------------------------------------------

async function testReturnRestoresWithTheNote(): Promise<void> {
  let saved = null as string | null;
  await withPage({}, async ({ win, doc }) => {
    assert(win.draft.restored === false && noteOf(doc) === null, 'a first visit restores nothing and shows no Note');
    type(win, byId(doc, 'a'), 'hello');
    type(win, byId(doc, 'contact'), 'me@example.com');
    await win.happyDOM.waitUntilComplete();
    saved = win.localStorage.getItem(KEY);
  });

  await withPage({ storage: { [KEY]: must(saved, 'the saved draft') } }, ({ win, doc }) => {
    const form = formOf(doc);
    assert(field(doc, '#a').value === 'hello', '#a is refilled');
    assert(field(doc, '#contact').value === '' && field(doc, '#tok').value === 'tok', 'the skipped fields are not');
    assert(win.draft.restored === true && win.draft.hasDraft() === true, 'the draft says it was restored and is still stored');

    const note = must(noteOf(doc), 'the Note');
    assert(form.firstElementChild === note, 'the Note is the first child of its host');
    assert(note.classList.contains('note') && note.classList.contains('tone-info'), 'an info Note');
    assert(NOTE_TEXT.test(must(note.textContent, 'the Note text')), `the Note reads as the spec says (saw ${note.textContent})`);
    const savedAt = (JSON.parse(must(saved, 'the saved draft')) as StoredDraft).savedAt;
    assert(note.textContent?.includes(`（${win.formatSavedAt(savedAt)} 存在`) === true, 'with the time the draft was saved');
    assert(note.querySelectorAll('button').length === 1, 'with one button');
    assert(must(note.querySelector('.note-actions'), 'the .note-actions').contains(buttonLabelled(note, '清除草稿')), 'in .note-actions');
    assert(buttonLabelled(note, '清除草稿').getAttribute('type') === 'button', 'which never submits the form');

    buttonLabelled(note, '清除草稿').click();
    assert(field(doc, '#a').value === '', '清除草稿 empties the form');
    assert(win.localStorage.getItem(KEY) === null && win.draft.hasDraft() === false, 'deletes the draft');
    assert(noteOf(doc) === null, 'and takes the Note away');
    assert(doc.activeElement === byId(doc, 'a'), 'with focus on the first field');
  });
  console.log('coming back refills the form under an info Note; 清除草稿 empties the form, the draft and the Note');
}

async function testNoteGoesFirstInItsHost(): Promise<void> {
  await withHostedPage({ storage: { [KEY]: '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept"},"extra":null}' } }, ({ doc }) => {
    const host = byId(doc, 'host');
    const note = must(noteOf(doc), 'the Note');
    assert(host.firstElementChild === note && host.children[1] === byId(doc, 'heading'), 'the Note goes in front of what the host already holds');
    assert(field(doc, '#a').value === 'kept', 'the form is filled');
  });
  console.log('the Note is the first child of noteHost, whatever the host holds');
}

async function testExtraAndRestoreHook(): Promise<void> {
  let saved = null as string | null;
  await withCallbacksPage({}, async ({ win, doc }) => {
    win.setExtraToSave({ revision: 'r7', vtuber: 'v1' });
    type(win, byId(doc, 'a'), 'typed');
    await win.happyDOM.waitUntilComplete();
    assert(same(storedDraft(win)?.extra, { revision: 'r7', vtuber: 'v1' }), 'getExtra is read at save time and stored as the extra');
    assert(win.restoreLog.length === 0, 'neither callback runs on a first visit');
    saved = win.localStorage.getItem(KEY);
  });

  await withCallbacksPage({ storage: { [KEY]: must(saved, 'the saved draft') } }, ({ win, doc }) => {
    assert(
      same(win.restoreLog, ['setExtra {"revision":"r7","vtuber":"v1"} a=typed', 'onRestore a=typed']),
      `the form is filled, then setExtra gets the extra, then onRestore runs (saw ${JSON.stringify(win.restoreLog)})`,
    );
    buttonLabelled(must(noteOf(doc), 'the Note'), '清除草稿').click();
    assert(
      same(win.restoreLog.slice(2), ['setExtra null a=', 'onRestore a=']),
      `清除草稿 resets the form, then clears the extra, then runs onRestore (saw ${JSON.stringify(win.restoreLog.slice(2))})`,
    );
    assert(win.localStorage.getItem(KEY) === null, 'and the draft is gone');
  });
  console.log('the extra is saved with the draft and handed back with the restore hook, in order; 清除草稿 clears it');
}

async function testForeignValuesAreNotRestored(): Promise<void> {
  for (const foreign of ['not json', '{"v":2,"savedAt":1,"fields":{"a":"x"}}', '{"v":1,"savedAt":1,"fields":"x"}']) {
    await withPage({ storage: { [KEY]: foreign } }, async ({ win, doc }) => {
      assert(win.draft.restored === false && noteOf(doc) === null, `${foreign} restores nothing and shows no Note`);
      assert(field(doc, '#a').value === '', 'the form stays empty');
      type(win, byId(doc, 'a'), 'fresh');
      win.draft.saveNow();
      assert(storedDraft(win)?.fields.a === 'fresh', 'and the next save replaces it');
    });
  }
  console.log('a stored value that is not a v:1 draft is ignored and then overwritten');
}

// --- Deleting --------------------------------------------------------------------------------------

async function testDeleteDraftRemovesIt(): Promise<void> {
  await withPage({ storage: { [KEY]: '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept"},"extra":null}' } }, async ({ win, doc }) => {
    assert(noteOf(doc) !== null && win.localStorage.getItem(KEY) !== null, 'a restored draft has its key and its Note');
    win.draft.deleteDraft();
    assert(win.localStorage.getItem(KEY) === null, 'deleteDraft removes the key');
    assert(noteOf(doc) === null, 'and the Note');
    assert(field(doc, '#a').value === 'kept', 'but leaves the form as it is');

    // A save that was waiting must not bring the draft back.
    type(win, byId(doc, 'a'), 'typed just before the send');
    win.draft.deleteDraft();
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'a save already waiting is cancelled');
    assert(win.draft.hasDraft() === false, 'and there is no draft');
  });
  console.log('deleteDraft removes the key and the Note and cancels a save that is waiting');
}

async function testClearCancelsAWaitingSave(): Promise<void> {
  await withPage({ storage: { [KEY]: '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept"},"extra":null}' } }, async ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'kept and more');
    buttonLabelled(must(noteOf(doc), 'the Note'), '清除草稿').click();
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'a save waiting when 清除草稿 is pressed does not bring the draft back');
    assert(field(doc, '#a').value === '', 'the form stays empty');
  });
  console.log('清除草稿 cancels the save that was waiting');
}

async function testEventsFromTheRestoreHookAreNotEdits(): Promise<void> {
  const stored = '{"v":1,"savedAt":1766000000000,"fields":{"a":"kept","pub":""},"extra":null}';
  await withNoisyRestorePage({ storage: { [KEY]: stored } }, async ({ win, doc }) => {
    assert(field(doc, '#a').value === 'kept' && field(doc, '#pub').checked === false, 'the draft is restored');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === stored, 'a change fired by the hook while restoring saves nothing');
    buttonLabelled(must(noteOf(doc), 'the Note'), '清除草稿').click();
    assert(field(doc, '#pub').checked === true, 'the form is reset');
    assert(field(doc, '#a').value === 'set by the hook', 'and the hook has filled in its field, so the form is not at its starting state');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'the change the hook fired after 清除草稿 does not bring the draft back');
    type(win, byId(doc, 'a'), 'again');
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win)?.fields.a === 'again', 'and once the hook has returned, typing saves again');
  });
  await withNoisyRestorePage({ storage: 'throws' }, ({ win }) => {
    win.draft.clear();
    assert(leaving(win).prevented === false, 'nor does it count as unsent input for the leave prompt');
  });
  console.log('events the restore hook fires while the page restores or clears are not edits');
}

async function testClearFocusesTheFirstFieldThatTakesInput(): Promise<void> {
  await withKindsPage({ storage: { [KEY]: '{"v":1,"savedAt":1766000000000,"fields":{"t":"x","type":"ui"},"extra":null}' } }, ({ win, doc }) => {
    assert(field(doc, 'input[name=type][value=ui]').checked, 'the radio is restored');
    buttonLabelled(must(noteOf(doc), 'the Note'), '清除草稿').click();
    assert(field(doc, 'input[name=type][value=bug]').checked && !field(doc, 'input[name=type][value=ui]').checked, 'reset puts the radio group back to its default');
    assert(field(doc, '#t').value === '', 'and the text field back to empty');
    assert(doc.activeElement === byId(doc, 't'), 'focus skips the hidden input and lands on the first field that takes input');
    assert(win.draft.restored === true, '`restored` says how the page started, and does not change');
  });
  console.log('清除草稿 resets every control and focuses the first one that takes input');
}

async function testClearFocusesAVisibleField(): Promise<void> {
  await withPopupPage({}, ({ win, doc }) => {
    win.draft.clear();
    // happy-dom would focus the hidden field; a browser leaves focus() on one without effect.
    assert(doc.activeElement === byId(doc, 'a'), 'focus passes over a field inside a [hidden] element and lands on the next one');
  });
  console.log('清除草稿 focuses a field that can take focus, not one in a closed popup');
}

async function testRestoredAndHasDraftFlags(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    assert(win.draft.restored === false && win.draft.hasDraft() === false, 'a first visit has no draft');
    type(win, byId(doc, 'a'), 'x');
    assert(win.draft.hasDraft() === false, 'a draft that is still waiting is not stored yet');
    win.draft.saveNow();
    assert(win.draft.hasDraft() === true, 'once saved it is');
    win.draft.deleteDraft();
    assert(win.draft.hasDraft() === false, 'and after deleteDraft it is not');
  });
  await withPage({ storage: 'throws' }, ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'x');
    assert(win.draft.restored === false && win.draft.hasDraft() === false, 'with no storage there is never a draft');
    assert(win.draft.saveNow() === false, 'and saveNow says nothing was saved');
    win.draft.deleteDraft();
    win.draft.clear();
    assert(noteOf(doc) === null, 'deleteDraft and clear are harmless without storage');
  });
  console.log('restored and hasDraft tell the page whether a draft was restored and whether one is stored');
}

// --- The leave prompt ------------------------------------------------------------------------------

async function testLeavePromptOnlyWithoutStorage(): Promise<void> {
  await withPage({ storage: 'throws' }, ({ win, doc }) => {
    assert(win.draft.restored === false && noteOf(doc) === null, 'with no storage there is nothing to restore');
    assert(leaving(win).prevented === false, 'before any input there is nothing to lose, so the page lets go');

    type(win, byId(doc, 'a'), 'unsent');
    assert(field(doc, '#a').value === 'unsent', 'typing works');
    const leave = leaving(win);
    assert(leave.prevented === true && leave.returnValue === '', 'after input the browser is asked to confirm, with an empty returnValue');

    win.draft.deleteDraft();
    assert(leaving(win).prevented === false, 'deleteDraft says the input is sent, so the page lets go again');
    type(win, byId(doc, 'a'), 'unsent again');
    assert(leaving(win).prevented === true, 'and new input asks again');
  });

  await withPage({}, async ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'saved');
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win) !== null, 'with working storage the draft is saved');
    assert(leaving(win).prevented === false, 'and leaving is never prevented');
  });
  console.log('the leave prompt guards unsent input when storage is unusable, and only then');
}

async function testQuotaMidTypingFallsBackToLeavePrompt(): Promise<void> {
  await withPage({}, async ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'one');
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win)?.fields.a === 'one', 'the first save goes through');
    assert(leaving(win).prevented === false, 'and leaving is not prevented while saving works');

    refuseWrites(win);
    type(win, byId(doc, 'a'), 'two');
    await win.happyDOM.waitUntilComplete();
    assert(field(doc, '#a').value === 'two', 'typing goes on after the quota is hit');
    assert(storedDraft(win)?.fields.a === 'one', 'the refused write left the first save as it was');
    const leave = leaving(win);
    assert(leave.prevented === true && leave.returnValue === '', 'leaving is now prevented, with an empty returnValue');

    type(win, byId(doc, 'a'), 'three');
    await win.happyDOM.waitUntilComplete();
    assert(leaving(win).preventCalls === 1, 'however often saving fails there is one listener, not one per failure');
  });
  console.log('a save refused mid-typing raises no error and hands over to the leave prompt');
}

async function testQuotaOnTheFirstSave(): Promise<void> {
  await withPage({}, async ({ win, doc }) => {
    refuseWrites(win);
    type(win, byId(doc, 'a'), 'one');
    await win.happyDOM.waitUntilComplete();
    assert(win.localStorage.getItem(KEY) === null, 'nothing was stored');
    assert(leaving(win).prevented === true, 'and leaving is prevented');
    assert(win.draft.saveNow() === false, 'saveNow says it could not save');
  });
  console.log('a store that refuses the very first save leads to the leave prompt too');
}

async function testLeavingAtOnceAsksWhenTheSaveIsRefused(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    refuseWrites(win);
    type(win, byId(doc, 'a'), 'unsent');
    // No wait: the visitor leaves before the 400 ms are up, and `beforeunload` comes before any `pagehide`.
    const leave = leaving(win);
    assert(leave.prevented === true && leave.returnValue === '', 'the save that leaving forces is refused, so the page asks');
    assert(win.localStorage.getItem(KEY) === null, 'nothing was stored');
    assert(leaving(win).prevented === true, 'and a visitor who stays is asked again on the next way out');
  });
  console.log('leaving before the save has run asks when that save is refused');
}

async function testLeavingAtOnceSavesQuietly(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    type(win, byId(doc, 'a'), 'typed just before leaving');
    const leave = leaving(win);
    assert(leave.prevented === false && leave.preventCalls === 0, 'a save that goes through asks nothing');
    assert(storedDraft(win)?.fields.a === 'typed just before leaving', 'and the edit is stored there and then');
  });
  console.log('leaving before the save has run saves at once and lets the page go');
}

async function testNoLeaveListenerAtRest(): Promise<void> {
  await withLeaveListenersPage({}, async ({ win, doc }) => {
    assert(win.leaveListeners.length === 0, 'a page nobody has typed in listens to no beforeunload');
    type(win, byId(doc, 'a'), 'one');
    type(win, byId(doc, 'a'), 'one two');
    assert(win.leaveListeners.length === 1, 'one listener while an edit waits, however often the wait restarts');
    await win.happyDOM.waitUntilComplete();
    assert(storedDraft(win)?.fields.a === 'one two', 'the save goes through');
    assert(win.leaveListeners.length === 0, 'and the listener goes with it');

    // Every other way a wait can end takes it off too.
    const ends: Array<[how: string, end: () => void]> = [
      ['saveNow', () => win.draft.saveNow()],
      ['deleteDraft', () => win.draft.deleteDraft()],
      ['clear', () => win.draft.clear()],
      ['pagehide', () => pagehide(win)],
      ['the tab going hidden', () => hideTab(win, doc)],
      ['beforeunload', () => leaving(win)],
    ];
    for (const [how, end] of ends) {
      type(win, byId(doc, 'a'), `before ${how}`);
      assert(win.leaveListeners.length === 1, `an edit waits before ${how}`);
      end();
      assert(win.leaveListeners.length === 0, `${how} ends the wait and takes the listener off`);
    }

    // A refused save arms the leave prompt, which stays; the listener for the wait still goes.
    refuseWrites(win);
    type(win, byId(doc, 'a'), 'refused');
    await win.happyDOM.waitUntilComplete();
    assert(win.leaveListeners.length === 1, 'after a refused save only the leave prompt is listening');
  });
  console.log('a beforeunload listener is there only while an edit waits');
}

/** Types into the two controls without a name, and fires the `change` that may follow, bubbling or not. */
function typeInNameless(win: PageWindow, doc: Doc): void {
  for (const id of ['q', 'scratch']) {
    type(win, byId(doc, id), 'looking for something');
    byId(doc, id).dispatchEvent(new win.Event('change', { bubbles: true }));
    byId(doc, id).dispatchEvent(new win.Event('change'));
  }
}

async function testControlsWithoutANameAreNotEdited(): Promise<void> {
  await withSearchPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    // A value the page put in itself, which nobody typed: a draft saved now would hold it.
    field(doc, '#a').value = 'filled in by the page';
    typeInNameless(win, doc);
    assert(timers.length === 0 && win.leaveListeners.length === 0, 'no save waits');
    assert(leaving(win).prevented === false && win.localStorage.getItem(KEY) === null, 'and leaving stores nothing');
    type(win, byId(doc, 'contact'), 'me@example.com');
    assert(timers.length === 1, 'a named control the page leaves out of drafts is edited all the same');
  });

  await withSearchPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    const cleared = recordClears(win);
    type(win, byId(doc, 'a'), 'typed');
    typeInNameless(win, doc);
    assert(timers.length === 1 && cleared.length === 0, 'nor do they put off a save that waits');
    timers[0].run();
    assert(storedDraft(win)?.fields.a === 'typed', 'which runs when it was due');
  });

  await withSearchPage({ storage: 'throws' }, ({ win, doc }) => {
    typeInNameless(win, doc);
    assert(leaving(win).prevented === false, 'with no storage there is nothing to ask about either');
    type(win, byId(doc, 'contact'), 'me@example.com');
    assert(leaving(win).prevented === true, 'but the text of a named control would be lost');
  });
  console.log('a control without a name is not sent and no draft can hold it, so what it takes is no edit');
}

const TESTS: Array<() => Promise<void>> = [
  testTypingSavesAfterTheDelay,
  testSavingWaitsForTheLastEdit,
  testSaveNowSavesAtOnce,
  testLeavingFlushesAWaitingSave,
  testHidingTheTabFlushesAWaitingSave,
  testLeavingWithNothingWaitingWritesNothing,
  testUnloadIsNotListenedTo,
  testARefusedFlushArmsTheLeavePrompt,
  testAFormAtItsStartingStateIsNotADraft,
  testAnExtraMakesTheStartingStateADraft,
  testStartingStateIsTakenBeforeTheRestore,
  testEveryFieldKindRoundTrips,
  testReturnRestoresWithTheNote,
  testNoteGoesFirstInItsHost,
  testExtraAndRestoreHook,
  testForeignValuesAreNotRestored,
  testDeleteDraftRemovesIt,
  testClearCancelsAWaitingSave,
  testEventsFromTheRestoreHookAreNotEdits,
  testClearFocusesTheFirstFieldThatTakesInput,
  testClearFocusesAVisibleField,
  testRestoredAndHasDraftFlags,
  testLeavePromptOnlyWithoutStorage,
  testQuotaMidTypingFallsBackToLeavePrompt,
  testQuotaOnTheFirstSave,
  testLeavingAtOnceAsksWhenTheSaveIsRefused,
  testLeavingAtOnceSavesQuietly,
  testNoLeaveListenerAtRest,
  testControlsWithoutANameAreNotEdited,
];

runTests('drafts.dom.test', TESTS);
