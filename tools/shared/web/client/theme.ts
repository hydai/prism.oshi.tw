/**
 * The public tools' theme: the pre-paint detector for `<head>` and the client module that drives
 * the three-state control (淺色 / 深色 / 系統). For what a client module is, see ./storage.
 *
 * localStorage `theme` is `light`, `dark` or `system`; a missing or other value means `system`. It
 * is kept per host, since each tool has its own origin.
 */

/**
 * The detector, as script body: the shell wraps it in a nonce'd `<script>` in `<head>`, ahead of the
 * stylesheet, so the page never paints in the wrong theme. It adds `html.dark` for a stored `dark`,
 * and for any value but `light` while the OS prefers dark. Unlike DARK_MODE_DETECT_SCRIPT, a stored
 * `system` follows the OS instead of counting as a pinned choice. theme.test.ts pins the text byte
 * for byte.
 */
export const PUBLIC_THEME_DETECT_SCRIPT = `(function(){try{var t=localStorage.getItem('theme');var d=window.matchMedia('(prefers-color-scheme:dark)').matches;if(t==='dark'||(t!=='light'&&d))document.documentElement.classList.add('dark')}catch(e){}})()`;

/**
 * Declares:
 * - `readThemeChoice(storage)`: the stored choice, `system` for a missing or other value or a `null`
 *   storage (the object `openStorage` returns, or `null`).
 * - `isDarkFor(choice, prefersDark)`: `dark` is dark, `light` is light, anything else follows the OS.
 * - `initThemeControl(win, doc, storage)`: sets `aria-pressed` on every `button[data-theme-choice]`
 *   from the current choice and applies that choice to `html.dark` once. The detector has already
 *   set the same class before first paint, so normally nothing changes; it matters when the
 *   detector gave up because `localStorage` threw, which would leave a `system` choice on a dark OS
 *   light until the first click. A click on a button stores its choice (when `storage` is not
 *   `null`), sets `html.dark` to match and moves `aria-pressed` on every copy of the control. A
 *   `change` of `(prefers-color-scheme: dark)` re-applies the current choice with a fresh query, so
 *   the class moves only while the choice is `system`. The listener goes through
 *   `addEventListener`, or `addListener` on older Safari. The choice is also held in the page, so
 *   with no storage the control still works until the page is left. A window whose `matchMedia` is
 *   missing or throws reads as a light OS and gets no listener. A button whose `data-theme-choice`
 *   is none of the three does nothing.
 *
 * Helpers carry the `theme` prefix. Callbacks are anonymous function expressions, so every named
 * function is a top-level one.
 */
export const THEME_JS = `
function readThemeChoice(storage) {
  var stored = storage ? storage.get('theme') : null;
  return stored === 'light' || stored === 'dark' ? stored : 'system';
}

function isDarkFor(choice, prefersDark) {
  return choice === 'dark' || (choice !== 'light' && !!prefersDark);
}

function themeMedia(win) {
  try {
    return win.matchMedia('(prefers-color-scheme: dark)');
  } catch (e) {
    return null;
  }
}

function themePrefersDark(win) {
  var media = themeMedia(win);
  return !!(media && media.matches);
}

function themeApplyChoice(doc, choice, prefersDark) {
  var classes = doc.documentElement.classList;
  if (isDarkFor(choice, prefersDark)) {
    classes.add('dark');
  } else {
    classes.remove('dark');
  }
}

function themeShowChoice(buttons, choice) {
  Array.prototype.forEach.call(buttons, function (button) {
    var pressed = button.getAttribute('data-theme-choice') === choice;
    button.setAttribute('aria-pressed', pressed ? 'true' : 'false');
  });
}

function initThemeControl(win, doc, storage) {
  var choice = readThemeChoice(storage);
  var buttons = doc.querySelectorAll('button[data-theme-choice]');
  themeShowChoice(buttons, choice);
  themeApplyChoice(doc, choice, themePrefersDark(win));

  Array.prototype.forEach.call(buttons, function (button) {
    button.addEventListener('click', function () {
      var picked = button.getAttribute('data-theme-choice');
      if (picked !== 'light' && picked !== 'dark' && picked !== 'system') return;
      choice = picked;
      themeApplyChoice(doc, choice, themePrefersDark(win));
      themeShowChoice(buttons, choice);
      if (storage) storage.set('theme', choice);
    });
  });

  var media = themeMedia(win);
  if (!media) return;
  var follow = function () {
    themeApplyChoice(doc, choice, themePrefersDark(win));
  };
  if (typeof media.addEventListener === 'function') {
    media.addEventListener('change', follow);
  } else if (typeof media.addListener === 'function') {
    media.addListener(follow);
  }
}
`;
