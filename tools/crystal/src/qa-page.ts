import { escapeHtml, nl2br } from '../../shared/web/html';
import { studioShell } from '../../shared/web/studio-shell';
import { svgIcon, type IconName } from '../../shared/web/theme';
import type { ToolOrigins } from '../../shared/web/tool-nav';
import type { PublicTicketRow } from './types';

/**
 * What the shell's stylesheet (tools/shared/web/studio-css.ts) has no class for: the sticky toolbar, the
 * ticket card and its inset reply, the page numbers and the empty state. Colours are tokens, save the system
 * colour `Canvas` in forced colors. Text outside a `.card` (the empty state, the page numbers) is `--fg` or
 * `--fg-muted`, never `--fg-subtle` or `--accent-fg`, which are for glass.
 *
 * The toolbar rests below the top bar, whose height follows the shell's breakpoints: 65 px in one row (the
 * theme control is 48 px tall), 115 px in two where the nav and the controls no longer fit, then 61 px once the
 * nav is in 選單. Each `top` is that height and a small gap. The second row starts near 1030 px but depends on
 * the font, so the offset switches at 1099 px, as the shell's `.aside` does: a little too much room is better
 * than a toolbar half under the bar. On a phone the two would keep a quarter of the screen, and more of one on
 * its side, so there the toolbar scrolls away with the page.
 *
 * Where it stays, the toolbar floats over the cards as they scroll. Where the glass has no blur (reduced
 * transparency, a browser without backdrop-filter) a card's 90% fill would show their text through it, so it
 * takes `--glass-pop` twice (99%), as the shell's top bar does there. Forced colors keep a fill's alpha and drop
 * its gradient, so there it takes the opaque `Canvas`, by a rule after those fills, which are as specific.
 *
 * Forced colors repaint the border colour and the tint that mark the pager's current page. It takes a 2 px border
 * there and 1 px less padding on each side, so it keeps its size and the other links their places.
 *
 * Text a visitor wrote (a title, a nickname, a search) can be one long word. `overflow-wrap` is inherited, so it
 * is set once, on `.ticket` and on `.empty`, and everything inside breaks: `anywhere`, as the shell has it for the
 * long values of a receipt.
 */
const PAGE_CSS = `
.toolbar {
  position: sticky;
  top: 76px;
  z-index: 10;
  flex-direction: row;
  flex-wrap: wrap;
  align-items: center;
  gap: 10px 14px;
  padding: 14px 16px;
}
.toolbar > .seg { align-self: center; }
.search { position: relative; flex: 1 1 280px; min-width: 0; margin: 0; }
.search > svg {
  position: absolute;
  top: 50%;
  left: 14px;
  transform: translateY(-50%);
  color: var(--fg-subtle);
  pointer-events: none;
}
.search > .input { padding-left: 40px; }
.tickets { display: flex; flex-direction: column; gap: 16px; }
.ticket { gap: 12px; overflow-wrap: anywhere; }
.ticket-head { display: flex; align-items: flex-start; gap: 12px; }
.type-icon {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--tone-bg);
  color: var(--tone-fg);
}
.ticket-text { flex: 1 1 auto; min-width: 0; display: flex; flex-direction: column; gap: 2px; }
.ticket-title { font-size: 16px; font-weight: 750; line-height: 1.4; }
.ticket-meta { color: var(--fg-subtle); font-size: 12.5px; }
.ticket-head > .pill { flex-shrink: 0; }
.ticket-body { color: var(--fg-muted); line-height: 1.6; }
.reply {
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding: 12px 14px;
  border: 1px solid var(--field-line);
  border-radius: 14px;
  background: var(--selected-bg);
}
.reply-head { display: flex; flex-wrap: wrap; align-items: center; gap: 2px 10px; }
.reply-label { color: var(--accent-fg); font-size: 12.5px; font-weight: 700; }
.reply-head > .mono { color: var(--fg-subtle); font-size: 12px; }
.reply-text { line-height: 1.6; }
.pager { display: flex; flex-wrap: wrap; justify-content: center; gap: 8px; }
.pager a { min-width: 44px; padding: 0 12px; }
.pager a[aria-current="page"] {
  border-color: var(--accent-fg);
  background: linear-gradient(var(--selected-bg), var(--selected-bg)), var(--glass-pop);
  font-weight: 800;
}
.empty {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  padding: 48px 16px;
  color: var(--fg-muted);
  text-align: center;
  overflow-wrap: anywhere;
}
@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
  .toolbar { background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop); }
}
@media (prefers-reduced-transparency: reduce) {
  .toolbar { background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop); }
}
@media (max-width: 1099px) {
  .toolbar { top: 124px; }
}
@media (max-width: 859px) {
  .toolbar { top: 76px; }
}
@media (max-width: 639px) {
  .tickets { gap: 12px; }
  .toolbar > .seg { width: 100%; }
  .toolbar > .seg a { flex: 1 1 auto; padding: 0 8px; }
}
@media not all and (min-width: 640px) and (min-height: 500px) {
  .toolbar { position: static; }
}
@media (forced-colors: active) {
  .toolbar { background: Canvas; }
  .pager a[aria-current="page"] { border: 2px solid; padding: 0 11px; }
}
`;

const TYPE_LABELS: Record<string, string> = {
  bug: 'Bug',
  feat: '功能建議',
  ui: 'UI',
  other: '其他',
};

const TYPE_ICONS: Record<'bug' | 'feat' | 'ui' | 'other', IconName> = {
  bug: 'bug',
  feat: 'lightbulb',
  ui: 'layout',
  other: 'message',
};

/** The tone of each type's tile, as the report form's type tiles have it. */
const TYPE_TONES: Record<'bug' | 'feat' | 'ui' | 'other', string> = {
  bug: 'danger',
  feat: 'violet',
  ui: 'info',
  other: 'neutral',
};

// new Date(str) never throws — invalid input yields an Invalid Date whose
// getters return NaN. Guard explicitly and return a fixed, safe placeholder so
// we never echo raw input or emit "NaN-NaN-NaN". (Exported for unit testing.)
export function formatDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

/** A date as a `.mono` span, or nothing when there is none to show. */
function dateSpan(iso: string | null): string {
  const date = iso ? formatDate(iso) : '';
  return date ? `<span class="mono">${date}</span>` : '';
}

export function renderQaPage(
  tickets: PublicTicketRow[],
  total: number,
  page: number,
  limit: number,
  typeFilter: string,
  q: string,
  nonce: string,
  origins: ToolOrigins,
): string {
  const totalPages = Math.ceil(total / limit);

  const buildHref = (opts: { type?: string; page?: number; includeQ?: boolean }) => {
    const params = new URLSearchParams();
    if (opts.includeQ !== false && q) params.set('q', q);
    if (opts.type) params.set('type', opts.type);
    if (opts.page && opts.page > 1) params.set('page', String(opts.page));
    const qs = params.toString();
    return qs ? `/qa?${qs}` : '/qa';
  };
  // As an attribute value, `&` between the parameters is written `&amp;`.
  const hrefOf = (opts: Parameters<typeof buildHref>[0]): string => escapeHtml(buildHref(opts));

  // The type links navigate (a GET with the filter in its URL), so the current one is `aria-current`, not a pressed toggle.
  const typeLink = (href: string, label: string, active: boolean): string =>
    `<a href="${href}"${active ? ' aria-current="true"' : ''}>${label}</a>`;

  const ticketCards = tickets.map((t) => {
    // Escape every attacker-controlled field: this markup is a string, so nothing
    // interpolated here is escaped for us. nickname comes from unauthenticated
    // public submissions (no input sanitization), and the type label falls back
    // to the raw stored `type`.
    const typeKey = (Object.hasOwn(TYPE_ICONS, t.type) ? t.type : 'other') as keyof typeof TYPE_ICONS;
    const typeLabel = escapeHtml(Object.hasOwn(TYPE_LABELS, t.type) ? TYPE_LABELS[t.type] : t.type);
    const nickname = escapeHtml(t.nickname || '匿名');
    const pill =
      t.status === 'replied'
        ? '<span class="pill tone-ok">已回覆</span>'
        : '<span class="pill tone-neutral">已關閉</span>';
    const meta = [typeLabel, nickname, dateSpan(t.submitted_at)]
      .filter((part) => part !== '')
      .join(' <span aria-hidden="true">·</span> ');

    return `
      <article class="card ticket">
        <div class="ticket-head">
          <span class="type-icon tone-${TYPE_TONES[typeKey]}">${svgIcon(TYPE_ICONS[typeKey], 16)}</span>
          <div class="ticket-text">
            <h2 class="ticket-title">${escapeHtml(t.title)}</h2>
            <p class="ticket-meta">${meta}</p>
          </div>
          ${pill}
        </div>
        <p class="ticket-body">${nl2br(escapeHtml(t.body))}</p>
        <div class="reply">
          <p class="reply-head"><span class="reply-label">官方回覆</span>${dateSpan(t.replied_at)}</p>
          <p class="reply-text">${nl2br(escapeHtml(t.admin_reply))}</p>
        </div>
      </article>`;
  });

  const pageLinks: string[] = [];
  for (let p = 1; p <= totalPages; p++) {
    const active = p === page;
    pageLinks.push(
      `<a href="${hrefOf({ type: typeFilter || undefined, page: p })}" class="btn"${active ? ' aria-current="page"' : ''}>${p}</a>`,
    );
  }

  const typeLinks = [
    typeLink(hrefOf({}), '全部', !typeFilter),
    typeLink(hrefOf({ type: 'bug' }), 'Bug', typeFilter === 'bug'),
    typeLink(hrefOf({ type: 'feat' }), '功能建議', typeFilter === 'feat'),
    typeLink(hrefOf({ type: 'ui' }), 'UI', typeFilter === 'ui'),
    typeLink(hrefOf({ type: 'other' }), '其他', typeFilter === 'other'),
  ].join('');

  const hiddenType = typeFilter ? `<input type="hidden" name="type" value="${escapeHtml(typeFilter)}" />` : '';

  // Search by pressing Enter, as today: the form has the one text field, so the browser submits it.
  const toolbar = `<section class="card toolbar">
      <form method="get" action="/qa" class="search">${hiddenType}${svgIcon('search', 16)}<input type="text" name="q" value="${escapeHtml(q)}" placeholder="搜尋問題…（按 Enter 搜尋）" maxlength="100" autocomplete="off" aria-label="搜尋問題" class="input" /></form>
      <nav class="seg" aria-label="問題類型篩選">${typeLinks}</nav>
    </section>`;

  const listing =
    tickets.length > 0
      ? `<div class="tickets">${ticketCards.join('')}
    </div>`
      : q
        ? `<div class="empty">
      <p>找不到符合「${escapeHtml(q)}」的結果</p>
      <a href="${hrefOf({ type: typeFilter || undefined, includeQ: false })}" class="btn">清除搜尋</a>
    </div>`
        : '<div class="empty"><p>目前還沒有已回覆的問題</p></div>';

  const pager = totalPages > 1 ? `<div class="pager">${pageLinks.join('')}</div>` : '';

  return studioShell({
    title: 'Prism Crystal — Q&A',
    page: 'crystal-qa',
    origins,
    eyebrow: 'Crystal · 回報',
    heading: 'Q&A',
    description: `已回覆的問題與建議 · ${total} 則`,
    body: `    ${toolbar}
    ${listing}
    ${pager}`,
    pageCss: PAGE_CSS,
    nonce,
  });
}
