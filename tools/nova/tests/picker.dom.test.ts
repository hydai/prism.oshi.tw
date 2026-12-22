/**
 * The VTuber picker of the /vod form (../src/picker-markup and ../src/client/picker), run in happy-dom on a
 * shell page that holds it in a form in a card.
 */
import { DRAFTS_JS } from '../../shared/web/client/drafts';
import { studioShell } from '../../shared/web/studio-shell';
import { STUDIO_TOKEN_NAMES } from '../../shared/web/studio-tokens';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import { DOM_JS } from '../src/client/dom';
import { IMAGE_FALLBACK_JS } from '../src/client/image-fallback';
import { PICKER_JS } from '../src/client/picker';
import { PICKER_CSS, renderPicker } from '../src/picker-markup';
import type { PickerStreamer } from '../src/types';
import { all, assert, byId, must, pageRunner, pointer, press, recordTextWrites, runTests, type Doc, type El } from './dom-helpers';
import type { LoadedPage, PageWindow } from './page-dom';

const VOD_URL = 'https://nova.oshi.tw/vod';
const SHIO_AVATAR = 'https://yt3.ggpht.com/shio=s96';

/** The slug of the last is not in its name, so that a test can tell a match on the slug from one on the name. */
const STREAMERS: PickerStreamer[] = [
  { slug: 'mizuki', display_name: '浠Mizuki', avatar_url: '', group: '子午計畫' },
  { slug: 'gabu', display_name: 'Gabu ch. 加百利 珈咘', avatar_url: '', group: '個人勢' },
  { slug: 'shio', display_name: '汐Seki', avatar_url: SHIO_AVATAR, group: '' },
];

/** A page that keeps a draft of the form, as the /vod form does. */
const DRAFT_SCRIPT = `
var draft = initFormDraft({ win: window, doc: document, form: document.getElementById('form'), key: 't:draft' });`;

function pickerPage(streamers: PickerStreamer[], more = ''): string {
  return studioShell({
    title: 'Prism Nova — VOD 提交',
    page: 'nova-vod',
    origins: DEFAULT_TOOL_ORIGINS,
    eyebrow: 'Nova · 投稿',
    heading: '提交歌回',
    description: '提交歌回 VOD',
    body: `<section class="card"><form id="form">
      <div class="field"><label id="streamer-label" for="picker-button">VTuber *</label>${renderPicker(streamers)}</div>
      <div class="field"><label for="after">下一欄</label><input id="after" name="after" class="input" /></div>
    </form></section>
    <p id="outside">outside</p>
    <div class="mobile-bar"></div>`,
    pageCss: PICKER_CSS,
    script: `${DOM_JS}${IMAGE_FALLBACK_JS}${DRAFTS_JS}${PICKER_JS}
initImageFallback(document);
var pickerChanges = [];
var picker = initPicker(document.getElementById('streamer-picker'), function (slug) { pickerChanges.push(slug); });${more}`,
    nonce: 'N',
  });
}

const run = pageRunner(pickerPage(STREAMERS), VOD_URL);
const onPage = (test: (page: LoadedPage) => void | Promise<void>): Promise<void> => run({}, test);

// --- What is on the page -----------------------------------------------------------------------------

type Field = El & { value: string };

const button = (doc: Doc): El => byId(doc, 'picker-button');
const search = (doc: Doc): Field => byId(doc, 'picker-search') as Field;
const popup = (doc: Doc): El => must(doc.querySelector('.picker-pop') as El | null, '.picker-pop');
const hidden = (doc: Doc): Field => byId(doc, 'streamer-slug') as Field;
const current = (doc: Doc): El => byId(doc, 'picker-current');
const emptyLine = (doc: Doc): El => must(doc.querySelector('.picker-empty') as El | null, '.picker-empty');
const card = (doc: Doc): El => must(doc.querySelector('.card') as El | null, '.card');

const options = (doc: Doc): El[] => all(doc, '#picker-list [role="option"]');
const option = (doc: Doc, slug: string): El => byId(doc, `picker-opt-${slug}`);
const slugsOf = (list: El[]): string => list.map((item) => item.getAttribute('data-slug')).join();
const shown = (doc: Doc): string => slugsOf(options(doc).filter((item) => !item.hidden));
const selected = (doc: Doc): string => slugsOf(options(doc).filter((item) => item.getAttribute('aria-selected') === 'true'));
/** The active option as the search names it, which must be the one option marked active. */
function active(doc: Doc): string {
  const marked = options(doc).filter((item) => item.classList.contains('is-active'));
  const named = search(doc).getAttribute('aria-activedescendant');
  assert(marked.map((item) => item.id).join() === (named ?? ''), `the marked option is the named one (${named}, marked ${slugsOf(marked)})`);
  return slugsOf(marked);
}

const isOpen = (doc: Doc): boolean => !popup(doc).hidden;
const expanded = (doc: Doc): string => [button(doc), search(doc)].map((node) => node.getAttribute('aria-expanded')).join();
const changes = (win: PageWindow): string => Array.from(win.pickerChanges as string[]).join();

// --- What a visitor does ------------------------------------------------------------------------------

/** Opens the list, as a press on the button does. */
const open = (doc: Doc): void => button(doc).click();

function type(win: PageWindow, doc: Doc, value: string): void {
  search(doc).value = value;
  search(doc).dispatchEvent(new win.Event('input', { bubbles: true }));
}

/** Types `data` as an input method still composing it would. */
function compose(win: PageWindow, doc: Doc, data: string): void {
  search(doc).value = data;
  search(doc).dispatchEvent(new win.InputEvent('input', { bubbles: true, isComposing: true, data }));
}

const endComposition = (win: PageWindow, doc: Doc): void => {
  search(doc).dispatchEvent(new win.CompositionEvent('compositionend', { bubbles: true }));
};

/** A keydown with more than a key; false when the page cancelled it. */
function keydown(win: PageWindow, target: El, init: Record<string, unknown>): boolean {
  return target.dispatchEvent(new win.KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init }));
}

const mousedown = (win: PageWindow, target: El): boolean =>
  target.dispatchEvent(new win.MouseEvent('mousedown', { bubbles: true, cancelable: true }));

/** A pointer event from a given kind of pointer: `touch`, `pen` or `mouse`. */
const pointerFrom = (win: PageWindow, target: El, type: string, pointerType: string, pointerId: number): boolean =>
  target.dispatchEvent(new win.PointerEvent(type, { bubbles: true, cancelable: true, pointerType, pointerId }));

/** Records the id of every node a `change` event comes from. */
function recordChanges(doc: Doc): string[] {
  const from: string[] = [];
  doc.addEventListener('change', (event) => {
    from.push((event.target as unknown as El).id);
  });
  return from;
}

// --- Tests --------------------------------------------------------------------------------------------

async function testMarkup(): Promise<void> {
  await onPage(({ doc }) => {
    const trigger = button(doc);
    assert(trigger.tagName === 'BUTTON' && trigger.getAttribute('type') === 'button', 'a button that submits nothing');
    assert(trigger.getAttribute('aria-haspopup') === 'listbox' && trigger.getAttribute('aria-expanded') === 'false', 'that opens a listbox');
    assert(trigger.getAttribute('aria-labelledby') === 'streamer-label picker-current', 'named by the label and the choice');
    assert(current(doc).textContent === '選擇 VTuber' && current(doc).classList.contains('picker-current'), 'with nothing chosen yet');
    assert(popup(doc).hidden && popup(doc).parentNode === byId(doc, 'streamer-picker'), 'the popup starts closed');

    const input = search(doc);
    const attributes = ['role', 'aria-controls', 'aria-expanded', 'aria-autocomplete', 'aria-label', 'placeholder', 'autocomplete'];
    assert(
      attributes.map((name) => input.getAttribute(name)).join('|') === 'combobox|picker-list|false|list|搜尋 VTuber|搜尋名稱或團體|off',
      `the search is a combobox over the list (${attributes.map((name) => input.getAttribute(name)).join('|')})`,
    );
    const list = byId(doc, 'picker-list');
    assert(list.getAttribute('role') === 'listbox' && list.getAttribute('aria-labelledby') === 'streamer-label', 'a listbox named by the label');
    assert(list.getAttribute('tabindex') === '-1', 'which Tab passes by, though it scrolls');

    assert(shown(doc) === 'mizuki,gabu,shio' && selected(doc) === '', 'one option a streamer, in the list’s order, none selected');
    const first = option(doc, 'mizuki');
    assert(
      ['data-slug', 'data-name', 'data-group', 'aria-selected'].map((name) => first.getAttribute(name)).join('|') === 'mizuki|浠Mizuki|子午計畫|false',
      'each with its data',
    );
    assert(first.textContent === '浠浠Mizuki子午計畫', `the tile’s initial, the name and the group (${first.textContent})`);
    assert(option(doc, 'shio').querySelector('img.avatar[data-fallback]')?.getAttribute('src') === SHIO_AVATAR, 'a picture where there is one');
    assert(option(doc, 'shio').querySelectorAll('.picker-group').length === 0, 'and no group line for a VTuber without a group');
    assert(first.querySelectorAll(':scope > svg[aria-hidden="true"]').length === 1, 'and a check icon beside the text');

    const value = hidden(doc);
    assert(value.getAttribute('type') === 'hidden' && value.getAttribute('name') === 'streamer_slug' && value.value === '', 'the form’s value');
    assert(all(doc, '[name="streamer_slug"]').length === 1, 'under one name');
  });
}

async function testOpenAndFilter(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    assert(isOpen(doc) && expanded(doc) === 'true,true', `the popup shows (${expanded(doc)})`);
    assert(doc.activeElement === search(doc), 'and focus is in the search');
    type(win, doc, 'miz');
    assert(shown(doc) === 'mizuki', `only mizuki (saw ${shown(doc)})`);
    assert(active(doc) === 'mizuki', 'and the first match is active');
  });
}

async function testFilterMatchesNameSlugOrGroup(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    const cases: Array<[query: string, found: string]> = [
      ['個人', 'gabu'], // group
      ['GAB', 'gabu'], // case
      ['shio', 'shio'], // slug only
      ['汐', 'shio'], // name only
      ['  seki  ', 'shio'], // outer spaces
      ['珈咘', 'gabu'],
      ['i', 'mizuki,shio'], // mizuki by its name and slug, shio by both too
      ['', 'mizuki,gabu,shio'],
    ];
    for (const [query, found] of cases) {
      type(win, doc, query);
      assert(shown(doc) === found, `“${query}” finds ${found} (saw ${shown(doc)})`);
      assert(active(doc) === found.split(',')[0], `and the first of them is active for “${query}”`);
    }
    const list = [{ slug: 'a', name: 'B', group: 'C' }];
    assert(win.filterPickerOptions(list, '').length === 1 && win.filterPickerOptions(list, 'zz').length === 0, 'it takes the options as given');
  });
}

async function testOpeningStartsAtTheChosenOption(): Promise<void> {
  await onPage(({ win, doc }) => {
    const scrolled: string[] = [];
    win.Element.prototype.scrollIntoView = function (this: El, how: unknown): void {
      scrolled.push(`${this.id} ${JSON.stringify(how)}`);
    };
    open(doc);
    assert(active(doc) === '', 'with nothing chosen, nothing is active');
    type(win, doc, 'gab');
    press(win, search(doc), 'Escape');

    open(doc);
    assert(search(doc).value === '' && shown(doc) === 'mizuki,gabu,shio', 'a reopened list has an empty search and every option');
    assert(active(doc) === '', 'and still nothing active');
    press(win, search(doc), 'Escape');

    win.picker.setValue('gabu');
    scrolled.length = 0;
    open(doc);
    assert(active(doc) === 'gabu', 'with a choice, the chosen one is active');
    assert(scrolled.join() === 'picker-opt-gabu {"block":"nearest"}', `and brought into view (${scrolled.join()})`);
  });
}

async function testAReopenedListStartsAtTheTop(): Promise<void> {
  await onPage(({ win, doc }) => {
    const list = byId(doc, 'picker-list') as El & { scrollTop: number };
    open(doc);
    list.scrollTop = 200;
    press(win, search(doc), 'Escape');
    open(doc);
    assert(list.scrollTop === 0, `not where it was left (${list.scrollTop})`);
  });
}

async function testArrowsStopAtTheEnds(): Promise<void> {
  await onPage(({ win, doc }) => {
    const scrolled: string[] = [];
    win.Element.prototype.scrollIntoView = function (this: El): void {
      scrolled.push(this.id);
    };
    open(doc);
    const walk = (key: string): string => {
      assert(press(win, search(doc), key) === false, `${key} moves the active option, not the caret`);
      return active(doc);
    };
    const path = ['ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowDown', 'ArrowUp', 'ArrowUp', 'ArrowUp'].map(walk);
    assert(path.join() === 'mizuki,gabu,shio,shio,gabu,mizuki,mizuki', `down and up stop at the ends (${path.join()})`);
    assert(scrolled.at(-1) === 'picker-opt-mizuki' && scrolled.includes('picker-opt-shio'), 'each active option is brought into view');

    press(win, search(doc), 'Escape');
    open(doc);
    assert(walk('ArrowUp') === 'shio', 'up from nothing starts at the last');
    assert(keydown(win, search(doc), { key: 'ArrowUp', shiftKey: true }) && active(doc) === 'shio', 'a modified arrow is the caret’s');

    type(win, doc, '個');
    assert(walk('ArrowDown') === 'gabu' && walk('ArrowUp') === 'gabu', 'only the matching options are walked');
    type(win, doc, 'zzz');
    assert(walk('ArrowDown') === '', 'and with none, none is active');
    assert(!search(doc).hasAttribute('aria-activedescendant'), 'and the attribute is gone');
  });
}

async function testKeyboardSelect(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    press(win, search(doc), 'ArrowDown');
    assert(press(win, search(doc), 'Enter') === false, 'Enter is the picker’s');
    assert(hidden(doc).value === 'mizuki', `the form holds mizuki (saw ${hidden(doc).value})`);
    assert(win.picker.value() === 'mizuki', 'value() says so');
    assert(current(doc).textContent === '浠浠Mizuki子午計畫', `the button shows the name and group (${current(doc).textContent})`);
    assert(current(doc).querySelector('.avatar') !== null, 'and the avatar');
    assert(!isOpen(doc) && expanded(doc) === 'false,false', 'the popup closes');
    assert(doc.activeElement === button(doc), 'and focus returns to the button');
    assert(selected(doc) === 'mizuki' && active(doc) === '', 'the option is selected, none active');
    assert(changes(win) === 'mizuki', 'and the page is told once');
  });
}

async function testClickSelects(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    const name = must(option(doc, 'gabu').querySelector('.picker-name') as El | null, 'the name');
    assert(!mousedown(win, name) && !mousedown(win, byId(doc, 'picker-list')), 'a press on the list keeps focus in the search');
    assert(mousedown(win, search(doc)), 'one in the search is the search’s own');
    name.click();
    assert(hidden(doc).value === 'gabu' && selected(doc) === 'gabu', 'a click selects the option');
    assert(!isOpen(doc) && doc.activeElement === button(doc), 'closes the popup and returns focus to the button');
    assert(changes(win) === 'gabu', 'and tells the page');
  });
}

async function testButtonShowsTheOptionsAvatarAsItStands(): Promise<void> {
  await onPage(({ win, doc }) => {
    must(option(doc, 'shio').querySelector('img') as El | null, 'the picture').dispatchEvent(new win.Event('error'));
    win.picker.setValue('shio');
    const [img, tile] = ['img.avatar', 'span.avatar'].map((selector) => must(current(doc).querySelector(selector) as El | null, selector));
    assert(img.hidden && !tile.hidden, 'a picture that failed stays hidden behind the tile');
    assert(current(doc).textContent === '汐汐Seki', `with no group line (${current(doc).textContent})`);
    win.picker.setValue('gabu');
    assert(current(doc).querySelectorAll('.avatar').length === 1, 'a VTuber without a picture has the tile alone');
    assert(all(doc, '#picker-list .picker-text').length === 3 && all(doc, '#picker-list .avatar').length === 4, 'and the list keeps its own');
  });
}

async function testEscapeKeepsTheValue(): Promise<void> {
  await onPage(({ win, doc }) => {
    // Another Escape listener of the page, such as an in-page confirm's.
    let heard = 0;
    doc.addEventListener('keydown', () => {
      heard += 1;
    });
    assert(press(win, button(doc), 'Escape') && heard === 1, 'Escape is nothing to a closed picker');
    win.picker.setValue('gabu');
    const fired = recordChanges(doc);
    open(doc);
    type(win, doc, 'miz');
    assert(press(win, search(doc), 'Escape') === false && heard === 1, 'Escape is the picker’s alone while it is open');
    assert(!isOpen(doc) && doc.activeElement === button(doc), 'it closes the popup and returns focus to the button');
    assert(hidden(doc).value === 'gabu' && selected(doc) === 'gabu' && changes(win) === '' && fired.length === 0, 'and changes nothing');

    open(doc);
    button(doc).focus();
    assert(isOpen(doc), 'focus on its own button keeps it open');
    press(win, button(doc), 'Escape');
    assert(!isOpen(doc) && doc.activeElement === button(doc), 'and Escape there closes it too');
  });
}

async function testAPressOnTheButtonClosesAnOpenList(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    pointer(win, button(doc), 'pointerdown');
    open(doc);
    assert(!isOpen(doc) && expanded(doc) === 'false,false' && doc.activeElement === button(doc), 'a second press closes it');

    const label = byId(doc, 'streamer-label');
    label.click();
    assert(isOpen(doc) && doc.activeElement === search(doc), 'its label opens it as the button does');
    pointer(win, label, 'pointerdown');
    assert(isOpen(doc), 'a press on the label is one on the button');
    label.click();
    assert(!isOpen(doc), 'which closes it');
    assert(hidden(doc).value === '' && changes(win) === '', 'and nothing is chosen on the way');
  });
}

async function testSetValue(): Promise<void> {
  await onPage(({ win, doc }) => {
    const fired = recordChanges(doc);
    win.picker.setValue('gabu');
    assert(hidden(doc).value === 'gabu' && win.picker.value() === 'gabu', 'the hidden input takes it');
    assert(current(doc).textContent === 'GGabu ch. 加百利 珈咘個人勢', `the button shows it (${current(doc).textContent})`);
    assert(selected(doc) === 'gabu', 'and its option is selected');
    for (const slug of ['nobody', '']) {
      win.picker.setValue('gabu');
      win.picker.setValue(slug);
      assert(hidden(doc).value === '' && current(doc).textContent === '選擇 VTuber' && selected(doc) === '', `“${slug}” chooses nobody`);
    }
    assert(changes(win) === '' && fired.length === 0, 'and setValue fires nothing');
    assert(!isOpen(doc) && doc.activeElement !== button(doc), 'nor opens or focuses anything');
  });
}

async function testNamesAreEscaped(): Promise<void> {
  const hostile = '<b>x</b>';
  const group = '"><img src=x onerror=alert(1)>';
  await pageRunner(pickerPage([{ slug: 'bold', display_name: hostile, avatar_url: '', group }]), VOD_URL)({}, ({ win, doc }) => {
    const item = option(doc, 'bold');
    const texts = (scope: El): string[] => ['.picker-name', '.picker-group'].map((selector) => scope.querySelector(selector)?.textContent ?? '');
    assert(texts(item).join('|') === `${hostile}|${group}`, `the option shows the text (${texts(item).join('|')})`);
    assert(item.querySelector('b, img') === null, 'and it makes no element');
    assert(item.getAttribute('data-name') === hostile && item.getAttribute('data-group') === group, 'the data holds it whole');
    win.picker.setValue('bold');
    assert(texts(current(doc)).join('|') === `${hostile}|${group}` && current(doc).querySelector('b, img') === null, 'and so does the button');
  });
}

async function testSelectingFiresChange(): Promise<void> {
  await onPage(({ win, doc }) => {
    const fired = recordChanges(doc);
    open(doc);
    option(doc, 'gabu').click();
    assert(fired.join() === 'streamer-slug', `one bubbling change from the hidden input (${fired.join()})`);
    assert(changes(win) === 'gabu', 'and one call');
    win.picker.setValue('mizuki');
    win.picker.setValue('');
    assert(fired.join() === 'streamer-slug' && changes(win) === 'gabu', 'setValue does neither');
  });
}

async function testADraftTakesTheChoiceAndNotTheSearch(): Promise<void> {
  await pageRunner(pickerPage(STREAMERS, DRAFT_SCRIPT), VOD_URL)({}, async ({ win, doc }) => {
    const stored = (): string | null => win.localStorage.getItem('t:draft');
    // A field the page filled in itself, as a refill does: a save now would draft what nobody typed.
    (byId(doc, 'after') as Field).value = 'filled in';
    open(doc);
    type(win, doc, 'gab');
    search(doc).dispatchEvent(new win.Event('change', { bubbles: true }));
    press(win, search(doc), 'Escape');
    await win.happyDOM.waitUntilComplete();
    assert(stored() === null, `a search typed and left is no draft (${stored()})`);

    open(doc);
    option(doc, 'gabu').click();
    await win.happyDOM.waitUntilComplete();
    assert(JSON.parse(stored() ?? '{}').fields?.streamer_slug === 'gabu', `a choice is (${stored()})`);
  });
}

async function testFormReset(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    option(doc, 'gabu').click();
    const fired = recordChanges(doc);
    must(doc.getElementById('form') as unknown as { reset(): void } | null, 'the form').reset();
    assert(hidden(doc).value === '' && current(doc).textContent === '選擇 VTuber' && selected(doc) === '', 'a reset form chooses nobody');
    assert(changes(win) === 'gabu' && fired.length === 0, 'without telling anyone');
  });
}

async function testEnterNeverSubmits(): Promise<void> {
  await onPage(({ win, doc }) => {
    let submits = 0;
    doc.addEventListener('submit', (event) => {
      submits += 1;
      event.preventDefault();
    });
    open(doc);
    assert(press(win, search(doc), 'Enter') === false && isOpen(doc), 'Enter with nothing active does nothing');
    type(win, doc, 'zzz');
    assert(press(win, search(doc), 'Enter') === false && isOpen(doc), 'nor with no match');
    assert(hidden(doc).value === '' && changes(win) === '' && submits === 0, 'and the form is never sent');
  });
}

async function testHeldEnterChoosesNothing(): Promise<void> {
  await onPage(({ win, doc }) => {
    win.picker.setValue('mizuki');
    open(doc);
    assert(active(doc) === 'mizuki' && doc.activeElement === search(doc), 'the list opens at the chosen option, with focus in the search');
    // Held down on the button, Enter opened the list, and its repeats arrive here.
    assert(keydown(win, search(doc), { key: 'Enter', repeat: true }) === false, 'a repeat of Enter cannot submit either');
    assert(isOpen(doc) && changes(win) === '', 'and chooses nothing, so the list stays open');
    press(win, search(doc), 'Enter');
    assert(!isOpen(doc) && changes(win) === 'mizuki', 'the next press chooses');
  });
}

async function testImeKeysAreLeftToTheInputMethod(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    press(win, search(doc), 'ArrowDown');
    // Safari reports the Enter that ends a composition with isComposing false, but keyCode 229.
    const composing = [{ isComposing: true }, { keyCode: 229 }];
    for (const init of composing) {
      for (const key of ['ArrowDown', 'Escape']) {
        assert(keydown(win, search(doc), { key, ...init }) === true, `${key} ${JSON.stringify(init)} is not cancelled`);
      }
      // Left to the input method like the others, and yet never the form's.
      assert(keydown(win, search(doc), { key: 'Enter', ...init }) === false, `Enter ${JSON.stringify(init)} cannot submit`);
    }
    assert(isOpen(doc) && active(doc) === 'mizuki' && hidden(doc).value === '' && changes(win) === '', 'and the picker does nothing with them');
  });
}

async function testComposedTextFiltersWhenItIsDone(): Promise<void> {
  await onPage(({ win, doc }) => {
    open(doc);
    compose(win, doc, 'ㄍ');
    assert(shown(doc) === 'mizuki,gabu,shio' && active(doc) === '', 'Zhuyin still being composed does not filter');
    endComposition(win, doc);
    assert(shown(doc) === '', 'the finished text does');
    // An Android keyboard composes Latin words too, until a space or leaving the field.
    compose(win, doc, 'gab');
    assert(shown(doc) === 'gabu' && active(doc) === 'gabu', 'a Latin word filters as it is typed');
  });
}

/** As on the native select this replaces, an arrow on the closed button opens the list. */
async function testArrowsOpenTheClosedButton(): Promise<void> {
  await onPage(({ win, doc }) => {
    button(doc).focus();
    for (const modifier of ['altKey', 'ctrlKey', 'metaKey', 'shiftKey']) {
      assert(keydown(win, button(doc), { key: 'ArrowDown', [modifier]: true }), `an arrow with ${modifier} is the browser's`);
      assert(!isOpen(doc), `and opens nothing (${modifier})`);
    }
    for (const key of ['ArrowDown', 'ArrowUp']) {
      assert(!press(win, button(doc), key), `${key} does not scroll the page`);
      assert(isOpen(doc) && doc.activeElement === search(doc), `${key} opens the list and focuses the search`);
      assert(active(doc) === '', `with nothing chosen nothing is active, as with a click (${active(doc)})`);
      press(win, search(doc), 'Escape');
    }

    win.picker.setValue('gabu');
    press(win, button(doc), 'ArrowUp');
    assert(isOpen(doc) && active(doc) === 'gabu', `the chosen option is the active one (${active(doc)})`);
    // Tabbed back to the button with the list still open, the arrows are the browser's again.
    button(doc).focus();
    assert(press(win, button(doc), 'ArrowDown') && active(doc) === 'gabu', 'an arrow there does nothing to an open list');
    assert(hidden(doc).value === 'gabu' && changes(win) === '', 'and none of this chooses anything');
  });
}

async function testLeavingClosesWithoutAChange(): Promise<void> {
  await onPage(({ win, doc }) => {
    win.picker.setValue('gabu');
    const fired = recordChanges(doc);
    open(doc);
    pointer(win, option(doc, 'mizuki'), 'pointerdown');
    pointer(win, search(doc), 'pointerdown');
    assert(isOpen(doc), 'a press inside keeps it open');
    pointer(win, byId(doc, 'outside'), 'pointerdown');
    assert(!isOpen(doc) && expanded(doc) === 'false,false', 'a press outside closes it');
    assert(doc.activeElement !== button(doc), 'and does not pull focus back');

    open(doc);
    byId(doc, 'after').focus();
    assert(!isOpen(doc) && doc.activeElement === byId(doc, 'after'), 'and so does focus moving on, which stays where it went');
    assert(hidden(doc).value === 'gabu' && changes(win) === '' && fired.length === 0, 'the value is unchanged');
  });
}

async function testATouchClosesItOnlyAsATap(): Promise<void> {
  await onPage(({ win, doc }) => {
    const outside = byId(doc, 'outside');
    open(doc);
    pointerFrom(win, outside, 'pointerdown', 'touch', 7);
    assert(isOpen(doc), 'a finger coming down outside may be starting a scroll');
    pointerFrom(win, outside, 'pointercancel', 'touch', 7);
    assert(isOpen(doc), 'and when the browser takes it over for one, the list stays');
    // A browser may give the next finger the same id.
    pointerFrom(win, search(doc), 'pointerdown', 'touch', 7);
    pointerFrom(win, search(doc), 'pointerup', 'touch', 7);
    assert(isOpen(doc), 'and a later tap inside is not taken for the end of that one');

    pointerFrom(win, outside, 'pointerdown', 'touch', 8);
    pointerFrom(win, outside, 'pointerup', 'touch', 9);
    assert(isOpen(doc), 'another pointer lifting says nothing about it');
    pointerFrom(win, outside, 'pointerup', 'touch', 8);
    assert(!isOpen(doc) && doc.activeElement !== button(doc), 'a finger lifted there is a tap, which closes it');

    open(doc);
    pointerFrom(win, search(doc), 'pointerdown', 'touch', 10);
    pointerFrom(win, search(doc), 'pointerup', 'touch', 10);
    assert(isOpen(doc), 'a tap inside does not');
    press(win, search(doc), 'Escape');

    for (const [id, kind] of ['mouse', 'pen'].entries()) {
      open(doc);
      pointerFrom(win, outside, 'pointerdown', kind, id + 1);
      assert(!isOpen(doc), `a ${kind} press closes it at once`);
    }
    assert(hidden(doc).value === '' && changes(win) === '', 'and none of this chooses anything');
  });
}

async function testAPhoneScrollsTheFieldToTheTop(): Promise<void> {
  await onPage(({ win, doc }) => {
    const scrolled: string[] = [];
    win.Element.prototype.scrollIntoView = function (this: El, how: unknown): void {
      scrolled.push(`${this.getAttribute('class')} ${JSON.stringify(how)}`);
    };
    // The runner's matchMedia answers colour-scheme queries only; happy-dom's own, under it, reads the viewport.
    delete (win as { matchMedia?: unknown }).matchMedia;
    const field = 'field {"block":"start"}';
    for (const [width, up] of [[390, true], [639, true], [640, false], [1280, false]] as const) {
      win.happyDOM.setViewport({ width, height: 844 });
      scrolled.length = 0;
      open(doc);
      assert(scrolled.includes(field) === up, `${width} px: ${scrolled.join(' / ') || 'nothing scrolled'}`);
      press(win, search(doc), 'Escape');
    }

    win.happyDOM.setViewport({ width: 390, height: 844 });
    win.picker.setValue('gabu');
    scrolled.length = 0;
    open(doc);
    assert(
      scrolled.join(' / ') === `picker-option is-active {"block":"nearest"} / ${field}`,
      `the field goes up last, so that bringing the choice into view does not move the page again: ${scrolled.join(' / ')}`,
    );
  });
}

async function testALateCompositionEndLeavesItClosed(): Promise<void> {
  await onPage(({ win, doc }) => {
    const said = recordTextWrites(byId(doc, 'live-polite'));
    open(doc);
    compose(win, doc, 'ㄍ');
    // Pressing elsewhere closes the popup, and the browser ends the composition as the search loses focus.
    pointer(win, byId(doc, 'outside'), 'pointerdown');
    endComposition(win, doc);
    assert(!isOpen(doc) && active(doc) === '' && said.length === 0, 'it changes nothing on a closed list');
  });
}

async function testTheCardRisesWhileTheListIsOpen(): Promise<void> {
  await onPage(({ win, doc }) => {
    const raised = (): boolean => card(doc).classList.contains('picker-open');
    // A phone's width, where the shell shows its bar.
    win.happyDOM.setViewport({ width: 390, height: 844 });
    assert(!raised(), 'a closed picker leaves its card as it is');
    open(doc);
    assert(raised(), 'an open one marks it');
    // Under the phone's bar: were the card over it, a tap that closes the list would uncover the bar's submit
    // button before the tap's click is aimed.
    const layer = (node: El): number => Number(win.getComputedStyle(node as never).zIndex);
    const bar = layer(must(doc.querySelector('.mobile-bar') as El | null, '.mobile-bar'));
    assert(layer(card(doc)) > 0 && layer(card(doc)) < bar, `above its sibling cards, under the bar (card ${layer(card(doc))}, bar ${bar})`);
    for (const close of [
      () => press(win, search(doc), 'Escape'),
      () => pointer(win, byId(doc, 'outside'), 'pointerdown'),
      () => option(doc, 'gabu').click(),
      () => button(doc).click(),
    ]) {
      if (!isOpen(doc)) open(doc);
      close();
      assert(!raised(), 'and every way of closing unmarks it');
    }
  });
}

async function testNoStreamersAndNoMatch(): Promise<void> {
  const NONE = '暫無可選 VTuber（請聯繫管理員）';
  const unusable: PickerStreamer[] = ['Bad_Slug', '-x', ''].map((slug) => ({ slug, display_name: 'A', avatar_url: '', group: '' }));
  for (const streamers of [[], unusable]) {
    await pageRunner(pickerPage(streamers), VOD_URL)({}, ({ win, doc }) => {
      const said = recordTextWrites(byId(doc, 'live-polite'));
      open(doc);
      assert(options(doc).length === 0, 'no slug the server would refuse is offered');
      assert(!emptyLine(doc).hidden && emptyLine(doc).textContent === NONE, 'and the popup says there is nobody');
      type(win, doc, 'zzz');
      assert(!emptyLine(doc).hidden && emptyLine(doc).textContent === NONE, 'whatever is typed');
      assert(press(win, search(doc), 'Enter') === false && !search(doc).hasAttribute('aria-activedescendant'), 'with nothing to choose');
      assert(said.length === 0, 'and nothing more to say');
    });
  }
  const mixed = [...unusable, ...STREAMERS];
  await pageRunner(pickerPage(mixed), VOD_URL)({}, ({ doc }) => {
    assert(shown(doc) === 'mizuki,gabu,shio', 'the others are listed');
  });

  await onPage(({ win, doc }) => {
    const said = recordTextWrites(byId(doc, 'live-polite'));
    const announced = (): string => said.filter((text) => text !== '').join();
    open(doc);
    assert(emptyLine(doc).hidden, 'with matches the line is hidden');
    type(win, doc, 'zzz');
    assert(!emptyLine(doc).hidden && emptyLine(doc).textContent === '沒有符合的 VTuber', 'with none it says so');
    assert(announced() === '沒有符合的 VTuber', `and it is said politely (${announced()})`);
    type(win, doc, 'zzzz');
    assert(announced() === '沒有符合的 VTuber', 'once');
    type(win, doc, 'gab');
    assert(emptyLine(doc).hidden, 'a match hides it');
    type(win, doc, 'zz');
    assert(announced() === '沒有符合的 VTuber,沒有符合的 VTuber', 'and losing the last match says it again');
    press(win, search(doc), 'Escape');
    open(doc);
    assert(emptyLine(doc).hidden && shown(doc) === 'mizuki,gabu,shio', 'a reopened list starts over');
  });
}

async function testCssTakesItsColoursFromTheTokens(): Promise<void> {
  const used = [...PICKER_CSS.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);
  assert(used.length > 0 && used.every((name) => STUDIO_TOKEN_NAMES.includes(name)), `every var() names a token (${used.join()})`);
  assert(!/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i.test(PICKER_CSS), 'no hex, rgb(), hsl() or the like');
  assert(
    PICKER_CSS.includes('background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop);'),
    'the popup floats over text on --glass-pop twice',
  );
  const forced = PICKER_CSS.slice(PICKER_CSS.indexOf('@media (forced-colors: active)'));
  assert(/\.picker-pop \{[^}]*background: Canvas;/.test(forced), 'and on Canvas in forced colors');
}

void runTests('picker.dom.test', [
  testMarkup,
  testOpenAndFilter,
  testFilterMatchesNameSlugOrGroup,
  testOpeningStartsAtTheChosenOption,
  testAReopenedListStartsAtTheTop,
  testArrowsStopAtTheEnds,
  testKeyboardSelect,
  testClickSelects,
  testButtonShowsTheOptionsAvatarAsItStands,
  testEscapeKeepsTheValue,
  testAPressOnTheButtonClosesAnOpenList,
  testSetValue,
  testNamesAreEscaped,
  testSelectingFiresChange,
  testADraftTakesTheChoiceAndNotTheSearch,
  testFormReset,
  testEnterNeverSubmits,
  testHeldEnterChoosesNothing,
  testImeKeysAreLeftToTheInputMethod,
  testComposedTextFiltersWhenItIsDone,
  testArrowsOpenTheClosedButton,
  testLeavingClosesWithoutAChange,
  testATouchClosesItOnlyAsATap,
  testAPhoneScrollsTheFieldToTheTop,
  testALateCompositionEndLeavesItClosed,
  testTheCardRisesWhileTheListIsOpen,
  testNoStreamersAndNoMatch,
  testCssTakesItsColoursFromTheTokens,
]);
