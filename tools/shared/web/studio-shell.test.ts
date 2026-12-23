import { FEEDBACK_JS } from './client/feedback';
import { NAV_JS } from './client/nav';
import { STORAGE_JS } from './client/storage';
import { PUBLIC_THEME_DETECT_SCRIPT, THEME_JS } from './client/theme';
import { STUDIO_CSS } from './studio-css';
import { SHELL_JS, studioShell, type StudioShellParts } from './studio-shell';
import { DEFAULT_TOOL_ORIGINS, FOOTER_TAGLINE, PRISM_URL } from './tool-nav';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

const PARTS: StudioShellParts = {
  title: 'Prism Crystal — 回報 / 建議',
  page: 'crystal-report',
  origins: DEFAULT_TOOL_ORIGINS,
  eyebrow: 'Crystal · 回報',
  heading: '回報與建議',
  description: '回報問題或建議新功能，幫助我們讓 Prism 更好',
  body: '<form id="crystal-form">BODY</form>',
  nonce: 'N',
};

const shell = (overrides: Partial<StudioShellParts> = {}): string => studioShell({ ...PARTS, ...overrides });

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

/** Every `<a …>` opening tag in the document. */
function anchorTags(html: string): string[] {
  return html.match(/<a\s[^>]*>/g) ?? [];
}

// --- A tiny reader for STUDIO_CSS: its rules, each with the at-rules it sits in ---

interface CssRule {
  selectors: string[];
  /** Each `property: value`, whitespace collapsed. */
  declarations: string[];
  /** The at-rules it sits in, outermost first. */
  at: string[];
}

/** A selector list split on its top-level commas, so `:where(a, b) c` stays one selector. */
function splitSelectors(prelude: string): string[] {
  const selectors: string[] = [];
  let depth = 0;
  let current = '';
  for (const char of prelude) {
    if (char === '(') depth += 1;
    if (char === ')') depth -= 1;
    if (char === ',' && depth === 0) {
      selectors.push(current.trim());
      current = '';
    } else {
      current += char;
    }
  }
  selectors.push(current.trim());
  return selectors;
}

function cssRules(css: string): CssRule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  const at: string[] = [];
  let start = 0;
  for (let index = 0; index < text.length; index += 1) {
    const char = text[index];
    if (char === '}') {
      at.pop();
      start = index + 1;
    } else if (char === '{') {
      const prelude = text.slice(start, index).replace(/\s+/g, ' ').trim();
      if (prelude.startsWith('@')) {
        at.push(prelude);
        start = index + 1;
      } else {
        const end = text.indexOf('}', index);
        rules.push({
          selectors: splitSelectors(prelude),
          declarations: text
            .slice(index + 1, end)
            .split(';')
            .map((declaration) => declaration.replace(/\s+/g, ' ').trim().replace(/\s*:\s*/, ': '))
            .filter((declaration) => declaration !== ''),
          at: [...at],
        });
        index = end;
        start = end + 1;
      }
    }
  }
  return rules;
}

const RULES = cssRules(STUDIO_CSS);

/** A rule for exactly `selector` (one of its selector list) that declares exactly `declaration`, inside `at` (or at the top level). */
function hasRule(selector: string, declaration: string, at?: string): boolean {
  return RULES.some(
    (rule) =>
      (at === undefined ? rule.at.length === 0 : rule.at.includes(at)) &&
      rule.selectors.includes(selector) &&
      rule.declarations.includes(declaration),
  );
}

// --- The document ---

function testEveryInlineTagCarriesTheNonce(): void {
  for (const out of [shell(), shell({ turnstile: true, script: 'PAGE_SCRIPT();' })]) {
    assert(count(out, '<script') === count(out, '<script nonce="N"'), 'every <script> opens with nonce="N"');
    assert(count(out, '<style') === count(out, '<style nonce="N"'), 'every <style> opens with nonce="N"');
    assert(count(out, '<style') === 1, 'one stylesheet');
  }
  assert(count(shell(), '<script') === 2, 'the detect script and the shell script');
  assert(count(shell({ turnstile: true }), '<script') === 3, 'plus the Turnstile loader when asked');
  console.log('studioShell stamps the nonce on every inline <script> and <style>');
}

function testEmptyNonceThrows(): void {
  let caught: unknown;
  try {
    shell({ nonce: '' });
  } catch (error) {
    caught = error;
  }
  assert(caught instanceof Error, 'an empty nonce throws');
  assert((caught as Error).message === 'studioShell: nonce must be non-empty', 'with the documented message');
  console.log('studioShell rejects an empty nonce');
}

function testDetectScriptRunsBeforeTheStylesheet(): void {
  const out = shell();
  const detectAt = out.indexOf(`<script nonce="N">${PUBLIC_THEME_DETECT_SCRIPT}</script>`);
  assert(detectAt !== -1, 'the detector is in a nonce\'d script of its own');
  assert(detectAt < out.indexOf('<style'), 'the detector runs before the stylesheet');
  assert(detectAt < out.indexOf('fonts.googleapis.com/css2'), 'and before the font stylesheet');
  assert(out.indexOf('<title>') < detectAt, 'right after the title');
  console.log('studioShell runs the theme detector before any stylesheet');
}

function testHeadDeclaresCharsetAndViewport(): void {
  const out = shell();
  const opening = out.slice(out.indexOf('<head>'), out.indexOf('<title>'));
  assert(opening.includes('<meta charset="UTF-8" />'), 'the charset is declared before the first text');
  assert(opening.includes('<meta name="viewport" content="width=device-width, initial-scale=1.0" />'), 'and a phone lays the page out at its own width');
  console.log('studioShell declares the charset and the viewport first');
}

function testTextIsEscaped(): void {
  const raw = '<b>x</b>';
  const escaped = '&lt;b&gt;x&lt;/b&gt;';
  for (const field of ['title', 'eyebrow', 'heading', 'description'] as const) {
    const out = shell({ [field]: raw });
    assert(out.includes(escaped), `${field} is escaped`);
    assert(!out.includes(raw), `no raw markup survives in ${field}`);
  }
  console.log('studioShell escapes the title, eyebrow, heading and description');
}

function testTrustedSlotsAreRaw(): void {
  const out = shell({ headerAction: '<a href="/status">ACTION</a>' });
  assert(out.includes('<a href="/status">ACTION</a>'), 'headerAction is trusted markup');
  assert(out.includes('<form id="crystal-form">BODY</form>'), 'body is trusted markup');
  assert(out.indexOf('ACTION') < out.indexOf('BODY'), 'the header action sits in the page head, before the body');
  console.log('studioShell inserts headerAction and body as markup');
}

function testDocumentOrder(): void {
  const out = shell({ script: 'PAGE_SCRIPT();' });
  assert(out.startsWith('<!doctype html>\n<html lang="zh-Hant">'), 'a zh-Hant document');
  const order = [
    '<body class="studio-page">',
    '<header class="topbar">',
    '<div class="sheet" id="nav-sheet" hidden>',
    '<main id="main" class="studio-main">',
    '<header class="page-head">',
    '<p class="eyebrow">',
    '<h1>',
    '<p class="page-desc">',
    'BODY',
    '<footer class="footer">',
    '<div class="toast-region"></div>',
    '<div id="live-polite" class="sr-only" aria-live="polite"></div>',
    '<div id="live-alert" class="sr-only" role="alert"></div>',
    'PAGE_SCRIPT();',
    '</body>',
  ];
  let previous = -1;
  for (const marker of order) {
    const at = out.indexOf(marker);
    assert(at > previous, `${marker} comes next (found at ${at}, previous ${previous})`);
    previous = at;
  }
  // initThemeControl captures the theme buttons when it runs, so every copy must precede the script.
  const lastButton = out.lastIndexOf('data-theme-choice=');
  assert(lastButton < out.lastIndexOf('<script nonce="N">'), 'every theme button precedes the shell script');
  console.log('studioShell lays out bar, sheet, main, footer, live regions, then the one script');
}

function testShellScript(): void {
  assert(
    SHELL_JS.startsWith(STORAGE_JS + THEME_JS + NAV_JS + FEEDBACK_JS),
    'SHELL_JS opens with the storage, theme, nav and feedback modules',
  );
  assert(
    SHELL_JS.trimEnd().endsWith(
      'var shellStorage = openStorage(window);\ninitThemeControl(window, document, shellStorage);\ninitNavSheet(document);',
    ),
    'then opens the storage, starts the theme control and wires the 選單 sheet',
  );
  new Function(SHELL_JS); // parses as a classic script, or throws a SyntaxError
  const out = shell({ script: 'PAGE_SCRIPT();' });
  assert(out.includes(`<script nonce="N">${SHELL_JS}\nPAGE_SCRIPT();</script>`), 'the page script follows SHELL_JS in the one script');
  assert(shell().includes(`<script nonce="N">${SHELL_JS}\n</script>`), 'with no page script, SHELL_JS runs alone');
  console.log('SHELL_JS joins the client modules and starts the theme control and the sheet; the page script follows it');
}

/** The document from `<body>` on: the markup, without the stylesheet's selectors. */
function bodyOf(html: string): string {
  return html.slice(html.indexOf('<body'));
}

function testNav(): void {
  const out = bodyOf(shell());
  assert(count(out, 'aria-current="page"') === 2, 'two current links: the bar and the sheet');
  assert(count(out, '<a href="/" aria-current="page">回報問題</a>') === 2, 'both on 回報問題, by its bare path');
  assert(count(out, '<nav class="nav" aria-label="工具">') === 1, 'the bar holds nav.nav labelled 工具');

  const targeted = anchorTags(out).filter((tag) => tag.includes('target='));
  assert(targeted.length === 3, `three links open a new tab (found ${targeted.length})`);
  for (const tag of targeted) {
    assert(tag.includes(`href="${PRISM_URL}"`), `only 前往 Prism opens a new tab: ${tag}`);
    assert(tag.includes('target="_blank" rel="noopener"'), `with rel="noopener": ${tag}`);
  }
  assert(count(out, `href="${PRISM_URL}"`) === 3, '前往 Prism: in the bar, the sheet and the footer');

  const local = bodyOf(shell({ origins: { ...DEFAULT_TOOL_ORIGINS, nova: 'http://localhost:18787' } }));
  assert(count(local, 'href="http://localhost:18787/vod"') === 2, 'the nova origin reaches 提交歌回 in the bar and the sheet');
  assert(local.includes('<a class="wordmark" href="http://localhost:18787/">'), 'the wordmark links to Nova /');
  console.log('studioShell renders the nav twice, marks the page current, and opens only Prism in a new tab');
}

function testFooterLinks(): void {
  const out = shell({ page: 'nova-vod' });
  const footer = out.slice(out.indexOf('<footer class="footer">'), out.indexOf('</footer>'));
  assert(footer.includes(FOOTER_TAGLINE), 'the footer carries the tagline');
  assert(footer.includes('<a href="https://crystal.oshi.tw/">回報問題</a>'), "回報問題 is Crystal's / from Nova");
  assert(footer.includes('<a href="https://crystal.oshi.tw/qa">Q&amp;A</a>'), "Q&A is Crystal's /qa from Nova");
  assert(!footer.includes('aria-current'), 'footer links are never marked current');
  const fromCrystal = shell();
  const crystalFooter = fromCrystal.slice(fromCrystal.indexOf('<footer class="footer">'), fromCrystal.indexOf('</footer>'));
  assert(crystalFooter.includes('<a href="/">回報問題</a>'), 'on Crystal the footer uses the bare path');
  console.log('the footer links to Prism, 回報問題 and Q&A by the nav hrefs, never current');
}

function testThemeButtons(): void {
  const out = bodyOf(shell());
  for (const [choice, label] of [
    ['light', '淺色'],
    ['dark', '深色'],
    ['system', '系統'],
  ] as const) {
    assert(
      count(out, `<button type="button" data-theme-choice="${choice}" aria-label="${label}" aria-pressed="false">`) === 2,
      `two ${choice} buttons labelled ${label}, unpressed`,
    );
  }
  assert(count(out, '<div class="seg theme-seg" role="group" aria-label="主題">') === 2, 'each copy is a 主題 group');
  assert(
    out.includes('<button type="button" class="menu-btn" aria-expanded="false" aria-controls="nav-sheet">'),
    'the 選單 button controls the sheet',
  );
  console.log('studioShell renders the three-state theme control twice and the 選單 button');
}

function testTurnstileOnlyWhenAsked(): void {
  const loader = '<script nonce="N" src="https://challenges.cloudflare.com/turnstile/v0/api.js" async defer></script>';
  const out = shell({ turnstile: true });
  assert(out.includes(loader), 'turnstile: true loads api.js with the nonce');
  assert(out.indexOf('<style') < out.indexOf(loader) && out.indexOf(loader) < out.indexOf('</head>'), 'after the stylesheet, in the head');
  assert(!shell({ turnstile: false }).includes('challenges.cloudflare.com'), 'turnstile: false loads nothing');
  assert(!shell().includes('challenges.cloudflare.com'), 'neither does leaving it out');
  console.log('studioShell loads Turnstile only when asked');
}

/** Without a script nothing takes the form over, and Nova and Crystal have no page to send it to. */
function testFormPagesSayTheyNeedJavaScript(): void {
  const note = '<noscript><div class="note tone-warn"><span>這個表單需要 JavaScript 才能送出，請開啟後重新整理。</span></div></noscript>';
  const out = shell({ turnstile: true });
  const main = out.slice(out.indexOf('<main '), out.indexOf('</main>'));
  assert(main.slice(main.indexOf('>') + 1).trimStart().startsWith(note), 'main opens with the Note, which holds no style and no script');
  assert(count(out, '<noscript') === 1, 'there is one');
  assert(!shell({ turnstile: false }).includes('<noscript') && !shell().includes('<noscript'), 'a page without the widget has none');
  console.log('studioShell tells a visitor without JavaScript that a form needs it');
}

function testFooterAndFonts(): void {
  const out = shell();
  assert(out.includes(FOOTER_TAGLINE), 'the tagline');
  assert(
    out.includes(
      '<link href="https://fonts.googleapis.com/css2?family=DM+Sans:opsz,wght@9..40,400..800&amp;family=JetBrains+Mono:wght@400;600&amp;display=swap" rel="stylesheet" />',
    ),
    'DM Sans and JetBrains Mono from Google Fonts, & written as &amp;',
  );
  assert(out.includes('<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />'), 'the font host is preconnected');
  console.log('studioShell loads DM Sans and JetBrains Mono and prints the tagline');
}

/** --glass-pop twice: the solid fill of a surface that floats over text with no blur. */
const DOUBLE_POP = 'background: linear-gradient(var(--glass-pop), var(--glass-pop)), var(--glass-pop)';

/** Each glass surface's fill once its blur is gone: a card's plain --glass-pop, the floating ones' double. */
const SOLID_FILL = {
  '.card': 'background: var(--glass-pop)',
  '.topbar': DOUBLE_POP,
  '.sheet': DOUBLE_POP,
} as const;

function testStylesheetRules(): void {
  const noBlur = '@supports not ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px)))';
  for (const [surface, fill] of Object.entries(SOLID_FILL)) {
    assert(hasRule(surface, 'backdrop-filter: blur(16px) saturate(1.3)'), `${surface} is glass: blur 16, saturate 1.3`);
    assert(hasRule(surface, '-webkit-backdrop-filter: blur(16px) saturate(1.3)'), `${surface} has the -webkit- prefix too`);
    assert(hasRule(surface, fill, noBlur), `${surface} gets its solid fill without backdrop-filter`);
    for (const at of ['@media (max-width: 639px)', '@media (prefers-reduced-transparency: reduce)']) {
      assert(hasRule(surface, 'backdrop-filter: none', at), `${at} drops the ${surface} blur`);
      assert(hasRule(surface, '-webkit-backdrop-filter: none', at), `${at} drops the prefixed ${surface} blur`);
      assert(hasRule(surface, fill, at), `${at} gives ${surface} its solid fill`);
    }
  }
  assert(hasRule('.toast', DOUBLE_POP), 'a toast, never blurred, is solid too');
  assert(hasRule('.mobile-bar', DOUBLE_POP, '@media (max-width: 639px)'), "and so is the phone's bottom bar");
  assert(RULES.some((rule) => rule.at.includes('@media (prefers-reduced-motion: reduce)')), 'motion stops under reduced motion');

  const narrow = '@media (max-width: 859px)';
  assert(
    RULES.some(
      (rule) =>
        rule.at.includes(narrow) &&
        rule.selectors.some((selector) => selector.endsWith('.nav')) &&
        rule.declarations.includes('display: none'),
    ),
    'below 860 px the bar hides its nav',
  );
  assert(hasRule('.menu-btn', 'display: inline-flex', narrow), 'and shows 選單');
  assert(hasRule('.menu-btn', 'display: none'), '選單 is hidden on wide screens');

  assert(hasRule('.btn', 'min-height: 44px'), '.btn is at least 44 px tall');
  assert(hasRule('.btn-primary', 'background: var(--accent-gradient)'), 'the primary button wears the accent gradient');
  const primary = RULES.find((rule) => rule.at.length === 0 && rule.selectors.includes('.btn-primary'))?.declarations ?? [];
  assert(
    primary.indexOf('background-origin: border-box') > primary.indexOf('background: var(--accent-gradient)'),
    'drawn from the edge of its border, which is set after `background`, since that resets it',
  );
  assert(hasRule('.btn-primary', 'color: #fff'), 'with white text');
  assert(
    RULES.some(
      (rule) =>
        rule.at.length === 0 &&
        rule.selectors.some((selector) => selector.endsWith(':focus-visible')) &&
        rule.declarations.includes('box-shadow: var(--focus-ring)'),
    ),
    'focus shows the Prism Studio ring',
  );
  for (const tone of ['ok', 'warn', 'danger', 'info', 'neutral', 'violet', 'teal']) {
    assert(RULES.some((rule) => rule.selectors.includes(`.tone-${tone}`)), `.tone-${tone} is defined`);
  }
  console.log('STUDIO_CSS has the glass fallbacks, the 860 px menu, the 44 px buttons, the focus ring and the seven tones');
}

/**
 * Every form's aside holds a Turnstile widget, a fixed 300 px wide, so `.layout` keeps its 300 px column
 * down to the 959 px stack. On a phone the sticky bar covers the bottom of the screen, so the page scrolls
 * to what it focuses or announces with room for it.
 */
function testAsideKeepsTurnstileWidthAndThePhoneBarIsScrolledClear(): void {
  const columns = RULES.filter(
    (rule) => rule.selectors.some((selector) => /^\.layout(?![\w-])/.test(selector)) && rule.declarations.some((declaration) => declaration.startsWith('grid-template-columns')),
  ).map((rule) => `${rule.at.join(' > ') || 'always'}: ${rule.declarations.filter((declaration) => declaration.startsWith('grid-template-columns')).join('; ')}`);
  assert(
    JSON.stringify(columns) ===
      JSON.stringify([
        'always: grid-template-columns: minmax(0, 1fr) 300px',
        '@media (max-width: 959px): grid-template-columns: minmax(0, 1fr)',
      ]),
    `.layout is 300 px wide in the aside at every width above the 959 px stack (found: ${columns.join(' | ')})`,
  );

  const phone = '@media (max-width: 639px)';
  const declared = RULES.filter((rule) => rule.selectors.includes('html') && rule.at.includes(phone))
    .flatMap((rule) => rule.declarations)
    .find((declaration) => declaration.startsWith('scroll-padding-bottom'));
  assert(declared !== undefined, 'the phone page scrolls with room at the bottom');
  const padding = /^scroll-padding-bottom: calc\((\d+)px \+ env\(safe-area-inset-bottom, 0px\)\)$/.exec(declared ?? '');
  assert(padding !== null, "by a height plus the same safe-area inset that the bar's own padding adds");
  assert(hasRule('.mobile-bar', 'padding: 12px 16px calc(12px + env(safe-area-inset-bottom, 0px))', phone), 'the bar pads itself 12 px and the inset');
  assert(hasRule('.mobile-bar', 'border-top: 1px solid var(--glass-edge)', phone) && hasRule('.btn-primary', 'min-height: 48px'), 'around a 48 px button under a 1 px edge');
  assert(Number(padding?.[1]) >= 1 + 12 + 48 + 12, `and the height clears the whole bar, 73 px (found ${padding?.[1]} px)`);
  console.log("STUDIO_CSS keeps the 300 px aside down to the 959 px stack and scrolls the phone page clear of the bar");
}

/**
 * Every form page has an aside with a Turnstile widget and, on a phone, a bar that carries the submit
 * button, so their rules are the shell's and not each page's own.
 */
function testFormRulesAreShared(): void {
  const phone = '@media (max-width: 639px)';
  assert(hasRule('.aside .btn-primary', 'align-self: stretch'), "the aside's primary button fills its card");
  assert(hasRule('.cf-turnstile', 'min-height: 65px'), 'the Turnstile widget holds its room while it loads');
  assert(hasRule('.mobile-bar > .btn:only-child', 'flex: 1 1 auto'), 'a button alone in the phone bar fills it');
  assert(hasRule('.aside #submit-btn', 'display: none', phone), "on a phone the aside's submit button gives way to the bar's");
  console.log("STUDIO_CSS carries the rules of a form's aside, its Turnstile widget and its phone bar");
}

/**
 * The progress strip's connector runs behind every dot, and a dot's fill can be see-through, so every
 * dot lies on one opaque base and a state only adds its fill on top of it.
 */
function testStripDotsHideTheLine(): void {
  assert(
    hasRule('.steps > li::before', 'background: var(--dot-fill, none), linear-gradient(var(--glass-pop), var(--glass-pop)), var(--canvas)'),
    "every dot lies on --glass-pop over the page's --canvas, which is opaque",
  );
  // A state rule that set the background itself would drop that base.
  const repainted = RULES.filter(
    (rule) =>
      rule.selectors.some((selector) => selector !== '.steps > li::before' && /\.steps\b.*::before$/.test(selector)) &&
      rule.declarations.some((declaration) => declaration.startsWith('background')),
  ).map((rule) => rule.selectors.join(', '));
  assert(repainted.length === 0, `a state adds its fill through --dot-fill alone (found a background on ${repainted.join(' | ')})`);
  for (const [selector, fill] of [
    ['.steps > .step-done::before', 'linear-gradient(var(--tone-ok-bg), var(--tone-ok-bg))'],
    ['.steps > .step-current::before', 'radial-gradient(circle, var(--accent-fg) 0 4px, transparent 4.5px)'],
    ['.receipt .steps > .step-current::before', 'radial-gradient(circle, var(--accent-fg) 0 5px, transparent 5.5px)'],
    // Danger or neutral: whichever tone the step's classes put in the slots.
    ['.steps > .step-stopped::before', 'linear-gradient(var(--tone-bg), var(--tone-bg))'],
  ]) {
    assert(hasRule(selector, `--dot-fill: ${fill}`), `${selector} fills its dot with ${fill}`);
  }
  console.log("STUDIO_CSS keeps the strip's line behind its dots: an opaque base, and each state's fill on it");
}

/** The parts of a submission's receipt that the shell draws: its ok mark, the ID box, the warnings and the actions. */
function testReceiptRules(): void {
  assert(hasRule('.receipt-mark', 'background: var(--tone-ok-bg)') && hasRule('.receipt-mark', 'color: var(--tone-ok-fg)'), 'the ok mark wears the ok tone');
  assert(hasRule('.receipt-mark::before', "content: '✓'"), 'and draws its own check, like a done step');
  assert(hasRule('.receipt-head', 'display: flex'), 'beside the heading');
  assert(hasRule('.receipt-id', 'background: var(--field)') && hasRule('.receipt-id', 'border: 1px solid var(--field-line)'), 'the ID sits in a box');
  assert(hasRule('.receipt-id', 'flex-wrap: wrap'), 'which lets 複製 wrap under it');
  assert(hasRule('.receipt-actions', 'display: flex') && hasRule('.receipt-actions', 'flex-wrap: wrap'), 'the actions are a row that wraps');
  assert(hasRule('.receipt-warnings', 'list-style: none') && hasRule('.receipt-warnings', 'padding: 0'), 'the warnings are a plain list');
  assert(hasRule('.receipt dd > .pill', 'align-self: flex-start'), 'and the 提醒 pill stays beside the first of them');
  // `.card`'s tighter phone gap is as specific as the receipt's own, so the receipt's phone gap has to follow it.
  const phone = '@media (max-width: 639px)';
  const cardGap = RULES.findIndex(
    (rule) => rule.at.includes(phone) && rule.selectors.includes('.card') && rule.declarations.some((declaration) => declaration.startsWith('gap: ')),
  );
  const receiptGap = RULES.findIndex(
    (rule) => rule.at.includes(phone) && rule.selectors.includes('.receipt') && rule.declarations.includes('gap: 18px'),
  );
  assert(receiptGap > cardGap, "on phones the receipt's blocks stand 18px apart, by a rule that follows the card's gap");
  console.log("STUDIO_CSS draws the receipt's ok mark, ID box, warnings and actions");
}

/** Forced colors drop backgrounds and shadows, which are all that mark the current nav link and the selected segment. */
function testSelectedStateInForcedColors(): void {
  const forced = '@media (forced-colors: active)';
  const marked = [
    '.nav a[aria-current="page"]',
    '.sheet nav a[aria-current="page"]',
    '.seg button[aria-pressed="true"]',
    '.seg a[aria-current]:not([aria-current="false"])',
  ];
  for (const selector of marked) {
    assert(hasRule(selector, 'border: 2px solid', forced), `${selector} has a border of its own in forced colors`);
  }
  // The focus ring is an outline there, so the rules that mark these controls must not set one.
  const outlines = RULES.filter((rule) => rule.at.includes(forced) && rule.selectors.some((selector) => marked.includes(selector)))
    .flatMap((rule) => rule.declarations)
    .filter((declaration) => declaration.startsWith('outline'));
  assert(outlines.length === 0, `marking them leaves the focus ring's outline alone (found ${outlines.join('; ')})`);
  console.log('STUDIO_CSS marks the current nav link and the selected segment with a border in forced colors');
}

/** Forced colors keep a fill's alpha and drop its gradient, so what floats over the page needs an opaque fill there. */
function testFloatingSurfacesAreOpaqueInForcedColors(): void {
  const forced = '@media (forced-colors: active)';
  const lastPhoneRule = RULES.map((rule) => rule.at.includes('@media (max-width: 639px)')).lastIndexOf(true);
  for (const surface of ['.topbar', '.sheet', '.toast', '.mobile-bar']) {
    const at = RULES.findIndex(
      (rule) => rule.at.includes(forced) && rule.selectors.includes(surface) && rule.declarations.includes('background: Canvas'),
    );
    assert(at !== -1, `${surface} is opaque in forced colors`);
    // It is as specific as the fills the media blocks give these surfaces, so it has to follow them.
    assert(at > lastPhoneRule, `${surface} gets that fill after the ≤639 px block`);
  }
  console.log('STUDIO_CSS keeps the top bar, the sheet, toasts and the phone bar opaque in forced colors');
}

function testImageAvatarsFillTheirTile(): void {
  // A picture in the tile's place is cropped to it: the picker and the status list show both.
  assert(hasRule('img.avatar', 'object-fit: cover'), 'an avatar picture is cropped to the tile, not squashed into it');
  console.log('STUDIO_CSS crops a picture avatar to its tile');
}

/**
 * `.table-stack` turns a table into blocks on a phone, so that nothing has to scroll sideways. The
 * head goes out of sight but stays for a screen reader, and a row hidden by its attribute stays hidden.
 */
function testStackedTables(): void {
  const phone = '@media (max-width: 639px)';
  const parts = ['', ' > caption', ' > thead', ' > tbody', ' > tfoot', ' tr', ' th', ' td'].map((part) => `.table-stack${part}`);
  for (const selector of parts) {
    assert(hasRule(selector, 'display: block', phone), `${selector} is a block on a phone`);
  }
  // More specific than the 760 px minimum of a scrolling table, which holds up to 759 px.
  assert(hasRule('.table-wrap > .table.table-stack', 'min-width: 0', phone), 'with no minimum width');
  for (const declaration of ['position: absolute', 'width: 1px', 'height: 1px', 'overflow: hidden', 'clip: rect(0, 0, 0, 0)']) {
    assert(hasRule('.table-stack > thead', declaration, phone), `the head is out of sight: ${declaration}`);
  }
  assert(hasRule('.table-stack tr', 'padding: 12px 14px', phone), 'a row pads itself');
  assert(hasRule('.table-stack tr', 'border-bottom: 1px solid var(--line-soft)', phone), 'and draws the line under itself');
  assert(hasRule('.table-stack > tbody > tr:last-child', 'border-bottom: 0', phone), 'but for the last one');
  for (const cell of ['.table-stack th', '.table-stack td']) {
    assert(hasRule(cell, 'padding: 0', phone) && hasRule(cell, 'border-bottom: 0', phone), `${cell} has no padding or line of its own`);
  }

  const stacking = RULES.filter((rule) => rule.selectors.some((selector) => selector.includes('.table-stack')));
  assert(stacking.every((rule) => rule.at.includes(phone)), 'wider than a phone, the table is a table');
  assert(!stacking.some((rule) => rule.declarations.some((declaration) => declaration === 'display: none' || declaration.endsWith('!important'))), 'nothing drops a part or outranks [hidden]');
  assert(hasRule('[hidden]', 'display: none !important'), 'so a hidden row stays hidden');
  console.log('STUDIO_CSS stacks a .table-stack into blocks on a phone');
}

function testTargetsAreAtLeast44px(): void {
  for (const selector of ['.btn', '.menu-btn', '.nav a', '.seg button', '.footer a', '.wordmark', '.page-head > a']) {
    assert(hasRule(selector, 'min-height: 44px'), `${selector} is at least 44 px tall`);
  }
  for (const selector of ['.icon-btn', '.theme-seg button']) {
    assert(hasRule(selector, 'width: 44px') && hasRule(selector, 'height: 44px'), `${selector} is a 44 px square`);
  }
  console.log("the shell's own controls are 44 px targets");
}

function testStylesheetUsesOnlyTokenColours(): void {
  const css = STUDIO_CSS.replace(/\/\*[\s\S]*?\*\//g, '');
  const hexes = css.match(/#[0-9a-fA-F]{3,8}\b/g) ?? [];
  assert(
    hexes.every((hex) => hex === '#fff'),
    `the only literal colour is #fff on the accent gradient (found ${hexes.join(', ')})`,
  );
  assert(!/\b(rgba?|hsla?)\(/.test(css), 'no rgb()/hsl() literals: colours come from the tokens');
  console.log('STUDIO_CSS takes every colour from the tokens, #fff on the gradient aside');
}

try {
  testEveryInlineTagCarriesTheNonce();
  testEmptyNonceThrows();
  testDetectScriptRunsBeforeTheStylesheet();
  testHeadDeclaresCharsetAndViewport();
  testTextIsEscaped();
  testTrustedSlotsAreRaw();
  testDocumentOrder();
  testShellScript();
  testNav();
  testFooterLinks();
  testThemeButtons();
  testTurnstileOnlyWhenAsked();
  testFormPagesSayTheyNeedJavaScript();
  testFooterAndFonts();
  testStylesheetRules();
  testAsideKeepsTurnstileWidthAndThePhoneBarIsScrolledClear();
  testFormRulesAreShared();
  testStripDotsHideTheLine();
  testReceiptRules();
  testSelectedStateInForcedColors();
  testFloatingSurfacesAreOpaqueInForcedColors();
  testImageAvatarsFillTheirTile();
  testStackedTables();
  testTargetsAreAtLeast44px();
  testStylesheetUsesOnlyTokenColours();
  console.log('studio-shell.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
