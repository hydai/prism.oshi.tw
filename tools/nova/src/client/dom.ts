/**
 * Client module: building elements, and reading what an input method composes. For what a client
 * module is, see tools/shared/web/client/storage.ts.
 *
 * Every Nova client module and page script that builds nodes or filters as text is typed uses it, so a
 * page script that carries one of them starts with DOM_JS.
 *
 * Declares:
 * - `domEl(doc, tag, className, text)`: a new element of `doc`, with `className` when it is not empty
 *   and `text` as its `textContent` when one is given (not `undefined` or `null`). Row, visitor and
 *   server text goes in this way, so it can never become markup.
 * - `domStillComposing(event)`: whether an `input` event brings text that an input method is still
 *   composing and that is worth waiting for: Zhuyin, kana, handwriting. Composed plain ASCII is not,
 *   so that a Latin word is acted on as it is typed: Android's keyboards compose those too, and end the
 *   composition only at a space or when the field is left. A caller acts on `compositionend` as well.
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
`;
