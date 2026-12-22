/**
 * Client module: 送出前檢查, the list beside a Nova form's submit button that says what is there and what is
 * still missing, and the Turnstile widget under it (spec §6.4). For what a client module is, see
 * tools/shared/web/client/storage.ts. It works on the markup of ../form-parts.ts, which `/` and `/vod` share.
 *
 * Declares:
 * - `setCheck(doc, name, state, text)`: sets the line `li[data-check=<name>]` to `state`, one of `'ok'`,
 *   `'todo'`, `'warn'` and `'error'`, which picks its icon, and to `text`. Without such a line it does nothing.
 * - `initTurnstileCheck(win, doc)`: keeps the 人機驗證 line right. It defines `win.novaTurnstileDone` and
 *   `win.novaTurnstileLost`, which the widget's callback attributes name: Turnstile sets its hidden input
 *   without an event, so nothing else can tell. A page calls it in its own script, which runs before the
 *   widget is drawn.
 * - `resetTurnstile(win, doc)`: puts that line back to 完成人機驗證 and starts the widget over, when it is there.
 *   Nothing Cloudflare's script does comes out of it: an answer the visitor waits for is shown after it.
 *
 * Its variable carries the `precheck` prefix.
 */

/** What the 人機驗證 line says until the widget is done. */
export const TURNSTILE_TODO = '完成人機驗證';

export const PRECHECK_JS = `
var precheckTurnstileTodo = ${JSON.stringify(TURNSTILE_TODO)};

function setCheck(doc, name, state, text) {
  var line = doc.querySelector('#precheck > li[data-check="' + name + '"]');
  // The widget may call back once more when the receipt has already taken the form's place.
  if (!line) return;
  line.setAttribute('data-state', state);
  line.querySelector('.check-text').textContent = text;
}

function initTurnstileCheck(win, doc) {
  win.novaTurnstileDone = function () {
    setCheck(doc, 'turnstile', 'ok', '人機驗證完成');
  };
  win.novaTurnstileLost = function () {
    setCheck(doc, 'turnstile', 'todo', precheckTurnstileTodo);
  };
}

function resetTurnstile(win, doc) {
  setCheck(doc, 'turnstile', 'todo', precheckTurnstileTodo);
  if (!win.turnstile) return;
  try {
    win.turnstile.reset();
  } catch (e) {
    // Then the widget stays as it is, and a send with its used token is refused with a message that says so.
  }
}
`;
