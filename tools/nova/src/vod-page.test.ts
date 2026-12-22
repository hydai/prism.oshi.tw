import { DEFAULT_TOOL_ORIGINS, type ToolOrigins } from '../../shared/web/tool-nav';
import { STUDIO_TOKEN_NAMES } from '../../shared/web/studio-tokens';
import { parseTextToSongs as sharedParseTextToSongs, splitArtist as sharedSplitArtist } from '../../../lib/parse';
import { SONG_PARSE_JS } from './client/song-parse';
import { VIDEO_URL_JS } from './client/video-url';
import { formatSongsForPaste } from './song-text';
import { renderVodPage } from './vod-page';
import type { PickerStreamer } from './types';
import { VOD_FIELD_LIMITS, parseYoutubeVideoUrl } from './validate';

/**
 * The `/vod` page as the server renders it, and the two parsers it ships, each held to the one it is a copy of. What
 * the page does in a browser is in ../tests/vod-page.dom.test.ts.
 */

declare const process: { exitCode?: number };

function assert(condition: boolean, message: string): void {
  if (!condition) {
    throw new Error(message);
  }
}

const NONCE = 'test-nonce-value';

const MIZUKI: PickerStreamer = { slug: 'mizuki', display_name: '浠Mizuki', avatar_url: '', group: '子午計畫' };

function render(streamers: PickerStreamer[], origins: ToolOrigins = DEFAULT_TOOL_ORIGINS): string {
  return renderVodPage('test-site-key', streamers, NONCE, origins);
}

/** The opening tag of the element with the id, which the page must hold exactly once. */
function tagOf(html: string, id: string): string {
  const [tag, ...more] = html.match(new RegExp(`<[a-z][^>]*\\sid="${id}"[^>]*>`, 'g')) ?? [];
  if (tag === undefined || more.length > 0) throw new Error(`#${id} is in the page ${tag === undefined ? 'nowhere' : `${more.length + 1} times`}`);
  return tag;
}

function testEscapesStreamerFields(): void {
  const payload = '</span></li></ul><script>alert(document.domain)</script>';
  const html = render([{ slug: 'safe-slug', display_name: payload, avatar_url: '', group: payload }]);

  const escaped = '&lt;/span&gt;&lt;/li&gt;&lt;/ul&gt;&lt;script&gt;alert(document.domain)&lt;/script&gt;';
  assert(html.includes(`<span class="picker-name">${escaped}</span>`), 'display_name is escaped in the picker');
  assert(html.includes(`<span class="picker-group">${escaped}</span>`), 'and so is the group');
  assert(!html.includes('<script>alert(document.domain)</script>'), 'payload script is not emitted as markup');
  assert(renderVodPage('"><b>', [], NONCE, DEFAULT_TOOL_ORIGINS).includes('data-sitekey="&quot;&gt;&lt;b&gt;"'), 'the site key stays inside its attribute');
  console.log('stored streamer text is escaped in the page');
}

function testRendersValidStreamerSlug(): void {
  const html = render([MIZUKI]);
  assert(tagOf(html, 'picker-opt-mizuki').includes('data-slug="mizuki"'), 'a valid slug is an option of the picker');
  assert(html.includes('<span class="picker-name">浠Mizuki</span>'), 'under its name');
  console.log('valid streamer slugs are rendered');
}

function testRejectsInvalidStreamerSlug(): void {
  const html = render([{ ...MIZUKI, slug: 'bad"><script>alert(1)</script>', display_name: 'Bad Slug' }]);

  assert(!html.includes('bad"><script>alert(1)</script>'), 'invalid slug is not emitted');
  assert(!html.includes('Bad Slug'), 'invalid slug streamer is skipped entirely');
  assert(html.includes('暫無可選 VTuber'), 'the picker says there is nobody to choose when no valid streamer remains');
  console.log('invalid streamer slugs are skipped');
}

// /vod/api/check no longer returns inAdmin/adminStatus, and the one 409 /vod/api/submit answers is list_changed, which
// a stream in the pipeline and no stream answer alike: whatever the admin DB holds for a video that is not archived
// must stay invisible to the form.
function testFormReadsNoAdminState(): void {
  const html = render([]);

  for (const gone of [
    'inAdmin',
    'adminStatus',
    '此 VOD 已收錄於歌單中，無需再提交',
    '此 VOD 已通過審核，無需重複提交',
    '此 VOD 正在處理中，請耐心等候',
    '已被拒絕',
  ]) {
    assert(!html.includes(gone), `the form carries no ${gone}`);
  }
  assert(
    html.split('res.status === 409').length - 1 === 1 && html.includes("res.status === 409 && data.error === 'list_changed'"),
    'the one 409 the form handles is list_changed',
  );
  console.log('form reads no admin pipeline state, and its only 409 handling is list_changed');
}

/** What the page has to hold for its script, its draft and the shell's stylesheet to find it. */
function testFormStructure(): void {
  const html = render([MIZUKI]);
  assert(html.includes('<title>Prism Nova — VOD 提交</title>') && html.includes('<h1>提交歌回</h1>'), 'the page keeps its title under the new heading');
  assert(/<a href="\/status">查看我的提交狀態/.test(html), 'and links to the status page');

  const form = tagOf(html, 'vod-form');
  assert(/\bclass="layout"/.test(form), 'the form is the two-column layout');
  assert(/\bmethod="post"/.test(form), 'a native submission is a POST, so no field can land in a URL');
  assert(/\bnovalidate\b/.test(form), 'the page reports missing fields itself');
  assert(/\bautocomplete="off"/.test(form), 'the browser does not restore values under the draft');

  const names = {
    'streamer-slug': 'streamer_slug',
    'video-url': 'video_url',
    'stream-title': 'stream_title',
    'stream-date': 'stream_date',
    'submitter-note': 'submitter_note',
    'songs-textarea': 'songs',
  };
  for (const [id, name] of Object.entries(names)) {
    assert(tagOf(html, id).includes(`name="${name}"`), `#${id} carries the name its draft is saved under`);
  }
  for (const id of ['video-url', 'songs-textarea']) assert(tagOf(html, id).includes(' required'), `#${id} says that it is required`);
  assert(/<label id="streamer-label" for="picker-button">VTuber \*<\/label>/.test(html), 'and a button cannot, so the label of the picker does');
  // What is not known yet does not show, and a refusal is announced through the shell's alert region, once.
  for (const id of ['url-state', 'video-strip', 'correction-tag', 'archived-note', 'refusal-note', 'songs-box']) {
    assert(tagOf(html, id).endsWith(' hidden>'), `#${id} starts hidden`);
  }
  assert(!tagOf(html, 'refusal-note').includes('role='), 'the Note has no role of its own');

  // A stacked table keeps its meaning only through named roles.
  assert(/class="table table-stack"[^>]*role="table"/.test(tagOf(html, 'songs-table')), 'the songs table stacks on a phone');
  const headings = [...html.matchAll(/<th scope="col" role="columnheader"[^>]*>([^<]*)<\/th>/g)].map((match) => match[1]);
  assert(headings.join() === '#,歌名,原唱,開始,結束,檢查', `with six columns (${headings.join()})`);
  assert(tagOf(html, 'songs-tbody').includes('role="rowgroup"'), 'and a body for the script to fill');

  assert(!html.includes('.innerHTML'), 'the script writes text, never markup');
  console.log('vod form keeps the structure its script and the shell need');
}

function testAuroraLinksStayInTheTab(): void {
  const linksTo = (html: string, href: string): string[] => html.match(new RegExp(`<a [^>]*href="${href}"[^>]*>`, 'g')) ?? [];
  // The two of the form; the shell's nav has one of its own for each size of screen.
  const links = linksTo(render([MIZUKI]), 'https://aurora.oshi.tw/').filter((link) => link.includes('class="text-link"'));
  assert(links.length === 2 && links.every((link) => !link.includes('target=')), 'both links to Aurora open in the same tab');
  const local = render([MIZUKI], { ...DEFAULT_TOOL_ORIGINS, aurora: 'http://localhost:5173' });
  assert(linksTo(local, 'http://localhost:5173/').filter((link) => link.includes('class="text-link"')).length === 2, 'and follow the configured origin');
  assert(!local.includes('https://aurora.oshi.tw'), 'with none left at the default one');
  console.log('the links to Aurora stay in the tab, at the configured origin');
}

function testPrecheckAndLabels(): void {
  const html = render([MIZUKI]);
  const lines = [...html.matchAll(/<li data-check="([a-z]+)" data-state="todo">.*?<span class="check-text">([^<]*)</g)].map((match) => `${match[1]} ${match[2]}`);
  const expected = ['vtuber 選擇 VTuber', 'url 貼上影片連結', 'songs 貼上時間戳', 'warnings 貼上後自動檢查', 'turnstile 完成人機驗證'];
  assert(lines.join() === expected.join(), `送出前檢查 has its five lines, all to do (${lines.join()})`);
  assert(html.includes('<span id="submit-label" class="submit-label">提交 VOD</span>'), 'the button reads 提交 VOD');
  assert(html.includes('送出後可在『提交狀態』追蹤審核進度'), 'and what follows is said under it');
  const widget = /<div class="cf-turnstile"[^>]*>/.exec(html)?.[0] ?? '';
  for (const callback of ['data-callback="novaTurnstileDone"', 'data-expired-callback="novaTurnstileLost"', 'data-error-callback="novaTurnstileLost"']) {
    assert(widget.includes(callback), `the widget carries ${callback}`);
  }
  console.log('vod form has its checklist, its labels and the widget’s callbacks');
}

function testNoNativeDialogs(): void {
  const html = render([MIZUKI]);
  for (const gone of ['window.confirm', 'alert(', '<select']) {
    assert(!html.includes(gone), `the page has no ${gone}`);
  }
  console.log('vod form opens no native dialog and no native list');
}

/** What the page is drawn with: tokens for every colour, and more than a colour where forced colors drop them. */
function testCssTakesItsColoursFromTheTokens(): void {
  const style = [...render([MIZUKI]).matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((match) => match[1]).join('\n');
  const own = style.slice(style.indexOf('.video-grid {'));
  assert(own.startsWith('.video-grid {') && own.includes('#precheck {') && own.includes('.picker {'), 'the page’s own rules follow the shell’s');
  const declared = ['--tone-bg', '--tone-fg', '--tone-line'];
  const used = [...own.matchAll(/var\(\s*(--[\w-]+)/g)].map((match) => match[1]);
  const unknown = used.filter((name) => !STUDIO_TOKEN_NAMES.includes(name) && !declared.includes(name));
  assert(used.length > 0 && unknown.length === 0, `every var() names a token or a slot of the shell’s tones (${unknown.join()})`);
  const values = [...own.matchAll(/:([^;{}]+);/g)].map((match) => match[1]).join('\n');
  assert(!/#[0-9a-f]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i.test(values), 'no hex, rgb(), hsl() or the like');
  const forced = own.slice(own.indexOf('@media (forced-colors: active)'));
  assert(/tr\.is-refused \{[^}]*outline: /.test(forced), 'a refused row is outlined in forced colors');
  console.log('vod form takes its colours from the tokens');
}

/** No layout is measured here. In a browser the Note pushed a button at the edge of the window out of it. */
function testNoteByTheButtonKeepsBothNeighboursInView(): void {
  const html = render([MIZUKI]);
  const [, above, below] = /#send-note \{[^}]*scroll-margin-block: (\d+)px (\d+)px;/.exec(html) ?? [];
  // The widget is 65 px high and the button 48 px, each a gap of 16 px from the Note.
  assert(Number(above) >= 65 + 16 && Number(below) >= 48 + 16, `the Note scrolls into view with the widget and the button (${above} and ${below})`);
  console.log('the Note by the button is brought into view with the widget and the button');
}

function testCarriesTheNonce(): void {
  const html = render([MIZUKI]);
  const inlineTags = html.match(/<(?:script|style)(?:\s[^>]*)?>/g) ?? [];
  assert(inlineTags.length >= 3, `page still ships its inline tags (found ${inlineTags.length})`);
  for (const tag of inlineTags) {
    assert(tag.includes(`nonce="${NONCE}"`), `inline tag carries the nonce — ${tag.slice(0, 60)}`);
  }
  assert(!/ on[a-z]+="/.test(html), 'no inline event-handler attribute survives (the CSP blocks them)');
  console.log('VOD form stamps the nonce on every inline tag');
}

// Note: unlike page.test.ts, this file has no single top-level `html` — every test
// renders its own via render(streamers). This test follows that same pattern.
function testVodFieldLimitsReachTheForm(): void {
  const html = render([MIZUKI]);
  for (const name of ['video_url', 'stream_title', 'submitter_note'] as const) {
    const limit = VOD_FIELD_LIMITS[name];
    const found = new RegExp(`name="${name}"[^>]*maxlength="${limit}"`).test(html)
      || new RegExp(`maxlength="${limit}"[^>]*name="${name}"`).test(html);
    assert(found, `${name} input carries maxlength="${limit}"`);
  }
  console.log('VOD form maxlength attributes match the server limits');
}

interface InlineParser {
  splitArtist(info: string): [string, string];
  parseTextToSongs(text: string): Array<{ songName: string; artist: string; startSeconds: number; endSeconds: number | null }>;
  sortSongLines(text: string): string;
}

/** The song parser the page ships, run on its own. */
function inlineParser(): InlineParser {
  assert(render([]).includes(SONG_PARSE_JS), 'the page ships the song parser module');
  return new Function(`${SONG_PARSE_JS}\nreturn { splitArtist: splitArtist, parseTextToSongs: parseTextToSongs, sortSongLines: sortSongLines };`)() as InlineParser;
}

interface UrlParser {
  parseYoutubeVideoUrl(raw: string): { videoId: string; canonical: string } | null;
  videoIdOf(url: string): string | null;
}

/** The URL parser the page ships, run on its own. */
function urlParser(): UrlParser {
  assert(render([]).includes(VIDEO_URL_JS), 'the page ships the URL parser module');
  return new Function(`${VIDEO_URL_JS}\nreturn { parseYoutubeVideoUrl: parseYoutubeVideoUrl, videoIdOf: videoIdOf };`)() as UrlParser;
}

function testParsesAsTheSharedParserDoes(): void {
  // The form's parser is a port of lib/parse.ts, which Aurora runs, so both must read a line alike.
  const form = inlineParser();
  for (const info of ['A / B / Artist', 'Song/Artist', 'POP/STARS', 'Song - Artist', 'Song']) {
    const got = JSON.stringify(form.splitArtist(info));
    const want = JSON.stringify(sharedSplitArtist(info));
    assert(got === want, `the form splits ${JSON.stringify(info)} as lib/parse.ts does: ${got} vs ${want}`);
  }
  // A spaced slash with nothing before it separates an empty name from the rest, as it always has, so a title
  // that starts with "/ " reads as no title. Pinned for both copies, so that they cannot drift together.
  const leadingSlash: Array<[string, [string, string]]> = [
    ['/ Song / Artist', ['', 'Song / Artist']],
    ['/ / Artist', ['', '/ Artist']],
    ['/ Song /', ['', 'Song /']],
    ['/ Song', ['', 'Song']],
  ];
  for (const [info, split] of leadingSlash) {
    const want = JSON.stringify(split);
    const got = JSON.stringify(form.splitArtist(info));
    assert(got === want, `the form splits ${JSON.stringify(info)} as ${want}: ${got}`);
    const shared = JSON.stringify(sharedSplitArtist(info));
    assert(shared === want, `lib/parse.ts splits ${JSON.stringify(info)} as ${want}: ${shared}`);
  }
  // And on every string of up to five of the characters a split turns on (two kinds of whitespace
  // among them), so that an edit to one copy alone fails here.
  let corpus = [''];
  let compared = 0;
  for (let length = 0; length <= 5; length++) {
    for (const info of corpus) {
      const got = JSON.stringify(form.splitArtist(info));
      const want = JSON.stringify(sharedSplitArtist(info));
      assert(got === want, `the form splits ${JSON.stringify(info)} as lib/parse.ts does: ${got} vs ${want}`);
      compared++;
    }
    corpus = corpus.flatMap((prefix) => ['/', ' ', 'a', '-', '\t', '　'].map((character) => prefix + character));
  }
  assert(compared === 9331, `every string up to five characters is compared (${compared})`);
  // The paste text Nova writes for a row reads back through both parsers alike: a row with no artist keeps its
  // title and an empty artist.
  const archived = [
    { song_title: 'Song B', original_artist: '', start_timestamp: 500, end_timestamp: 620 },
  ];
  const text = formatSongsForPaste(archived);
  const read = JSON.stringify(form.parseTextToSongs(text).map((song) => [song.songName, song.artist]));
  assert(read === JSON.stringify(archived.map((song) => [song.song_title, song.original_artist])), `the form reads the paste text back as archived: ${read}`);
  assert(read === JSON.stringify(sharedParseTextToSongs(text).map((song) => [song.songName, song.artist])), 'and as lib/parse.ts does');
  console.log('vod form parses song lines as lib/parse.ts does');
}

// Nova lists a video by the id its parseYoutubeVideoUrl reads, and the form keeps a loaded list's revision under the id
// the browser's port of that parser reads (#6), so the two must read every URL alike, quirks included: the watch pattern is
// greedy, so it takes the last v= of the query. Each URL is compared on the whole result, canonical link and all, and on
// the id the form keys by. The ids are pinned too, so that an edit to Nova's parser alone fails here as well.
function testParsesUrlsAsNovaDoes(): void {
  const form = urlParser();
  const ID = 'abc-DEF_123';
  const read = (url: string): string | null => {
    const nova = parseYoutubeVideoUrl(url);
    const got = JSON.stringify(form.parseYoutubeVideoUrl(url));
    assert(got === JSON.stringify(nova), `the form reads ${JSON.stringify(url)} as Nova does: ${got} vs ${JSON.stringify(nova)}`);
    assert(form.videoIdOf(url) === (nova?.videoId ?? null), `and keys it by the id Nova reads from ${JSON.stringify(url)}`);
    return nova?.videoId ?? null;
  };
  const vectors: Array<[string, string | null]> = [
    [`https://www.youtube.com/watch?v=${ID}`, ID],
    [`https://www.youtube.com/watch?v=${ID}&t=120s`, ID],
    [`https://www.youtube.com/watch?si=x&v=${ID}`, ID],
    [`https://m.youtube.com/watch?v=${ID}`, ID],
    [`https://youtu.be/${ID}`, ID],
    [`https://youtu.be/${ID}?si=x`, ID],
    [`https://www.youtube.com/live/${ID}`, ID],
    [`https://www.youtube.com/live/${ID}?feature=share`, ID],
    [`youtube.com/watch?v=${ID}`, ID],
    [`  https://youtu.be/${ID}  `, ID],
    // The greedy match takes the last v= of the query, and the last one here ends the word "rev".
    ['https://www.youtube.com/watch?v=AAA&rev=1', '1'],
    ['https://www.youtube.com/watch?v=AAA&v=BBB', 'BBB'],
    // Nothing to read: no id, a host it does not know, a pattern in the wrong case, and no URL at all.
    ['https://www.youtube.com/watch?v=', null],
    ['https://www.youtube.com/watch?feature=share', null],
    ['https://youtu.be/', null],
    [`https://example.com/watch?v=${ID}`, null],
    [`https://YOUTU.BE/${ID}`, null],
    ['not a video url', null],
    ['', null],
  ];
  for (const [url, id] of vectors) {
    assert(read(url) === id, `Nova reads ${JSON.stringify(url)} as ${id}`);
  }
  // And every combination of a scheme, a path and a tail, so that an edit to one copy alone fails here.
  const schemes = ['', 'http://', 'https://', 'https://www.', 'www.', 'https://m.'];
  const paths = ['youtube.com/watch?', 'youtube.com/live/', 'youtu.be/', 'youtube.com/embed/', 'youtube.com/shorts/', 'example.com/'];
  const tails = ['', ID, `v=${ID}`, `v=${ID}&t=120s`, `si=x&v=${ID}`, 'v=AAA&v=BBB', 'v=AAA&rev=1', `${ID}?si=x`, 'v=', '?v='];
  let compared = 0;
  for (const scheme of schemes) {
    for (const path of paths) {
      for (const tail of tails) {
        read(`${scheme}${path}${tail}`);
        compared++;
      }
    }
  }
  assert(compared === 360, `every combination is compared (${compared})`);
  console.log('vod form reads video URLs as Nova does');
}

// The parsers end a line where the next line starts, so a song missed and typed out of its place ends across the rows
// after it (#2), and one appended below a start-only paste ends before its own start (#9). The form puts the lines in
// time order before the ends are filled, in the table and in the submission alike. The sort is no part of the ported
// parser, and the shared parser reads the sorted lines as it reads any text.
function testSortsLinesBeforeFillingEnds(): void {
  const html = render([]);
  assert(
    html.split('parseTextToSongs(sortSongLines(').length - 1 === 1,
    'the lines are read once, in time order, for the table and the submission alike',
  );

  const form = inlineParser();
  const rows = (songs: ReturnType<InlineParser['parseTextToSongs']>) => JSON.stringify(songs.map((song) => [song.songName, song.startSeconds, song.endSeconds]));
  const readSorted = (text: string) => rows(form.parseTextToSongs(form.sortSongLines(text)));

  // A song missed in the middle, typed after the rows around it.
  const missed = '0:01:40 ~ 0:03:20 A / a\n0:05:00 ~ 0:06:40 B / b\n0:04:00 Missed / m\n0:08:20 ~ 0:10:00 C / c';
  assert(
    rows(form.parseTextToSongs(missed)) === JSON.stringify([['A', 100, 200], ['B', 300, 400], ['Missed', 240, 500], ['C', 500, 600]]),
    'unsorted, Missed would end where the next line starts, across B',
  );
  assert(
    readSorted(missed) === JSON.stringify([['A', 100, 200], ['Missed', 240, 300], ['B', 300, 400], ['C', 500, 600]]),
    `sorted, Missed ends where B starts: ${readSorted(missed)}`,
  );

  // A start-only paste with a song appended at the bottom.
  const appended = '0:10:00 Alpha / A\n0:20:00 Beta / B\n0:30:00 Gamma / C\n0:15:00 Delta / D';
  assert(
    readSorted(appended) === JSON.stringify([['Alpha', 600, 900], ['Delta', 900, 1200], ['Beta', 1200, 1800], ['Gamma', 1800, null]]),
    `every end is the start of the next row in time, the last row's none: ${readSorted(appended)}`,
  );

  // Equal starts keep the order they were typed in.
  const tied = '0:02:00 ~ 0:03:00 First / x\n0:01:00 ~ 0:01:30 Early / x\n0:02:00 ~ 0:04:00 Second / x\n0:02:00 ~ 0:05:00 Third / x';
  assert(
    readSorted(tied) === JSON.stringify([['Early', 60, 90], ['First', 120, 180], ['Second', 120, 240], ['Third', 120, 300]]),
    `rows that start together stay as typed: ${readSorted(tied)}`,
  );

  // A line comes back as it was typed, numbering and bullets included; one the parser cannot read is dropped, as
  // parseTextToSongs drops it, so the sort leaves no line for the parser to read differently.
  assert(
    form.sortSongLines('02. 0:10:00 B / b\n- 0:05:00 A / a') === '- 0:05:00 A / a\n02. 0:10:00 B / b',
    'the lines are only reordered',
  );
  const noisy = 'Setlist 2026/09/01\n\n0:20:00 Late / l\nnot a line\n0:10:00\n0:05:00 Early / e';
  assert(form.sortSongLines(noisy) === '0:05:00 Early / e\n0:20:00 Late / l', 'blank, untimed and title-less lines are dropped');
  assert(form.sortSongLines('') === '' && form.sortSongLines('nothing to read') === '', 'no readable line sorts to no text');
  assert(readSorted('') === '[]', 'and reads as no songs');

  // The sorted lines read as the shared parser reads them, and a list already in order is left as it is.
  const shared = (text: string) => JSON.stringify(sharedParseTextToSongs(text).map((song) => [song.songName, song.startSeconds, song.endSeconds]));
  for (const text of [missed, appended, tied, noisy]) {
    assert(readSorted(text) === shared(form.sortSongLines(text)), `the form and lib/parse.ts read the sorted lines alike: ${JSON.stringify(text)}`);
  }
  const ordered = '01. 0:00:30 ~ 0:05:30 歌名 / 原唱\n02. 0:05:30 ~ 0:10:00 另一首歌 / 歌手\n03. 0:10:00 Last';
  assert(form.sortSongLines(ordered) === ordered, 'a list in time order comes back unchanged');
  assert(readSorted(ordered) === shared(ordered), 'and reads as lib/parse.ts reads it');
  console.log('vod form puts lines in time order before it fills ends');
}

function main(): void {
  testEscapesStreamerFields();
  testRendersValidStreamerSlug();
  testRejectsInvalidStreamerSlug();
  testFormReadsNoAdminState();
  testFormStructure();
  testAuroraLinksStayInTheTab();
  testPrecheckAndLabels();
  testNoNativeDialogs();
  testCssTakesItsColoursFromTheTokens();
  testNoteByTheButtonKeepsBothNeighboursInView();
  testCarriesTheNonce();
  testVodFieldLimitsReachTheForm();
  testParsesAsTheSharedParserDoes();
  testParsesUrlsAsNovaDoes();
  testSortsLinesBeforeFillingEnds();
  console.log('vod-page.test: all passed');
}

try {
  main();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}
