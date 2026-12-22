import { isDeepStrictEqual } from 'node:util';
import { DOM_JS } from './dom';
import { STEPS_JS } from './steps';

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

/** Evaluates a client module the way the page does and hands back the named top-level functions. */
const load = <T>(src: string, names: string[]): T =>
  new Function(`${src}\nreturn {${names.join(',')}};`)() as T;

interface Row {
  kind: string;
  status: string;
  submitted?: string;
  reviewed?: string;
  reason?: string;
}

interface Step {
  label: string;
  state: string;
  time: string;
}

interface Progress {
  pill: { label: string; tone: string };
  steps: Step[];
  note: string;
  reason: string;
  resend: boolean;
}

interface Tracked {
  id: string;
  kind: string;
  source: string;
  addedAt: number;
  correction: boolean;
}

/** A stand-in for the little of the DOM that `domEl` and `buildSteps` touch. */
interface FakeElement {
  tag: string;
  className: string;
  attributes: Record<string, string>;
  /** Children in order: text as strings, elements as themselves. */
  childNodes: Array<FakeElement | string>;
  textContent: string;
  setAttribute(name: string, value: string): void;
  appendChild(child: FakeElement): void;
}

function fakeElement(tag: string): FakeElement {
  return {
    tag,
    className: '',
    attributes: {},
    childNodes: [],
    get textContent(): string {
      return this.childNodes.map((node) => (typeof node === 'string' ? node : node.textContent)).join('');
    },
    set textContent(text: string) {
      this.childNodes = text === '' ? [] : [String(text)];
    },
    setAttribute(name, value) {
      this.attributes[name] = String(value);
    },
    appendChild(child) {
      this.childNodes.push(child);
    },
  };
}

const doc = { createElement: fakeElement };

const { domEl, domStillComposing, deriveProgress, isRecentEntry, progressForEntry, buildSteps } = load<{
  domEl(doc: object, tag: string, className?: string, text?: unknown): FakeElement;
  domStillComposing(event: { isComposing: boolean; data: string | null }): boolean;
  deriveProgress(row: Row): Progress;
  isRecentEntry(entry: Tracked, nowMs: number): boolean;
  progressForEntry(entry: Tracked, row: Row | null, nowMs: number): Progress & { missing?: boolean };
  buildSteps(doc: object, progress: Progress): FakeElement;
}>(`${DOM_JS}${STEPS_JS}`, ['domEl', 'domStillComposing', 'deriveProgress', 'isRecentEntry', 'progressForEntry', 'buildSteps']);

const SENT = '2026-12-20 10:00';
const REVIEWED = '2026-12-21 11:00';
const REASON = '時間戳與影片對不上';
const NOW = 1_766_000_000_000;

const VOD = '已送出 審核中 已通過 已收錄';
const CORRECTION = '已送出 修正審核中 修正已通過';
const VTUBER = '已送出 審核中 已通過';

/** A row as the list would give it. The review time and reason are there even where nothing may use them. */
const row = (kind: string, status: string): Row => ({ kind, status, submitted: SENT, reviewed: REVIEWED, reason: REASON });

const states = (progress: Progress): string => progress.steps.map((step) => step.state).join(' ');
const labels = (progress: Progress): string => progress.steps.map((step) => step.label).join(' ');
const times = (progress: Progress): string[] => progress.steps.map((step) => step.time);

interface Case {
  kind: string;
  status: string;
  pill: [label: string, tone: string];
  states: string;
  labels: string;
  times: string[];
  note: string;
  resend: boolean;
}

const CASES: Case[] = [
  { kind: 'vod', status: 'pending', pill: ['審核中', 'warn'], states: 'done current todo todo', labels: VOD, times: [SENT, '', '', ''], note: '', resend: false },
  { kind: 'vod', status: 'approved', pill: ['已通過', 'ok'], states: 'done done current todo', labels: VOD, times: [SENT, '', REVIEWED, ''], note: '已通過審核，尚未收錄', resend: false },
  { kind: 'vod', status: 'admin_done', pill: ['已收錄', 'info'], states: 'done done done done', labels: VOD, times: [SENT, '', REVIEWED, ''], note: '', resend: false },
  { kind: 'vod', status: 'rejected', pill: ['未通過', 'danger'], states: 'done stopped', labels: '已送出 未通過', times: [SENT, REVIEWED], note: '', resend: true },
  { kind: 'correction', status: 'pending', pill: ['審核中', 'warn'], states: 'done current todo', labels: CORRECTION, times: [SENT, '', ''], note: '', resend: false },
  { kind: 'correction', status: 'approved', pill: ['已通過', 'ok'], states: 'done done done', labels: CORRECTION, times: [SENT, '', REVIEWED], note: '', resend: false },
  { kind: 'correction', status: 'rejected', pill: ['未採用', 'neutral'], states: 'done stopped', labels: '已送出 修正未採用', times: [SENT, REVIEWED], note: '', resend: false },
  { kind: 'vtuber', status: 'pending', pill: ['審核中', 'warn'], states: 'done current todo', labels: VTUBER, times: [SENT, '', ''], note: '', resend: false },
  { kind: 'vtuber', status: 'approved', pill: ['已通過', 'ok'], states: 'done done done', labels: VTUBER, times: [SENT, '', REVIEWED], note: '通過後，VTuber 頁面會在下次更新時上線', resend: false },
  { kind: 'vtuber', status: 'rejected', pill: ['未通過', 'danger'], states: 'done stopped', labels: '已送出 未通過', times: [SENT, REVIEWED], note: '', resend: true },
];

function testEveryPublicStatus(): void {
  for (const expected of CASES) {
    const name = `${expected.kind} ${expected.status}`;
    const progress = deriveProgress(row(expected.kind, expected.status));
    const [label, tone] = expected.pill;
    assert(isDeepStrictEqual(progress.pill, { label, tone }), `${name}: pill (saw ${JSON.stringify(progress.pill)})`);
    assert(states(progress) === expected.states, `${name}: states (saw ${states(progress)})`);
    assert(labels(progress) === expected.labels, `${name}: labels (saw ${labels(progress)})`);
    assert(isDeepStrictEqual(times(progress), expected.times), `${name}: times (saw ${JSON.stringify(times(progress))})`);
    assert(progress.note === expected.note, `${name}: note (saw ${progress.note})`);
    assert(progress.resend === expected.resend, `${name}: resend (saw ${progress.resend})`);
    const reason = expected.status === 'rejected' ? REASON : '';
    assert(progress.reason === reason, `${name}: a reason only for a rejected row (saw ${progress.reason})`);
  }
  console.log(`deriveProgress draws all ${CASES.length} public statuses`);
}

function testMissingDetailsReadAsNothing(): void {
  const bare = deriveProgress({ kind: 'vod', status: 'rejected' });
  assert(bare.reason === '' && isDeepStrictEqual(times(bare), ['', '']), 'a row without times or a reason has none, not "undefined"');
  console.log('a row without a time or a reason reads as having none');
}

function testUnknownStatusReadsAsPending(): void {
  for (const [kind, status] of [
    ['vod', 'excluded'],
    ['vod', ''],
    ['correction', 'admin_done'],
    ['vtuber', 'admin_done'],
    ['vtuber', 'extracted'],
  ]) {
    assert(
      isDeepStrictEqual(deriveProgress(row(kind, status)), deriveProgress(row(kind, 'pending'))),
      `${kind} ${status || '(empty)'} reads as pending`,
    );
  }
  console.log('a status a kind does not have reads as pending');
}

const tracked = (over: Partial<Tracked> = {}): Tracked => ({
  id: 'vod-0123abcd',
  kind: 'vod',
  source: 'own',
  addedAt: NOW,
  correction: false,
  ...over,
});

function testTwoMinuteRule(): void {
  for (const [addedAt, recent] of [[NOW, true], [NOW - 119_999, true], [NOW - 120_000, false], [NOW + 60_000, true]] as const) {
    assert(isRecentEntry(tracked({ addedAt }), NOW) === recent, `an entry stored ${NOW - addedAt} ms ago is ${recent ? '' : 'not '}recent`);
  }

  const own = progressForEntry(tracked({ addedAt: NOW - 119_999 }), null, NOW);
  assert(isDeepStrictEqual(own.pill, { label: '剛送出', tone: 'info' }), `an own entry reads 剛送出 (saw ${JSON.stringify(own.pill)})`);
  assert(own.note === '列表約一分鐘內更新', 'with the cache note');
  assert(states(own) === 'done current todo todo' && labels(own) === VOD, 'on the strip of a pending VOD');
  assert(isDeepStrictEqual(times(own), ['剛剛', '', '', '']), 'sent 剛剛');
  assert(own.reason === '' && own.resend === false && own.missing === undefined, 'with no reason and no resend');

  for (const source of ['track', 'lookup']) {
    const added = progressForEntry(tracked({ source, addedAt: NOW - 1000 }), null, NOW);
    assert(added.pill.label === '剛加入', `a ${source} entry reads 剛加入 (saw ${added.pill.label})`);
  }

  const recommendation = progressForEntry(tracked({ id: 'sub-0123abcd', kind: 'vtuber' }), null, NOW);
  assert(labels(recommendation) === VTUBER && states(recommendation) === 'done current todo', 'a VTuber entry has its own strip');

  assert(
    progressForEntry(tracked({ addedAt: NOW + 60_000 }), null, NOW).pill.label === '剛送出',
    'an entry from the future (a clock set back) counts as just stored',
  );
  for (const addedAt of [NOW - 120_000, NOW - 600_000]) {
    assert(
      isDeepStrictEqual(progressForEntry(tracked({ addedAt }), null, NOW), { missing: true, note: '列表裡找不到這筆提交' }),
      `an entry stored ${NOW - addedAt} ms ago with no row is missing`,
    );
  }

  const listed = row('correction', 'approved');
  assert(
    isDeepStrictEqual(progressForEntry(tracked({ addedAt: NOW - 600_000 }), listed, NOW), deriveProgress(listed)),
    'with a row, the row decides, however old the entry is',
  );
  console.log('an entry with no row is 剛送出 or 剛加入 for two minutes, then missing');
}

function testAPendingCorrectionShowsItsOwnStrip(): void {
  for (const [source, label] of [
    ['own', '剛送出'],
    ['lookup', '剛加入'],
  ]) {
    const fix = progressForEntry(tracked({ correction: true, source }), null, NOW);
    assert(labels(fix) === CORRECTION, `a correction (${source}) with no row has the correction strip (saw ${labels(fix)})`);
    assert(states(fix) === 'done current todo' && isDeepStrictEqual(times(fix), ['剛剛', '', '']), 'sent 剛剛 and now in review');
    assert(isDeepStrictEqual(fix.pill, { label, tone: 'info' }), `with the pill of any ${source} entry`);
    assert(fix.note === '列表約一分鐘內更新' && fix.reason === '' && fix.resend === false, 'and the same note');
  }
  console.log('a correction with no row yet shows the strip of a pending correction');
}

/** A list item as its markup reads: its class, its `aria-current`, then its children in order. */
function itemShape(item: FakeElement | string) {
  const node = item as FakeElement;
  return {
    tag: node.tag,
    className: node.className,
    current: node.attributes['aria-current'] ?? null,
    children: node.childNodes.map((child) => (typeof child === 'string' ? child : `${child.tag}.${child.className}=${child.textContent}`)),
  };
}

const li = (className: string, children: string[], current: string | null = null) => ({ tag: 'li', className, current, children });

function testBuildSteps(): void {
  const list = buildSteps(doc, deriveProgress(row('vod', 'pending')));
  assert(list.tag === 'ol' && list.className === 'steps', 'an ol.steps');
  assert(isDeepStrictEqual(list.attributes, {}), 'which the caller names');
  assert(
    isDeepStrictEqual(list.childNodes.map(itemShape), [
      li('step-done', ['已送出', 'span.sr-only=，已完成', `span.mono=${SENT}`]),
      li('step-current', ['審核中', 'span.sr-only=，目前在這一步'], 'step'),
      li('', ['已通過', 'span.sr-only=，尚未到這一步']),
      li('', ['已收錄', 'span.sr-only=，尚未到這一步']),
    ]),
    `each step says its label, how far it is and its time (saw ${JSON.stringify(list.childNodes.map(itemShape))})`,
  );

  const rejected = buildSteps(doc, deriveProgress(row('vod', 'rejected'))).childNodes.map(itemShape);
  assert(
    isDeepStrictEqual(rejected[1], li('step-stopped', ['未通過', `span.mono=${REVIEWED}`])),
    `a stopped step says it all in its label (saw ${JSON.stringify(rejected[1])})`,
  );
  const turnedDown = buildSteps(doc, deriveProgress(row('correction', 'rejected'))).childNodes.map(itemShape);
  assert(
    isDeepStrictEqual(turnedDown[1], li('step-stopped tone-neutral', ['修正未採用', `span.mono=${REVIEWED}`])),
    `a correction not taken up is neutral, not danger (saw ${JSON.stringify(turnedDown[1])})`,
  );

  const justSent = buildSteps(doc, progressForEntry(tracked(), null, NOW));
  assert(itemShape(justSent.childNodes[0]).children[2] === 'span.mono=剛剛', 'a just-sent strip says 剛剛');
  console.log('buildSteps draws the strip');
}

function testDomEl(): void {
  const plain = domEl(doc, 'p', '');
  assert(plain.tag === 'p' && plain.className === '' && plain.childNodes.length === 0, 'no class, no text');
  assert(domEl(doc, 'p', '', null).childNodes.length === 0, 'null is no text');
  const full = domEl(doc, 'span', 'mono', '<img src=x>');
  assert(full.className === 'mono' && full.textContent === '<img src=x>', 'the text is set as text, never as markup');
  assert(domEl(doc, 'span', 'a', 0).textContent === '0', 'zero is text');
  console.log('domEl builds an element with its class and text');
}

function testDomStillComposing(): void {
  const waits = (data: string | null, isComposing = true): boolean => domStillComposing({ isComposing, data });
  for (const data of ['ㄇ', 'ㄇㄨˋ', 'み', '水月', 'ｍ']) {
    assert(waits(data) === true, `${data} is still being composed`);
  }
  for (const data of ['m', 'miz', 'Mizuki ch.', "ni'hao", '', null]) {
    assert(waits(data) === false, `${JSON.stringify(data)} is acted on at once`);
  }
  assert(waits('ㄇ', false) === false, 'and so is what no input method is composing');
  console.log('domStillComposing waits out composed text that is not plain ASCII');
}

try {
  testEveryPublicStatus();
  testMissingDetailsReadAsNothing();
  testUnknownStatusReadsAsPending();
  testTwoMinuteRule();
  testAPendingCorrectionShowsItsOwnStrip();
  testBuildSteps();
  testDomEl();
  testDomStillComposing();
  console.log('client/steps.test: all passed');
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
