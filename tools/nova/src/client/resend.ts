/**
 * Client module: `?resend=<id>` on a Nova form, which starts the form from what this browser sent as `<id>`
 * (spec §6.5). For what a client module is, see tools/shared/web/client/storage.ts. It builds elements and reads
 * and drops the address's parameter with DOM_JS, knows an ID with TRACKING_JS, fills fields with `fillDraftFields`
 * (DRAFTS_JS) and speaks and asks with the shell's `announce`, `confirmInPage` and `declineConfirm`: a script that
 * uses it carries DOM_JS, TRACKING_JS and DRAFTS_JS, and runs on a shell page.
 *
 * Declares:
 * - `initResend(options)`: `options` is `{ win, form, host, kind, fieldsOf, onFill }`, where `host` is the
 *   form's first card, which carries the draft's Note, `kind` is `'vod'` or `'vtuber'`, `fieldsOf(id)` returns what
 *   the stored submission `id` can fill in, by field name, or null, and `onFill(fields)`, given what that returned,
 *   brings the page in line with a form filled without an event. It returns:
 *   - `id()`: the ID of the stored submission that the form answers, or null.
 *   - `take(extra)`: takes that ID from what a draft kept, `extra.resendOf` when it is an ID of `kind`. With null,
 *     which is what 清除草稿 gives, it also declines a question open in `host` and takes `resend` out of the
 *     address.
 *   - `start(draft)`: reads `?resend=`, once `draft` (initFormDraft) has restored what it kept. It does nothing
 *     without the parameter, or when the restored draft already answers that ID. With nothing to fill in, it says
 *     so politely in a Note that it puts first in `host`, above the draft's, and that stays as long as the form
 *     does; nothing scrolls to it. A restored draft is replaced only once the visitor agrees, asked beside the
 *     draft Note's 清除草稿: 取消 keeps the draft and takes `resend` out of the address. Filled without an event, the
 *     form is no draft until it is edited.
 */
export const RESEND_JS = `
function initResend(options) {
  var win = options.win;
  // The stored submission that the form answers: its ID, or null.
  var answering = null;

  function take(extra) {
    var kept = extra || {};
    if (extra === null) {
      // 清除草稿 ends the answer to the address's entry as well, and the question whether to begin one: a reload must
      // not start either again.
      declineConfirm(options.host);
      if (answering && answering === domAddressId(win, 'resend')) domForgetAddressId(win, 'resend');
    }
    answering = isTrackableId(kept.resendOf) && trackKindOf(kept.resendOf) === options.kind ? kept.resendOf : null;
  }

  function fill(id, fields) {
    // Filled without an event, so it is no draft until it is edited: the entry still holds what it came from, and
    // a draft nobody typed would bring the question up on the next visit.
    fillDraftFields(options.form, fields);
    answering = id;
    options.onFill(fields);
  }

  // This answers the link that was followed, not a press: it heads the first card, where the page opens, so nothing
  // scrolls to it. It is about no field, so it stays, and nothing moves up under one that is being typed in.
  function sayNothingToFill() {
    var doc = options.host.ownerDocument;
    var message = '這個瀏覽器沒有這筆提交的內容，請重新填寫。';
    var note = domEl(doc, 'div', 'note tone-info');
    note.appendChild(domEl(doc, 'span', '', message));
    options.host.insertBefore(note, options.host.firstChild);
    announce(doc, message);
  }

  function start(draft) {
    var id = domAddressId(win, 'resend');
    // A restored draft that already answers this entry is the later version of the same content.
    if (!id || id === answering) return;
    var fields = options.fieldsOf(id);
    if (!fields) {
      sayNothingToFill();
      return;
    }
    if (!draft.restored) {
      fill(id, fields);
      return;
    }
    // Beside the draft Note's 清除草稿, so that focus has a place to return to.
    confirmInPage(options.host.querySelector('.note .btn'), {
      message: '要用上次送出的內容取代目前的草稿嗎？',
      confirmLabel: '取代',
      cancelLabel: '取消'
    }).then(function (replace) {
      if (!replace) {
        // The draft stays, with whatever it answers, unless 清除草稿 took it. A reload does not ask again.
        domForgetAddressId(win, 'resend');
        return;
      }
      draft.clear();
      fill(id, fields);
    });
  }

  return {
    id: function () {
      return answering;
    },
    take: take,
    start: start
  };
}
`;
