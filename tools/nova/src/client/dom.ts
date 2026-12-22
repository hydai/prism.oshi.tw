/**
 * Client module: building elements, reading what an input method composes, and an ID in the page's
 * address. For what a client module is, see tools/shared/web/client/storage.ts.
 *
 * Every Nova client module and page script that builds nodes, filters as text is typed or takes an ID
 * from its address uses it, so a page script that carries one of them starts with DOM_JS.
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
`;
