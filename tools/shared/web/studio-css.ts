/**
 * The Prism Studio component stylesheet for the public tools: one string that ./studio-shell puts
 * after the tokens (./studio-tokens) in the page's one nonce'd `<style>`.
 *
 * Sizes, spacing, radii and weights follow the A artboards
 * (docs/superpowers/specs/2026-12-22-nova-public-tools-redesign-artboards); every colour is a token
 * (`var(--…)`), save `#fff` on the accent gradient, which the contrast check exempts by design
 * decision, as admin's does, and the system colour `Canvas` in forced colors. The class names are the
 * vocabulary the pages build on; the descendant rules are what the shell's own markup needs.
 *
 * Text colours keep to the pairs tools/public-tokens/tokens.test.ts checks: `--fg-subtle` and
 * `--accent-fg` only on a glass surface, never on the bare canvas, where text is `--fg` or
 * `--fg-muted` (the page head, the footer, a ghost button).
 *
 * Each part below is one concern; the media blocks come last, one per breakpoint.
 */

/** The page: the canvas with its three blobs, the type, the resets and the links. */
const BASE_CSS = `
[hidden] { display: none !important; }
*, *::before, *::after { box-sizing: border-box; }
html {
  background: var(--canvas);
  -webkit-text-size-adjust: 100%;
  text-size-adjust: 100%;
  scroll-padding-top: 80px;
}
.studio-page {
  margin: 0;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  color: var(--fg);
  font-family: 'DM Sans', 'PingFang TC', 'Noto Sans TC', 'Microsoft JhengHei', sans-serif;
  font-size: 14px;
  line-height: 1.55;
  -webkit-font-smoothing: antialiased;
}
.studio-page::before {
  content: '';
  position: fixed;
  inset: 0;
  z-index: -1;
  pointer-events: none;
  background:
    radial-gradient(circle 440px at 140px 100px, var(--blob-1) 120px, transparent),
    radial-gradient(circle 430px at calc(100% - 90px) 530px, var(--blob-2) 110px, transparent),
    radial-gradient(500px 375px at calc(32% + 320px) calc(100% - 20px), var(--blob-3) 28%, transparent),
    var(--canvas);
}
:where(h1, h2, h3, h4, p, figure, dl, dd, blockquote) { margin: 0; }
:where(button, input, select, textarea) { font: inherit; color: inherit; }
:where(button) { cursor: pointer; }
a { color: inherit; text-underline-offset: 3px; }
:where(.card, .sheet, .confirm-pop, .toast, .mobile-bar) a { color: var(--accent-fg); }
:where(.card, .sheet, .confirm-pop, .toast, .mobile-bar) a:where(:hover) { color: var(--fg); }
:where(.note) a { color: inherit; }
.mono { font-family: 'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace; }
.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  margin: -1px;
  padding: 0;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
  white-space: nowrap;
  border: 0;
}
`;

/**
 * The sticky glass top bar, its nav and theme control, the 選單 button and the sheet it opens. The
 * theme control and 前往 Prism share a wrapper, so where the bar runs out of room they wrap onto a
 * second row together, at its right, and the visual order stays the focus order.
 */
const TOPBAR_CSS = `
.topbar {
  position: sticky;
  top: 0;
  z-index: 30;
  border-bottom: 1px solid var(--glass-edge);
  background: var(--glass-card);
  -webkit-backdrop-filter: blur(16px) saturate(1.3);
  backdrop-filter: blur(16px) saturate(1.3);
}
.topbar-inner {
  max-width: 1200px;
  margin: 0 auto;
  padding: 8px 32px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px 18px;
}
.wordmark {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  min-height: 44px;
  color: var(--fg);
  font-size: 16px;
  font-weight: 800;
  letter-spacing: -0.01em;
  text-decoration: none;
  white-space: nowrap;
}
.wordmark > span {
  width: 32px;
  height: 32px;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--accent-gradient);
  color: #fff;
}
.wordmark > span > svg { width: 16px; height: 16px; }
.nav {
  flex: 1 1 auto;
  display: flex;
  flex-wrap: wrap;
  gap: 2px;
  min-width: 0;
}
.nav a, .sheet nav a {
  display: flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 12px;
  border-radius: 12px;
  color: var(--fg-muted);
  font-weight: 600;
  text-decoration: none;
  white-space: nowrap;
}
.nav a:hover, .sheet nav a:hover { background: var(--row-hover); color: var(--fg); }
.nav a[aria-current="page"], .sheet nav a[aria-current="page"] {
  background: var(--selected-bg);
  color: var(--fg);
  font-weight: 700;
  box-shadow: inset 0 -2px 0 var(--accent-fg);
}
.topbar-inner > div { display: flex; align-items: center; gap: 18px; margin-left: auto; }
.topbar .btn-ghost, .sheet .btn-ghost {
  gap: 6px;
  padding: 0 16px;
  border-color: var(--field-line);
  background: var(--field);
  color: var(--fg);
  font-weight: 650;
}
.topbar .btn-ghost:hover, .sheet .btn-ghost:hover { border-color: var(--accent-fg); background: var(--field); }
.menu-btn {
  display: none;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  min-width: 44px;
  margin-left: auto;
  padding: 0 12px;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--fg);
  font-weight: 650;
}
.menu-btn:hover { background: var(--row-hover); }
.menu-btn[aria-expanded="true"] { background: var(--selected-bg); }
.sheet {
  position: fixed;
  top: 68px;
  right: 12px;
  left: 12px;
  z-index: 25;
  max-height: calc(100vh - 80px);
  max-height: calc(100dvh - 80px);
  overflow-y: auto;
  overscroll-behavior: contain;
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 12px;
  border: 1px solid var(--glass-edge);
  border-radius: 18px;
  background: var(--glass-pop);
  box-shadow: var(--shadow-pop), 0 0 0 100vmax var(--scrim);
  -webkit-backdrop-filter: blur(16px) saturate(1.3);
  backdrop-filter: blur(16px) saturate(1.3);
}
.sheet nav { display: flex; flex-direction: column; gap: 2px; }
.sheet > .seg, .sheet > .btn { align-self: flex-start; }
`;

/**
 * The page frame: main, the page head, the two-column form layout and the footer. The aside is 300 px
 * wide at every width until the layout stacks, because a Turnstile widget (which every form's aside
 * holds) is a fixed 300 px and loses its links when squeezed.
 */
const PAGE_CSS = `
.studio-main {
  flex: 1 0 auto;
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 28px 32px 48px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}
.page-head {
  display: flex;
  flex-wrap: wrap;
  align-items: flex-end;
  justify-content: space-between;
  gap: 12px 24px;
}
.page-head > div { min-width: 0; }
.eyebrow {
  color: var(--fg-muted);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.12em;
  text-transform: uppercase;
}
.page-head h1 {
  margin-top: 4px;
  font-size: 26px;
  font-weight: 800;
  line-height: 1.3;
  letter-spacing: -0.01em;
}
.page-desc { margin-top: 4px; color: var(--fg-muted); }
.page-head > a {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  min-height: 44px;
  color: var(--fg);
  font-weight: 650;
  text-underline-offset: 4px;
}
.page-head > a:hover { text-decoration-thickness: 2px; }
.layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr) 300px;
  align-items: start;
  gap: 20px;
}
.main, .aside { display: flex; flex-direction: column; gap: 20px; min-width: 0; }
.aside { position: sticky; top: 84px; }
.footer {
  width: 100%;
  max-width: 1200px;
  margin: 0 auto;
  padding: 0 32px 36px;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 0 24px;
  color: var(--fg-muted);
  font-size: 12.5px;
}
.footer > div { display: flex; flex-wrap: wrap; gap: 0 18px; }
.footer a { display: inline-flex; align-items: center; min-height: 44px; }
.footer a:hover { color: var(--fg); }
`;

/** Glass cards and their heads; form fields, hints, field errors and the Turnstile widget. */
const CARD_CSS = `
.card {
  display: flex;
  flex-direction: column;
  gap: 16px;
  min-width: 0;
  padding: 22px 24px;
  border: 1px solid var(--glass-edge);
  border-radius: 18px;
  background: var(--glass-card);
  box-shadow: var(--shadow-card);
  -webkit-backdrop-filter: blur(16px) saturate(1.3);
  backdrop-filter: blur(16px) saturate(1.3);
}
.aside .card { padding: 20px; }
.card > :where(.btn, .pill, .seg) { align-self: flex-start; }
.aside .btn-primary { align-self: stretch; }
.card-head { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.card-head > svg:first-child {
  width: 30px;
  height: 30px;
  padding: 7px;
  border-radius: 10px;
  background: var(--selected-bg);
  color: var(--accent-fg);
}
.card-title { font-size: 16px; font-weight: 750; line-height: 1.4; }
.aside .card-title { font-size: 15px; }
.card-sub { color: var(--fg-subtle); font-size: 12.5px; }
.field { display: flex; flex-direction: column; gap: 6px; min-width: 0; }
fieldset.field { margin: 0; padding: 0; border: 0; }
.field > label, .field > legend {
  padding: 0;
  color: var(--fg-muted);
  font-size: 12.5px;
  font-weight: 650;
}
.field > legend { margin-bottom: 6px; }
.input, .textarea {
  width: 100%;
  min-height: 44px;
  padding: 10px 14px;
  border: 1px solid var(--field-line);
  border-radius: 14px;
  background: var(--field);
  color: var(--fg);
  line-height: 1.5;
}
.textarea { min-height: 120px; resize: vertical; }
.input::placeholder, .textarea::placeholder { color: var(--fg-subtle); font-size: 14px; opacity: 1; }
.input[aria-invalid="true"], .textarea[aria-invalid="true"] { border-color: var(--tone-danger-fg); }
.hint { color: var(--fg-muted); font-size: 12.5px; }
:where(.card, .sheet, .confirm-pop, .toast, .mobile-bar) .hint { color: var(--fg-subtle); }
.field-error { color: var(--tone-danger-fg); font-size: 12.5px; font-weight: 600; }
.cf-turnstile { min-height: 65px; }
`;

/**
 * Buttons and the Segmented group (which also styles the theme control). The primary button's gradient
 * starts at the edge of its transparent border: from inside the border it would repeat there, as a
 * hairline of the far end's colour at each end.
 */
const BUTTON_CSS = `
.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 0 18px;
  border: 1px solid var(--field-line);
  border-radius: 999px;
  background: var(--glass-pop);
  color: var(--fg);
  font-weight: 700;
  line-height: 1.2;
  text-align: center;
  text-decoration: none;
  transition: filter 0.15s, background-color 0.15s, border-color 0.15s, box-shadow 0.15s, color 0.15s;
}
.btn:hover { border-color: var(--accent-fg); }
.btn:disabled, .btn[aria-disabled="true"] { opacity: 0.5; cursor: not-allowed; }
.btn-primary {
  min-height: 48px;
  padding: 0 22px;
  border-color: transparent;
  background: var(--accent-gradient);
  background-origin: border-box;
  color: #fff;
  font-size: 15px;
  font-weight: 750;
  box-shadow: var(--shadow-primary);
}
.btn-primary:hover { border-color: transparent; filter: brightness(1.05); }
.btn-ghost { border-color: transparent; background: transparent; color: var(--fg-muted); }
:where(.card, .confirm-pop, .toast) .btn-ghost { color: var(--accent-fg); }
.btn-ghost:hover { border-color: transparent; background: var(--row-hover); color: var(--fg); }
.icon-btn {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  width: 44px;
  height: 44px;
  padding: 0;
  border: 0;
  border-radius: 12px;
  background: transparent;
  color: var(--fg-muted);
}
.icon-btn:hover { background: var(--row-hover); color: var(--fg); }
.seg {
  display: inline-flex;
  flex-wrap: wrap;
  gap: 2px;
  padding: 2px;
  border-radius: 999px;
  background: var(--row-hover);
}
.seg button, .seg a {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  min-height: 44px;
  padding: 0 16px;
  border: 0;
  border-radius: 999px;
  background: transparent;
  color: var(--fg-muted);
  font-weight: 650;
  text-decoration: none;
}
.seg button:hover, .seg a:hover { color: var(--fg); }
.seg button[aria-pressed="true"], .seg a[aria-current]:not([aria-current="false"]) {
  background: var(--glass-pop);
  color: var(--fg);
  font-weight: 700;
  box-shadow: 0 0 0 1px var(--field-line);
}
.theme-seg { flex-wrap: nowrap; }
.theme-seg button { width: 44px; height: 44px; padding: 0; color: var(--fg-subtle); }
.theme-seg svg { width: 17px; height: 17px; }
`;

/**
 * Pills and Notes, coloured by a tone class. Each reads three slots, `--tone-bg`, `--tone-fg` and
 * `--tone-line`, which `.tone-*` fills; the defaults (neutral, and danger for a stopped step) come
 * first so that a tone class, declared after them, wins.
 */
const TONE_CSS = `
.pill {
  --tone-bg: var(--tone-neutral-bg);
  --tone-fg: var(--tone-neutral-fg);
  --tone-line: var(--tone-neutral-line);
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 2px 10px;
  border-radius: 999px;
  background: var(--tone-bg);
  color: var(--tone-fg);
  font-size: 12px;
  font-weight: 700;
  line-height: 1.5;
  white-space: nowrap;
}
.note {
  --tone-bg: var(--tone-neutral-bg);
  --tone-fg: var(--tone-neutral-fg);
  --tone-line: var(--tone-neutral-line);
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  padding: 10px 14px;
  border: 1px solid var(--tone-line);
  border-radius: 14px;
  background: var(--tone-bg);
  color: var(--tone-fg);
  font-size: 13px;
}
.note > :not(svg, .note-actions, .btn, .icon-btn) { flex: 1 1 240px; min-width: 0; }
.note > svg { flex-shrink: 0; }
.note :where(ul, ol) { margin: 4px 0 0; padding-left: 20px; }
.note .icon-btn { color: inherit; }
.note-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-left: auto; }
.step-stopped {
  --tone-bg: var(--tone-danger-bg);
  --tone-fg: var(--tone-danger-fg);
  --tone-line: var(--tone-danger-line);
}
.tone-ok { --tone-bg: var(--tone-ok-bg); --tone-fg: var(--tone-ok-fg); --tone-line: var(--tone-ok-line); }
.tone-warn { --tone-bg: var(--tone-warn-bg); --tone-fg: var(--tone-warn-fg); --tone-line: var(--tone-warn-line); }
.tone-danger { --tone-bg: var(--tone-danger-bg); --tone-fg: var(--tone-danger-fg); --tone-line: var(--tone-danger-line); }
.tone-info { --tone-bg: var(--tone-info-bg); --tone-fg: var(--tone-info-fg); --tone-line: var(--tone-info-line); }
.tone-neutral { --tone-bg: var(--tone-neutral-bg); --tone-fg: var(--tone-neutral-fg); --tone-line: var(--tone-neutral-line); }
.tone-violet { --tone-bg: var(--tone-violet-bg); --tone-fg: var(--tone-violet-fg); --tone-line: var(--tone-violet-line); }
.tone-teal { --tone-bg: var(--tone-teal-bg); --tone-fg: var(--tone-teal-fg); --tone-line: var(--tone-teal-line); }
`;

/**
 * Toasts, the in-page confirm and the 2 s highlight of a row just reached. A toast floats over text
 * with no blur, so it takes `--glass-pop` twice (99%), as the phone's bottom bar does.
 */
const FEEDBACK_CSS = `
.toast-region {
  position: fixed;
  right: 24px;
  bottom: 24px;
  z-index: 50;
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 8px;
  pointer-events: none;
}
.toast {
  display: flex;
  align-items: center;
  gap: 12px;
  max-width: min(420px, calc(100vw - 32px));
  padding: 8px 8px 8px 16px;
  border: 1px solid var(--glass-edge);
  border-radius: 16px;
  background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop);
  box-shadow: var(--shadow-pop);
  color: var(--fg);
  font-weight: 700;
  pointer-events: auto;
}
.confirm-pop {
  flex: 1 1 100%;
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px 12px;
  margin-top: 8px;
  padding: 12px 14px;
  border: 1px solid var(--glass-edge);
  border-radius: 14px;
  background: var(--glass-pop);
  box-shadow: var(--shadow-pop);
  color: var(--fg);
}
.flash { animation: studio-flash 2s ease-out; }
@keyframes studio-flash {
  from { background-color: var(--selected-bg); }
  to { background-color: transparent; }
}
`;

/**
 * Tables; the progress strip (an `ol.steps` whose items are done, current, stopped or, with no class,
 * still to come: each draws its dot and the line from the step before); the receipt, a card with its ok
 * mark beside the heading, the ID in a box, a summary grid, the strip and a row of actions.
 *
 * `.table-stack` on a `.table` stacks it on a phone (the rules are in the media blocks): the table, its
 * rows and cells become blocks with no minimum width, and the head is hidden from sight but not from a
 * screen reader. The markup must name the roles (`role="table"`, `rowgroup`, `row`, `columnheader`,
 * `cell`), since a browser drops table semantics when `display` changes, and the page places the cells
 * within a row. A `hidden` row stays hidden.
 *
 * A strip's line runs from the centre of one dot to the centre of the next, behind both, and a dot's
 * own fill can be see-through (a tone's background is, in the dark theme, and --glass-pop always is).
 * So every dot lies on one opaque base, --glass-pop over the page's --canvas (--glass-pop twice would
 * still let a little through), and a state adds only its fill on top, in --dot-fill.
 */
const TABLE_CSS = `
.table-wrap { overflow-x: auto; }
.table { width: 100%; border-collapse: separate; border-spacing: 0; }
.table th, .table td {
  padding: 10px 14px;
  border-bottom: 1px solid var(--line-soft);
  text-align: left;
  vertical-align: middle;
}
.table thead th {
  color: var(--fg-subtle);
  font-size: 11px;
  font-weight: 700;
  letter-spacing: 0.08em;
  white-space: nowrap;
}
.table tbody tr:last-child > * { border-bottom: 0; }
.steps { display: flex; margin: 0; padding: 0; list-style: none; }
.steps > li {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 3px;
  color: var(--fg-subtle);
  font-size: 12px;
  font-weight: 500;
  line-height: 1.35;
  text-align: center;
}
.steps > li::before {
  content: '';
  position: relative;
  z-index: 1;
  width: 22px;
  height: 22px;
  display: grid;
  place-items: center;
  border: 2px solid var(--field-line);
  border-radius: 50%;
  background: var(--dot-fill, none), linear-gradient(var(--glass-pop), var(--glass-pop)), var(--canvas);
  font-size: 11px;
  font-weight: 800;
  line-height: 1;
}
.steps > li + li::after {
  content: '';
  position: absolute;
  top: 10px;
  right: 50%;
  width: 100%;
  height: 2px;
  background: var(--field-line);
}
.steps > .step-done { color: var(--fg-muted); font-weight: 600; }
.steps > .step-done::before {
  content: '✓';
  content: '✓' / '';
  border-color: var(--tone-ok-fg);
  --dot-fill: linear-gradient(var(--tone-ok-bg), var(--tone-ok-bg));
  color: var(--tone-ok-fg);
}
.steps > .step-current { color: var(--fg); font-weight: 750; }
.steps > .step-current::before {
  border-color: var(--accent-fg);
  --dot-fill: radial-gradient(circle, var(--accent-fg) 0 4px, transparent 4.5px);
}
.steps > .step-stopped { color: var(--tone-danger-fg); font-weight: 750; }
.steps > .step-stopped.tone-neutral { color: var(--fg); }
.steps > .step-stopped::before {
  content: '✕';
  content: '✕' / '';
  border-color: var(--tone-fg);
  --dot-fill: linear-gradient(var(--tone-bg), var(--tone-bg));
  color: var(--tone-fg);
}
.steps > .step-done::after, .steps > .step-current::after { background: var(--tone-ok-fg); }
.steps > .step-stopped::after { background: var(--tone-fg); }
.steps :where(time, .mono) { color: var(--fg-subtle); font-size: 11.5px; font-weight: 500; }
.receipt {
  width: 100%;
  max-width: 760px;
  margin-inline: auto;
  gap: 22px;
  padding: 28px 32px 26px;
}
.receipt-head { display: flex; align-items: flex-start; gap: 16px; }
.receipt-head > div { min-width: 0; }
.receipt-head p { margin-top: 4px; color: var(--fg-muted); }
.receipt-mark {
  width: 52px;
  height: 52px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 50%;
  background: var(--tone-ok-bg);
  color: var(--tone-ok-fg);
  font-size: 26px;
  font-weight: 800;
  line-height: 1;
}
.receipt-mark::before { content: '✓'; }
.receipt h2 { font-size: 22px; font-weight: 800; line-height: 1.35; }
.receipt-id {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 16px;
  padding: 12px 12px 12px 18px;
  border: 1px solid var(--field-line);
  border-radius: 16px;
  background: var(--field);
}
.receipt-id > div { flex: 1 1 auto; min-width: 0; }
.receipt-id p { color: var(--fg-subtle); font-size: 12px; font-weight: 700; letter-spacing: 0.08em; }
.receipt code { font-size: 22px; font-weight: 600; letter-spacing: 0.02em; overflow-wrap: anywhere; }
.receipt dl {
  display: grid;
  grid-template-columns: 132px minmax(0, 1fr);
  border-top: 1px solid var(--line-soft);
}
.receipt dt {
  padding: 10px 0;
  border-bottom: 1px solid var(--line-soft);
  color: var(--fg-subtle);
  font-size: 13px;
}
.receipt dd {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  padding: 8px 0;
  border-bottom: 1px solid var(--line-soft);
  font-weight: 600;
  overflow-wrap: anywhere;
}
.receipt dd > .pill { align-self: flex-start; }
.receipt-warnings { min-width: 0; margin: 0; padding: 0; list-style: none; }
.receipt h3 { margin-bottom: 12px; color: var(--fg-subtle); font-size: 13px; font-weight: 700; }
.receipt-actions { display: flex; flex-wrap: wrap; align-items: center; gap: 10px; }
.receipt a.btn { min-height: 48px; }
.receipt .steps > li { font-size: 13.5px; }
.receipt .steps > li::before { width: 28px; height: 28px; font-size: 13px; }
.receipt .steps > li + li::after { top: 13px; }
.receipt .steps > .step-current::before {
  --dot-fill: radial-gradient(circle, var(--accent-fg) 0 5px, transparent 5.5px);
}
`;

/** Avatars (dark ink on the pastel gradients in both themes; a picture is cropped to its tile) and the phone's bottom bar. */
const MISC_CSS = `
.avatar {
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  display: inline-grid;
  place-items: center;
  border-radius: 10px;
  background: var(--avatar-1);
  color: var(--fg);
  font-weight: 800;
}
html.dark .avatar { color: var(--canvas); }
img.avatar { object-fit: cover; }
.avatar-1 { background: var(--avatar-1); }
.avatar-2 { background: var(--avatar-2); }
.avatar-3 { background: var(--avatar-3); }
.avatar-4 { background: var(--avatar-4); }
.avatar-5 { background: var(--avatar-5); }
.mobile-bar { display: none; }
.mobile-bar > .btn:only-child { flex: 1 1 auto; }
`;

/**
 * The Prism Studio focus ring (admin's rule), then the controls with a box-shadow of their own,
 * which would otherwise hide it: there the ring joins their shadow.
 */
const FOCUS_CSS = `
:where(a, button, input, select, textarea, summary, [tabindex]):focus-visible {
  outline: 2px solid transparent;
  outline-offset: 2px;
  box-shadow: var(--focus-ring);
}
.nav a[aria-current="page"]:focus-visible, .sheet nav a[aria-current="page"]:focus-visible {
  box-shadow: var(--focus-ring), inset 0 -2px 0 var(--accent-fg);
}
.seg button[aria-pressed="true"]:focus-visible, .seg a[aria-current]:not([aria-current="false"]):focus-visible {
  box-shadow: var(--focus-ring), 0 0 0 1px var(--field-line);
}
.btn-primary:focus-visible { box-shadow: var(--focus-ring), var(--shadow-primary); }
`;

/**
 * Glass falls back to the solid `--glass-pop` where the blur is missing, under reduced transparency
 * and below 640 px. The top bar and the sheet float over text, which would show through 90% crisply
 * once the blur is gone, so they take `--glass-pop` twice (99%); a card has only the canvas under it.
 * Then motion stops under reduced motion, and the breakpoints follow, widest first. On a phone the
 * sticky bottom bar covers 73 px (more by the safe-area inset), so the page scrolls to what it focuses
 * or announces with that room at the bottom.
 *
 * An iPhone zooms in on the page when a field with text under 16 px is tapped. So a phone, upright or on
 * its side (a window narrower than 640 px or lower than 500), has 16 px in every field, whatever size a
 * page gives it. A field of one line has less padding there, which keeps its height. A placeholder keeps
 * the size it has on a desktop: at 16 px more of the examples would be cut off.
 *
 * Forced colors come last. They drop the backgrounds and shadows that mark the current nav link and
 * the selected segment, so those get a border. They also keep a fill's alpha and drop its gradient,
 * which leaves what floats over the page see-through, so that takes the opaque `Canvas`: with the
 * specificity of the fills above, which is why it has to follow them.
 */
const MEDIA_CSS = `
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .card { background: var(--glass-pop); }
  .topbar, .sheet { background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop); }
}
@media (prefers-reduced-transparency: reduce) {
  .topbar, .card, .sheet { -webkit-backdrop-filter: none; backdrop-filter: none; }
  .card { background: var(--glass-pop); }
  .topbar, .sheet { background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop); }
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
    animation-iteration-count: 1 !important;
    scroll-behavior: auto !important;
  }
  .flash { animation: none; background-color: var(--selected-bg); }
}
@media (min-width: 860px) {
  .sheet { display: none !important; }
}
@media (max-width: 1099px) {
  html { scroll-padding-top: 128px; }
  .aside { top: 132px; }
}
@media (max-width: 959px) {
  .layout { grid-template-columns: minmax(0, 1fr); }
  .aside { position: static; }
}
@media (max-width: 859px) {
  html { scroll-padding-top: 80px; }
  .topbar .nav, .topbar-inner > div { display: none; }
  .menu-btn { display: inline-flex; }
}
@media (max-width: 759px) {
  .table-wrap > .table { min-width: 760px; }
}
@media (max-width: 639px) {
  html { scroll-padding-top: 72px; scroll-padding-bottom: calc(96px + env(safe-area-inset-bottom, 0px)); }
  .topbar, .card, .sheet { -webkit-backdrop-filter: none; backdrop-filter: none; }
  .card { background: var(--glass-pop); }
  .topbar, .sheet { background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop); }
  .topbar-inner { padding: 6px 6px 6px 16px; gap: 6px 10px; }
  .wordmark { gap: 8px; font-size: 15px; }
  .wordmark > span { width: 30px; height: 30px; border-radius: 9px; }
  .sheet { top: 64px; max-height: calc(100vh - 76px); max-height: calc(100dvh - 76px); }
  .studio-main { padding: 14px 16px 32px; gap: 12px; }
  .eyebrow { font-size: 10.5px; }
  .page-head h1 { margin-top: 2px; font-size: 22px; }
  .layout, .main, .aside { gap: 12px; }
  .card, .aside .card { padding: 14px; gap: 12px; }
  .receipt { padding: 20px 16px; gap: 18px; }
  .receipt dl { grid-template-columns: 96px minmax(0, 1fr); }
  .footer { padding: 0 16px 28px; }
  .toast-region { right: 16px; bottom: 96px; left: 16px; align-items: stretch; }
  /* The phone's bar carries the submit button, so the aside's own would be a second one. */
  .aside #submit-btn { display: none; }
  .mobile-bar {
    position: sticky;
    bottom: 0;
    z-index: 20;
    display: flex;
    align-items: center;
    gap: 12px;
    margin: 0 -16px;
    padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px));
    border-top: 1px solid var(--glass-edge);
    background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop);
  }
  .mobile-bar > :not(.btn) { flex: 1 1 auto; min-width: 0; }
  .table-stack, .table-stack > caption, .table-stack > thead, .table-stack > tbody, .table-stack > tfoot,
  .table-stack tr, .table-stack th, .table-stack td { display: block; }
  .table-wrap > .table.table-stack { min-width: 0; }
  .table-stack > thead {
    position: absolute;
    width: 1px;
    height: 1px;
    margin: -1px;
    overflow: hidden;
    clip: rect(0, 0, 0, 0);
    white-space: nowrap;
  }
  .table-stack tr { padding: 12px 14px; border-bottom: 1px solid var(--line-soft); }
  .table-stack > tbody > tr:last-child { border-bottom: 0; }
  .table-stack th, .table-stack td { padding: 0; border-bottom: 0; }
}
@media not all and (min-width: 640px) and (min-height: 500px) {
  input, select, textarea { font-size: 16px !important; }
  .input { padding-block: 9px; }
}
@media (forced-colors: active) {
  .nav a[aria-current="page"], .sheet nav a[aria-current="page"],
  .seg button[aria-pressed="true"], .seg a[aria-current]:not([aria-current="false"]) { border: 2px solid; }
  .topbar, .sheet, .toast, .mobile-bar { background: Canvas; }
}
`;

export const STUDIO_CSS = [
  BASE_CSS,
  TOPBAR_CSS,
  PAGE_CSS,
  CARD_CSS,
  BUTTON_CSS,
  TONE_CSS,
  FEEDBACK_CSS,
  TABLE_CSS,
  MISC_CSS,
  FOCUS_CSS,
  MEDIA_CSS,
].join('');
