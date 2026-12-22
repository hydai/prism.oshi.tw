/**
 * Client module: in-page feedback for the Prism Studio shell. For what a client module is, see ./storage.
 * Nothing here opens a native dialog, and message text reaches the page only through `textContent`.
 *
 * Declares:
 * - `announce(doc, message, kind)`: writes `message` to the shell's `#live-alert` when `kind` is
 *   `'alert'` and to `#live-polite` otherwise. The region is emptied first, so the same message said
 *   twice is announced twice.
 * - `closeIcon(doc)`: a new 16 px × as an `svg`, `aria-hidden`, for a button that closes or removes
 *   something; the button names itself.
 * - `showToast(doc, message)`: appends a `.toast` to the shell's `.toast-region`, with a 44 px icon
 *   button labelled 關閉 that removes it, and says the message through `announce`. The toast removes
 *   itself after 4000 ms. `announce` is what a screen reader hears: `.toast-region` is not a live
 *   region, and a `role="status"` node that arrives with its text already in it is often not read out.
 *   The toast has no `role`, so that a reader which does read such a node cannot say it twice.
 * - `confirmInPage(anchor, { message, confirmLabel, cancelLabel })`: asks in the page instead of the
 *   browser. It inserts a `.confirm-pop` (`role="alertdialog"`, labelled by its message) right after
 *   `anchor` and focuses the cancel button, the safe choice. Resolves `true` on confirm, `false` on
 *   cancel or Escape; either way the popover is removed and focus returns to `anchor`. Asking again
 *   while a question is open settles the open one as `false`, so there is never more than one.
 * - `declineConfirm(part)`: answers the question that is open in `part`, a part of the page, as its cancel button
 *   does. With none there it does nothing.
 * - `copyText(win, text)`: copies through `win.navigator.clipboard.writeText`; resolves `true`, or
 *   `false` for any failure (no clipboard, a refused or a throwing write).
 * - `showFieldError(input, message)`: puts a `p.field-error` with the id `<input.id>-error` at the end
 *   of the input's `.field` (or its parent), adds that id to the input's `aria-describedby` beside
 *   any other ids, and sets `aria-invalid="true"`. Asking again reuses the one error. The input
 *   needs an id, as the label that points at it does.
 * - `clearFieldError(input)`: undoes all of that, leaving the other ids in `aria-describedby`.
 * - `focusFirstError(form)`: focuses the first `[aria-invalid="true"]` in `form` and returns it, or
 *   returns `null` when there is none. It then brings that field's `<id>-error` message into view with
 *   `scrollIntoView({ block: 'nearest' })`, the least scrolling, so the page's `scroll-padding` (the
 *   room under a sticky bar) decides where the message rests; with no such message, or no
 *   `scrollIntoView`, it only focuses.
 * - `setBusy(buttons, busy)`: sets or removes `aria-disabled="true"` on each button of an array or a
 *   NodeList, for buttons that wait for an answer. Not `disabled`: the button that was just pressed
 *   would lose focus to `<body>`. The shell draws both alike. A press still arrives (for a submit
 *   button, Enter in a field too), so the page ignores one while it is busy.
 * - `ignoreHeldEnter(part)`: takes the default action from the repeats of a held Enter in `part`, a part of
 *   the page such as a form, so that they press and submit nothing. The button that was pressed keeps focus
 *   while it waits (`setBusy`), and the first repeat after the answer would press it again: a refusal would
 *   be gone before it is read, or the form sent once more. The repeats still type line breaks in the
 *   textarea in which the key went down, but in no other: a press on a button can move focus to a textarea
 *   that is not filled in, where a line break would clear the message that says so. A handler that acts on
 *   the key itself still gets the repeats.
 *
 * Helpers carry the `feedback` prefix. Callbacks are anonymous function expressions, so every named
 * function is a top-level one.
 */
export const FEEDBACK_JS = `
var feedbackSeq = 0;
var feedbackOpenConfirm = null;

function feedbackRemove(node) {
  if (node.parentNode) node.parentNode.removeChild(node);
}

function feedbackButton(doc, label, className) {
  var button = doc.createElement('button');
  button.setAttribute('type', 'button');
  button.className = className;
  button.textContent = label;
  return button;
}

function closeIcon(doc) {
  var ns = 'http://www.w3.org/2000/svg';
  var svg = doc.createElementNS(ns, 'svg');
  svg.setAttribute('width', '16');
  svg.setAttribute('height', '16');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '2');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  svg.setAttribute('aria-hidden', 'true');
  ['M18 6 6 18', 'm6 6 12 12'].forEach(function (d) {
    var path = doc.createElementNS(ns, 'path');
    path.setAttribute('d', d);
    svg.appendChild(path);
  });
  return svg;
}

function feedbackDescribe(input, id, present) {
  var ids = (input.getAttribute('aria-describedby') || '').split(/\\s+/).filter(Boolean);
  var at = ids.indexOf(id);
  if (present && at === -1) ids.push(id);
  if (!present && at !== -1) ids.splice(at, 1);
  if (ids.length > 0) {
    input.setAttribute('aria-describedby', ids.join(' '));
  } else {
    input.removeAttribute('aria-describedby');
  }
}

function announce(doc, message, kind) {
  var region = doc.getElementById(kind === 'alert' ? 'live-alert' : 'live-polite');
  if (!region) return;
  region.textContent = '';
  region.textContent = message;
}

function showToast(doc, message) {
  var region = doc.querySelector('.toast-region');
  if (!region) return;
  var toast = doc.createElement('div');
  toast.className = 'toast';
  var text = doc.createElement('span');
  text.textContent = message;
  var closeButton = doc.createElement('button');
  closeButton.setAttribute('type', 'button');
  closeButton.className = 'icon-btn';
  closeButton.setAttribute('aria-label', '關閉');
  closeButton.appendChild(closeIcon(doc));
  toast.appendChild(text);
  toast.appendChild(closeButton);
  region.appendChild(toast);
  announce(doc, message);
  var timer = setTimeout(function () {
    feedbackRemove(toast);
  }, 4000);
  closeButton.addEventListener('click', function () {
    clearTimeout(timer);
    feedbackRemove(toast);
  });
}

function confirmInPage(anchor, options) {
  return new Promise(function (resolve) {
    var parent = anchor.parentNode;
    if (!parent) {
      resolve(false);
      return;
    }
    if (feedbackOpenConfirm) feedbackOpenConfirm(false);

    var doc = anchor.ownerDocument;
    feedbackSeq += 1;
    var messageId = 'confirm-message-' + feedbackSeq;
    var pop = doc.createElement('div');
    pop.className = 'confirm-pop';
    pop.setAttribute('role', 'alertdialog');
    pop.setAttribute('aria-labelledby', messageId);
    var message = doc.createElement('p');
    message.id = messageId;
    message.textContent = options.message;
    var declineButton = feedbackButton(doc, options.cancelLabel, 'btn btn-ghost');
    var acceptButton = feedbackButton(doc, options.confirmLabel, 'btn btn-primary');
    pop.appendChild(message);
    pop.appendChild(declineButton);
    pop.appendChild(acceptButton);

    var onKeydown = function (event) {
      if (event.key === 'Escape') finish(false);
    };
    var finish = function (answer) {
      if (feedbackOpenConfirm !== finish) return;
      feedbackOpenConfirm = null;
      doc.removeEventListener('keydown', onKeydown);
      feedbackRemove(pop);
      anchor.focus();
      resolve(answer);
    };
    declineButton.addEventListener('click', function () {
      finish(false);
    });
    acceptButton.addEventListener('click', function () {
      finish(true);
    });
    doc.addEventListener('keydown', onKeydown);
    feedbackOpenConfirm = finish;
    parent.insertBefore(pop, anchor.nextSibling);
    declineButton.focus();
  });
}

function declineConfirm(part) {
  var decline = part.querySelector('.confirm-pop > .btn-ghost');
  if (decline) decline.click();
}

function copyText(win, text) {
  try {
    return Promise.resolve(win.navigator.clipboard.writeText(text)).then(
      function () {
        return true;
      },
      function () {
        return false;
      }
    );
  } catch (e) {
    return Promise.resolve(false);
  }
}

function showFieldError(input, message) {
  var id = input.id + '-error';
  var error = input.ownerDocument.getElementById(id);
  if (!error) {
    error = input.ownerDocument.createElement('p');
    error.className = 'field-error';
    error.id = id;
    (input.closest('.field') || input.parentNode).appendChild(error);
  }
  error.textContent = message;
  feedbackDescribe(input, id, true);
  input.setAttribute('aria-invalid', 'true');
}

function clearFieldError(input) {
  var id = input.id + '-error';
  var error = input.ownerDocument.getElementById(id);
  if (error) feedbackRemove(error);
  feedbackDescribe(input, id, false);
  input.removeAttribute('aria-invalid');
}

function focusFirstError(form) {
  var first = form.querySelector('[aria-invalid="true"]');
  if (first) {
    first.focus();
    var message = first.ownerDocument.getElementById(first.id + '-error');
    if (message && typeof message.scrollIntoView === 'function') message.scrollIntoView({ block: 'nearest' });
  }
  return first;
}

function setBusy(buttons, busy) {
  for (var i = 0; i < buttons.length; i++) {
    if (busy) buttons[i].setAttribute('aria-disabled', 'true');
    else buttons[i].removeAttribute('aria-disabled');
  }
}

function ignoreHeldEnter(part) {
  var pressedIn = null;
  part.addEventListener('keydown', function (event) {
    if (event.key !== 'Enter') return;
    if (!event.repeat) pressedIn = event.target;
    else if (event.target !== pressedIn || pressedIn.tagName !== 'TEXTAREA') event.preventDefault();
  });
}
`;
