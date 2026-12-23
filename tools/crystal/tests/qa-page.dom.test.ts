// Crystal `/qa`, tested on the rendered page in happy-dom: what the stylesheet makes of the markup at
// each width and in each theme. happy-dom resolves the cascade (the rules, the media queries against
// the viewport, inheritance and custom properties) but lays nothing out, so what is checked here is what
// the CSS asks for: a `min-height`, a `position`, a colour. The page's look is checked in a browser.
import { renderQaPage } from '../src/qa-page';
import type { TicketRow } from '../src/types';
import { STUDIO_TOKENS } from '../../shared/web/studio-tokens';
import { DEFAULT_TOOL_ORIGINS } from '../../shared/web/tool-nav';
import { all, assert, checkFieldText, must, pageRunner, resize, runTests, type Doc, type El } from './dom-helpers';
import type { PageWindow } from './page-dom';

const URL_OF_PAGE = 'https://crystal.oshi.tw/qa';

function ticket(type: TicketRow['type'], status: TicketRow['status']): TicketRow {
  return {
    id: `crys-${type}`,
    type,
    title: `A ${type} ticket`,
    body: `Body of the ${type} ticket\nwith a second line`,
    nickname: 'Nyan',
    contact: '',
    is_public_reply_allowed: 1,
    context_url: '',
    status,
    admin_reply: 'The answer',
    replied_at: '2026-06-13T00:00:00Z',
    submitted_at: '2026-06-12T00:00:00Z',
    closed_at: null,
  };
}

const TICKETS = [ticket('bug', 'replied'), ticket('feat', 'closed'), ticket('ui', 'replied'), ticket('other', 'replied')];
const render = (tickets: TicketRow[], total: number, page: number, typeFilter: string, q: string): string =>
  renderQaPage(tickets, total, page, 20, typeFilter, q, 'N', DEFAULT_TOOL_ORIGINS);

/** The three shapes of the page: a filtered, searched list on its second page; no result for a search; nothing yet. */
const VARIANTS = [
  { name: 'a list with a pager', html: render(TICKETS, 45, 2, 'bug', 'abc') },
  { name: 'no result for a search', html: render([], 0, 1, 'ui', 'nothing') },
  { name: 'nothing answered yet', html: render([], 0, 1, '', '') },
];

/**
 * Pages whose visitor-chosen text is one unbroken word, as long as the page lets it be: a title, a body and a
 * reply, a nickname of 50 characters (the server's limit) and a search of 100 (the search box's `maxlength`).
 * `must` names the elements that carry that text, so the check cannot pass on markup that has lost them.
 */
const LONG_WORD_PAGES = [
  {
    name: 'a ticket card',
    scope: '.ticket',
    must: ['.ticket-title', '.ticket-meta', '.ticket-body', '.reply-text'],
    html: render(
      [
        {
          ...ticket('bug', 'replied'),
          title: 'T'.repeat(60),
          body: 'B'.repeat(120),
          nickname: 'abcdefghij'.repeat(5),
          admin_reply: 'R'.repeat(120),
        },
      ],
      1,
      1,
      '',
      '',
    ),
  },
  { name: 'the no-result state', scope: '.empty', must: ['.empty p'], html: render([], 0, 1, '', 'Q'.repeat(100)) },
];

/** Both sides of every breakpoint of the shell's stylesheet (1100, 960, 860, 760, 640), and a narrow phone. */
const WIDTHS = [1440, 1280, 1100, 1099, 960, 959, 860, 859, 760, 759, 640, 639, 390, 360, 320];

/** What a visitor can press, tap or type into. A link set in a sentence would be exempt; this page has none. */
const TARGETS = 'a[href], button, input:not([type="hidden"]), select, textarea, summary, [role="button"]';

function describe(el: El): string {
  const classes = el.className.trim() === '' ? '' : `.${el.className.trim().split(/\s+/).join('.')}`;
  return `${el.tagName.toLowerCase()}${classes} “${(el.textContent ?? '').trim().slice(0, 16)}”`;
}

const px = (value: string): number => (/^-?\d+(?:\.\d+)?px$/.test(value) ? parseFloat(value) : Number.NaN);

function ownText(el: El): boolean {
  return Array.from(el.childNodes).some((node) => node.nodeType === 3 && (node.textContent ?? '').trim() !== '');
}

/** Every target whose `min-height` is under 44 px at `width`, and every icon-only or pager target narrower than 44. */
function smallTargets(win: PageWindow, doc: Doc, width: number): string[] {
  resize(win, doc, width, 800);
  const small: string[] = [];
  for (const el of all(doc, TARGETS)) {
    if (el.classList.contains('sr-only')) continue;
    const style = win.getComputedStyle(el);
    if (!(px(style.minHeight) >= 44)) {
      small.push(`${describe(el)}: min-height ${style.minHeight || 'auto'} at ${width}px`);
    }
    // 44 px wide too, for a button or link with no words in it (an icon button) and for a page number.
    const iconOnly = el.matches('a, button') && !(el.textContent ?? '').trim();
    const pageNumber = el.matches('.pager a');
    if ((iconOnly || pageNumber) && !(px(style.minWidth) >= 44 || px(style.width) >= 44)) {
      small.push(`${describe(el)}: ${style.minWidth || style.width || 'auto'} wide at ${width}px`);
    }
  }
  return small;
}

/** Text on the bare canvas (outside every card) whose colour is not `--fg` or `--fg-muted`. */
function wrongBareCanvasText(win: PageWindow, doc: Doc, theme: 'light' | 'dark'): string[] {
  resize(win, doc, 1280, 800);
  const allowed = new Set([STUDIO_TOKENS[theme]['--fg'], STUDIO_TOKENS[theme]['--fg-muted']].map((colour) => colour.toLowerCase()));
  const wrong: string[] = [];
  for (const el of all(doc, 'main *, footer *')) {
    if (el.closest('.card') || !ownText(el)) continue;
    const colour = win.getComputedStyle(el).color;
    if (!allowed.has(colour.toLowerCase())) {
      wrong.push(`${describe(el)} is ${colour} in ${theme}`);
    }
  }
  return wrong;
}

/**
 * How `el` breaks a long word: its nearest `overflow-wrap`, declared on it or on an ancestor, since the property
 * is inherited. happy-dom computes the cascade but does not inherit this property, so the walk up is done here.
 */
function wrapOf(win: PageWindow, el: El, memo: Map<El, string>): string {
  const known = memo.get(el);
  if (known !== undefined) return known;
  const declared = win.getComputedStyle(el).getPropertyValue('overflow-wrap');
  const parent = el.parentElement as El | null;
  const value = declared !== '' ? declared : parent ? wrapOf(win, parent, memo) : 'normal';
  memo.set(el, value);
  return value;
}

/**
 * Every element that holds text inside `scope` (the scope itself too) and does not break a long word at `width`.
 * `anywhere` is the value accepted, as in the shell's own `.receipt`.
 */
function unbreakableText(win: PageWindow, doc: Doc, scope: string, width: number): string[] {
  resize(win, doc, width, 800);
  const memo = new Map<El, string>();
  return all(doc, `${scope}, ${scope} *`)
    .filter(ownText)
    .filter((el) => wrapOf(win, el, memo) !== 'anywhere')
    .map((el) => `${describe(el)}: overflow-wrap ${wrapOf(win, el, memo)} at ${width}px`);
}

/** A rule added to the page the way its own `<style>` carries one. */
function addRule(doc: Doc, css: string): void {
  const style = doc.createElement('style');
  style.textContent = css;
  doc.head.appendChild(style);
}

async function testTargetsAreAtLeast44px(): Promise<void> {
  for (const { name, html } of VARIANTS) {
    await pageRunner(html, URL_OF_PAGE)({}, ({ win, doc }) => {
      const targets = all(doc, TARGETS).filter((el) => !el.classList.contains('sr-only'));
      assert(targets.length >= 20, `${name}: the page has its targets to check (found ${targets.length})`);
      for (const width of WIDTHS) {
        const small = smallTargets(win, doc, width);
        assert(small.length === 0, `${name}: targets under 44 px:\n  ${small.join('\n  ')}`);
      }
    });
  }
  console.log('every link, button and field is 44 px tall at 15 widths, and a page number or icon button 44 px wide');
}

async function testBareCanvasTextIsFgOrFgMuted(): Promise<void> {
  for (const theme of ['light', 'dark'] as const) {
    for (const { name, html } of VARIANTS) {
      await pageRunner(html, URL_OF_PAGE)({ storage: { theme } }, ({ win, doc }) => {
        assert(doc.documentElement.classList.contains('dark') === (theme === 'dark'), `${name}: the page is in ${theme}`);
        const wrong = wrongBareCanvasText(win, doc, theme);
        assert(wrong.length === 0, `${name}: text on the bare canvas that is not --fg or --fg-muted:\n  ${wrong.join('\n  ')}`);
        // The check reaches something: the page head, the footer and (by variant) the empty state or the pager.
        const reached = all(doc, 'main *, footer *').filter((el) => !el.closest('.card') && ownText(el));
        assert(reached.length >= 6, `${name}: there is bare-canvas text to check (found ${reached.length})`);
      });
    }
  }
  console.log('outside a card, text is --fg or --fg-muted in both themes: the page head, the empty state, the pager and the footer');
}

// The two checks above pass on a page that is right, so show that they can fail on one that is wrong.
async function testTheChecksCanFail(): Promise<void> {
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    assert(smallTargets(win, doc, 1280).length === 0, 'the page starts clean');
    addRule(doc, '.pager a { min-height: 36px; }');
    const small = smallTargets(win, doc, 1280);
    assert(small.some((line) => line.includes('min-height 36px')), `a 36 px pager link is reported (got: ${small.join('; ') || 'nothing'})`);
  });
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    addRule(doc, '.pager a { min-width: 24px; }');
    assert(smallTargets(win, doc, 1280).some((line) => line.includes('24px wide')), 'a narrow page number is reported');
  });
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    addRule(doc, '@media (max-width: 639px) { .pager a { min-height: 36px; } }');
    assert(smallTargets(win, doc, 1280).length === 0, 'a rule for a phone changes nothing at 1280 px');
    assert(smallTargets(win, doc, 390).some((line) => line.includes('min-height 36px at 390px')), 'and is reported at 390 px, a wider window measured first');
  });
  await pageRunner(VARIANTS[1].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    assert(wrongBareCanvasText(win, doc, 'light').length === 0, 'the empty state starts clean');
    addRule(doc, '.empty p { color: var(--fg-subtle); }');
    const wrong = wrongBareCanvasText(win, doc, 'light');
    assert(wrong.some((line) => line.startsWith('p ')), `--fg-subtle on the empty state is reported (got: ${wrong.join('; ') || 'nothing'})`);
  });
  await pageRunner(VARIANTS[1].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    addRule(doc, '.empty a { color: var(--accent-fg); }');
    assert(wrongBareCanvasText(win, doc, 'light').some((line) => line.includes('清除搜尋')), '--accent-fg on the clear-search link is reported');
  });
  await pageRunner(LONG_WORD_PAGES[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    assert(unbreakableText(win, doc, '.ticket', 390).length === 0, 'the ticket card starts clean');
    addRule(doc, '.ticket-meta { overflow-wrap: normal; }');
    const stuck = unbreakableText(win, doc, '.ticket', 390);
    assert(stuck.some((line) => line.startsWith('p.ticket-meta')), `a nickname that cannot break is reported (got: ${stuck.join('; ') || 'nothing'})`);
  });
  await pageRunner(LONG_WORD_PAGES[1].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    assert(unbreakableText(win, doc, '.empty', 390).length === 0, 'the no-result state starts clean');
    addRule(doc, '.empty p { overflow-wrap: normal; }');
    const stuck = unbreakableText(win, doc, '.empty', 390);
    assert(stuck.some((line) => line.startsWith('p ')), `a search that cannot break is reported (got: ${stuck.join('; ') || 'nothing'})`);
  });
  console.log('a short pager link, at one width too, a narrow page number, --fg-subtle or --accent-fg on the canvas and a word that cannot break are all reported');
}

async function testToolbarStaysInView(): Promise<void> {
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    const toolbar = must(doc.querySelector('main > section.card.toolbar') as El | null, 'the toolbar card');
    for (const width of WIDTHS.filter((one) => one >= 640)) {
      resize(win, doc, width, 800);
      const style = win.getComputedStyle(toolbar);
      assert(style.position === 'sticky', `the toolbar is sticky at ${width}px (${style.position})`);
      assert(px(style.top) > 0, `and rests below the top bar at ${width}px (top: ${style.top || 'auto'})`);
      assert(Number(style.zIndex) > 0 && Number(style.zIndex) < 30, `above the cards and below the top bar (z-index: ${style.zIndex})`);
    }
  });
  console.log('the toolbar card is sticky at every width from 640 px, over the cards and under the top bar');
}

// With the top bar it would keep a quarter of an upright phone's screen from the answers, and more of one on its side.
async function testToolbarScrollsAwayOnAPhone(): Promise<void> {
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => {
    const toolbar = must(doc.querySelector('main > section.card.toolbar') as El | null, 'the toolbar card');
    for (const [width, height] of [[639, 800], [390, 844], [320, 568], [667, 375], [844, 390], [932, 430]]) {
      resize(win, doc, width, height);
      const { position } = win.getComputedStyle(toolbar);
      assert(position === 'static', `the toolbar scrolls with the page at ${width}x${height} (${position})`);
    }
  });
  console.log('the toolbar scrolls away on a phone, upright or on its side');
}

async function testLongWordsDoNotBreakTheCards(): Promise<void> {
  // Every element that holds text, not a hand-picked few: a nickname, a type word or a search is as free to
  // be one long word as a title is.
  const stuck: string[] = [];
  for (const { name, scope, must: carriers, html } of LONG_WORD_PAGES) {
    await pageRunner(html, URL_OF_PAGE)({}, ({ win, doc }) => {
      const holders = all(doc, `${scope}, ${scope} *`).filter(ownText);
      for (const selector of carriers) {
        assert(holders.some((el) => el.matches(selector)), `${name}: ${selector} holds text to check`);
      }
      // The first width that has a problem stands for the page, so one run lists what is wrong in both.
      const atWidth = WIDTHS.map((width) => unbreakableText(win, doc, scope, width)).find((lines) => lines.length > 0) ?? [];
      stuck.push(...atWidth.map((line) => `${name}: ${line}`));
      for (const el of all(doc, '.ticket-text')) {
        const minWidth = win.getComputedStyle(el).minWidth;
        assert(minWidth === '0px' || minWidth === '0', 'the text column can shrink under a long title');
      }
    });
  }
  assert(stuck.length === 0, `text that cannot break a long word:\n  ${stuck.join('\n  ')}`);
  console.log('every text in a ticket card and in the no-result state breaks a long word: title, nickname, body, reply, search');
}

async function testFieldTextOnAPhone(): Promise<void> {
  await pageRunner(VARIANTS[0].html, URL_OF_PAGE)({}, ({ win, doc }) => checkFieldText(win, doc));
  console.log('the search text is 16 px on a phone, so that an iPhone does not zoom in on it');
}

const TESTS: Array<() => Promise<void>> = [
  testTargetsAreAtLeast44px,
  testBareCanvasTextIsFgOrFgMuted,
  testTheChecksCanFail,
  testToolbarStaysInView,
  testToolbarScrollsAwayOnAPhone,
  testLongWordsDoNotBreakTheCards,
  testFieldTextOnAPhone,
];

runTests('qa-page.dom.test', TESTS);
