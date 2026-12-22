// Pin the timezone so formatDate()'s local-time getters are deterministic and
// match the Cloudflare Workers production runtime (UTC). Without this the
// YYYY-MM-DD assertions below would be flaky on dev machines in other zones.
process.env.TZ = 'UTC';

import * as assert from 'node:assert/strict';

import { STUDIO_CSS } from '../../shared/web/studio-css';
import { SHELL_JS } from '../../shared/web/studio-shell';
import { STUDIO_TOKEN_NAMES } from '../../shared/web/studio-tokens';
import { svgIcon } from '../../shared/web/theme';
import { DEFAULT_TOOL_ORIGINS, PRISM_URL, type ToolOrigins } from '../../shared/web/tool-nav';
import app from './index';
import { renderQaPage, formatDate } from './qa-page';
import type { Bindings, TicketRow } from './types';

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

function makeTicket(overrides: Partial<TicketRow> = {}): TicketRow {
  return {
    id: 'crys-deadbeef',
    type: 'bug',
    title: 'Title',
    body: 'Body',
    nickname: 'Nyan',
    contact: '',
    is_public_reply_allowed: 1,
    context_url: '',
    status: 'replied',
    admin_reply: 'Reply',
    replied_at: '2026-06-13T00:00:00Z',
    submitted_at: '2026-06-12T00:00:00Z',
    closed_at: null,
    ...overrides,
  };
}

const NONCE = 'test-nonce-value';

interface RenderOptions {
  total?: number;
  page?: number;
  typeFilter?: string;
  q?: string;
  origins?: ToolOrigins;
}

/** The page for `tickets`, as the route renders it: 20 to a page, `total` defaulting to what is shown. */
function renderPage(tickets: TicketRow[], options: RenderOptions = {}): string {
  return renderQaPage(
    tickets,
    options.total ?? tickets.length,
    options.page ?? 1,
    20,
    options.typeFilter ?? '',
    options.q ?? '',
    NONCE,
    options.origins ?? DEFAULT_TOOL_ORIGINS,
  );
}

function render(tickets: TicketRow[], typeFilter = '', q = ''): string {
  return renderPage(tickets, { typeFilter, q });
}

/** The document's markup: from `<body>` to its last script, so neither the stylesheet nor the shell's script is searched. */
function markupOf(html: string): string {
  return html.slice(html.indexOf('<body'), html.lastIndexOf('<script'));
}

/** Just `<main>`: what the page puts there. */
function mainOf(html: string): string {
  return html.slice(html.indexOf('<main'), html.indexOf('</main>'));
}

/** Every opening tag of `<tag …>` in `html`. */
function tagsOf(html: string, tag: string): string[] {
  return html.match(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'g')) ?? [];
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** `href="…"` of every `<a>` in `html`, entities left as written. */
function hrefsOf(html: string): string[] {
  return tagsOf(html, 'a').map((tag) => tag.match(/\bhref="([^"]*)"/)?.[1] ?? '');
}

const XSS = '<img src=x onerror=alert(document.domain)>';
const XSS_ESCAPED = '&lt;img src=x onerror=alert(document.domain)&gt;';

// Core regression: every attacker-controlled field rendered into a ticket card
// must be HTML-escaped before it is emitted. Otherwise it is a stored XSS sink.
// `nickname` was the reported sink; title/body/admin_reply were already
// escaped — assert all of them so a future refactor that drops an escapeHtml()
// is caught here.
for (const field of ['nickname', 'title', 'body', 'admin_reply'] as const) {
  test(`renderQaPage escapes a malicious ${field}`, () => {
    const out = render([makeTicket({ [field]: XSS })]);
    assert.ok(!out.includes(XSS), `raw ${field} payload must NOT appear in the HTML`);
    assert.ok(out.includes(XSS_ESCAPED), `${field} must be HTML-escaped`);
  });
}

test('a title, body, reply and nickname that hold markup appear only as text', () => {
  const out = render([
    makeTicket({
      title: '<img src=x>',
      body: 'one\n<b>bold</b>',
      admin_reply: 'two\n<script>reply()</script>',
      nickname: '<i>nick</i>',
    }),
  ]);
  for (const raw of ['<img src=x>', '<b>bold</b>', '<script>reply()</script>', '<i>nick</i>']) {
    assert.ok(!out.includes(raw), `${raw} must not reach the page as markup`);
  }
  assert.ok(out.includes('<h2 class="ticket-title">&lt;img src=x&gt;</h2>'), 'the title is escaped text');
  assert.ok(out.includes('one<br/>&lt;b&gt;bold&lt;/b&gt;'), 'the body is escaped before its newline becomes <br/>');
  assert.ok(out.includes('two<br/>&lt;script&gt;reply()&lt;/script&gt;'), 'so is the reply');
  assert.ok(out.includes('&lt;i&gt;nick&lt;/i&gt;'), 'and the nickname');
});

// Defense-in-depth: the type label falls back to the raw stored `type` when it
// is not a known key (TYPE_LABELS[t.type] || t.type), so it must also be escaped.
test('renderQaPage escapes a malicious ticket type label', () => {
  const out = render([makeTicket({ type: XSS as TicketRow['type'] })]);
  assert.ok(!out.includes(XSS), 'raw type label payload must NOT appear in the HTML');
  assert.ok(out.includes(XSS_ESCAPED), 'type label must be HTML-escaped');
});

// Reflected XSS: the search query is echoed back in the search input's value
// attribute and in the "no results for «q»" message.
test('renderQaPage escapes a reflected search query', () => {
  const reflected = '"><svg onload=alert(1)>';
  const out = render([], '', reflected);
  assert.ok(!out.includes('<svg onload=alert(1)>'), 'reflected query must NOT appear as raw markup');
  assert.ok(out.includes('&lt;svg onload=alert(1)&gt;'), 'reflected query must be HTML-escaped');
});

// The query is escaped once for the value attribute. Escaping it again on the
// way in double-encoded it (`a&b` came back as `a&amp;amp;b`).
test('renderQaPage escapes the reflected search value exactly once', () => {
  const out = render([], '', 'a&b"c');
  assert.ok(out.includes('value="a&amp;b&quot;c"'), 'the search input echoes the query escaped once');
  assert.ok(!out.includes('&amp;amp;'), 'the search input must not be double-escaped');
});

// A hostile type filter reaches the hidden field and every link; none may break out of its attribute.
test('a hostile type filter stays inside its attributes', () => {
  const hostile = '"><svg onload=alert(1)>';
  const out = renderPage([makeTicket()], { typeFilter: hostile, total: 45 });
  assert.ok(!out.includes('<svg onload=alert(1)>'), 'no raw markup from the filter');
  assert.ok(out.includes('<input type="hidden" name="type" value="&quot;&gt;&lt;svg onload=alert(1)&gt;" />'), 'the hidden field is escaped');
  for (const href of hrefsOf(mainOf(out))) {
    assert.ok(!href.includes('"') && !href.includes('<') && !href.includes('>'), `an href with no markup in it: ${href}`);
  }
});

// Guard: normal rendering still works — benign nickname is shown verbatim and an
// empty nickname falls back to 匿名 (so the escaping change does not break output).
test('renderQaPage renders a benign nickname and falls back to 匿名', () => {
  assert.ok(render([makeTicket({ nickname: '夜空' })]).includes('夜空'), 'benign nickname is shown');
  assert.ok(render([makeTicket({ nickname: '' })]).includes('匿名'), 'empty nickname falls back to 匿名');
});

// The body still composes nl2br(escapeHtml(...)), so a newline renders <br/>;
// and the shared escapeHtml's wider character set means a single quote in the
// title renders as &#39; (invisible in browsers).
test('renderQaPage renders a newline in the body as <br/> and escapes a single quote in the title', () => {
  const out = render([makeTicket({ body: 'line one\nline two', title: "it's a bug" })]);
  assert.ok(out.includes('line one<br/>line two'), 'ticket body newline still renders as <br/>');
  assert.ok(out.includes('it&#39;s a bug'), "title's single quote is escaped as &#39;");
});

// formatDate: a valid ISO timestamp formats to YYYY-MM-DD (UTC, per the TZ pin
// above). Refs #26.
test('formatDate formats a valid ISO timestamp as YYYY-MM-DD', () => {
  assert.equal(formatDate('2026-06-13T00:00:00Z'), '2026-06-13');
});

// formatDate: invalid input must return a safe, fixed placeholder — never the
// raw input and never "NaN-NaN-NaN". new Date(str) does not throw on garbage; it
// yields an Invalid Date whose getters return NaN. Refs #26.
test('formatDate returns a safe placeholder for invalid input', () => {
  const out = formatDate('not a real date');
  assert.equal(out, '', 'invalid date must return the empty placeholder');
  assert.ok(!out.includes('NaN'), 'must never render NaN-NaN-NaN');
});

// ---- the Prism Studio shell ----

test('the page is one Prism Studio document with the page head the brief names', () => {
  const out = renderPage([makeTicket()], { total: 12 });
  assert.ok(out.startsWith('<!doctype html>'), 'a complete document');
  assert.ok(out.includes('<title>Prism Crystal — Q&amp;A</title>'), 'the title stays as it was');
  assert.ok(out.includes('<p class="eyebrow">Crystal · 回報</p>'), 'the eyebrow');
  assert.ok(out.includes('<h1>Q&amp;A</h1>'), 'the heading');
  assert.ok(!out.includes('prism-hero'), 'no hero of the old shell');
  assert.ok(!out.includes('prism-shell'), 'nor its glass shell');
});

test('the page head carries the count of answered tickets', () => {
  assert.ok(renderPage([makeTicket()], { total: 12 }).includes('<p class="page-desc">已回覆的問題與建議 · 12 則</p>'), 'the count in the description');
  assert.ok(renderPage([], { total: 0 }).includes('已回覆的問題與建議 · 0 則'), 'a count of none is still said');
});

test('Q&A is the current page, in the bar and in the sheet, and the nav navigates in place', () => {
  const markup = markupOf(renderPage([makeTicket()]));
  assert.equal(count(markup, 'aria-current="page"'), 2, 'two current links: bar and sheet');
  assert.equal(count(markup, '<a href="/qa" aria-current="page">Q&amp;A</a>'), 2, 'both on Q&A');
  assert.ok(markup.includes('<a href="https://nova.oshi.tw/vod">提交歌回</a>'), 'another tool is linked by its origin, with no target');
});

test('the nav takes its other tools from the origins the page is given', () => {
  const local = renderPage([makeTicket()], {
    origins: { nova: 'http://localhost:18787', crystal: 'http://localhost:18788', aurora: 'http://localhost:5173' },
  });
  assert.ok(local.includes('href="http://localhost:18787/vod"'), 'Nova by the origin it was given');
  assert.ok(local.includes('href="http://localhost:5173/"'), 'Aurora too');
  assert.ok(local.includes('<a href="/">回報問題</a>'), 'while Crystal’s own pages stay bare paths');
});

// Today's Q&A page links outside the tool family only through 前往 Prism, which the shell now renders
// (bar, sheet, footer): those three open a new tab, and every other link, form and nav link stays in place.
test('only the three 前往 Prism links open a new tab', () => {
  const variants = [
    renderPage([makeTicket()]),
    renderPage([makeTicket()], { total: 45, page: 2, typeFilter: 'bug', q: 'abc' }),
    renderPage([], { q: 'abc', typeFilter: 'ui' }),
    renderPage([]),
  ];
  for (const out of variants) {
    const markup = markupOf(out);
    assert.equal(count(markup, 'target='), 3, 'three targets in the whole page');
    const targeted = tagsOf(markup, 'a').filter((tag) => tag.includes('target='));
    assert.equal(targeted.length, 3, 'all on links');
    for (const tag of targeted) {
      assert.ok(tag.includes(`href="${PRISM_URL}"`), `each is a 前往 Prism link: ${tag}`);
      assert.ok(tag.includes('target="_blank" rel="noopener"'), `each with rel="noopener": ${tag}`);
    }
    assert.ok(!/<form[^>]*target=/.test(markup), 'the search form submits in place too');
  }
});

// ---- the toolbar ----

test('the toolbar is one card holding the GET search form and the type links as a Segmented', () => {
  const out = renderPage([makeTicket()], { typeFilter: 'bug', q: 'abc' });
  const toolbar = out.match(/<section class="card toolbar">[\s\S]*?<\/section>/)?.[0] ?? '';
  assert.ok(toolbar !== '', 'a section.card.toolbar');
  assert.ok(toolbar.includes('<form method="get" action="/qa" class="search">'), 'the form is a GET to /qa, as today');
  assert.ok(toolbar.includes('<input type="hidden" name="type" value="bug" />'), 'a filtered search keeps its type');
  const input = tagsOf(toolbar, 'input').find((tag) => tag.includes('name="q"')) ?? '';
  for (const attribute of [
    'type="text"',
    'value="abc"',
    'placeholder="搜尋問題…（按 Enter 搜尋）"',
    'maxlength="100"',
    'autocomplete="off"',
    'aria-label="搜尋問題"',
    'class="input"',
  ]) {
    assert.ok(input.includes(attribute), `the search input keeps ${attribute}`);
  }
  assert.ok(toolbar.includes('<nav class="seg" aria-label="問題類型篩選">'), 'the type links are a Segmented, named as before');
  const labels = [...toolbar.matchAll(/<a [^>]*>([^<]*)<\/a>/g)].map((link) => link[1]);
  assert.deepEqual(labels, ['全部', 'Bug', '功能建議', 'UI', '其他'], 'today’s labels, in today’s order');
});

test('a search with no type filter carries no hidden type field', () => {
  assert.ok(!render([makeTicket()]).includes('name="type"'), 'nothing to keep');
});

// Today's links keep their query: q rides on every link, the type on the pager, the page only past the first.
test('every type and page link keeps the search, the filter and its page', () => {
  const out = mainOf(renderPage([makeTicket()], { total: 45, page: 2, typeFilter: 'bug', q: 'abc' }));
  const hrefs = hrefsOf(out);
  assert.deepEqual(
    hrefs,
    [
      '/qa?q=abc',
      '/qa?q=abc&amp;type=bug',
      '/qa?q=abc&amp;type=feat',
      '/qa?q=abc&amp;type=ui',
      '/qa?q=abc&amp;type=other',
      '/qa?q=abc&amp;type=bug',
      '/qa?q=abc&amp;type=bug&amp;page=2',
      '/qa?q=abc&amp;type=bug&amp;page=3',
    ],
    'the five type links, then the three pages, with every & written as &amp;',
  );
  // Read back by a browser, those are today's URLs.
  const decoded = hrefs.map((href) => href.replace(/&amp;/g, '&'));
  assert.equal(decoded[6], '/qa?q=abc&type=bug&page=2');
  assert.equal(decoded[0], '/qa?q=abc');
});

test('a search term is percent-encoded in the links and never leaks markup', () => {
  const out = mainOf(renderPage([makeTicket()], { total: 45, q: 'a&b "c" 夜' }));
  const encoded = 'q=a%26b+%22c%22+%E5%A4%9C';
  assert.ok(hrefsOf(out).every((href) => href.includes(encoded)), 'every link carries the term encoded the same way');
});

test('only the 功能建議 link is current when that type is filtered', () => {
  const out = mainOf(render([makeTicket()], 'feat'));
  const current = out.match(/<a [^>]*aria-current="true"[^>]*>[^<]*<\/a>/g) ?? [];
  assert.deepEqual(current, ['<a href="/qa?type=feat" aria-current="true">功能建議</a>'], 'one link, the filtered one');
  assert.ok(out.includes('<a href="/qa">全部</a>'), '全部 is plain');
  assert.ok(out.includes('<a href="/qa?type=bug">Bug</a>'), 'and so are the others');
  assert.ok(!out.includes('aria-pressed'), 'these links navigate, so they are never a toggle');
});

test('全部 is the current link when no type is filtered', () => {
  const out = mainOf(render([makeTicket()]));
  const current = out.match(/<a [^>]*aria-current="true"[^>]*>[^<]*<\/a>/g) ?? [];
  assert.deepEqual(current, ['<a href="/qa" aria-current="true">全部</a>']);
});

// ---- the tickets ----

test('a replied ticket carries a tone-ok pill and a closed one a tone-neutral pill', () => {
  const replied = render([makeTicket({ status: 'replied' })]);
  assert.ok(replied.includes('<span class="pill tone-ok">已回覆</span>'), 'replied is the ok tone');
  assert.ok(!replied.includes('pill tone-neutral'), 'and nothing else');
  const closed = render([makeTicket({ status: 'closed' })]);
  assert.ok(closed.includes('<span class="pill tone-neutral">已關閉</span>'), 'closed is the neutral tone');
  assert.ok(!closed.includes('pill tone-ok'), 'and nothing else');
});

test('a ticket is a card: type tile, h2 title, meta, pill, body and an inset 官方回覆', () => {
  const out = render([
    makeTicket({
      type: 'feat',
      title: 'An idea',
      nickname: 'Nyan',
      body: 'The body',
      admin_reply: 'The reply',
      submitted_at: '2026-06-12T00:00:00Z',
      replied_at: '2026-06-13T00:00:00Z',
    }),
  ]);
  const cards = out.match(/<article class="card ticket">[\s\S]*?<\/article>/g) ?? [];
  assert.equal(cards.length, 1, 'one article.card.ticket per ticket');
  const card = cards[0];
  assert.ok(card.includes(`<span class="type-icon tone-violet">${svgIcon('lightbulb', 16)}</span>`), 'the type tile, with the 功能建議 icon');
  assert.ok(card.includes('<h2 class="ticket-title">An idea</h2>'), 'the title is an h2 under the page’s h1');
  const meta = card.match(/<p class="ticket-meta">([\s\S]*?)<\/p>/)?.[1] ?? '';
  assert.ok(meta.includes('功能建議') && meta.includes('Nyan'), 'the type and the nickname');
  assert.ok(meta.includes('<span class="mono">2026-06-12</span>'), 'the date, in mono');
  assert.ok(card.includes('<span class="pill tone-ok">已回覆</span>'), 'the pill');
  assert.ok(card.includes('<p class="ticket-body">The body</p>'), 'the body');
  const reply = card.match(/<div class="reply">([\s\S]*?)<\/div>/)?.[1] ?? '';
  assert.ok(reply.includes('官方回覆'), 'the inset box is labelled 官方回覆');
  assert.ok(reply.includes('<span class="mono">2026-06-13</span>'), 'with its date');
  assert.ok(reply.includes('<p class="reply-text">The reply</p>'), 'and the reply');
  assert.ok(card.indexOf('ticket-body') < card.indexOf('class="reply"'), 'the reply follows the body');
});

test('each ticket type keeps its icon, and an unknown type reads as 其他', () => {
  const tile = (type: string): string =>
    render([makeTicket({ type: type as TicketRow['type'] })]).match(/<span class="type-icon [^"]*">[\s\S]*?<\/span>/)?.[0] ?? '';
  assert.equal(tile('bug'), `<span class="type-icon tone-danger">${svgIcon('bug', 16)}</span>`);
  assert.equal(tile('feat'), `<span class="type-icon tone-violet">${svgIcon('lightbulb', 16)}</span>`);
  assert.equal(tile('ui'), `<span class="type-icon tone-info">${svgIcon('layout', 16)}</span>`);
  assert.equal(tile('other'), `<span class="type-icon tone-neutral">${svgIcon('message', 16)}</span>`);
  assert.equal(tile('mystery'), `<span class="type-icon tone-neutral">${svgIcon('message', 16)}</span>`, 'the fallback is the 其他 tile');
});

test('a type named like a member of Object.prototype is an unknown type, not a lookup into the prototype', () => {
  for (const type of ['constructor', '__proto__', 'toString', 'hasOwnProperty']) {
    const out = render([makeTicket({ type: type as TicketRow['type'] })]);
    assert.ok(out.includes(`<span class="type-icon tone-neutral">${svgIcon('message', 16)}</span>`), `${type}: the 其他 tile`);
    const meta = out.match(/<p class="ticket-meta">([\s\S]*?)<\/p>/)?.[1] ?? '';
    assert.ok(meta.includes(type), `${type}: its own word stands as the label`);
  }
});

test('a reply with no date shows no empty date, and a ticket with a bad date shows no date', () => {
  const out = render([makeTicket({ replied_at: null, submitted_at: 'not a date' })]);
  assert.ok(!out.includes('<span class="mono"></span>'), 'no empty span');
  assert.ok(!/<span class="mono">/.test(out.slice(out.indexOf('<article'), out.indexOf('</article>'))), 'neither date is drawn');
  assert.ok(out.includes('官方回覆'), 'the reply is still there');
});

// ---- pagination and the empty state ----

test('pagination links every page, marks the current one, and is absent for a single page', () => {
  const out = mainOf(renderPage([makeTicket()], { total: 45, page: 2 }));
  const pager = out.match(/<div class="pager">[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.equal(tagsOf(pager, 'a').length, 3, 'three page links for 45 tickets at 20 per page');
  assert.ok(pager.includes('<a href="/qa?page=2" class="btn" aria-current="page">2</a>'), 'the current page is marked');
  assert.ok(pager.includes('<a href="/qa" class="btn">1</a>'), 'the first page has no page param');
  assert.ok(pager.includes('<a href="/qa?page=3" class="btn">3</a>'), 'the others are plain');
  assert.equal(count(pager, 'aria-current'), 1, 'exactly one is current');
  assert.ok(!mainOf(render([makeTicket()])).includes('class="pager"'), 'one page needs no pager');
});

// Forced colors repaint the border colour and the tint that mark the current page. Its border gets thicker there,
// and its padding gives up the difference, so the link keeps its size and its neighbours their places.
test('in forced colors the pager’s current page has a 2 px border in the room it already had', () => {
  const css = pageCssOf(renderPage([makeTicket()], { total: 45, page: 2 }));
  const at = css.indexOf('@media (forced-colors: active)');
  assert.ok(at >= 0, 'the page has a forced-colors block');
  const block = css.slice(at, css.indexOf('\n}\n', at));
  const rule = /\.pager a\[aria-current="page"\]\s*\{([^}]*)\}/.exec(block)?.[1] ?? '';
  const declarations = rule.split(';').map((declaration) => declaration.trim()).filter((declaration) => declaration !== '');
  // 1 px more border and 1 px less padding on each side than `.pager a` with the button's 1 px border.
  assert.deepEqual(declarations, ['border: 2px solid', 'padding: 0 11px']);
  assert.ok(/\.pager a \{[^}]*padding:\s*0 12px/.test(css), 'from the 12 px every page link has');
});

test('the empty state keeps today’s copy and the clear-search link', () => {
  const none = render([]);
  assert.ok(none.includes('目前還沒有已回覆的問題'), 'no-tickets message unchanged');
  assert.ok(!none.includes('清除搜尋'), 'and no clear link when nothing was searched');
  assert.ok(!none.includes('prism-hero'), 'no hero of the old shell');
  assert.ok(!none.includes('class="card ticket"'), 'no ticket card');
  const miss = render([], 'ui', '找不到');
  assert.ok(miss.includes('找不到符合「找不到」的結果'), 'no-results message unchanged');
  assert.ok(miss.includes('href="/qa?type=ui"') && miss.includes('清除搜尋'), 'clear-search link keeps the type filter and drops q');
  assert.ok(miss.includes('<a href="/qa?type=ui" class="btn">清除搜尋</a>'), 'a link, in a button’s shape');
});

test('a search with no results reads as the query was typed, escaped', () => {
  const miss = render([], '', 'a<b>&"c"');
  assert.ok(miss.includes('找不到符合「a&lt;b&gt;&amp;&quot;c&quot;」的結果'), 'the query is text');
});

// ---- the page's own code ----

test('the page runs no script of its own, and nothing builds markup', () => {
  const out = render([makeTicket()]);
  const scripts = [...out.matchAll(/<script(?:\s[^>]*)?>([\s\S]*?)<\/script>/g)].map((script) => script[1]);
  assert.equal(scripts.length, 2, 'the theme detector and the shell’s script');
  assert.equal(scripts[1], `${SHELL_JS}\n`, 'the shell’s script is all there is: the page adds none');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(out), 'text reaches the page as text');
  assert.ok(!out.includes('challenges.cloudflare.com'), 'and no Turnstile: nothing here is submitted');
});

test('every inline script/style tag carries the given nonce', () => {
  const out = render([makeTicket()]);
  const inlineTags = out.match(/<(?:script|style)(?:\s[^>]*)?>/g) ?? [];
  assert.ok(inlineTags.length >= 3, `the page still ships its inline tags (found ${inlineTags.length})`);
  for (const tag of inlineTags) {
    assert.ok(tag.includes(`nonce="${NONCE}"`), `inline tag carries the nonce — ${tag.slice(0, 60)}`);
  }
  assert.ok(!/ on[a-z]+="/.test(out), 'no inline event-handler attribute survives');
});

// The page's own rules sit after the shell's stylesheet, in the same <style>.
function pageCssOf(out: string): string {
  const style = out.match(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/)?.[1] ?? '';
  const at = style.indexOf(STUDIO_CSS);
  assert.ok(at >= 0, 'the shell’s stylesheet is in the page');
  return style.slice(at + STUDIO_CSS.length);
}

test('the page’s own stylesheet reads tokens only: no colour literal, no unknown property', () => {
  const css = pageCssOf(render([makeTicket()])).replace(/\/\*[\s\S]*?\*\//g, '');
  assert.ok(css.trim() !== '', 'the page has rules of its own');
  assert.ok(!/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\bhwb\(|\boklch\(/i.test(css), 'no hex, rgb(), hsl() or the like');
  assert.ok(!/(?:color|background|border[\w-]*)\s*:\s*(?:white|black|red|blue|green|gray|grey|pink|purple)\b/i.test(css), 'no named colour');
  const used = [...css.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);
  assert.ok(used.length > 0, 'it reads tokens');
  // The tone slots are declared by the shell's .pill, .note and .tone-* rules, which this page's tile reads.
  const known = new Set([...STUDIO_TOKEN_NAMES, '--tone-bg', '--tone-fg', '--tone-line']);
  assert.deepEqual(
    used.filter((name) => !known.has(name)),
    [],
    'every var() names a token or a tone slot',
  );
});

test('the toolbar is the one rule that keeps a card in view', () => {
  const css = pageCssOf(render([makeTicket()]));
  assert.ok(/\.toolbar\s*\{[^}]*position:\s*sticky/.test(css), 'a sticky toolbar');
  assert.ok(/\.toolbar\s*\{[^}]*top:\s*\d+px/.test(css), 'that rests below the top bar');
});

// The toolbar floats over the cards as they scroll. A card's 90% fill would show their text through it
// where the glass has no blur, so there it takes --glass-pop twice (99%), as the shell's top bar does.
test('the toolbar goes solid where the glass has no blur: no backdrop-filter, reduced transparency, a phone', () => {
  const css = pageCssOf(render([makeTicket()]));
  const solid = /\.toolbar\s*\{[^}]*background:\s*linear-gradient\(var\(--glass-pop\),\s*var\(--glass-pop\)\),\s*var\(--glass-pop\)/;
  for (const query of ['@supports not', '@media (prefers-reduced-transparency: reduce)', '@media (max-width: 639px)']) {
    const at = css.indexOf(query);
    assert.ok(at >= 0, `${query}: the page has the block`);
    const end = css.indexOf('\n}\n', at);
    assert.ok(end > at, `${query}: the block ends`);
    assert.ok(solid.test(css.slice(at, end)), `${query}: the toolbar takes --glass-pop twice`);
  }
});

// Forced colors keep a fill's alpha and drop its gradient, so the cards' text would show through the toolbar.
// The rule is as specific as the fill the phone's block gives the toolbar, so it has to follow that block.
test('in forced colors the toolbar is opaque, by a rule after the ≤639 px block so that it wins there too', () => {
  const css = pageCssOf(render([makeTicket()]));
  const phone = css.indexOf('@media (max-width: 639px)');
  assert.ok(phone >= 0, 'the page has a phone block');
  const at = css.indexOf('@media (forced-colors: active)', css.indexOf('\n}\n', phone));
  assert.ok(at >= 0, 'a forced-colors block follows it');
  const block = css.slice(at, css.indexOf('\n}\n', at));
  assert.ok(/\.toolbar\s*\{\s*background:\s*Canvas;\s*\}/.test(block), 'where the toolbar takes the opaque Canvas');
});

// ---- the worker route ----

/** A D1 that answers the Q&A list's two queries (count, rows) with `rows`. */
function dbWith(rows: TicketRow[]): D1Database {
  return {
    prepare() {
      return {
        bind() {
          return {
            first: async () => ({ cnt: rows.length }),
            all: async () => ({ results: rows }),
          };
        },
      };
    },
  } as unknown as D1Database;
}

function envFor(rows: TicketRow[], extra: Partial<Bindings> = {}): Bindings {
  return { DB: dbWith(rows), TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key', ...extra };
}

async function routeTests(): Promise<void> {
  const routeTest = async (name: string, fn: () => Promise<void>): Promise<void> => {
    try {
      await fn();
      console.log(`✓ ${name}`);
    } catch (err) {
      console.error(`✗ ${name}`);
      throw err;
    }
  };

  await routeTest('GET /qa renders the shell with the tickets the database holds', async () => {
    const res = await app.request('/qa?type=bug', {}, envFor([makeTicket({ title: 'From the database' })]));
    assert.equal(res.status, 200);
    const out = await res.text();
    assert.ok(out.includes('<h2 class="ticket-title">From the database</h2>'), 'the row is a card');
    assert.ok(out.includes('<p class="page-desc">已回覆的問題與建議 · 1 則</p>'), 'the count is the database’s');
    assert.ok(out.includes('<a href="/qa?type=bug" aria-current="true">Bug</a>'), 'the filter reaches the Segmented');
    assert.ok(out.includes('href="https://nova.oshi.tw/vod"'), 'with no PUBLIC_* vars the nav points at production');
  });

  await routeTest('GET /qa links the other tools by the worker’s PUBLIC_*_ORIGIN vars', async () => {
    const res = await app.request(
      '/qa',
      {},
      envFor([makeTicket()], { PUBLIC_NOVA_ORIGIN: 'http://localhost:18787', PUBLIC_AURORA_ORIGIN: 'http://localhost:5173' }),
    );
    const out = await res.text();
    assert.ok(out.includes('href="http://localhost:18787/vod"'), 'Nova by the var');
    assert.ok(out.includes('href="http://localhost:5173/"'), 'Aurora by the var');
    assert.ok(out.includes('<a href="/qa" aria-current="page">Q&amp;A</a>'), 'Crystal stays a bare path');
  });
}

routeTests().then(
  () => console.log('\nAll qa-page tests passed.'),
  (err) => {
    console.error(err);
    process.exitCode = 1;
  },
);
