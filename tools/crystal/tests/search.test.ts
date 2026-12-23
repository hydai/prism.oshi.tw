// The Q&A search (searchTickets in src/db.ts) over real SQL, as /qa, /api/qa and /api/similar run it. The database takes
// a LIKE pattern of 50 bytes at most, as D1 does. The search used to bind patterns, so a word of 17 Chinese characters
// answered 500: the Q&A page became an error page, and the report form lost its hints about similar questions.
import { strict as assert } from 'node:assert';
import { searchTickets } from '../src/db';
import app from '../src/index';
import type { Bindings, TicketRow } from '../src/types';
import { ticketsDb } from './tickets-db';

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

/** A ticket that the Q&A shows. */
function ticket(overrides: Partial<TicketRow> & { id: string }): TicketRow {
  return {
    type: 'bug',
    title: 'Title',
    body: 'Body',
    nickname: '',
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

/** The ids that a search answers, in its order, and its total. */
async function search(
  rows: TicketRow[],
  q: string,
  opts: { typeFilter?: string; page?: number; limit?: number } = {},
): Promise<{ ids: string[]; total: number }> {
  const { tickets, total } = await searchTickets(ticketsDb(rows), { q, scope: 'public_replied', ...opts });
  return { ids: tickets.map((row) => row.id), total };
}

async function get(rows: TicketRow[], path: string, q: string): Promise<Response> {
  const env: Bindings = { DB: ticketsDb(rows), TURNSTILE_SITE_KEY: 'site-key', TURNSTILE_SECRET_KEY: 'secret-key' };
  return app.fetch(new Request(`https://crystal.test${path}?q=${encodeURIComponent(q)}`), env);
}

// 18 characters without a space, so one word of 54 bytes.
const LONG_TITLE = '手機版播放清單在背景播放時會自動停止';
const LONG = [
  ticket({ id: 'long', title: LONG_TITLE }),
  ticket({ id: 'short', title: '播放清單可以分享嗎' }),
];

async function main(): Promise<void> {
  await test('/qa finds a ticket by its full title, however long', async () => {
    const res = await get(LONG, '/qa', LONG_TITLE);
    assert.equal(res.status, 200);
    const html = await res.text();
    assert.ok(html.includes(`>${LONG_TITLE}</`), 'the ticket is listed');
    assert.ok(!html.includes('播放清單可以分享嗎'), 'and no other');
  });

  await test('/api/similar finds it too, while its title is typed into the report form', async () => {
    const res = await get(LONG, '/api/similar', LONG_TITLE);
    assert.equal(res.status, 200);
    const { data } = (await res.json()) as { data: { id: string }[] };
    assert.deepEqual(data.map((row) => row.id), ['long']);
  });

  // No word here is over 15 bytes, but the whole search is 54, and the score looks for it at the start of a title.
  await test('short words that are long together find it as well', async () => {
    assert.deepEqual(await search(LONG, '手機版 播放清單 在背景播放 會自動停止'), { ids: ['long'], total: 1 });
  });

  await test('every word has to be there: in the title, the body or the reply, whatever the ASCII case', async () => {
    const rows = [
      ticket({ id: 'spread', title: 'Playlist', body: 'It stops', admin_reply: 'Use Chrome' }),
      ticket({ id: 'one-word', title: 'Playlist', body: 'It plays', admin_reply: 'Use Chrome' }),
      ticket({ id: 'no-reply', title: 'playlist STOPS in chrome', status: 'closed', admin_reply: '' }),
    ];
    assert.deepEqual((await search(rows, 'PLAYLIST stops chrome')).ids.sort(), ['no-reply', 'spread']);
    assert.deepEqual(await search(rows, 'playlist rewinds'), { ids: [], total: 0 });
  });

  await test('percent signs, underscores and backslashes mean themselves', async () => {
    const rows = [
      ticket({ id: 'percent', title: 'Stuck at 100% forever' }),
      ticket({ id: 'thousand', title: 'Stuck at 1000 songs' }),
      ticket({ id: 'under', title: 'my_list' }),
      ticket({ id: 'space', title: 'my list' }),
      ticket({ id: 'path', title: 'C:\\songs' }),
    ];
    assert.deepEqual((await search(rows, '100%')).ids, ['percent']);
    assert.deepEqual((await search(rows, 'my_list')).ids, ['under']);
    assert.deepEqual((await search(rows, 'c:\\songs')).ids, ['path']);
  });

  // The better the match, the older the ticket, so only the score puts them in this order. `reply` and `body` tie.
  await test('a title that starts with the search comes first, then titles, then the rest, newest first', async () => {
    const at = (day: number) => ({ replied_at: `2026-06-0${day}T00:00:00Z` });
    const rows = [
      ticket({ id: 'body', body: 'The playlist forgets shuffle', ...at(4) }),
      ticket({ id: 'reply', admin_reply: 'Shuffle the playlist again', ...at(5) }),
      ticket({ id: 'both', body: 'The playlist forgets shuffle', admin_reply: 'Shuffle the playlist again', ...at(3) }),
      ticket({ id: 'title', title: 'Playlist bug: playlist shuffle is odd', ...at(2) }),
      ticket({ id: 'start', title: 'Playlist shuffle is odd', ...at(1) }),
    ];
    assert.deepEqual((await search(rows, 'playlist shuffle')).ids, ['start', 'title', 'both', 'reply', 'body']);
  });

  await test('a type narrows the search, and its pages follow on', async () => {
    const at = (day: number) => ({ replied_at: `2026-06-0${day}T00:00:00Z` });
    const rows = [
      ticket({ id: 'ui-1', type: 'ui', title: 'Playlist', ...at(1) }),
      ticket({ id: 'ui-2', type: 'ui', title: 'Playlist', ...at(2) }),
      ticket({ id: 'ui-3', type: 'ui', title: 'Playlist', ...at(3) }),
      ticket({ id: 'bug', type: 'bug', title: 'Playlist', ...at(4) }),
    ];
    assert.deepEqual(await search(rows, 'playlist', { typeFilter: 'ui', limit: 2 }), { ids: ['ui-3', 'ui-2'], total: 3 });
    assert.deepEqual(await search(rows, 'playlist', { typeFilter: 'ui', limit: 2, page: 2 }), { ids: ['ui-1'], total: 3 });
  });

  console.log('\nAll search tests passed.');
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
