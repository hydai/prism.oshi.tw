/**
 * Client module: building elements, reading what an input method composes, an ID in the page's address,
 * and waiting out a press. For what a client module is, see tools/shared/web/client/storage.ts.
 *
 * Every Nova client module and page script that builds nodes, filters as text is typed, takes an ID from
 * its address or changes the page by itself uses it, so a page script that carries one of them starts
 * with DOM_JS.
 *
 * Declares:
 * - `domEl(doc, tag, className, text)`: a new element of `doc`, with `className` when it is not empty
 *   and `text` as its `textContent` when one is given (not `undefined` or `null`). Row, visitor and
 *   server text goes in this way, so it can never become markup.
 * - `domStillComposing(event)`: whether an `input` event brings text that an input method is still
 *   composing and that is worth waiting for: Zhuyin, kana, handwriting. Composed plain ASCII is not,
 *   so that a Latin word is acted on as it is typed: Android's keyboards compose those too, and end the
 *   composition only at a space or when the field is left. A caller acts on `compositionend` as well.
 * - `domAddressId(win, name)`: the ID that the parameter `name` of the page's address holds, trimmed and
 *   lowercased, or `''`.
 * - `domForgetAddressId(win, name)`: takes that parameter out of the address, and leaves the rest of it as
 *   it is, so that a reload does not bring the ID back.
 * - `domPressGuard(doc)`: watches the presses on the page and returns `pressOver()`, a promise that
 *   resolves at once, or, while a press is going on, once its click has been handled. A press takes focus
 *   out of a field before its click comes, and the browser aims the click where the finger or the pointer
 *   is by then. So whatever the page changes by itself, on leaving a field or when an answer arrives, waits
 *   for `pressOver()` first, or it could slide something else under the click. A press that never ends in
 *   a click is over 400 ms after it is lifted, at once when the browser takes it over to scroll, and in
 *   any case after 2 s. A press inside an iframe, such as Turnstile's widget, is not seen: its events stay in
 *   that document, so nothing waits for it.
 */
export const DOM_JS = `
function domEl(doc, tag, className, text) {
  var node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}

function domStillComposing(event) {
  return event.isComposing === true && !/^[ -~]*$/.test(event.data || '');
}

function domAddressId(win, name) {
  return (new URLSearchParams(win.location.search).get(name) || '').trim().toLowerCase();
}

function domForgetAddressId(win, name) {
  var params = new URLSearchParams(win.location.search);
  params.delete(name);
  var query = params.toString();
  win.history.replaceState(win.history.state, '', win.location.pathname + (query ? '?' + query : '') + win.location.hash);
}

function domPressGuard(doc) {
  // The timer that ends the press going on, or null for none, and who waits for its end.
  var ending = null;
  var waiting = [];
  var over = function () {
    clearTimeout(ending);
    ending = null;
    waiting.splice(0).forEach(function (resolve) {
      resolve();
    });
  };
  var overIn = function (ms) {
    clearTimeout(ending);
    ending = setTimeout(over, ms);
  };
  doc.addEventListener('pointerdown', function () {
    overIn(2000);
  }, true);
  doc.addEventListener('pointerup', function () {
    if (ending !== null) overIn(400);
  }, true);
  doc.addEventListener('pointercancel', over, true);
  // Heard before the click's own handlers: they, and a submit it brings, run before a timer does.
  doc.addEventListener('click', function () {
    if (ending !== null) overIn(0);
  }, true);
  return function () {
    return new Promise(function (resolve) {
      if (ending === null) resolve();
      else waiting.push(resolve);
    });
  };
}
`;
