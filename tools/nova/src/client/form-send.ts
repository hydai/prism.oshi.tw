/**
 * Client module: sending a Nova form, and putting the receipt where it stood (spec §6.5). For what a client
 * module is, see tools/shared/web/client/storage.ts. It starts Turnstile over with `resetTurnstile` and takes
 * `resend` out of the address with `domForgetAddressId`: a script that uses it also carries PRECHECK_JS and
 * DOM_JS.
 *
 * Declares:
 * - `postForm(win, doc, path, body)`: posts `body` to `path` as JSON and resolves `{ res, data }`, the response
 *   and what its JSON holds, each null when there is none. It never rejects. The server verifies the Turnstile
 *   token before anything that can refuse a submission, and a token works once, so after anything but a success
 *   that can be read, the widget is started over (`resetTurnstile`).
 * - `putReceipt(win, form, receipt, draft)`: takes the form's Turnstile widget down, puts `receipt` where `form`
 *   stood and moves focus to its `h2`, takes `resend` out of the page's address and deletes `draft`
 *   (initFormDraft, tools/shared/web/client/drafts.ts), in that order.
 */
export const FORM_SEND_JS = `
function postForm(win, doc, path, body) {
  var res = null;
  return new Promise(function (resolve) {
    resolve(win.fetch(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body)
    }));
  }).then(function (answer) {
    res = answer;
    // Without a fresh token, what the contributor corrects and sends next would be refused. Reset before the body
    // is read, so a refusal whose body does not parse gets one too.
    if (!res.ok) resetTurnstile(win, doc);
    return res.json();
  }).then(function (data) {
    return { res: res, data: data };
  }, function () {
    // With no answer that can be read, the server may have used the token all the same.
    if (!res || res.ok) resetTurnstile(win, doc);
    return { res: res, data: null };
  });
}

function putReceipt(win, form, receipt, draft) {
  // The widget goes with the form; taken down first, it does not go on refreshing a token nobody will use.
  try {
    if (win.turnstile) win.turnstile.remove(form.querySelector('.cf-turnstile'));
  } catch (e) {
    // The submission is sent: whatever Cloudflare's script does here, its ID still has to reach the page.
  }
  form.replaceWith(receipt);
  receipt.querySelector('h2').focus();
  // A reload must not fill the form with what was just sent again.
  domForgetAddressId(win, 'resend');
  // Only now that the receipt with the ID is in place: until then the draft is all the visitor has to go by.
  draft.deleteDraft();
}
`;
