import * as assert from 'node:assert/strict';

import { DEFAULT_TOOL_ORIGINS, PRISM_URL } from '../../shared/web/tool-nav';
import { renderFormPage } from './form-page';
import { TICKET_FIELD_LIMITS } from './validate';

function test(name: string, fn: () => void): void {
  try {
    fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

const NONCE = 'test-nonce-value';
const DISCORD_URL = 'https://discord.gg/bUYva8q7Jr';
const html = renderFormPage('test-site-key', NONCE, DEFAULT_TOOL_ORIGINS);

/** The document from `<body>` on: the markup and the script, without the stylesheet's selectors. */
const body = html.slice(html.indexOf('<body'));

function attrOf(id: string): string {
  return html.match(new RegExp(`<[a-z]+[^>]*\\bid="${id}"[^>]*>`))?.[0] ?? '';
}

/** Every opening tag of `<tag …>` in the document. */
function tagsOf(tag: string): string[] {
  return html.match(new RegExp(`<${tag}(?:\\s[^>]*)?>`, 'g')) ?? [];
}

function count(text: string, needle: string): number {
  return text.split(needle).length - 1;
}

interface CssRule {
  selectors: string[];
  /** `property: value`, whitespace collapsed. */
  declarations: string[];
  /** The `@media`/`@supports` around the rule, outermost first; empty for a rule that always applies. */
  at: string[];
}

/** A small reader for the page's stylesheet: its plain rules, each with the at-rules it sits in. */
function cssRules(css: string, at: string[] = []): CssRule[] {
  const source = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: CssRule[] = [];
  let from = 0;
  while (from < source.length) {
    const open = source.indexOf('{', from);
    if (open === -1) break;
    let depth = 1;
    let close = open + 1;
    while (close < source.length && depth > 0) {
      if (source[close] === '{') depth += 1;
      if (source[close] === '}') depth -= 1;
      close += 1;
    }
    const prelude = source.slice(from, open).replace(/\s+/g, ' ').trim();
    const inner = source.slice(open + 1, close - 1);
    if (/^@(?:media|supports)\b/.test(prelude)) {
      rules.push(...cssRules(inner, [...at, prelude]));
    } else if (!prelude.startsWith('@')) {
      rules.push({
        selectors: prelude.split(',').map((selector) => selector.trim()),
        declarations: inner
          .split(';')
          .map((declaration) => declaration.replace(/\s+/g, ' ').trim())
          .filter((declaration) => declaration !== ''),
        at,
      });
    }
    from = close;
  }
  return rules;
}

test('the page is one Prism Studio document with the page head the brief names', () => {
  assert.ok(html.startsWith('<!doctype html>'), 'a complete document');
  assert.ok(html.includes('<title>Prism Crystal — 回報 / 建議</title>'), 'the title stays as it was');
  assert.ok(html.includes('<p class="eyebrow">Crystal · 回報</p>'), 'the eyebrow');
  assert.ok(html.includes('<h1>回報與建議</h1>'), 'the heading');
  assert.ok(html.includes('回報問題或建議新功能，幫助我們讓 Prism 更好'), 'the description');
  assert.ok(!html.includes('prism-hero'), 'no hero of the old shell');
  assert.ok(!html.includes('prism-shell'), 'nor its glass shell');
});

test('回報問題 is the current page, in the bar and in the sheet', () => {
  assert.equal(count(body, 'aria-current="page"'), 2, 'two current links');
  assert.equal(count(body, '<a href="/" aria-current="page">回報問題</a>'), 2, 'both on 回報問題');
});

test('the nav takes its other tools from the origins the page is given', () => {
  const local = renderFormPage('k', NONCE, {
    nova: 'http://localhost:8787',
    crystal: 'http://localhost:8788',
    aurora: 'http://localhost:5173',
  });
  assert.ok(local.includes('href="http://localhost:8787/vod"'), 'Nova by the origin it was given');
  assert.ok(local.includes('href="http://localhost:5173/"'), 'Aurora too');
  assert.ok(local.includes('<a href="/qa">Q&amp;A</a>'), 'while Crystal’s own pages stay bare paths');
});

test('form keeps every element the page script depends on', () => {
  for (const id of [
    'crystal-form',
    'title',
    'body',
    'nickname',
    'contact',
    'contact-wrapper',
    'public-toggle',
    'submit-btn',
    'submit-btn-mobile',
    'form-alert',
    'form-alert-text',
    'similar-panel',
    'similar-list',
    'similar-count',
    'similar-dismiss',
  ]) {
    assert.ok(attrOf(id) !== '', `element #${id} must exist`);
  }
  assert.ok(attrOf('title').includes('required'), 'title stays required');
  assert.ok(attrOf('body').includes('required'), 'body stays required');
  assert.ok(!html.includes('id="result"'), 'the old result box is gone');
});

test('form keeps the server-side field limits on the inputs', () => {
  assert.ok(attrOf('title').includes(`maxlength="${TICKET_FIELD_LIMITS.title}"`), 'title maxlength');
  assert.ok(attrOf('body').includes(`maxlength="${TICKET_FIELD_LIMITS.body}"`), 'body maxlength');
  assert.ok(attrOf('nickname').includes(`maxlength="${TICKET_FIELD_LIMITS.nickname}"`), 'nickname maxlength');
  assert.ok(attrOf('contact').includes(`maxlength="${TICKET_FIELD_LIMITS.contact}"`), 'contact maxlength');
});

test('the form never posts its fields natively: post, novalidate, no browser restore', () => {
  const form = attrOf('crystal-form');
  assert.ok(/\bclass="layout"/.test(form), 'the form is the two-column layout');
  assert.ok(/\bmethod="post"/.test(form), 'a native submission is a POST, so no field can land in a URL');
  assert.ok(/\bnovalidate\b/.test(form), 'the page reports required and length problems itself');
  assert.ok(/\bautocomplete="off"/.test(form), 'the browser does not restore values under the draft');
});

test('every control carries the name its draft is saved under', () => {
  const named = (id: string, name: string): void => {
    assert.ok(attrOf(id).includes(`name="${name}"`), `#${id} is named ${name}`);
  };
  named('title', 'title');
  named('body', 'body');
  named('nickname', 'nickname');
  named('contact', 'contact');
  named('public-toggle', 'public-toggle');
  assert.equal(tagsOf('input').filter((tag) => tag.includes('name="type"')).length, 4, 'the four type tiles share one name');
});

test('type selector is a fieldset of four radio tiles with Bug selected', () => {
  assert.ok(/<fieldset\b[^>]*\bclass="[^"]*\btype-tiles\b[^"]*"/.test(html), 'a fieldset.type-tiles');
  assert.ok(/<legend>類型 <span aria-hidden="true">\*<\/span><\/legend>/.test(html), 'with the legend 類型');
  const radios = tagsOf('input').filter((tag) => tag.includes('type="radio"'));
  assert.equal(radios.length, 4, 'four radio tiles');
  for (const type of ['bug', 'feat', 'ui', 'other']) {
    const radio = radios.find((tag) => tag.includes(`value="${type}"`)) ?? '';
    assert.ok(radio.includes('name="type"'), `${type} is in the type group`);
    assert.equal(/\bchecked\b/.test(radio), type === 'bug', `${type} is ${type === 'bug' ? '' : 'not '}the checked tile`);
  }
  for (const label of ['Bug 回報', '功能建議', 'UI 問題', '其他']) {
    assert.ok(html.includes(`>${label}<`), `the tile ${label}`);
  }
});

test('reply mode is a Segmented of two buttons driving the hidden public toggle', () => {
  assert.ok(/<div class="seg"[^>]*>\s*<button[^>]*data-reply="public"/.test(html), 'a .seg holding the two buttons');
  const publicBtn = html.match(/<button[^>]*data-reply="public"[^>]*>/)?.[0] ?? '';
  const privateBtn = html.match(/<button[^>]*data-reply="private"[^>]*>/)?.[0] ?? '';
  assert.ok(publicBtn.includes('type="button"') && publicBtn.includes('aria-pressed="true"'), 'public reply is the default');
  assert.ok(privateBtn.includes('type="button"') && privateBtn.includes('aria-pressed="false"'), 'private reply starts unpressed');
  assert.ok(html.includes('公開在 Q&amp;A</button>') && html.includes('私下回覆</button>'), 'the two labels');
  const toggle = attrOf('public-toggle');
  assert.ok(toggle.includes('type="checkbox"') && /\bchecked\b/.test(toggle), 'hidden checkbox stays checked by default');
  assert.ok(toggle.includes('class="sr-only"') && toggle.includes('aria-hidden="true"'), 'and hidden from view and from assistive tech');
  assert.ok(/\bhidden\b/.test(attrOf('contact-wrapper')), 'contact field starts hidden');
  assert.ok(!/\brequired\b/.test(attrOf('contact')), 'and is required only once 私下回覆 is chosen');
});

test('the Notes of the form start hidden in their tone', () => {
  const similar = attrOf('similar-panel');
  assert.ok(similar.includes('class="note tone-info"') && /\bhidden\b/.test(similar), 'similar reports: an info Note');
  const alert = attrOf('form-alert');
  assert.ok(alert.includes('class="note tone-danger"') && /\bhidden\b/.test(alert), 'refusals: a danger Note');
  assert.ok(html.includes('類似的既有回報'), 'headed 類似的既有回報');
  assert.ok(attrOf('similar-dismiss').includes('type="button"'), '隱藏 never submits');
});

test('the similar-report rows and links are 44 px targets at every width', () => {
  const rules = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].flatMap((style) => cssRules(style[1] ?? ''));
  for (const selector of ['#similar-list li', '#similar-list a']) {
    const named = rules.filter((rule) => rule.selectors.includes(selector));
    const heights = named.flatMap((rule) =>
      rule.declarations
        .filter((declaration) => declaration.startsWith('min-height:'))
        .map((declaration) => ({ where: rule.at.join(' > ') || 'always', value: declaration.slice('min-height:'.length).trim() })),
    );
    const found = heights.map((height) => `${height.where}: ${height.value}`).join(' | ') || 'none';
    assert.ok(
      named.some((rule) => rule.at.length === 0 && rule.declarations.includes('min-height: 44px')),
      `${selector}: a rule outside every media query gives min-height: 44px (found ${found})`,
    );
    for (const height of heights) {
      const px = /^(\d+(?:\.\d+)?)px$/.exec(height.value);
      assert.ok(px !== null && Number(px[1]) >= 44, `${selector}: no rule sets it lower than 44px (${height.where}: min-height: ${height.value})`);
    }
  }
});

test('the aside and phone-bar rules of the form reach the page from the shell alone, once each', () => {
  const rules = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].flatMap((style) => cssRules(style[1] ?? ''));
  for (const selector of ['.aside .btn-primary', '.cf-turnstile', '.mobile-bar > .btn:only-child', '.aside #submit-btn']) {
    const declared = rules.filter((rule) => rule.selectors.includes(selector)).length;
    assert.equal(declared, 1, `${selector} is declared once`);
  }
  assert.ok(!rules.some((rule) => rule.selectors.includes('.mobile-bar .btn-primary')), 'and the page no longer widens the bar button itself');
});

test('the focused type tile keeps an outline for forced colors, which drop its box-shadow ring', () => {
  const rules = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].flatMap((style) => cssRules(style[1] ?? ''));
  for (const selector of ['.type-tile > input:focus-visible + .type-face', '.type-tile > input:checked:focus-visible + .type-face']) {
    const declarations = rules
      .filter((rule) => rule.at.length === 0 && rule.selectors.includes(selector))
      .flatMap((rule) => rule.declarations);
    for (const declaration of ['outline: 2px solid transparent', 'outline-offset: 2px']) {
      assert.ok(declarations.includes(declaration), `${selector}: ${declaration} (found ${declarations.join('; ') || 'no rule'})`);
    }
  }
});

test('the checked type tile has a thicker border in forced colors, which drop its tint and inset ring', () => {
  const rules = [...html.matchAll(/<style(?:\s[^>]*)?>([\s\S]*?)<\/style>/g)].flatMap((style) => cssRules(style[1] ?? ''));
  const declarations = rules
    .filter((rule) => rule.at.includes('@media (forced-colors: active)') && rule.selectors.includes('.type-tile > input:checked + .type-face'))
    .flatMap((rule) => rule.declarations);
  assert.deepEqual(declarations, ['border-width: 3px']);
});

test('Turnstile widget receives the site key and the submit labels survive', () => {
  assert.ok(html.includes('class="cf-turnstile" data-sitekey="test-site-key"'), 'turnstile site key');
  assert.ok(html.includes('src="https://challenges.cloudflare.com/turnstile/v0/api.js"'), 'the widget script is loaded');
  assert.ok(html.includes('送出回報'), 'submit label');
  assert.ok(/<button[^>]*\bid="submit-btn"[^>]*\bclass="btn btn-primary"|<button[^>]*\bclass="btn btn-primary"[^>]*\bid="submit-btn"/.test(html), 'the primary button');
  assert.ok(html.includes('discord.gg/bUYva8q7Jr'), 'the Discord tip stays');
});

test('the site key is escaped into its attribute', () => {
  const hostile = renderFormPage('a"><b>x', NONCE, DEFAULT_TOOL_ORIGINS);
  assert.ok(hostile.includes('data-sitekey="a&quot;&gt;&lt;b&gt;x"'), 'escaped');
  assert.ok(!hostile.includes('<b>x'), 'no markup got through');
});

test('the phone bar carries a second submit button for the same form', () => {
  const bar = html.match(/<div class="mobile-bar">[\s\S]*?<\/div>/)?.[0] ?? '';
  assert.ok(bar !== '', 'a .mobile-bar');
  const button = bar.match(/<button[^>]*>/)?.[0] ?? '';
  assert.ok(button.includes('type="submit"') && button.includes('form="crystal-form"'), 'a submit button of the form');
  assert.ok(button.includes('class="btn btn-primary"') && bar.includes('送出回報'), 'the primary button, labelled 送出回報');
  assert.equal(tagsOf('button').filter((tag) => tag.includes('type="submit"')).length, 2, 'and the page has just the two');
});

test('only links that leave the tool family open a new tab: 前往 Prism three times, and Discord', () => {
  assert.equal(count(body, 'target='), 4, 'four targets in the whole page');
  const targeted = tagsOf('a').filter((tag) => tag.includes('target='));
  assert.equal(targeted.length, 4, 'all on links');
  const hrefs = targeted.map((tag) => tag.match(/href="([^"]*)"/)?.[1]).sort();
  assert.deepEqual(hrefs, [DISCORD_URL, PRISM_URL, PRISM_URL, PRISM_URL].sort(), 'the three 前往 Prism links and the Discord tip');
  for (const tag of targeted) {
    assert.ok(tag.includes('target="_blank" rel="noopener"'), `each with rel="noopener": ${tag}`);
  }
});

test('the script draws nothing from markup: no innerHTML, no document.write', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write/.test(html), 'text reaches the page as text');
});

test('the page script starts the draft under its own key, without 聯絡方式', () => {
  assert.ok(html.includes('function initFormDraft('), 'the drafts module is in the page');
  assert.ok(html.includes('crystal:draft:report'), 'the key');
  assert.ok(/skip:\s*\['contact'\]/.test(html), '聯絡方式 is left out');
});

test('every inline script/style tag carries the given nonce', () => {
  const inlineTags = html.match(/<(?:script|style)(?:\s[^>]*)?>/g) ?? [];
  assert.ok(inlineTags.length >= 3, `the page still ships its inline tags (found ${inlineTags.length})`);
  for (const tag of inlineTags) {
    assert.ok(tag.includes(`nonce="${NONCE}"`), `inline tag carries the nonce — ${tag.slice(0, 60)}`);
  }
  assert.ok(!/ on[a-z]+="/.test(html), 'no inline event-handler attribute survives');
});

console.log('\nAll form-page tests passed.');
