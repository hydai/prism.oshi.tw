// The shell's own behaviour, tested on a rendered page in happy-dom: the three-state theme control,
// the 選單 sheet and the in-page feedback helpers (announce, toast, confirm, copy, field errors, busy buttons,
// a held Enter).
import { studioShell } from '../../shared/web/studio-shell';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import {
  all,
  assert,
  buttonLabelled,
  byId,
  clickOn,
  must,
  pageRunner,
  pointer,
  press,
  recordTextWrites,
  recordTimers,
  runTests,
  type Doc,
  type El,
} from './dom-helpers';

const PAGE_URL = 'https://crystal.oshi.tw/';

// A link outside the form to tap on, a field to focus, and a submit button under the dimmed page.
const PAGE = studioShell({
  title: 'Prism Crystal — 回報 / 建議',
  page: 'crystal-report',
  origins: DEFAULT_TOOL_ORIGINS,
  eyebrow: 'Crystal · 回報',
  heading: '回報與建議',
  description: '回報問題或建議新功能，幫助我們讓 Prism 更好',
  body: '<form id="f"><div class="field"><label for="a">A</label><input id="a" name="a"></div><button id="go">go</button></form><a id="away" href="#away">away</a>',
  nonce: 'N',
});

const withPage = pageRunner(PAGE, PAGE_URL);

const isDark = (doc: Doc): boolean => doc.documentElement.classList.contains('dark');
const themeButtons = (doc: Doc, choice: string): El[] => all(doc, `button[data-theme-choice="${choice}"]`);
const menuButton = (doc: Doc): El => must(doc.querySelector('.menu-btn') as El | null, '.menu-btn');
const sheetOf = (doc: Doc): El => byId(doc, 'nav-sheet');
const sheetIsOpen = (doc: Doc): boolean => !sheetOf(doc).hasAttribute('hidden');
const pressedOf = (buttons: El[]): string[] => buttons.map((button) => String(button.getAttribute('aria-pressed')));

// --- The theme control -----------------------------------------------------------------------------

async function testStoredChoiceIsReflected(): Promise<void> {
  await withPage({ storage: { theme: 'dark' } }, ({ doc }) => {
    assert(isDark(doc), 'a stored dark starts the page dark');
    assert(themeButtons(doc, 'dark').length === 2, 'the bar and the sheet each carry a 深色 button');
    assert(pressedOf(themeButtons(doc, 'dark')).join() === 'true,true', 'both 深色 buttons are pressed');
    assert(pressedOf(themeButtons(doc, 'light')).join() === 'false,false', 'neither 淺色 button is');
    assert(pressedOf(themeButtons(doc, 'system')).join() === 'false,false', 'nor either 系統 button');
  });
  console.log('a stored dark choice puts html.dark on and presses both 深色 buttons');
}

async function testClickingStoresAndApplies(): Promise<void> {
  await withPage({ storage: { theme: 'dark' }, prefersDark: true }, ({ win, doc }) => {
    themeButtons(doc, 'light')[0].click();
    assert(!isDark(doc), '淺色 takes html.dark off, whatever the OS says');
    assert(win.localStorage.getItem('theme') === 'light', 'and stores light');
    assert(pressedOf(themeButtons(doc, 'light')).join() === 'true,true', 'both copies show 淺色 pressed');

    // The sheet's own copy of the control works the same, with the sheet open.
    menuButton(doc).click();
    themeButtons(doc, 'system')[1].click();
    assert(isDark(doc), '系統 on a dark OS is dark');
    assert(win.localStorage.getItem('theme') === 'system', 'and stores system');
    assert(pressedOf(themeButtons(doc, 'system')).join() === 'true,true', 'both copies show 系統 pressed');
    assert(sheetIsOpen(doc), 'a click inside the sheet leaves it open');
  });
  console.log('clicking a theme button stores the choice and applies it, from the bar or from the sheet');
}

async function testSystemFollowsTheOsLive(): Promise<void> {
  await withPage({ storage: { theme: 'system' }, prefersDark: true }, ({ doc, media }) => {
    assert(isDark(doc), 'system on a dark OS starts dark');
    media.setDark(false);
    assert(!isDark(doc), 'the OS going light takes html.dark off');
    media.setDark(true);
    assert(isDark(doc), 'and going dark puts it back');
  });
  await withPage({ storage: { theme: 'dark' }, prefersDark: true }, ({ doc, media }) => {
    media.setDark(false);
    assert(isDark(doc), 'a pinned dark stays dark when the OS goes light');
  });
  await withPage({ storage: { theme: 'light' } }, ({ doc, media }) => {
    media.setDark(true);
    assert(!isDark(doc), 'a pinned light stays light when the OS goes dark');
  });
  console.log('system follows the OS live; a pinned choice does not');
}

async function testThrowingStorageStillSwitchesThePage(): Promise<void> {
  await withPage({ storage: 'throws' }, ({ doc }) => {
    assert(!isDark(doc), 'a light OS with no storage starts light');
    themeButtons(doc, 'dark')[0].click();
    assert(isDark(doc), 'clicking 深色 still darkens the page');
    assert(pressedOf(themeButtons(doc, 'dark')).join() === 'true,true', 'and presses both copies');
    themeButtons(doc, 'light')[1].click();
    assert(!isDark(doc), 'and 淺色 lightens it again');
  });
  await withPage({ storage: 'throws', prefersDark: true }, ({ doc }) => {
    assert(isDark(doc), 'with no storage on a dark OS the control darkens the page the detector could not');
  });
  console.log('with storage that throws the theme control still works and the page raises no error');
}

// --- The 選單 sheet -------------------------------------------------------------------------------

async function testNavSheet(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const button = menuButton(doc);
    const sheet = sheetOf(doc);
    assert(!sheetIsOpen(doc) && button.getAttribute('aria-expanded') === 'false', 'the sheet starts closed');

    button.click();
    assert(sheetIsOpen(doc), '選單 opens the sheet');
    assert(button.getAttribute('aria-expanded') === 'true', 'and says so');
    assert(doc.activeElement === sheet.querySelector('a'), 'focus lands on the first link of the sheet');

    press(win, must(doc.activeElement as El | null, 'the focused element'), 'Escape');
    assert(!sheetIsOpen(doc), 'Escape closes the sheet');
    assert(button.getAttribute('aria-expanded') === 'false', 'and resets aria-expanded');
    assert(doc.activeElement === button, 'with focus back on 選單');

    press(win, button, 'Escape');
    assert(!sheetIsOpen(doc) && doc.activeElement === button, 'Escape with the sheet closed does nothing');
  });
  console.log('選單 opens the sheet onto its first link; Escape closes it and returns focus to 選單');
}

async function testMenuButtonToggles(): Promise<void> {
  await withPage({}, ({ doc }) => {
    const button = menuButton(doc);
    button.click();
    assert(sheetIsOpen(doc), 'the first press opens the sheet');
    button.click();
    assert(!sheetIsOpen(doc), 'the second closes it');
    assert(button.getAttribute('aria-expanded') === 'false', 'with aria-expanded back to false');
    assert(doc.activeElement === button, 'and focus on 選單');
    button.click();
    assert(sheetIsOpen(doc), 'and a third opens it again');
  });
  console.log('選單 toggles the sheet');
}

async function testOutsideClickClosesTheSheetAndIsSwallowed(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const away = byId(doc, 'away');
    const go = byId(doc, 'go');
    const form = byId(doc, 'f');
    let linkClicks = 0;
    let submits = 0;
    away.addEventListener('click', () => {
      linkClicks += 1;
    });
    form.addEventListener('submit', (event) => {
      submits += 1;
      event.preventDefault();
    });

    menuButton(doc).click();
    const followed = clickOn(win, away);
    assert(followed === false, 'the click on the page under the dim is cancelled');
    assert(linkClicks === 0, "the link's own click handler never runs");
    assert(win.location.hash === '', 'and the link is not followed');
    assert(!sheetIsOpen(doc), 'the sheet closes');
    assert(menuButton(doc).getAttribute('aria-expanded') === 'false', 'and says so');
    assert(doc.activeElement === menuButton(doc), 'with focus on 選單');

    // The page works again at once: the next click on the link goes through.
    clickOn(win, away);
    assert(linkClicks === 1 && win.location.hash === '#away', 'with the sheet closed a click reaches the link again');
    win.location.hash = '';

    // A submit button under the dim is not pressed either.
    menuButton(doc).click();
    go.click();
    assert(submits === 0, 'the form under the dim is not submitted');
    assert(!sheetIsOpen(doc) && doc.activeElement === menuButton(doc), 'the sheet closes, focus on 選單');
    go.click();
    assert(submits === 1, 'and with the sheet closed the button submits');
  });
  console.log('an outside click closes the sheet and never reaches the link or the button under it');
}

async function testOutsideTapIsSwallowedWhole(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const away = byId(doc, 'away');
    const field = byId(doc, 'a');
    const seen: string[] = [];
    for (const type of ['pointerdown', 'click']) {
      away.addEventListener(type, () => {
        seen.push(type);
      });
    }

    menuButton(doc).click();
    assert(pointer(win, away, 'pointerdown') === false, 'the press on the page under the dim is cancelled');
    assert(!sheetIsOpen(doc), 'and closes the sheet at once');
    assert(doc.activeElement === menuButton(doc), 'with focus on 選單');
    pointer(win, away, 'pointerup');
    assert(clickOn(win, away) === false, 'the click that ends the same tap is cancelled too');
    assert(seen.length === 0 && win.location.hash === '', 'the page under the dim saw neither, and nothing was followed');

    // One tap is swallowed, not the page: the next one goes through.
    pointer(win, away, 'pointerdown');
    pointer(win, away, 'pointerup');
    assert(clickOn(win, away) === true, 'the next tap on the page is not cancelled');
    assert(seen.join() === 'pointerdown,click', 'and the page sees all of it');
    win.location.hash = '';

    // A press that never becomes a click (a scroll, a second finger) must not leave a click to swallow.
    menuButton(doc).click();
    pointer(win, field, 'pointerdown');
    field.dispatchEvent(new win.PointerEvent('pointercancel', { bubbles: true }));
    assert(clickOn(win, away) === true, 'a click after a cancelled press goes through');
    assert(win.location.hash === '#away', 'and follows the link');
    win.location.hash = '';

    menuButton(doc).click();
    pointer(win, field, 'pointerdown');
    pointer(win, away, 'pointerdown');
    assert(clickOn(win, away) === true, 'a new press ends the old one: its click is the page’s own');
    menuButton(doc).click();
    pointer(win, field, 'pointerdown');
    press(win, field, 'Shift');
    assert(clickOn(win, away) === true, 'so does a key press');
    win.location.hash = '';

    // A press inside the sheet or on 選單 is the page's own business: nothing is cancelled.
    menuButton(doc).click();
    assert(pointer(win, sheetOf(doc), 'pointerdown') === true, 'a press inside the sheet is not cancelled');
    assert(pointer(win, menuButton(doc), 'pointerdown') === true, 'nor one on 選單');
    assert(sheetIsOpen(doc), 'and the sheet stays open');
  });
  console.log('a tap outside the sheet is swallowed whole, once; presses inside it are left alone');
}

async function testFocusReturnsToTheMenuWithoutScrolling(): Promise<void> {
  // 選單 sits in the sticky top bar, and a plain focus() makes the browser scroll to where the bar sits
  // unstuck (the top of the page), so every way the sheet closes must hand focus back with preventScroll.
  await withPage({}, ({ win, doc }) => {
    const button = menuButton(doc);
    const away = byId(doc, 'away');
    const asked: string[] = [];
    const focus = button.focus.bind(button);
    button.focus = (options?: { preventScroll?: boolean }): void => {
      asked.push(options !== undefined && options.preventScroll === true ? 'preventScroll' : 'scroll');
      focus(options);
    };
    const focusRequests = (): string => asked.splice(0).join();

    button.click();
    press(win, must(doc.activeElement as El | null, 'the focused element'), 'Escape');
    assert(focusRequests() === 'preventScroll', 'Escape hands focus back to 選單 without scrolling');

    button.click();
    button.click();
    assert(focusRequests() === 'preventScroll', 'so does 選單 closing its own sheet');

    button.click();
    pointer(win, away, 'pointerdown');
    pointer(win, away, 'pointerup');
    clickOn(win, away);
    assert(focusRequests() === 'preventScroll,preventScroll', 'so does a tap on the dimmed page, at the press and again at its click');

    button.click();
    clickOn(win, away);
    assert(focusRequests() === 'preventScroll', 'and a bare click on it');
  });
  console.log('every way of closing the sheet returns focus to 選單 without scrolling the page');
}

async function testTabOutClosesTheSheetWithoutPullingFocusBack(): Promise<void> {
  await withPage({}, ({ doc }) => {
    const field = byId(doc, 'a');
    const sheet = sheetOf(doc);
    menuButton(doc).click();

    const links = Array.from(sheet.querySelectorAll('a')) as El[];
    links[links.length - 1].focus();
    assert(sheetIsOpen(doc), 'focus moving inside the sheet leaves it open');
    menuButton(doc).focus();
    assert(sheetIsOpen(doc), 'and so does focus moving to 選單');

    field.focus();
    assert(!sheetIsOpen(doc), 'focus leaving for the page closes the sheet');
    assert(menuButton(doc).getAttribute('aria-expanded') === 'false', 'and resets aria-expanded');
    assert(doc.activeElement === field, 'without pulling focus back');

    field.focus();
    assert(doc.activeElement === field && !sheetIsOpen(doc), 'focus moving with the sheet closed changes nothing');
  });
  console.log('focus leaving the sheet closes it and stays where it went');
}

async function testWideScreenClosesTheSheet(): Promise<void> {
  // Past 860 px the stylesheet hides the sheet; left open, it would swallow the next click unseen.
  await withPage({}, ({ win, doc }) => {
    const away = byId(doc, 'away');
    let linkClicks = 0;
    away.addEventListener('click', () => {
      linkClicks += 1;
    });

    win.happyDOM.setViewport({ width: 500, height: 800 });
    menuButton(doc).click();
    win.happyDOM.setViewport({ width: 700, height: 800 });
    assert(sheetIsOpen(doc), 'resizing within the narrow range leaves the sheet open');

    win.happyDOM.setViewport({ width: 1200, height: 800 });
    assert(!sheetIsOpen(doc), 'reaching 860 px closes the sheet');
    assert(menuButton(doc).getAttribute('aria-expanded') === 'false', 'and resets aria-expanded');
    clickOn(win, away);
    assert(linkClicks === 1, 'so the first click on the page is not swallowed');
  });
  console.log('widening the window past the breakpoint closes the sheet');
}

// --- In-page feedback ------------------------------------------------------------------------------

async function testAnnounce(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const polite = byId(doc, 'live-polite');
    const alert = byId(doc, 'live-alert');
    win.announce(doc, '草稿已儲存', 'polite');
    assert(polite.textContent === '草稿已儲存' && alert.textContent === '', 'polite writes #live-polite alone');
    win.announce(doc, '送出失敗', 'alert');
    assert(alert.textContent === '送出失敗' && polite.textContent === '草稿已儲存', 'alert writes #live-alert alone');

    // Saying the same thing again: the region is emptied, then filled. A DOM replaces a text node
    // either way, so the only trace of the emptying is the write itself.
    const writes = recordTextWrites(polite);
    win.announce(doc, '草稿已儲存', 'polite');
    assert(polite.textContent === '草稿已儲存', 'a repeat leaves the same text');
    assert(writes.join('|') === '|草稿已儲存', `the region is emptied, then refilled, so it is announced again (saw ${writes.join('|')})`);
  });
  console.log('announce writes the polite or the alert region and empties it first');
}

async function testCloseIcon(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const icon = win.closeIcon(doc) as El;
    assert(icon.namespaceURI === 'http://www.w3.org/2000/svg' && icon.getAttribute('aria-hidden') === 'true', 'an svg that a screen reader skips');
    assert(icon.getAttribute('width') === '16' && icon.querySelectorAll('path').length === 2, 'the two strokes of a 16 px ×');
    assert(win.closeIcon(doc) !== icon, 'a new one each time, so each button gets its own');
  });
  console.log('closeIcon draws the × of a close button');
}

async function testToast(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const timers = recordTimers(win);
    win.showToast(doc, '已複製編號');
    const toast = must(doc.querySelector('.toast-region > .toast') as El | null, 'the toast');
    assert(toast.textContent === '已複製編號', 'the toast carries the message');
    assert(byId(doc, 'live-polite').textContent === '已複製編號', 'which the polite live region says');
    assert(!toast.hasAttribute('role'), 'and the toast has no role of its own, so it is not read twice');
    const close = must(toast.querySelector('button'), "the toast's close button");
    assert(close.getAttribute('aria-label') === '關閉', 'labelled 關閉');
    assert(close.getAttribute('type') === 'button' && close.classList.contains('icon-btn'), 'a 44 px icon button');
    assert(timers.length === 1 && timers[0].delay === 4000, 'the toast removes itself after 4000 ms');

    close.click();
    assert(doc.querySelector('.toast') === null, 'the close button removes the toast');
    timers[0].run();
    assert(doc.querySelector('.toast') === null, 'and its timer firing afterwards is harmless');

    win.showToast(doc, '再一次');
    assert(doc.querySelectorAll('.toast').length === 1, 'a new toast appears');
    timers[1].run();
    assert(doc.querySelector('.toast') === null, 'and its timer removes it');

    win.showToast(doc, '一');
    win.showToast(doc, '二');
    assert(
      Array.from(doc.querySelectorAll('.toast')).map((node) => node.textContent).join() === '一,二',
      'toasts stack in the order they came',
    );
  });
  console.log('showToast shows a toast with a 關閉 button that goes after 4 s, and announces it politely');
}

async function testConfirmFocusesTheSafeChoice(): Promise<void> {
  await withPage({}, async ({ win, doc }) => {
    win.confirm = (): never => {
      throw new Error('native confirm() was called');
    };
    win.alert = (): never => {
      throw new Error('native alert() was called');
    };
    const go = byId(doc, 'go');
    const options = { message: '要取代嗎？', confirmLabel: '取代', cancelLabel: '取消' };

    const first: Promise<boolean> = win.confirmInPage(go, options);
    const pop = must(doc.querySelector('.confirm-pop') as El | null, 'the confirm popover');
    assert(go.nextElementSibling === pop, 'the popover is inserted right after the anchor');
    assert(pop.getAttribute('role') === 'alertdialog', 'as an alert dialog');
    const message = byId(doc, must(pop.getAttribute('aria-labelledby'), 'aria-labelledby'));
    assert(message.textContent === '要取代嗎？', 'labelled by its message');
    assert(
      Array.from(pop.querySelectorAll('button')).every((button) => button.getAttribute('type') === 'button'),
      'its buttons never submit the form the anchor sits in',
    );
    assert(doc.activeElement === buttonLabelled(pop, '取消'), 'focus lands on the safe choice, 取消');
    press(win, must(doc.activeElement as El | null, 'the focused element'), 'Escape');
    assert((await first) === false, 'Escape resolves false');
    assert(doc.querySelector('.confirm-pop') === null, 'and removes the popover');
    assert(doc.activeElement === go, 'with focus back on the anchor');

    const second: Promise<boolean> = win.confirmInPage(go, options);
    buttonLabelled(must(doc.querySelector('.confirm-pop') as El | null, 'the popover'), '取代').click();
    assert((await second) === true, '取代 resolves true');
    assert(doc.querySelector('.confirm-pop') === null, 'no popover remains');
    assert(doc.activeElement === go, 'focus is back on the anchor');

    const third: Promise<boolean> = win.confirmInPage(go, options);
    buttonLabelled(must(doc.querySelector('.confirm-pop') as El | null, 'the popover'), '取消').click();
    assert((await third) === false, '取消 resolves false');
    assert(doc.querySelector('.confirm-pop') === null && doc.activeElement === go, 'and cleans up the same way');

    // Asking again while one is open settles the open one as declined; there is never a stack of them.
    const stale: Promise<boolean> = win.confirmInPage(go, options);
    const current: Promise<boolean> = win.confirmInPage(go, options);
    assert((await stale) === false, 'a second question declines the first');
    assert(doc.querySelectorAll('.confirm-pop').length === 1, 'and only the new popover is left');
    press(win, must(doc.activeElement as El | null, 'the focused element'), 'Escape');
    assert((await current) === false, 'which Escape declines');
    assert(doc.querySelector('.confirm-pop') === null, 'leaving none');

    // The popover's Escape listener is gone with it: a later Escape must not pull focus back to the anchor.
    const field = byId(doc, 'a');
    field.focus();
    press(win, field, 'Escape');
    assert(doc.activeElement === field, 'a stray Escape later does nothing');
  });
  console.log('confirmInPage asks in the page, focuses 取消, and resolves with the choice without native dialogs');
}

async function testCopyText(): Promise<void> {
  await withPage({}, async ({ win, clipboard }) => {
    assert((await win.copyText(win, 'crys-1a2b3c4d')) === true, 'copying resolves true');
    assert(clipboard.writes.join() === 'crys-1a2b3c4d', 'through navigator.clipboard.writeText');

    const clipboardOf = (value: unknown): void => {
      Object.defineProperty(win.navigator, 'clipboard', { value, configurable: true });
    };
    clipboardOf({ writeText: () => Promise.reject(new Error('NotAllowedError')) });
    assert((await win.copyText(win, 'x')) === false, 'a refused write resolves false');
    clipboardOf({
      writeText: (): never => {
        throw new Error('SecurityError');
      },
    });
    assert((await win.copyText(win, 'x')) === false, 'a write that throws resolves false');
    clipboardOf(undefined);
    assert((await win.copyText(win, 'x')) === false, 'a browser with no clipboard resolves false');
  });
  console.log('copyText resolves true through the clipboard and false on any failure');
}

async function testFieldErrorIsLinked(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const input = byId(doc, 'a');
    const form = byId(doc, 'f');
    const field = must(input.closest('.field') as El | null, 'the .field');
    assert(win.focusFirstError(form) === null, 'with no error there is nothing to focus');

    input.setAttribute('aria-describedby', 'hint-a');
    win.showFieldError(input, '必填');
    const error = byId(doc, 'a-error');
    assert(error.tagName === 'P' && error.classList.contains('field-error'), 'the error is a p.field-error');
    assert(error.textContent === '必填', 'with the message');
    assert(error.parentElement === field && field.lastElementChild === error, 'at the end of the input’s .field');
    assert(input.getAttribute('aria-describedby') === 'hint-a a-error', 'described by it, keeping the other ids');
    assert(input.getAttribute('aria-invalid') === 'true', 'and marked invalid');

    win.showFieldError(input, '太短');
    assert(doc.querySelectorAll('#a-error').length === 1, 'asking again reuses the one error');
    assert(error.textContent === '太短', 'with the new message');
    assert(input.getAttribute('aria-describedby') === 'hint-a a-error', 'and the id once');

    // The message sits under its field, so after the focus the helper brings the message into view too: with the
    // least scrolling, which lets a page's scroll-padding (a sticky bar's room) decide where it comes to rest.
    const scrolled: Array<{ options: string; fieldHadFocus: boolean }> = [];
    error.scrollIntoView = (options?: unknown): void => {
      scrolled.push({ options: JSON.stringify(options), fieldHadFocus: doc.activeElement === input });
    };
    const focused = win.focusFirstError(form);
    assert(focused === input && doc.activeElement === input, 'focusFirstError focuses the invalid field and returns it');
    assert(scrolled.length === 1, `and scrolls its message into view once (${scrolled.length} calls)`);
    assert(scrolled[0]?.options === '{"block":"nearest"}', `with block: nearest (got ${scrolled[0]?.options})`);
    assert(scrolled[0]?.fieldHadFocus === true, 'after the field has focus');

    // A message that is gone, or one that cannot scroll, must not cost the field its focus.
    doc.body.focus();
    error.remove();
    assert(win.focusFirstError(form) === input && doc.activeElement === input, 'a field whose message is gone is still focused and returned');
    assert(scrolled.length === 1, 'with nothing left to scroll to');
    win.showFieldError(input, '必填');
    (byId(doc, 'a-error') as { scrollIntoView?: unknown }).scrollIntoView = undefined;
    doc.body.focus();
    assert(win.focusFirstError(form) === input && doc.activeElement === input, 'so is one whose message has no scrollIntoView');

    win.clearFieldError(input);
    assert(doc.getElementById('a-error') === null, 'clearing removes the error');
    assert(input.getAttribute('aria-describedby') === 'hint-a', 'drops only its id');
    assert(!input.hasAttribute('aria-invalid'), 'and aria-invalid');
    assert(win.focusFirstError(form) === null, 'so nothing is left to focus');

    input.removeAttribute('aria-describedby');
    win.showFieldError(input, '必填');
    assert(input.getAttribute('aria-describedby') === 'a-error', 'with no other ids it is the only one');
    win.clearFieldError(input);
    assert(!input.hasAttribute('aria-describedby'), 'and the attribute goes when it empties');
    win.clearFieldError(input);
    assert(!input.hasAttribute('aria-describedby') && !input.hasAttribute('aria-invalid'), 'clearing twice is harmless');
  });
  console.log('showFieldError links the message to the field; focusFirstError focuses the first one and brings its message into view; clearFieldError undoes it');
}

async function testBusyButtonsAreNotDisabled(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const go = byId(doc, 'go') as El & { disabled: boolean };
    const buttons = [go, menuButton(doc)];
    const look = (): string => `${win.getComputedStyle(go).opacity} ${win.getComputedStyle(go).cursor}`;
    go.className = 'btn';
    const atRest = look();
    go.disabled = true;
    const disabled = look();
    go.disabled = false;
    assert(atRest === look() && atRest !== disabled, 'the shell draws a disabled button as one');
    let presses = 0;
    go.addEventListener('click', (event) => {
      event.preventDefault();
      presses += 1;
    });

    win.setBusy(buttons, true);
    assert(buttons.every((button) => button.getAttribute('aria-disabled') === 'true'), 'every button of an array is busy');
    // A browser takes focus from a button that is disabled. happy-dom does not, so the attribute has to tell.
    assert(!buttons.some((button) => button.hasAttribute('disabled')), 'and none is disabled');
    assert(look() === disabled, `though it is drawn alike (saw ${look()})`);
    go.click();
    assert(presses === 1, 'a press still arrives');

    win.setBusy(doc.querySelectorAll('button'), false);
    assert(all(doc, '[aria-disabled]').length === 0, 'and the buttons of a NodeList are free again');
  });
  console.log('setBusy marks buttons busy without disabling them');
}

async function testHeldEnterIsOnePress(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const part = byId(doc, 'f');
    const [button, input, outside] = [byId(doc, 'go'), byId(doc, 'a'), byId(doc, 'away')];
    win.ignoreHeldEnter(part);
    const [lines, otherLines] = [doc.createElement('textarea'), doc.createElement('textarea')];
    const addedLater = doc.createElement('button');
    part.append(lines, otherLines, addedLater);

    // The browser acts on a keydown that nothing cancels: it types the line break, presses the button, submits the form.
    assert(press(win, lines, 'Enter') && press(win, lines, 'Enter', true), 'held down in a textarea, Enter types line breaks');
    assert(!press(win, otherLines, 'Enter', true), 'but not in another one that focus moves to');
    assert(press(win, button, 'Enter'), 'a first press on a button goes through');
    assert(!press(win, button, 'Enter', true), 'and its repeats do not press the button again');
    assert(!press(win, addedLater, 'Enter', true), 'nor one that came since');
    assert(!press(win, lines, 'Enter', true), 'nor type in a textarea that the press moved focus to');
    assert(press(win, input, 'Enter') && !press(win, input, 'Enter', true), 'from a text field the form is submitted once');
    assert(press(win, input, 'a', true) && press(win, button, ' ', true), 'another key repeats as ever');
    assert(press(win, outside, 'Enter', true), 'and so does Enter outside the part');
  });
  console.log('ignoreHeldEnter keeps the repeats of a held Enter from doing anything but typing on where the key went down');
}

const TESTS: Array<() => Promise<void>> = [
  testStoredChoiceIsReflected,
  testClickingStoresAndApplies,
  testSystemFollowsTheOsLive,
  testThrowingStorageStillSwitchesThePage,
  testNavSheet,
  testMenuButtonToggles,
  testOutsideClickClosesTheSheetAndIsSwallowed,
  testOutsideTapIsSwallowedWhole,
  testFocusReturnsToTheMenuWithoutScrolling,
  testTabOutClosesTheSheetWithoutPullingFocusBack,
  testWideScreenClosesTheSheet,
  testAnnounce,
  testCloseIcon,
  testToast,
  testConfirmFocusesTheSafeChoice,
  testCopyText,
  testFieldErrorIsLinked,
  testBusyButtonsAreNotDisabled,
  testHeldEnterIsOnePress,
];

runTests('shell.dom.test', TESTS);
