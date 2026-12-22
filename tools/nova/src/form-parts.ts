/**
 * What the forms on `/` and `/vod` share: the list 送出前檢查 and the Turnstile widget in the card beside each, as
 * server markup, and the rules that both pages add to the shell's stylesheet. ./client/precheck keeps the list
 * and the widget up to date and finds them by these ids and attributes.
 */
import { escapeHtml } from '../../shared/web/html';
import { svgIcon } from '../../shared/web/theme';
import { TURNSTILE_TODO } from './client/precheck';

/** A line of the list: its `data-check` name, and what it says while there is still something to do. */
export type PrecheckLine = readonly [name: string, todo: string];

/** One icon per state. Each line carries all four and the stylesheet shows the one of its `data-state`. */
const STATE_ICONS = [
  ['ok', 'checkCircle'],
  ['todo', 'circle'],
  ['warn', 'alertTriangle'],
  ['error', 'xCircle'],
] as const;

/** `ul#precheck`: the given lines, then the one for Turnstile that every form ends with, all still to do. */
export function precheckHtml(lines: readonly PrecheckLine[]): string {
  const icons = STATE_ICONS.map(([state, icon]) => `<span data-icon="${state}">${svgIcon(icon, 16)}</span>`).join('');
  const items = [...lines, ['turnstile', TURNSTILE_TODO] as const].map(
    ([name, todo]) => `<li data-check="${name}" data-state="todo">${icons}<span class="check-text">${todo}</span></li>`,
  );
  return `<ul id="precheck">${items.join('')}</ul>`;
}

/** The widget. Its callbacks are the two functions that `initTurnstileCheck` defines on `window`. */
export function turnstileHtml(siteKey: string): string {
  return `<div class="cf-turnstile" data-sitekey="${escapeHtml(siteKey)}" data-theme="auto" data-callback="novaTurnstileDone" data-expired-callback="novaTurnstileLost" data-error-callback="novaTurnstileLost"></div>`;
}

/**
 * The forms' styles, for a page's `pageCss`: the list, the state under a URL field, a refusal's text and a question
 * in a Note. The shell keeps room for the widget (`.cf-turnstile`).
 */
export const FORM_PARTS_CSS = `
#precheck { display: flex; flex-direction: column; gap: 10px; margin: 0; padding: 0; list-style: none; font-size: 13px; }
#precheck > li { display: flex; align-items: flex-start; gap: 8px; }
#precheck [data-icon] { display: none; margin-top: 2px; }
#precheck > [data-state="ok"] > [data-icon="ok"],
#precheck > [data-state="todo"] > [data-icon="todo"],
#precheck > [data-state="warn"] > [data-icon="warn"],
#precheck > [data-state="error"] > [data-icon="error"] { display: block; }
#precheck svg { display: block; }
#precheck [data-icon="ok"] { color: var(--tone-ok-fg); }
#precheck [data-icon="todo"] { color: var(--fg-subtle); }
#precheck [data-icon="warn"] { color: var(--tone-warn-fg); }
#precheck [data-icon="error"] { color: var(--tone-danger-fg); }
#precheck > [data-state="todo"] > .check-text { color: var(--fg-muted); }
.check-text { min-width: 0; overflow-wrap: anywhere; }

#url-state, #channel-state { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; }
#refusal-text { overflow-wrap: anywhere; }
/* A question in a Note takes a line of its own, under the text and the button it hangs on; the draft's Note keeps that button in a box, which must not grow with it. */
.note > .confirm-pop { flex-basis: 100%; }
.note .confirm-pop { margin-top: 0; }
.note-actions { display: contents; }
.note-actions > .btn { margin-left: auto; }
`;
