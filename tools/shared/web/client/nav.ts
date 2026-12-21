/**
 * Client module: the 選單 sheet of the Prism Studio shell. For what a client module is, see ./storage.
 *
 * Declares `initNavSheet(doc)`, which wires the shell's `.menu-btn` to `#nav-sheet`:
 * - `.menu-btn` toggles the sheet: it sets `hidden` on the sheet and `aria-expanded` on itself. Opening
 *   focuses the first link of the sheet.
 * - Escape closes the sheet from wherever focus is, and returns focus to `.menu-btn`. Every return of
 *   focus there is `focus({ preventScroll: true })`: 選單 sits in the sticky top bar, and a plain `focus()`
 *   makes the browser scroll to where the bar sits unstuck, so a reader far down the page is thrown up it.
 * - The sheet's scrim is a box-shadow, which takes no clicks, so the page under the dim would still
 *   answer them. While the sheet is open, a `pointerdown` or `click` outside the sheet and `.menu-btn`
 *   is caught in the capture phase and cancelled (`preventDefault` and `stopPropagation`), so a tap on
 *   the dimmed page never follows a link, presses a button or reaches a field. The press closes the
 *   sheet and returns focus to `.menu-btn`, and the click that ends that same tap is cancelled too, once.
 *   Presses and clicks inside the sheet and on `.menu-btn` itself behave normally.
 * - Focus moving to anything outside the sheet and `.menu-btn` (Tab out) closes the sheet and leaves
 *   focus where it went.
 * - Widening the window to 860 px, where studio-css hides the sheet and 選單, closes it, so a sheet
 *   nobody can see cannot be left open to cancel the next click.
 *
 * Does nothing on a page that has no `.menu-btn` or no `#nav-sheet`. Listeners are added to `doc` once
 * and stay for the life of the page; each acts only while the sheet is open, save the one that ends a
 * tap. Callbacks are anonymous function expressions, so every named function is a top-level one.
 */
export const NAV_JS = `
function initNavSheet(doc) {
  var button = doc.querySelector('.menu-btn');
  var sheet = doc.getElementById('nav-sheet');
  if (!button || !sheet) return;
  var win = doc.defaultView;
  // Set by an outside press that closed the sheet: the click that ends the same tap is then cancelled.
  var eatNextClick = false;

  var isOpen = function () {
    return !sheet.hidden;
  };
  var isInside = function (target) {
    return sheet.contains(target) || button.contains(target);
  };
  var cancel = function (event) {
    event.preventDefault();
    event.stopPropagation();
  };
  var openSheet = function () {
    sheet.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    var first = sheet.querySelector('a');
    if (first) first.focus();
  };
  var closeSheet = function (returnFocus) {
    sheet.hidden = true;
    button.setAttribute('aria-expanded', 'false');
    if (returnFocus) button.focus({ preventScroll: true });
  };

  button.addEventListener('click', function () {
    if (isOpen()) {
      closeSheet(true);
    } else {
      openSheet();
    }
  });

  doc.addEventListener('keydown', function (event) {
    eatNextClick = false;
    if (event.key === 'Escape' && isOpen()) closeSheet(true);
  });

  doc.addEventListener('focusin', function (event) {
    if (isOpen() && !isInside(event.target)) closeSheet(false);
  });

  doc.addEventListener('pointerdown', function (event) {
    eatNextClick = false;
    if (!isOpen() || isInside(event.target)) return;
    cancel(event);
    closeSheet(true);
    eatNextClick = true;
  }, true);

  doc.addEventListener('pointercancel', function () {
    eatNextClick = false;
  }, true);

  doc.addEventListener('click', function (event) {
    if (eatNextClick) {
      eatNextClick = false;
      cancel(event);
      button.focus({ preventScroll: true });
    } else if (isOpen() && !isInside(event.target)) {
      cancel(event);
      closeSheet(true);
    }
  }, true);

  win.addEventListener('resize', function () {
    if (isOpen() && win.innerWidth >= 860) closeSheet(false);
  });
}
`;
