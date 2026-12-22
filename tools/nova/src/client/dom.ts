/**
 * Client module: building elements. For what a client module is, see
 * tools/shared/web/client/storage.ts.
 *
 * Every Nova client module and page script that builds nodes uses it, so a page script that carries
 * one of them starts with DOM_JS.
 *
 * Declares:
 * - `domEl(doc, tag, className, text)`: a new element of `doc`, with `className` when it is not empty
 *   and `text` as its `textContent` when one is given (not `undefined` or `null`). Row, visitor and
 *   server text goes in this way, so it can never become markup.
 */
export const DOM_JS = `
function domEl(doc, tag, className, text) {
  var node = doc.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined && text !== null) node.textContent = text;
  return node;
}
`;
