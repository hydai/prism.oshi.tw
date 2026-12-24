import assert from 'node:assert/strict';
import { createElement, StrictMode, act, type ComponentProps } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { Window } from 'happy-dom';
import AuroraReceipt from '../src/components/AuroraReceipt';
import { later } from './clock';

// The receipt of a submission that Nova has taken: what it says (the ID, what was sent, how far it has got, and that
// Aurora keeps nothing of it), its two links, and in a page the focus, the copy of the ID, the ways out and the half
// second in which it takes no press.

type ReceiptProps = ComponentProps<typeof AuroraReceipt>;
const NOTE = 'Aurora 不會記下這筆提交。按「在 Nova 追蹤這筆提交」後，Nova 會把它記在這個瀏覽器（本機，不會上傳）；也可以之後在「提交狀態」用編號查詢。';
const DEFAULTS: ReceiptProps = {
  id: 'vod-0123abcd',
  correction: false,
  vtuberName: '汐Seki',
  videoTitle: '【歌回】第一場',
  songCount: 7,
  onClose: () => {},
};

// --- What it says --------------------------------------------------------------------------------------------------------

function markup(props: Partial<ReceiptProps> = {}): HTMLElement {
  const document = new Window().document;
  document.body.innerHTML = renderToStaticMarkup(createElement(AuroraReceipt, { ...DEFAULTS, ...props }));
  return document.body as unknown as HTMLElement;
}
const find = <T extends Element = HTMLElement>(root: ParentNode, selector: string): T => {
  const found = root.querySelector<T>(selector);
  assert.ok(found, `the receipt has ${selector}`);
  return found;
};
const texts = (root: ParentNode, selector: string) => Array.from(root.querySelectorAll(selector), (part) => part.textContent);
/** The head, the body that scrolls and the actions of the frame. */
const parts = (root: ParentNode) => Array.from(find(root, '.dialog-box').children);

function testTrackLink() {
  const receipt = markup();
  const [, , actions] = parts(receipt);
  const link = find(receipt, 'a.btn-primary');
  assert.equal(link.textContent, '在 Nova 追蹤這筆提交');
  assert.equal(link.getAttribute('href'), 'https://nova.oshi.tw/status?track=vod-0123abcd');
  assert.ok(link.getAttribute('target') === null, 'in the same tab');
  assert.ok(actions!.contains(link), 'with the actions, so that it is in sight without scrolling');
  const prism = find(receipt, 'a[target="_blank"]');
  assert.deepEqual([prism.textContent, prism.getAttribute('href'), prism.getAttribute('rel')], ['前往 Prism', 'https://prism.oshi.tw', 'noopener noreferrer']);
  assert.ok(actions!.contains(prism));
  assert.deepEqual(texts(actions!, 'a, button'), ['在 Nova 追蹤這筆提交', '前往 Prism', '關閉']);
}

function testTitlesAndSteps() {
  for (const [correction, title, labels] of [
    [false, '已送出，等待審核', ['已送出', '審核中', '已通過', '已收錄']],
    [true, '修正已送出，等待審核', ['已送出', '修正審核中', '修正已通過']],
  ] as const) {
    const receipt = markup({ correction });
    assert.equal(find(receipt, 'h2').textContent, title);
    const steps = Array.from(receipt.querySelectorAll('ol.steps > li'));
    // The first step is done, just now; the second is the current one; each says in words how far it is.
    assert.deepEqual(
      steps.map((step) => [step.childNodes[0]!.textContent, step.className, step.getAttribute('aria-current'), step.querySelector('.sr-only')?.textContent, step.querySelector('.mono')?.textContent ?? null]),
      labels.map((label, index) => [
        label,
        ['step-done', 'step-current'][index] ?? '',
        index === 1 ? 'step' : null,
        ['，已完成', '，目前在這一步'][index] ?? '，尚未到這一步',
        index === 0 ? '剛剛' : null,
      ]),
      title,
    );
    const heading = find(receipt, 'h3');
    assert.equal(heading.textContent, '審核進度');
    assert.equal(find(receipt, 'ol.steps').getAttribute('aria-labelledby'), heading.id, 'and the list is named by it');
  }
}

function testWhatWasSent() {
  const summary = (props: Partial<ReceiptProps>) => {
    const list = find(markup(props), 'dl');
    return Array.from(list.querySelectorAll('dt'), (term) => [term.textContent, term.nextElementSibling?.textContent]);
  };
  assert.deepEqual(summary({}), [['VTuber', '汐Seki'], ['影片', '【歌回】第一場'], ['歌曲', '7 首']]);
  // Names and titles are other people's text.
  const hostile = markup({ vtuberName: '<img src=x onerror=alert(1)>', videoTitle: '<b>title</b>' });
  assert.deepEqual(texts(hostile, 'dd').slice(0, 2), ['<img src=x onerror=alert(1)>', '<b>title</b>']);
  assert.ok(!hostile.querySelector('img, b'));
}

function testTheId() {
  const receipt = markup();
  const box = find(receipt, '.receipt-id');
  assert.equal(find(box, 'p').textContent, '提交編號');
  assert.equal(find(box, 'code.mono').textContent, 'vod-0123abcd');
  const copy = find(box, 'button');
  assert.deepEqual([copy.textContent, copy.getAttribute('aria-label'), copy.getAttribute('type')], ['複製', '複製提交編號 vod-0123abcd', 'button']);
  assert.equal(find(box, '[role="status"]').textContent, '', 'the region of 已複製編號 is there before it says anything');
}

// Whatever Nova gives as the ID goes into the link as one value of its query.
function testTheIdInTheLink() {
  const receipt = markup({ id: 'vod 1&2#3' });
  assert.equal(find(receipt, 'a.btn-primary').getAttribute('href'), 'https://nova.oshi.tw/status?track=vod%201%262%233');
  assert.equal(find(receipt, 'code').textContent, 'vod 1&2#3');
}

function testLocalNote() {
  assert.equal(find(markup(), '.note.tone-info').textContent, NOTE);
}

// --- In a page -----------------------------------------------------------------------------------------------------------

// The links are pressed here: the pretend page must not go anywhere.
const win = new Window({ url: 'http://localhost/', settings: { navigation: { disableMainFrameNavigation: true } } });
for (const [name, value] of Object.entries({ window: win, document: win.document, navigator: win.navigator, HTMLElement: win.HTMLElement, Element: win.Element, Node: win.Node, IS_REACT_ACT_ENVIRONMENT: true })) {
  Object.defineProperty(globalThis, name, { value, configurable: true, writable: true });
}
const failUncaught = (error: unknown) => {
  console.error(error);
  process.exitCode = 1;
};
process.on('uncaughtException', failUncaught);
win.addEventListener('error', (event) => failUncaught((event as unknown as ErrorEvent).error));

const copies: string[] = [];
let writeText: (text: string) => Promise<void> = async () => {};
Object.defineProperty(win.navigator, 'clipboard', {
  configurable: true,
  value: { writeText: (text: string) => { copies.push(text); return writeText(text); } },
});

// Loaded only now: react-dom decides once, when it is first evaluated, whether a DOM exists.
const { createRoot } = await import('react-dom/client');
const doc = win.document as unknown as Document;

let container!: HTMLElement;
let root: ReturnType<typeof createRoot> | null = null;
let closed = 0;
/** A receipt that has just appeared: it takes no press yet. */
async function openFresh(props: Partial<ReceiptProps> = {}) {
  copies.length = 0;
  writeText = async () => {};
  closed = 0;
  doc.body.replaceChildren();
  container = doc.body.appendChild(doc.createElement('div'));
  root = createRoot(container);
  await act(async () => root!.render(createElement(StrictMode, null, createElement(AuroraReceipt, { ...DEFAULTS, onClose: () => { closed += 1; }, ...props }))));
}
/** One that has been there a while, so that it takes presses. */
async function openPage(props: Partial<ReceiptProps> = {}) {
  await openFresh(props);
  later();
}
async function closePage() {
  if (root) await act(async () => root!.unmount());
  root = null;
}
const need = <T extends Element = HTMLElement>(selector: string) => find<T>(container, selector);
const buttonNamed = (name: string) => {
  const found = Array.from(container.querySelectorAll('button')).find((one) => (one.getAttribute('aria-label') ?? one.textContent!.trim()) === name);
  assert.ok(found, `there is a button named ${name}`);
  return found;
};
const copyButton = () => buttonNamed('複製提交編號 vod-0123abcd');
const said = () => need('.receipt-id [role="status"]');
const click = (element: HTMLElement) => act(async () => element.click());

async function testTheHeadingHasTheFocus() {
  await openPage();
  const heading = need('h2');
  assert.ok(doc.activeElement === heading, 'the receipt opens on what has happened');
  assert.equal(heading.getAttribute('tabindex'), '-1');
  assert.equal(need('dialog').getAttribute('aria-labelledby'), heading.id, 'and the heading names the dialog');
  assert.ok(heading.classList.contains('outline-none') && heading.classList.contains('focus-visible:shadow-none'), 'with no ring on it');
  await closePage();
}

async function testACopy() {
  await openPage();
  const region = said();
  await click(copyButton());
  assert.deepEqual(copies, ['vod-0123abcd']);
  assert.equal(said().textContent, '已複製編號');
  assert.ok(region === said(), 'in the region that was there before');
  await closePage();
}

async function testARefusedCopy() {
  await openPage();
  const code = need('code');
  writeText = () => Promise.reject(new DOMException('Write permission denied.', 'NotAllowedError'));
  await click(copyButton());
  assert.equal(said().textContent, '無法複製，請手動選取編號');
  assert.equal(win.getSelection().toString(), 'vod-0123abcd', 'the ID is selected, to be copied by hand');
  assert.ok((win.getSelection().anchorNode as unknown) === code);

  // A browser without a clipboard, as over plain HTTP, throws at once.
  const clipboard = win.navigator.clipboard;
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: undefined });
  win.getSelection().removeAllRanges();
  await click(copyButton());
  assert.equal(said().textContent, '無法複製，請手動選取編號');
  assert.equal(win.getSelection().toString(), 'vod-0123abcd');
  Object.defineProperty(win.navigator, 'clipboard', { configurable: true, value: clipboard });
  await closePage();
}

async function testTheLatestCopyCounts() {
  await openPage();
  let refuse!: () => void;
  writeText = () => new Promise((_, reject) => { refuse = () => reject(new Error('late')); });
  await click(copyButton());
  writeText = async () => {};
  await click(copyButton());
  await act(async () => refuse());
  assert.equal(said().textContent, '已複製編號', 'an answer to an earlier press says nothing');
  // The line is empty while the next answer is out, so that the same words as before are said again.
  writeText = () => new Promise(() => {});
  await click(copyButton());
  assert.equal(said().textContent, '');
  await closePage();
}

async function testTheWaysOut() {
  await openPage();
  for (const name of ['關閉', '關閉提交到 Nova 對話框', '關閉提交視窗背景']) {
    const before = closed;
    await click(buttonNamed(name));
    assert.equal(closed, before + 1, name);
  }
  const before = closed;
  const cancel = new win.Event('cancel', { cancelable: true }) as unknown as Event;
  await act(async () => { need('dialog').dispatchEvent(cancel); });
  assert.deepEqual([closed, cancel.defaultPrevented], [before + 1, true], 'Escape, which the page handles itself');
  await closePage();
}

// The Enter that sent the form is still down as the receipt takes its place.
async function testAHeldEnterDoesOneThing() {
  await openPage();
  for (const button of [copyButton(), buttonNamed('關閉')]) {
    button.focus();
    for (const [repeat, prevented] of [[true, true], [false, false]]) {
      const event = new win.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true, repeat });
      await act(async () => { button.dispatchEvent(event as unknown as Event); });
      assert.equal(event.defaultPrevented, prevented, `${button.textContent}: repeat ${repeat}`);
    }
  }
  await closePage();
}

// The second press of a double click, or of somebody who was not sure that the first one took, falls on whatever stands
// where 確認提交 was. A press on a link that is stopped follows it no more than a button is pressed.
async function testANewReceiptTakesNoPress() {
  await openFresh();
  const links = Array.from(container.querySelectorAll('a'));
  const reached: string[] = [];
  for (const element of [...links, copyButton(), buttonNamed('關閉')]) {
    element.addEventListener('click', (event) => {
      reached.push(element.textContent!);
      event.preventDefault();
    });
  }
  const pressAll = async () => {
    for (const element of [...links, copyButton(), buttonNamed('關閉'), buttonNamed('關閉提交到 Nova 對話框'), buttonNamed('關閉提交視窗背景')]) {
      const event = new win.MouseEvent('click', { bubbles: true, cancelable: true, detail: 1 }) as unknown as Event;
      await act(async () => { element.dispatchEvent(event); });
      assert.ok(event.defaultPrevented, `${element.textContent || element.getAttribute('aria-label')}: its default action is taken away`);
    }
  };
  await pressAll();
  later(499);
  await pressAll();
  assert.deepEqual([reached, copies, closed], [[], [], 0], 'nothing of it is pressed');
  const cancel = new win.Event('cancel', { cancelable: true }) as unknown as Event;
  await act(async () => { need('dialog').dispatchEvent(cancel); });
  assert.deepEqual([closed, cancel.defaultPrevented], [0, true], 'nor closed by Escape');
  later(1);
  for (const element of [...links, copyButton(), buttonNamed('關閉')]) await click(element);
  assert.deepEqual(reached, ['在 Nova 追蹤這筆提交', '前往 Prism', '複製', '關閉'], 'from 500 ms on it is');
  assert.equal(closed, 1);
  await closePage();
}

const scenarios = [
  testTrackLink,
  testTitlesAndSteps,
  testWhatWasSent,
  testTheId,
  testTheIdInTheLink,
  testLocalNote,
  testTheHeadingHasTheFocus,
  testACopy,
  testARefusedCopy,
  testTheLatestCopyCounts,
  testTheWaysOut,
  testAHeldEnterDoesOneThing,
  testANewReceiptTakesNoPress,
];
let failed = 0;
for (const scenario of scenarios) {
  try {
    await scenario();
  } catch (error) {
    failed += 1;
    console.error(`✗ ${scenario.name}`);
    console.error(error);
  }
  await closePage();
}
await win.happyDOM.close();
if (failed > 0) {
  console.error(`${failed} of ${scenarios.length} scenarios of the receipt failed`);
  process.exitCode = 1;
} else {
  console.log(`✓ the receipt names the ID and what was sent, shows the steps of a submission or a correction, links to Nova's 我的提交 and to Prism, says that Aurora keeps nothing; it opens on its heading, takes no press in its first half second, copies the ID or selects it, and closes by every way out (${scenarios.length} scenarios)`);
}
