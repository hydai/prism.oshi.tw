import assert from 'node:assert/strict';
import { createElement, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import WorkspaceHead from '../src/components/WorkspaceHead';

// The head of the workspace: whose archive, which video, what is known of it, whether the list is safe, and 提交到 Nova;
// and, when 換一部影片 would lose the list, the question under it.

type HeadProps = ComponentProps<typeof WorkspaceHead>;
const noop = () => {};
const VTUBERS = [
  { slug: 'seki', display_name: '汐Seki', avatar_url: '' },
  { slug: 'mizuki', display_name: ' 𠮷野 Mizuki', avatar_url: '' },
];
const chosen = { options: VTUBERS, failed: false, selected: 'seki', onChange: noop };
const DEFAULTS: HeadProps = {
  streamer: chosen,
  videoId: 'lq82_VSEUGo',
  videoTitle: '【歌回】一人分飾兩角的情歌對唱｜汐Seki',
  videoDate: null,
  archived: 'archived',
  saveFailed: false,
  hasSongs: true,
  submitting: false,
  confirm: { question: null, ask: async () => false, answer: noop },
  onLeaveVideo: noop,
  onSubmit: noop,
};
function render(props: Partial<HeadProps> = {}): HTMLElement {
  const document = new Window().document;
  document.body.innerHTML = renderToStaticMarkup(createElement(WorkspaceHead, { ...DEFAULTS, ...props }));
  return document.body as unknown as HTMLElement;
}
const find = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  assert.ok(found, `the head has ${selector}`);
  return found;
};
const title = (head: ParentNode) => find(head, 'h1').textContent;
/** The line under the title, as it reads. */
const line = (head: ParentNode) => find(head, 'h1 + p').textContent;

function testPicker() {
  const head = render();
  const picker = find<HTMLSelectElement>(head, 'select[aria-label="選擇 VTuber"]');
  assert.deepEqual(Array.from(picker.options, (option) => [option.value, option.textContent]), [
    ['', '選擇 VTuber...'],
    ['seki', '汐Seki'],
    ['mizuki', ' 𠮷野 Mizuki'],
  ]);
  assert.equal(picker.value, 'seki');
  // The tile repeats the name's first character, so it is no news to a screen reader.
  const avatar = find(head, '.avatar');
  assert.deepEqual([avatar.textContent, avatar.getAttribute('aria-hidden')], ['汐', 'true']);
  assert.equal(find(render({ streamer: { ...chosen, selected: 'mizuki' } }), '.avatar').textContent, '𠮷', 'a whole character, not half of one');

  const none = render({ streamer: { ...chosen, selected: '' }, archived: 'none' });
  assert.equal(find<HTMLSelectElement>(none, 'select').value, '');
  assert.ok(!none.querySelector('.avatar'), 'no tile while no one is chosen');
  assert.ok(!render({ streamer: { ...chosen, options: [], selected: '' }, archived: 'none' }).querySelector('select'), 'and no picker without a list');
}

function testTitle() {
  assert.equal(title(render()), '【歌回】一人分飾兩角的情歌對唱｜汐Seki');
  assert.equal(title(render({ videoTitle: null })), '時間戳編輯器');
  // A title is somebody else's text.
  const hostile = render({ videoTitle: '<img src=x onerror=alert(1)>', videoDate: '<b>2026</b>' });
  assert.equal(title(hostile), '<img src=x onerror=alert(1)>');
  assert.ok(!hostile.querySelector('img, b'));
}

function testLine() {
  const unchosen = { ...chosen, selected: '' };
  for (const [what, props, expected] of [
    ['archived', {}, 'lq82_VSEUGo · 已收錄 · 在 Prism 中查看 · 換一部影片'],
    ['not archived', { archived: 'not-archived' }, 'lq82_VSEUGo · 尚未收錄 · 在 Prism 中查看 · 換一部影片'],
    ['with a date', { videoDate: '2026-01-12' }, 'lq82_VSEUGo · 2026-01-12 · 已收錄 · 在 Prism 中查看 · 換一部影片'],
    ['no answer yet', { archived: 'asking' }, 'lq82_VSEUGo · 在 Prism 中查看 · 換一部影片'],
    ['no answer at all', { archived: 'failed' }, 'lq82_VSEUGo · 在 Prism 中查看 · 換一部影片'],
    ['no VTuber chosen', { archived: 'none', streamer: unchosen }, 'lq82_VSEUGo · 請先選擇 VTuber · 換一部影片'],
    ['the VTubers still loading', { archived: 'none', streamer: { ...unchosen, options: [] } }, 'lq82_VSEUGo · 換一部影片'],
    ['the VTubers not to be had', { archived: 'none', streamer: { ...unchosen, options: [], failed: true } }, 'lq82_VSEUGo · 無法載入 VTuber 名單，請重新整理 · 換一部影片'],
  ] as Array<[string, Partial<HeadProps>, string]>) {
    assert.equal(line(render(props)), expected, what);
  }

  const head = render();
  assert.equal(find(head, 'h1 + p > .mono').textContent, 'lq82_VSEUGo');
  const link = find(head, 'h1 + p a');
  assert.deepEqual(
    [link.textContent, link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')],
    ['在 Prism 中查看', 'https://prism.oshi.tw/seki', '_blank', 'noopener noreferrer'],
  );
  const leave = find(head, 'h1 + p button');
  assert.deepEqual([leave.textContent, leave.getAttribute('type')], ['換一部影片', 'button']);
  assert.equal(leave.className, link.className, 'the button looks like the link beside it');
}

function testQuestion() {
  assert.ok(!render().querySelector('[role="alertdialog"]'));
  const open = (place: 'songs' | 'video') => render({
    confirm: { ...DEFAULTS.confirm, question: { id: 1, place, message: '要換嗎？', confirmLabel: '換影片', cancelLabel: '取消' } },
  });
  const question = find(open('video'), 'h1 + p + .confirm-pop[role="alertdialog"]');
  assert.deepEqual(Array.from(question.querySelectorAll('p, button'), (part) => part.textContent), ['要換嗎？', '取消', '換影片'], 'under the line that asks');
  assert.ok(!open('songs').querySelector('[role="alertdialog"]'), 'and only what was asked here');
  // Centred beside a line that has grown, the VTuber and 提交到 Nova would jump down.
  assert.ok(question.closest('header')!.classList.contains('items-start'), 'what stands beside the line keeps its place');
  assert.ok(find(open('songs'), 'h1').closest('header')!.classList.contains('items-center'));
}

function testSaved() {
  // One region for both texts, there before either changes, so that a screen reader hears the change.
  const region = '[aria-live="polite"]';
  const saved = render();
  assert.equal(find(saved, region).textContent, '已自動存在這個瀏覽器');
  assert.ok(!saved.querySelector('.note'));
  const refused = render({ saveFailed: true });
  assert.equal(find(refused, region).textContent, '這個瀏覽器無法自動保存，離開前請先匯出文字。');
  assert.equal(find(refused, `${region} > .note.tone-warn`).textContent, '這個瀏覽器無法自動保存，離開前請先匯出文字。');
  for (const head of [saved, refused]) assert.equal(head.querySelectorAll('[aria-live], [role="status"], [role="alert"]').length, 1);
}

function testSubmit() {
  const submit = (props: Partial<HeadProps> = {}) => find<HTMLButtonElement>(render(props), 'button.btn.btn-primary[data-testid="submit-to-nova-button"]');
  const button = submit();
  assert.deepEqual([button.textContent, button.getAttribute('type'), button.title], ['提交到 Nova', 'button', '提交到 Nova']);
  assert.ok(button.querySelector('svg.lucide-send'));
  assert.equal(button.disabled, false);

  // Disabled it says what is missing, one thing at a time.
  const noOne: Partial<HeadProps> = { streamer: { ...chosen, selected: '' }, archived: 'none' };
  for (const [props, missing] of [
    [noOne, '請先選擇 VTuber'],
    [{ hasSongs: false }, '請先新增歌曲'],
    [{ ...noOne, hasSongs: false }, '請先選擇 VTuber'],
  ] as Array<[Partial<HeadProps>, string]>) {
    const refused = submit(props);
    assert.deepEqual([refused.disabled, refused.title], [true, missing]);
  }
  // While a submission is out it waits without being disabled, so that the focus can come back to it.
  const waiting = submit({ submitting: true });
  assert.deepEqual([waiting.disabled, waiting.getAttribute('aria-disabled')], [false, 'true'], 'a send is out');
  assert.equal(button.getAttribute('aria-disabled'), null);
  // With the form closed only the button says so. An unseen copy of the longer label keeps its width.
  assert.equal(waiting.textContent, '提交中...', 'in words');
  for (const found of [button, waiting]) {
    const box = find(found, '[data-room="提交到 Nova"]');
    assert.ok(box.classList.contains('after:invisible') && box.classList.contains('after:content-[attr(data-room)]'));
  }
}

testPicker();
testTitle();
testLine();
testQuestion();
testSaved();
testSubmit();
console.log('✓ the head of the workspace names the VTuber, the video and what is known of it, says whether the list is saved, asks under its line, and holds 提交到 Nova');
