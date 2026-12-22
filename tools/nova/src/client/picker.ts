/**
 * Client module: the VTuber picker of Nova's VOD form, a button that opens a searchable list (spec §6.4.1,
 * the combobox pattern). For what a client module is, see tools/shared/web/client/storage.ts. It works on the
 * markup of renderPicker (../picker-markup.ts). It waits out composed text with `domStillComposing` and says
 * that nothing matches with the shell's `announce`: a script that uses it also carries DOM_JS, and runs on a
 * shell page.
 *
 * Declares:
 * - `filterPickerOptions(options, q)`: those of `options`, `{ name, slug, group }` each, in whose name, slug
 *   or group `q` occurs, ignoring case and the spaces around `q`. An empty `q` gives every one.
 * - `initPicker(root, onChange)`: wires `root`, the `div.picker`, and returns `{ setValue(slug), value() }`.
 *   - The button opens the popup with an empty search and every option, the list at its top or at the chosen
 *     option, which is then the active one, and focuses the search. On a screen 639 px wide or less it also
 *     scrolls the `.field` around the picker, its label and button, to the top of the page: the on-screen
 *     keyboard takes the lower half, so the list gets what room there is. A press on the button, or on its
 *     label, closes an open popup.
 *   - As on a native select, ArrowDown or ArrowUp on the closed button, with no modifier, opens the popup the
 *     same way; the key does not scroll the page.
 *   - Typing lists the matching options and makes the first active; with none, the popup says so, and says it
 *     politely. Text that an input method is still composing waits for the composition to end, unless it is
 *     plain ASCII.
 *   - ArrowDown and ArrowUp move the active option, which `aria-activedescendant` names, stopping at the ends.
 *   - Enter or a click chooses: the hidden input takes the slug and fires a bubbling `change`, the button shows
 *     the option's picture, name and group, the popup closes, focus returns to the button, and
 *     `onChange(slug)` is called. Enter in the search never submits the form. The repeats of a held Enter
 *     choose nothing, so that one held on the button leaves the popup open.
 *   - Escape closes the popup without a change and returns focus to the button. A mouse or pen press outside
 *     the picker closes it at once; a touch outside closes it when the finger is lifted, and not at all when
 *     the browser takes the touch over to scroll the page. Focus moving outside the picker closes it too.
 *     None of these changes the choice or takes focus back.
 *   - Keys that an input method takes while composing do nothing here.
 *   - A reset of the form chooses nobody. `setValue(slug)` chooses `slug`, or nobody for `''` and for a slug
 *     that no option has, and fires nothing. `value()` is the chosen slug, `''` for nobody.
 *   - While the popup is open, the `.card` around the picker has the class `picker-open`.
 *
 * Helpers carry the `picker` prefix. Callbacks are anonymous function expressions, so every named function is a
 * top-level one.
 */
export const PICKER_JS = `
function filterPickerOptions(options, q) {
  var needle = q.trim().toLowerCase();
  return options.filter(function (option) {
    return [option.name, option.slug, option.group].some(function (text) {
      return text.toLowerCase().indexOf(needle) !== -1;
    });
  });
}

function pickerOption(node) {
  return {
    node: node,
    slug: node.getAttribute('data-slug'),
    name: node.getAttribute('data-name'),
    group: node.getAttribute('data-group')
  };
}

function pickerFind(picker, slug) {
  return picker.options.filter(function (option) {
    return option.slug === slug;
  })[0] || null;
}

// The picker, and the label of its button: a press on the label is a press on the button.
function pickerHolds(picker, node) {
  if (picker.root.contains(node)) return true;
  var label = node.closest ? node.closest('label') : null;
  return label !== null && label.control === picker.button;
}

// A copy of the option's picture and text as they stand, so that a picture that failed stays its tile.
function pickerShowChoice(picker, chosen) {
  picker.current.textContent = '';
  if (!chosen) {
    picker.current.appendChild(picker.placeholder);
    return;
  }
  Array.prototype.forEach.call(chosen.node.querySelectorAll('.avatar, .picker-text'), function (part) {
    picker.current.appendChild(part.cloneNode(true));
  });
}

function pickerSet(picker, slug) {
  var chosen = pickerFind(picker, slug);
  picker.field.value = chosen ? chosen.slug : '';
  picker.options.forEach(function (option) {
    option.node.setAttribute('aria-selected', String(option === chosen));
  });
  pickerShowChoice(picker, chosen);
}

// The option Enter would choose, or null for none: the search names it, and it is kept in view.
function pickerActivate(picker, option) {
  if (picker.active) picker.active.node.classList.remove('is-active');
  picker.active = option;
  if (!option) {
    picker.search.removeAttribute('aria-activedescendant');
    return;
  }
  option.node.classList.add('is-active');
  picker.search.setAttribute('aria-activedescendant', option.node.id);
  option.node.scrollIntoView({ block: 'nearest' });
}

// Lists the matches, and the line for none of them. With nobody to choose from, the server's line stays.
function pickerList(picker, matches) {
  picker.options.forEach(function (option) {
    option.node.hidden = matches.indexOf(option) === -1;
  });
  if (picker.options.length > 0) picker.empty.hidden = matches.length > 0;
}

function pickerFilter(picker) {
  // A composition can end as the popup closes, when the search loses focus: a closed popup is left alone.
  if (picker.pop.hidden) return;
  var matches = filterPickerOptions(picker.options, picker.search.value);
  var hadMatches = picker.empty.hidden;
  pickerList(picker, matches);
  pickerActivate(picker, matches[0] || null);
  if (hadMatches && !picker.empty.hidden) announce(picker.doc, picker.empty.textContent);
}

// One matching option down or up, stopping at the ends; from none, down takes the first and up the last.
function pickerStep(picker, step) {
  var shown = picker.options.filter(function (option) {
    return !option.node.hidden;
  });
  if (shown.length === 0) return;
  var at = shown.indexOf(picker.active);
  if (at === -1 && step < 0) at = shown.length;
  pickerActivate(picker, shown[Math.min(Math.max(at + step, 0), shown.length - 1)]);
}

function pickerExpand(picker, open) {
  picker.pop.hidden = !open;
  picker.button.setAttribute('aria-expanded', String(open));
  picker.search.setAttribute('aria-expanded', String(open));
  if (picker.card) picker.card.classList.toggle('picker-open', open);
}

// A phone's keyboard takes the lower half of the screen. With the field at the top of the page, under the top
// bar (the page's scroll-padding-top keeps it clear), the list has the room there is.
function pickerScrollFieldUp(picker) {
  if (!picker.doc.defaultView.matchMedia('(max-width: 639px)').matches) return;
  (picker.root.closest('.field') || picker.root).scrollIntoView({ block: 'start' });
}

function pickerOpen(picker) {
  picker.search.value = '';
  pickerExpand(picker, true);
  pickerList(picker, picker.options);
  // A list keeps its scroll position while hidden; a hidden one takes none.
  picker.list.scrollTop = 0;
  picker.search.focus();
  pickerActivate(picker, pickerFind(picker, picker.field.value));
  // Last: bringing the chosen option into view can scroll the page too.
  pickerScrollFieldUp(picker);
}

function pickerClose(picker) {
  pickerExpand(picker, false);
  pickerActivate(picker, null);
}

function pickerChoose(picker, option) {
  pickerSet(picker, option.slug);
  pickerClose(picker);
  picker.button.focus();
  // A value set by script fires nothing, and a form draft listens for the change.
  picker.field.dispatchEvent(new Event('change', { bubbles: true }));
  picker.onChange(option.slug);
}

// Keys an input method takes while composing are its own. Safari reports the Enter that ends a composition
// with isComposing false, but with keyCode 229.
function pickerComposingKey(event) {
  return event.isComposing === true || event.keyCode === 229;
}

// The arrows the picker answers: with a modifier one is the browser's, or in the search the text field's.
function pickerPlainArrow(event) {
  var arrow = event.key === 'ArrowDown' || event.key === 'ArrowUp';
  return arrow && !(event.altKey || event.ctrlKey || event.metaKey || event.shiftKey);
}

// An arrow on the closed button opens the list, as it does a native select.
function pickerButtonKey(picker, event) {
  if (!picker.pop.hidden || !pickerPlainArrow(event)) return;
  event.preventDefault();
  pickerOpen(picker);
}

function pickerSearchKey(picker, event) {
  // Enter is never the form's: not with nothing to choose, nor when it ends a composition.
  if (event.key === 'Enter') event.preventDefault();
  if (pickerComposingKey(event)) return;
  if (event.key === 'Enter') {
    if (picker.active && !event.repeat) pickerChoose(picker, picker.active);
    return;
  }
  if (!pickerPlainArrow(event)) return;
  event.preventDefault();
  pickerStep(picker, event.key === 'ArrowDown' ? 1 : -1);
}

// Escape, from the search or the button, closes an open popup and does nothing else.
function pickerEscape(picker, event) {
  if (event.key !== 'Escape' || picker.pop.hidden || pickerComposingKey(event)) return;
  event.preventDefault();
  event.stopPropagation();
  pickerClose(picker);
  picker.button.focus();
}

function initPicker(root, onChange) {
  var doc = root.ownerDocument;
  var current = root.querySelector('#picker-current');
  var picker = {
    doc: doc,
    root: root,
    card: root.closest('.card'),
    button: root.querySelector('#picker-button'),
    current: current,
    placeholder: current.firstElementChild,
    pop: root.querySelector('.picker-pop'),
    search: root.querySelector('#picker-search'),
    list: root.querySelector('#picker-list'),
    empty: root.querySelector('.picker-empty'),
    field: root.querySelector('#streamer-slug'),
    options: Array.prototype.map.call(root.querySelectorAll('[role="option"]'), pickerOption),
    active: null,
    // The pointer of a touch that came down outside the open popup, or null.
    touch: null,
    onChange: onChange
  };

  picker.button.addEventListener('click', function () {
    if (picker.pop.hidden) {
      pickerOpen(picker);
    } else {
      pickerClose(picker);
      picker.button.focus();
    }
  });
  picker.button.addEventListener('keydown', function (event) {
    pickerButtonKey(picker, event);
  });
  picker.search.addEventListener('input', function (event) {
    if (!domStillComposing(event)) pickerFilter(picker);
  });
  picker.search.addEventListener('compositionend', function () {
    pickerFilter(picker);
  });
  picker.search.addEventListener('keydown', function (event) {
    pickerSearchKey(picker, event);
  });
  root.addEventListener('keydown', function (event) {
    pickerEscape(picker, event);
  });
  // A press on the popup leaves focus, and with it a phone's keyboard, in the search; the click still comes.
  picker.pop.addEventListener('mousedown', function (event) {
    if (event.target !== picker.search) event.preventDefault();
  });
  picker.list.addEventListener('click', function (event) {
    var node = event.target.closest('[role="option"]');
    if (node) pickerChoose(picker, pickerFind(picker, node.getAttribute('data-slug')));
  });
  // A finger coming down may be starting to scroll the page. The browser then takes the pointer over
  // (pointercancel) and no pointerup comes, so a touch closes the popup only once the finger is lifted.
  doc.addEventListener('pointerdown', function (event) {
    picker.touch = null;
    if (picker.pop.hidden || pickerHolds(picker, event.target)) return;
    if (event.pointerType === 'touch') {
      picker.touch = event.pointerId;
    } else {
      pickerClose(picker);
    }
  }, true);
  doc.addEventListener('pointerup', function (event) {
    if (event.pointerId === picker.touch) pickerClose(picker);
  }, true);
  doc.addEventListener('focusin', function (event) {
    if (!picker.pop.hidden && !pickerHolds(picker, event.target)) pickerClose(picker);
  });
  // form.reset() leaves a hidden input as it is.
  var form = root.closest('form');
  if (form) {
    form.addEventListener('reset', function () {
      pickerSet(picker, '');
    });
  }

  return {
    setValue: function (slug) {
      pickerSet(picker, slug);
    },
    value: function () {
      return picker.field.value;
    }
  };
}
`;
