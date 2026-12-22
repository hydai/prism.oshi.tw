/**
 * The `/vod` form's VTuber picker as server markup, with its stylesheet: a button showing the choice, and
 * under it a popup with a search over a list of the VTubers. ./client/picker makes it work and finds its
 * parts by these ids and classes. All stored text is data (AGENTS.md) and goes in escaped.
 */
import { escapeHtml } from '../../shared/web/html';
import { svgIcon } from '../../shared/web/theme';
import { avatarHtml } from './avatar-markup';
import type { PickerStreamer } from './types';
import { validateSlug } from './validate';

/** What the popup says when there is no VTuber to choose from, and when none matches the search. */
const NOBODY = '暫無可選 VTuber（請聯繫管理員）';
const NO_MATCH = '沒有符合的 VTuber';

/** One option: the picture, the name over the group, and a check that shows once it is the chosen one. */
function optionHtml(streamer: PickerStreamer): string {
  const slug = escapeHtml(streamer.slug);
  const name = escapeHtml(streamer.display_name);
  const group = escapeHtml(streamer.group);
  const avatar = avatarHtml(streamer.display_name, streamer.avatar_url, streamer.slug);
  const groupLine = group ? `<span class="picker-group">${group}</span>` : '';
  const text = `<span class="picker-text"><span class="picker-name">${name}</span>${groupLine}</span>`;
  return `<li class="picker-option" role="option" id="picker-opt-${slug}" data-slug="${slug}" data-name="${name}" data-group="${group}" aria-selected="false">${avatar}${text}${svgIcon('check', 16)}</li>`;
}

/**
 * `div.picker#streamer-picker`, holding `button#picker-button` with the choice in `span#picker-current` (選擇
 * VTuber until there is one), the closed `div.picker-pop` with `input#picker-search` over `ul#picker-list`, one
 * `li#picker-opt-<slug>` per streamer in the order given, and `input#streamer-slug` (`streamer_slug`), the
 * form's value. A streamer whose slug the server would refuse is left out. The form around it renders
 * `label#streamer-label[for=picker-button]`, which names the button and the list.
 */
export function renderPicker(streamers: PickerStreamer[]): string {
  const options = streamers.filter((streamer) => validateSlug(streamer.slug)).map(optionHtml);
  const empty = options.length > 0 ? `<p class="picker-empty" hidden>${NO_MATCH}</p>` : `<p class="picker-empty">${NOBODY}</p>`;
  return `<div class="picker" id="streamer-picker">
  <button type="button" class="picker-button" id="picker-button" aria-haspopup="listbox" aria-expanded="false" aria-labelledby="streamer-label picker-current"><span class="picker-current" id="picker-current"><span class="picker-placeholder">選擇 VTuber</span></span>${svgIcon('chevronDown', 16)}</button>
  <div class="picker-pop" hidden>
    <input type="text" class="input" id="picker-search" role="combobox" aria-controls="picker-list" aria-expanded="false" aria-autocomplete="list" aria-label="搜尋 VTuber" placeholder="搜尋名稱或團體" autocomplete="off" spellcheck="false" />
    <ul class="picker-list" id="picker-list" role="listbox" aria-labelledby="streamer-label" tabindex="-1">${options.join('')}</ul>
    ${empty}
  </div>
  <input type="hidden" id="streamer-slug" name="streamer_slug" />
</div>`;
}

/**
 * The picker's styles, for a page's `pageCss`.
 *
 * The list is 320 px at most, and less on a short screen. Above 639 px wide (a phone on its side) the whole
 * popup then still fits between the top bar and the page's scroll padding, so that bringing an option into view
 * does not carry the search under the top bar. At 639 px and below, client/picker puts the field at the top of
 * the page, and the popup ends above the bottom bar down to a 568 px high screen: the list is the screen less
 * the top bar's scroll padding (72 px), the field and the popup's own parts around the list (154 px), and the
 * room of the bottom bar (the page's scroll-padding-bottom: 96 px and the safe area).
 *
 * The popup floats over text with nothing blurring it, so it is filled with `--glass-pop` twice (99%), as the
 * shell's toast is, and with `Canvas` in forced colors. There the active option keeps its outline and the
 * chosen one its check, and the icons take the text's colour.
 *
 * client/picker marks the card that holds an open popup `picker-open`: a card is a stacking context of its own
 * (its backdrop filter), so a later card would paint over the popup. The marked one rises above its siblings,
 * and above the z-index 1 the shell uses inside cards, but stays under the phone's bottom bar (20). Were it
 * over that bar, a tap that closes the popup would put the bar back before the tap's click is aimed, and the
 * bar's submit button would take a click meant for what the card showed there.
 */
export const PICKER_CSS = `
.card.picker-open { position: relative; z-index: 2; }
.picker { position: relative; }
.picker-button {
  width: 100%;
  min-height: 52px;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 6px 12px 6px 8px;
  border: 1px solid var(--field-line);
  border-radius: 14px;
  background: var(--field);
  color: var(--fg);
  text-align: left;
}
.picker-button:hover, .picker-button[aria-expanded="true"] { border-color: var(--accent-fg); }
.picker-button[aria-invalid="true"] { border-color: var(--tone-danger-fg); }
.picker-button > svg { color: var(--fg-muted); }
.picker-current { flex: 1 1 auto; min-width: 0; display: flex; align-items: center; gap: 10px; }
.picker-placeholder { padding-left: 6px; color: var(--fg-subtle); }
.picker-text { flex: 1 1 auto; min-width: 0; }
.picker-name, .picker-group { display: block; line-height: 1.35; overflow-wrap: anywhere; }
.picker-name { font-weight: 700; }
.picker-group { color: var(--fg-subtle); font-size: 12px; }
.picker-pop {
  position: absolute;
  top: calc(100% + 6px);
  right: 0;
  left: 0;
  z-index: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px;
  border: 1px solid var(--glass-edge);
  border-radius: 18px;
  background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop);
  box-shadow: var(--shadow-pop);
}
.picker-list {
  max-height: 320px;
  max-height: clamp(96px, calc(100dvh - 240px), 320px);
  margin: 0;
  padding: 0;
  overflow-y: auto;
  overscroll-behavior: contain;
  list-style: none;
}
.picker-option {
  display: flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  padding: 6px 10px 6px 8px;
  border-radius: 12px;
  cursor: pointer;
}
.picker-option > svg { visibility: hidden; color: var(--accent-fg); }
.picker-option:hover { background: var(--row-hover); }
.picker-option[aria-selected="true"] { background: var(--selected-bg); }
.picker-option[aria-selected="true"] > svg { visibility: visible; }
.picker-option.is-active { background: var(--tone-neutral-bg); outline: 2px solid var(--accent-fg); outline-offset: -2px; }
.picker-empty { padding: 10px 8px; color: var(--fg-subtle); font-size: 13px; }
@media (max-width: 639px) {
  .picker-list { max-height: clamp(96px, calc(100dvh - 322px - env(safe-area-inset-bottom, 0px)), 320px); }
}
@media (forced-colors: active) {
  .picker-pop { background: Canvas; }
  .picker-option.is-active { outline-color: Highlight; }
  .picker-button > svg, .picker-option > svg { color: inherit; }
}
`;
