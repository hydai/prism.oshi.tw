import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import AuroraAppView from '../src/components/AuroraAppView';
import { AURORA_TOOL_ORIGINS } from '../src/lib/origins';
import { FOOTER_TAGLINE, PRISM_URL, navLinks } from '../../shared/web/tool-nav';

// The view only reads its controllers while it renders, so plain stubs are enough to look at the page it draws.
const noop = () => {};
const MIZUKI = { slug: 'mizuki', display_name: 'Mizuki', avatar_url: '' };
const NO_EDITOR = { songs: [], selectedIndex: null, fillingIndex: null, bulkFillStatus: null };

interface Page {
  videoId?: string | null;
  urlError?: string;
  streamers?: Array<typeof MIZUKI>;
  selected?: string;
}

function render({ videoId = null, urlError = '', streamers = [MIZUKI], selected = 'mizuki' }: Page = {}) {
  const markup = renderToStaticMarkup(createElement(AuroraAppView, {
    streamer: { options: streamers, selected, onChange: noop },
    video: { url: '', id: videoId, error: urlError, onUrlChange: noop, onLoad: () => false },
    player: { ref: { current: null }, isPlaying: false, currentTime: 0, onStateChange: noop, onTogglePlay: noop, onSeekBackward: noop, onSeekForward: noop },
    editor: NO_EDITOR,
    shortcuts: { visible: false, onToggle: noop },
    dialogs: { active: null, open: noop, close: noop },
    submission: { status: null, submitting: false, isOpen: false },
    currentList: { load: noop, loading: false, message: null },
  } as never));
  const document = new Window().document;
  document.body.innerHTML = markup;
  return { markup, body: document.body as unknown as HTMLElement };
}

/** `tag.class#id`, to compare the shape of the page with the shell's. */
const outline = (element: Element) =>
  [element.tagName.toLowerCase(), ...Array.from(element.classList, (name) => `.${name}`), element.id && `#${element.id}`].join('');
const shape = (elements: Iterable<Element>) => Array.from(elements, outline);
const find = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  assert.ok(found, `the page has ${selector}`);
  return found;
};
const links = (root: ParentNode, selector: string) =>
  Array.from(root.querySelectorAll(selector), (anchor) => [anchor.textContent, anchor.getAttribute('href'), anchor.getAttribute('target')]);

// The view is the page itself: what it returns are the flex items of <body class="studio-page">.
function testShellShape() {
  const { body } = render();
  assert.deepEqual(shape(body.children), ['header.topbar', 'div.sheet#nav-sheet', 'main.studio-main#main', 'footer.footer']);
  assert.deepEqual(shape(find(body, 'header.topbar > div.topbar-inner').children), ['a.wordmark', 'nav.nav', 'div', 'button.menu-btn']);
  assert.deepEqual(shape(find(body, '.topbar-inner > div').children), ['div.seg.theme-seg', 'a.btn.btn-ghost']);
  assert.deepEqual(shape(find(body, '#nav-sheet').children), ['nav', 'div.seg.theme-seg', 'a.btn.btn-ghost']);
}

function testNavLinks() {
  const { body } = render();
  const expected = navLinks('aurora', AURORA_TOOL_ORIGINS).map((link) => [link.label, link.href, link.current ? 'page' : null]);
  assert.equal(expected.length, 6);
  assert.deepEqual(expected[1], ['提交歌回', 'https://nova.oshi.tw/vod', null]);
  assert.deepEqual(expected[5], ['Aurora 編輯器', '/', 'page']);

  const navs = Array.from(body.querySelectorAll('nav[aria-label="工具"]'));
  assert.equal(navs.length, 2, 'the bar and the 選單 sheet each have the nav');
  for (const nav of navs) {
    const anchors = Array.from(nav.querySelectorAll('a'));
    assert.deepEqual(anchors.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('aria-current')]), expected);
    assert.ok(anchors.every((a) => !a.hasAttribute('target')), 'every nav link navigates in the same tab');
  }

  const wordmark = find(body, 'a.wordmark');
  assert.equal(wordmark.textContent, 'Prism 投稿');
  assert.equal(wordmark.getAttribute('href'), 'https://nova.oshi.tw/', "the wordmark links to the first nav link's page");
  assert.equal(wordmark.getAttribute('target'), null);
  assert.ok(wordmark.querySelector('span > svg'), 'the sparkle tile');

  const prism = Array.from(body.querySelectorAll('header.topbar a.btn, #nav-sheet a.btn'));
  assert.deepEqual(prism.map((a) => [a.textContent, a.getAttribute('href'), a.getAttribute('target'), a.getAttribute('rel')]), [
    ['前往 Prism', PRISM_URL, '_blank', 'noopener'],
    ['前往 Prism', PRISM_URL, '_blank', 'noopener'],
  ]);
}

function testSheetStartsClosed() {
  const { body } = render();
  const menu = find(body, 'button.menu-btn');
  assert.deepEqual(
    [menu.getAttribute('type'), menu.getAttribute('aria-expanded'), menu.getAttribute('aria-controls'), menu.textContent],
    ['button', 'false', 'nav-sheet', '選單'],
  );
  assert.equal(find(body, '#nav-sheet').hasAttribute('hidden'), true);
  const themes = Array.from(body.querySelectorAll('[role="group"][aria-label="主題"]'), (group) => group.querySelectorAll('button').length);
  assert.deepEqual(themes, [3, 3], 'the theme control is in the bar and in the sheet');
}

function testFooter() {
  const { body } = render();
  const footer = find(body, 'footer.footer');
  assert.deepEqual(shape(footer.children), ['p', 'div']);
  assert.equal(find(footer, ':scope > p').textContent, FOOTER_TAGLINE);
  assert.ok(footer.textContent?.includes('Prism — 為你喜愛的 VTuber 打造歌單頁面'));
  assert.deepEqual(links(footer, ':scope > div > a'), [
    ['前往 Prism', PRISM_URL, '_blank'],
    ['回報問題', 'https://crystal.oshi.tw/', null],
    ['Q&A', 'https://crystal.oshi.tw/qa', null],
  ]);
}

function testNoOldBrand() {
  for (const page of [render(), render({ videoId: 'x' })]) {
    assert.ok(!page.markup.includes('from-purple-500'), 'no purple gradient title');
    assert.ok(!page.markup.includes('to-teal-400'), 'no teal end of it');
  }
}

function testLandingHead() {
  const { body } = render();
  assert.equal(body.querySelectorAll('h1').length, 1);
  assert.deepEqual(
    Array.from(find(body, 'main > header.page-head > div').children, (child) => [outline(child), child.textContent]),
    [['p.eyebrow', 'Aurora'], ['h1', '時間戳編輯器'], ['p.page-desc', '社群時間戳工具 — 為歌枠直播建立結構化的時間戳列表']],
  );
  assert.ok(!body.querySelector('select'), 'the landing has no picker');
  assert.ok(!body.textContent?.includes('在 Prism 中查看'), 'nor the link to the VTuber');
}

function testLandingField() {
  const { body } = render();
  const card = find(body, 'main > div.card');
  const input = find<HTMLInputElement>(card, '[data-testid="vod-url-input"]');
  assert.equal(find(card, `label[for="${input.id}"]`).textContent, '貼上 YouTube 歌枠網址', 'the label is seen');
  assert.ok(input.classList.contains('input'));
  assert.equal(input.getAttribute('placeholder'), '貼上 YouTube 歌枠網址...');
  assert.equal(input.getAttribute('aria-label'), null, 'the label names the field');
  assert.equal(input.getAttribute('type'), null, 'a bare ID or an address without https stays typeable');
  assert.equal(input.getAttribute('aria-invalid'), null);
  assert.equal(input.getAttribute('aria-describedby'), null);
  assert.ok(!card.querySelector('[data-testid="url-error"]'));
  const load = find(card, '[data-testid="load-video-button"]');
  assert.deepEqual([load.textContent, load.getAttribute('type')], ['載入', 'button']);
  assert.ok(load.classList.contains('btn') && load.classList.contains('btn-primary'));
}

function testRefusedAddress() {
  const { body } = render({ urlError: '請輸入有效的 YouTube 網址' });
  const input = find(body, '[data-testid="vod-url-input"]');
  const message = find(body, '[data-testid="url-error"]');
  assert.deepEqual(
    [message.tagName, message.className, message.getAttribute('role'), message.textContent],
    ['P', 'field-error', 'alert', '請輸入有效的 YouTube 網址'],
  );
  assert.equal(input.getAttribute('aria-invalid'), 'true');
  assert.ok(message.id);
  assert.equal(input.getAttribute('aria-describedby'), message.id);
}

// Until the workspace gets a head of its own, it has a plain page head with the picker and the link to the VTuber.
function testWorkspaceHead() {
  const { body } = render({ videoId: 'x' });
  assert.equal(body.querySelectorAll('h1').length, 1);
  const head = find(body, 'main > header.page-head');
  assert.equal(find(head, 'h1').textContent, '時間戳編輯器');
  assert.equal(find(head, '.eyebrow').textContent, 'Aurora');
  assert.ok(!head.querySelector('.page-desc'));
  const picker = find<HTMLSelectElement>(head, 'select[aria-label="選擇 VTuber"]');
  assert.ok(picker.classList.contains('input'));
  assert.deepEqual(Array.from(picker.options, (option) => option.textContent), ['選擇 VTuber...', 'Mizuki']);
  assert.deepEqual(links(head, 'a'), [['在 Prism 中查看', 'https://prism.oshi.tw/mizuki', '_blank']]);
  assert.ok(find(head, 'a').classList.contains('btn') && find(head, 'a').classList.contains('btn-ghost'));
  assert.equal(find(head, 'a').getAttribute('rel'), 'noopener noreferrer');
  assert.ok(find(body, 'main > header.page-head + [data-testid="aurora-workspace"]'), 'the workspace is below the head');

  assert.deepEqual(links(find(render({ videoId: 'x', selected: '' }).body, 'main > header.page-head'), 'a'), [], 'no link before a VTuber is chosen');
  assert.ok(!render({ videoId: 'x', streamers: [], selected: '' }).body.querySelector('select'), 'no picker without the list');
}

testShellShape();
testNavLinks();
testSheetStartsClosed();
testFooter();
testNoOldBrand();
testLandingHead();
testLandingField();
testRefusedAddress();
testWorkspaceHead();
console.log("✓ Aurora draws the shell's bar, sheet, page head and footer, and the landing's field");
