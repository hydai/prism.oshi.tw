/**
 * The receipt a Nova form shows after a successful send (../src/client/receipt), run in happy-dom on
 * a shell page that carries the modules it needs.
 */
import { studioShell } from '../../shared/web/studio-shell';
import { DEFAULT_TOOL_ORIGINS, PRISM_URL } from '../../shared/web/tool-nav';
import { RECEIPT_TITLES } from '../../shared/web/tracking-copy';
import { DOM_JS } from '../src/client/dom';
import { RECEIPT_JS } from '../src/client/receipt';
import { STEPS_JS } from '../src/client/steps';
import { all, assert, buttonLabelled, byId, must, pageRunner, runTests, type El } from './dom-helpers';
import type { LoadedPage } from './page-dom';

const PAGE = studioShell({
  title: 'Prism Nova — VOD 提交',
  page: 'nova-vod',
  origins: DEFAULT_TOOL_ORIGINS,
  eyebrow: 'Nova · 投稿',
  heading: '提交歌回 VOD',
  description: '提交歌回的歌單',
  body: '',
  script: `${DOM_JS}${STEPS_JS}${RECEIPT_JS}`,
  nonce: 'N',
});

const withPage = pageRunner(PAGE, 'https://nova.oshi.tw/vod');

const ID = 'vod-0123abcd';
const HOSTILE = '<img src=x onerror=alert(1)>';

/** What a form hands `buildReceipt`; `changes` replace parts of it. */
function receiptData(changes: Record<string, unknown> = {}) {
  return {
    id: ID,
    kind: 'vod',
    variant: 'new',
    lead: '',
    summary: [
      ['VTuber', '汐Seki'],
      ['直播', '【歌回】一人分飾兩角'],
      ['直播日期', '2025-01-12'],
      ['歌曲', '11 首'],
    ],
    warnings: [] as string[],
    stored: true,
    againLabel: '再提交一場',
    againHref: '/vod',
    prismHref: PRISM_URL,
    ...changes,
  };
}

/** The receipt as `buildReceipt` returns it, not yet on the page. */
function build(page: LoadedPage, changes: Record<string, unknown> = {}): El {
  return page.win.buildReceipt(page.doc, receiptData(changes)) as El;
}

/** The receipt on the page, where a form puts it. */
function show(page: LoadedPage, changes: Record<string, unknown> = {}): El {
  const card = build(page, changes);
  byId(page.doc, 'main').appendChild(card);
  return card;
}

/** The first element in `scope` that matches `selector`. */
function one(scope: El, selector: string): El {
  return must(scope.querySelector(selector) as El | null, selector);
}

const inside = (scope: El, selector: string): El[] => Array.from(scope.querySelectorAll(selector)) as El[];

/** The text of the toasts on the page. */
const toasts = (page: LoadedPage): string[] => all(page.doc, '.toast').map((toast) => toast.textContent ?? '');

/** Lets the promises a click started run to their end. */
const settle = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

async function testBuildsACardThatThePageInserts(): Promise<void> {
  await withPage({}, (page) => {
    const card = build(page);
    assert(card.tagName === 'SECTION' && card.classList.contains('card') && card.classList.contains('receipt'), 'a section.card.receipt');
    assert(page.doc.querySelector('.receipt') === null, 'which buildReceipt does not insert');
    const heading = one(card, 'h2');
    const mark = one(card, '.receipt-mark');
    assert(mark.getAttribute('aria-hidden') === 'true', 'the ok mark is decoration');
    assert(mark.parentNode === heading.closest('.receipt-head') && mark.nextElementSibling === heading.parentNode, 'and comes before the heading');
    assert(card.getAttribute('aria-labelledby') === heading.id && heading.id !== '', 'the heading names the card');
  });
}

async function testTitlesPerVariant(): Promise<void> {
  await withPage({}, (page) => {
    for (const variant of ['new', 'resubmitted', 'correction'] as const) {
      const heading = one(build(page, { variant }), 'h2');
      assert(heading.textContent === RECEIPT_TITLES[variant], `${variant}: the heading is ${RECEIPT_TITLES[variant]}`);
      assert(heading.getAttribute('tabindex') === '-1', `${variant}: the page can focus it`);
    }
  });
}

async function testStripStartsAtReview(): Promise<void> {
  await withPage({}, (page) => {
    const cases = [
      { kind: 'vod', variant: 'new', labels: ['已送出', '審核中', '已通過', '已收錄'] },
      { kind: 'vod', variant: 'resubmitted', labels: ['已送出', '審核中', '已通過', '已收錄'] },
      { kind: 'vod', variant: 'correction', labels: ['已送出', '修正審核中', '修正已通過'] },
      { kind: 'vtuber', variant: 'new', labels: ['已送出', '審核中', '已通過'] },
    ];
    for (const { kind, variant, labels } of cases) {
      const what = `${kind}, ${variant}`;
      const card = build(page, { kind, variant });
      const items = inside(card, 'ol.steps > li');
      assert(items.length === labels.length, `${what}: ${labels.length} steps (found ${items.length})`);
      items.forEach((item, at) => assert(item.textContent?.startsWith(labels[at]) === true, `${what}: step ${at + 1} is ${labels[at]}`));
      assert(items[0].textContent === '已送出，已完成剛剛', `${what}: sent, done, just now (found ${items[0].textContent})`);
      assert(items[1].getAttribute('aria-current') === 'step', `${what}: the review is the current step`);
      assert(items[2].textContent?.includes('尚未到這一步') === true, `${what}: the approval is still to come`);
      const title = one(card, 'h3');
      assert(title.textContent === '審核進度', `${what}: headed 審核進度`);
      assert(title.id !== '' && one(card, 'ol.steps').getAttribute('aria-labelledby') === title.id, `${what}: which names the list`);
    }
  });
}

async function testStoppedStepTone(): Promise<void> {
  await withPage({}, ({ win, doc }) => {
    const stopped = (kind: string): El => {
      const progress = win.deriveProgress({ kind, status: 'rejected', submitted: '12-20 10:00', reviewed: '12-21 09:00', reason: '重複' });
      return inside(win.buildSteps(doc, progress) as El, 'li')[1];
    };
    const correction = stopped('correction');
    assert(correction.classList.contains('step-stopped') && correction.classList.contains('tone-neutral'), 'a correction not taken up stops in the neutral tone');
    const vod = stopped('vod');
    assert(vod.classList.contains('step-stopped') && !vod.classList.contains('tone-neutral'), 'a rejected VOD stops in the danger tone');
  });
}

async function testActions(): Promise<void> {
  await withPage({}, (page) => {
    for (const [againLabel, againHref] of [
      ['再提交一場', '/vod'],
      ['再推薦一位', '/'],
    ]) {
      const links = inside(build(page, { againLabel, againHref }), 'a');
      assert(links.map((link) => link.textContent).join('|') === `追蹤這筆提交|${againLabel}|前往 Prism`, 'the three links, in order');
      const [track, again, prism] = links;
      assert(track.getAttribute('href') === `/status?track=${ID}`, 'the first follows this submission');
      assert(track.className === 'btn btn-primary', 'as the primary button');
      assert(again.getAttribute('href') === againHref && again.className === 'btn', 'the second sends another');
      assert(prism.getAttribute('href') === PRISM_URL && prism.className === 'btn btn-ghost', 'the third goes to Prism');
      assert(prism.getAttribute('target') === '_blank' && prism.getAttribute('rel') === 'noopener', 'in a new tab');
      assert([track, again].every((link) => !link.hasAttribute('target')), 'the other two stay in this one');
    }
  });
}

async function testLocalNote(): Promise<void> {
  await withPage({}, (page) => {
    for (const [stored, tone, sentence] of [
      [true, 'tone-info', '這筆紀錄只存在這個瀏覽器（本機），不會上傳。換裝置或清除瀏覽資料後，請用編號在「提交狀態」查詢。'],
      [false, 'tone-warn', '這個瀏覽器無法在本機記下這筆提交。請記下上面的編號，之後可以在「提交狀態」用編號查詢。'],
    ] as const) {
      const note = one(build(page, { stored }), '.note');
      assert(note.textContent === sentence, `stored ${stored}: ${sentence} (found ${note.textContent})`);
      assert(note.classList.contains(tone), `stored ${stored}: in ${tone}`);
    }
  });
}

async function testCopy(): Promise<void> {
  await withPage({}, async (page) => {
    const card = show(page);
    const code = one(card, 'code');
    assert(code.textContent === ID && code.classList.contains('mono'), 'the id, in the mono face');
    assert(code.previousElementSibling?.textContent === '提交編號', 'under its label');
    const button = buttonLabelled(card, '複製');
    assert(button.getAttribute('aria-label') === `複製提交編號 ${ID}`, 'named with the id');
    assert(button.getAttribute('type') === 'button' && button.classList.contains('btn'), 'a button that submits nothing');
    button.click();
    await settle();
    assert(page.clipboard.writes.join() === ID, '複製 copies the id');
    assert(toasts(page).join('|') === '已複製編號', `and says so (found ${toasts(page).join('|')})`);
  });
}

async function testRefusedCopySelectsTheId(): Promise<void> {
  await withPage({}, async (page) => {
    Object.defineProperty(page.win.navigator, 'clipboard', {
      value: { writeText: () => Promise.reject(new Error('denied')) },
      configurable: true,
    });
    buttonLabelled(show(page), '複製').click();
    await settle();
    assert(page.win.getSelection()?.toString() === ID, 'the id is selected, ready for a copy by hand');
    assert(toasts(page).join('|') === '無法複製，請手動選取編號', `and the page says why (found ${toasts(page).join('|')})`);
  });
}

async function testSummaryRows(): Promise<void> {
  await withPage({}, (page) => {
    const summary = [
      ['VTuber', '汐Seki'],
      ['直播', ''],
      ['直播日期', '2025-01-12'],
      ['歌曲', '11 首'],
    ];
    const list = one(build(page, { summary }), 'dl');
    const cells = Array.from(list.children) as El[];
    assert(cells.map((cell) => cell.tagName).join() === 'DT,DD,DT,DD,DT,DD', 'dt and dd are the children of the dl');
    assert(
      cells.map((cell) => cell.textContent).join('|') === 'VTuber|汐Seki|直播日期|2025-01-12|歌曲|11 首',
      'in order, without the row that has no value',
    );
    assert(cells.map((cell) => cell.classList.contains('mono')).join() === 'false,false,false,true,false,false', 'only the date is in the mono face');
  });
}

async function testLeadAndWarnings(): Promise<void> {
  await withPage({}, (page) => {
    const withLead = build(page, { lead: 'x' });
    const lead = one(withLead, '.receipt-head p');
    assert(lead.textContent === 'x' && lead.previousElementSibling === one(withLead, 'h2'), 'the lead sits under the heading');
    assert(build(page, { lead: '' }).querySelector('.receipt-head p') === null, 'with none there is no paragraph');

    const warnings = ['第 3 首沒有填原唱', '第 4 首與第 2 首重複'];
    const terms = inside(build(page, { warnings }), 'dl > dt');
    const last = terms[terms.length - 1];
    assert(last.textContent === '一併送出', 'the warnings are the last row, 一併送出');
    const cell = must(last.nextElementSibling as El | null, 'its dd');
    assert(cell.nextElementSibling === null && cell.parentNode === last.parentNode, 'after which the list ends');
    const pill = one(cell, 'span.pill.tone-warn');
    assert(pill.textContent === '提醒', 'under 提醒');
    assert(inside(cell, 'ul.receipt-warnings > li').map((item) => item.textContent).join('|') === warnings.join('|'), 'one item each');

    const without = build(page, { warnings: [] });
    assert(without.textContent?.includes('一併送出') === false, 'no warnings, no row');
    assert(without.querySelector('.receipt-warnings, .pill') === null, 'and no list or pill');
  });
}

async function testReceiptTextIsText(): Promise<void> {
  await withPage({}, (page) => {
    const card = show(page, {
      id: HOSTILE,
      lead: HOSTILE,
      summary: [[HOSTILE, HOSTILE]],
      warnings: [HOSTILE],
      againLabel: HOSTILE,
    });
    assert(card.querySelector('img') === null, 'no element comes out of the text');
    for (const selector of ['.receipt-head p', 'code', 'dl > dt', 'dl > dd', '.receipt-warnings > li']) {
      assert(one(card, selector).textContent === HOSTILE, `${selector} shows the text as it is`);
    }
    assert(inside(card, 'a')[1].textContent === HOSTILE, 'so does the link to send another');
    assert(inside(card, 'a')[0].getAttribute('href') === `/status?track=${encodeURIComponent(HOSTILE)}`, 'and the id is encoded in the link');
  });
}

runTests('receipt.dom.test', [
  testBuildsACardThatThePageInserts,
  testTitlesPerVariant,
  testStripStartsAtReview,
  testStoppedStepTone,
  testActions,
  testLocalNote,
  testCopy,
  testRefusedCopySelectsTheId,
  testSummaryRows,
  testLeadAndWarnings,
  testReceiptTextIsText,
]);
