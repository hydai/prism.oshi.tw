/**
 * Client module: unsent form drafts (spec D5, §6.2). For what a client module is, see ./storage.
 *
 * A form keeps what a contributor has typed but not sent in `localStorage`, on its own host, so that a
 * same-tab trip to another tool and back loses nothing. A draft is one value under one key per form
 * (`crystal:draft:report`, `nova:draft:vtuber`, `nova:draft:vod`):
 * `{"v":1,"savedAt":<ms>,"fields":{<name>:<string>},"extra":<any>}`. `extra` is whatever the page wants
 * kept beside the fields, such as the VOD form's loaded-list revision. A draft never leaves the browser,
 * and every Note that shows one says so.
 *
 * The shell does not carry it: a page that keeps drafts starts its own `script` (which runs after
 * SHELL_JS, and so after `openStorage`) with DRAFTS_JS and calls `initFormDraft`. Text reaches the page
 * only through `textContent`.
 *
 * Declares:
 * - `createDraftStore(storage, key, now)`: `{ load(), save(fields, extra), remove() }` over the object
 *   `openStorage` returns (or `null`, which makes the store inert); `now()` returns ms, like `Date.now`.
 *   `load()` returns `{ savedAt, fields, extra }`, or `null` for a missing or unparsable value, for
 *   `v !== 1`, for a `savedAt` that is not a number and for `fields` that is not an object; non-string
 *   field values are dropped, and a missing `extra` reads as `null`. `save` returns whether it worked:
 *   `false` when storage refuses the write (or `extra` cannot be serialised), and, when every field is
 *   `''` and `extra` is `null` or `undefined`, it removes the key instead and returns `true`. Storage
 *   trouble never throws.
 * - `formatSavedAt(savedAt)`: local `M/D HH:MM`, such as `12/22 14:05` or `1/5 09:03`.
 * - `collectDraftFields(form, skip)`: `{ [name]: string }` from the named `input`, `textarea` and
 *   `select` of `form`: a radio only when checked (its value), a checkbox as `'on'` or `''`. Always
 *   left out: `cf-turnstile-response`, every name in `skip`, and the controls that hold no typed or
 *   chosen text (submit, button, reset, image, file and password inputs).
 * - `fillDraftFields(form, fields)`: the other way. A radio is checked by value, a checkbox by `'on'`;
 *   a name the form lacks, and a radio or select value that nothing matches, change nothing.
 * - `initFormDraft({ win, doc, form, key, skip, noteHost, getExtra, setExtra, onRestore })`: wires one
 *   form. `getExtra`, `setExtra` and `onRestore` are optional, and `noteHost` defaults to `form`.
 *   Returns `{ restored, saveNow(), deleteDraft(), clear(), hasDraft() }`:
 *   - With usable storage, a stored draft is filled into the form, then `setExtra(extra)` and
 *     `onRestore()` run, and `noteHost` gets as its first child a `.note.tone-info` with the text
 *     「已還原你上次沒送出的內容（{time} 存在這個瀏覽器，不會上傳）」 and a 清除草稿 button. `restored` says
 *     whether that happened, as of load. Both callbacks run before `initFormDraft` returns, so they
 *     cannot use the handle it returns.
 *   - An edit is an `input` or `change` event in the form from a control that has a name (heard in the
 *     capture phase, so one that does not bubble counts too). A control without one, such as a picker's
 *     search box, is not sent with the form and no draft can hold it, so its events are not edits. A
 *     named control that `skip` leaves out of the draft is still edited: its text would be lost too.
 *   - Every edit saves 400 ms after the last one, with `getExtra()` as the extra. A save that
 *     finds every field at the value it had when `initFormDraft` ran (before any stored draft was filled
 *     in; a name missing from either side counts as `''`), and no extra, removes the key instead: a form
 *     back at its starting state is not a draft, whatever its defaults are.
 *   - A save that is still waiting when the page goes (`pagehide`, or `visibilitychange` with
 *     `document.visibilityState === 'hidden'`) runs at once, down the same path, so a refusal still arms
 *     the leave prompt. With nothing waiting nothing happens.
 *   - `pagehide` comes after `beforeunload`, too late to ask. So while a save is waiting there is also a
 *     `beforeunload` listener: it saves at once and, when that save is refused, calls `preventDefault()`
 *     and sets `returnValue = ''`. It is detached as soon as no save waits. There is no `unload` listener:
 *     like a `beforeunload` one that stays, it can keep the page out of the back/forward cache.
 *   - 清除草稿 runs `clear()`: `form.reset()`, `setExtra(null)`, what `deleteDraft()` does, `onRestore()`,
 *     then focus on the first field that takes input and is not inside a `[hidden]` element, where
 *     `focus()` does nothing. `input` and `change` events that `onRestore()` itself fires (a page
 *     re-running its handlers) are not edits, so they cannot save the draft again.
 *   - `saveNow()` saves at once and returns whether it did; with no storage it returns `false`.
 *   - `deleteDraft()` removes the key and the Note, cancels a save that is waiting and clears the dirty
 *     flag. A page calls it after a successful send.
 *   - `hasDraft()` is whether a draft is stored right now.
 *   - Leave prompt: when storage is unusable, or once a save returns `false`, one `beforeunload`
 *     listener is added and stays. While the form has had an edit since load (or since the last
 *     `deleteDraft()`), it calls `preventDefault()` and sets `returnValue = ''`. With saving working it
 *     is never added.
 *
 * Helpers carry the `draft` prefix. Callbacks are anonymous function expressions, so every named
 * function is a top-level one.
 */
export const DRAFTS_JS = `
function createDraftStore(storage, key, now) {
  return {
    load: function () {
      var raw = storage ? storage.get(key) : null;
      if (raw === null) return null;
      var data;
      try {
        data = JSON.parse(raw);
      } catch (e) {
        return null;
      }
      if (!data || typeof data !== 'object' || data.v !== 1) return null;
      if (typeof data.savedAt !== 'number' || !isFinite(data.savedAt)) return null;
      var stored = data.fields;
      if (!stored || typeof stored !== 'object' || Array.isArray(stored)) return null;
      var fields = {};
      Object.keys(stored).forEach(function (name) {
        if (typeof stored[name] === 'string') fields[name] = stored[name];
      });
      return {
        savedAt: data.savedAt,
        fields: fields,
        extra: data.extra === undefined ? null : data.extra
      };
    },
    save: function (fields, extra) {
      if (!storage) return false;
      var noExtra = extra === null || extra === undefined;
      var empty = noExtra && Object.keys(fields).every(function (name) {
        return fields[name] === '';
      });
      if (empty) {
        storage.remove(key);
        return true;
      }
      var text;
      try {
        text = JSON.stringify({ v: 1, savedAt: now(), fields: fields, extra: noExtra ? null : extra });
      } catch (e) {
        return false;
      }
      return storage.set(key, text);
    },
    remove: function () {
      if (storage) storage.remove(key);
    }
  };
}

function draftPad(number) {
  return number < 10 ? '0' + number : String(number);
}

function formatSavedAt(savedAt) {
  var date = new Date(savedAt);
  return (date.getMonth() + 1) + '/' + date.getDate() + ' ' + draftPad(date.getHours()) + ':' + draftPad(date.getMinutes());
}

function draftIsLeftOut(name, skip) {
  return name === 'cf-turnstile-response' || skip.indexOf(name) !== -1;
}

function draftIsField(control) {
  var type = control.type;
  return type !== 'submit' && type !== 'button' && type !== 'reset' && type !== 'image' && type !== 'file' && type !== 'password';
}

function collectDraftFields(form, skip) {
  var leftOut = skip || [];
  var fields = {};
  var controls = form.querySelectorAll('input, textarea, select');
  for (var i = 0; i < controls.length; i++) {
    var control = controls[i];
    var name = control.name;
    if (!name || draftIsLeftOut(name, leftOut) || !draftIsField(control)) continue;
    if (control.type === 'radio') {
      if (control.checked) fields[name] = control.value;
    } else if (control.type === 'checkbox') {
      fields[name] = control.checked ? 'on' : '';
    } else {
      fields[name] = control.value;
    }
  }
  return fields;
}

function draftValue(fields, name) {
  return typeof fields[name] === 'string' ? fields[name] : '';
}

function draftIsUnchanged(fields, start) {
  return Object.keys(fields).concat(Object.keys(start)).every(function (name) {
    return draftValue(fields, name) === draftValue(start, name);
  });
}

function draftSelect(select, value) {
  for (var i = 0; i < select.options.length; i++) {
    if (select.options[i].value === value) {
      select.selectedIndex = i;
      return;
    }
  }
}

function fillDraftFields(form, fields) {
  var controls = form.querySelectorAll('input, textarea, select');
  for (var i = 0; i < controls.length; i++) {
    var control = controls[i];
    var name = control.name;
    if (!name || draftIsLeftOut(name, []) || !draftIsField(control)) continue;
    var value = fields[name];
    if (typeof value !== 'string') continue;
    if (control.type === 'radio') {
      if (control.value === value) control.checked = true;
    } else if (control.type === 'checkbox') {
      control.checked = value === 'on';
    } else if (control.tagName === 'SELECT') {
      draftSelect(control, value);
    } else {
      control.value = value;
    }
  }
}

function draftFocusFirst(form) {
  var controls = form.querySelectorAll('input, textarea, select');
  for (var i = 0; i < controls.length; i++) {
    var control = controls[i];
    if (control.type !== 'hidden' && !control.disabled && !control.closest('[hidden]')) {
      control.focus();
      return;
    }
  }
}

function draftBuildNote(doc, savedAt, onClear) {
  var note = doc.createElement('div');
  note.className = 'note tone-info';
  note.setAttribute('role', 'status');
  var text = doc.createElement('span');
  text.textContent = '已還原你上次沒送出的內容（' + formatSavedAt(savedAt) + ' 存在這個瀏覽器，不會上傳）';
  var actions = doc.createElement('div');
  actions.className = 'note-actions';
  var clearButton = doc.createElement('button');
  clearButton.setAttribute('type', 'button');
  clearButton.className = 'btn';
  clearButton.textContent = '清除草稿';
  clearButton.addEventListener('click', onClear);
  actions.appendChild(clearButton);
  note.appendChild(text);
  note.appendChild(actions);
  return note;
}

function initFormDraft(options) {
  var win = options.win;
  var doc = options.doc;
  var form = options.form;
  var skip = options.skip || [];
  var host = options.noteHost || form;
  var storage = openStorage(win);
  var store = storage ? createDraftStore(storage, options.key, function () {
    return Date.now();
  }) : null;
  var restored = false;
  var dirty = false;
  var guarding = false;
  var waiting = null;
  var note = null;
  var quiet = false;
  // The form as the page left it, before any stored draft is filled in: what a form with nothing typed is.
  var startFields = collectDraftFields(form, skip);

  var guardLeaving = function () {
    if (guarding) return;
    guarding = true;
    win.addEventListener('beforeunload', function (event) {
      if (!dirty) return;
      event.preventDefault();
      event.returnValue = '';
    });
  };
  var cancelWaiting = function () {
    if (waiting === null) return;
    win.clearTimeout(waiting);
    waiting = null;
    win.removeEventListener('beforeunload', saveBeforeLeaving);
  };
  var saveNow = function () {
    cancelWaiting();
    if (!store) return false;
    var fields = collectDraftFields(form, skip);
    var extra = options.getExtra ? options.getExtra() : null;
    if ((extra === null || extra === undefined) && draftIsUnchanged(fields, startFields)) {
      store.remove();
      return true;
    }
    var saved = store.save(fields, extra);
    if (!saved) guardLeaving();
    return saved;
  };
  var flush = function () {
    if (waiting !== null) saveNow();
  };
  // The beforeunload listener of a waiting save: save there and then, and ask only if that is refused.
  var saveBeforeLeaving = function (event) {
    if (saveNow()) return;
    event.preventDefault();
    event.returnValue = '';
  };
  var removeNote = function () {
    if (note && note.parentNode) note.parentNode.removeChild(note);
    note = null;
  };
  var deleteDraft = function () {
    cancelWaiting();
    if (store) store.remove();
    removeNote();
    dirty = false;
  };
  var clear = function () {
    form.reset();
    if (options.setExtra) options.setExtra(null);
    deleteDraft();
    quiet = true;
    try {
      if (options.onRestore) options.onRestore();
    } finally {
      quiet = false;
    }
    draftFocusFirst(form);
  };
  var onEdit = function (event) {
    if (quiet || !event.target.name) return;
    dirty = true;
    if (!store) return;
    cancelWaiting();
    win.addEventListener('beforeunload', saveBeforeLeaving);
    waiting = win.setTimeout(saveNow, 400);
  };

  var stored = store ? store.load() : null;
  if (stored) {
    fillDraftFields(form, stored.fields);
    if (options.setExtra) options.setExtra(stored.extra);
    if (options.onRestore) options.onRestore();
    note = draftBuildNote(doc, stored.savedAt, clear);
    host.insertBefore(note, host.firstChild);
    restored = true;
  }
  if (!store) guardLeaving();
  form.addEventListener('input', onEdit, true);
  form.addEventListener('change', onEdit, true);
  if (store) {
    win.addEventListener('pagehide', flush);
    doc.addEventListener('visibilitychange', function () {
      if (doc.visibilityState === 'hidden') flush();
    });
  }

  return {
    restored: restored,
    saveNow: saveNow,
    deleteDraft: deleteDraft,
    clear: clear,
    hasDraft: function () {
      return store !== null && store.load() !== null;
    }
  };
}
`;
