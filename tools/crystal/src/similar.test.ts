import * as assert from 'node:assert/strict';

import app from './index';
import type { Bindings, TicketRow } from './types';
import { ticketsDb } from '../tests/tickets-db';

async function test(name: string, fn: () => Promise<void>): Promise<void> {
  try {
    await fn();
    console.log(`✓ ${name}`);
  } catch (err) {
    console.error(`✗ ${name}`);
    throw err;
  }
}

function makeTicket(overrides: Partial<TicketRow> = {}): TicketRow {
  return {
    id: 'crys-deadbeef',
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

function makeEnv(rows: TicketRow[]): Bindings {
  return {
    DB: ticketsDb(rows),
    TURNSTILE_SITE_KEY: 'site-key',
    TURNSTILE_SECRET_KEY: 'secret-key',
  };
}

async function similar(rows: TicketRow[], q: string): Promise<Array<{ id: string; status: string }>> {
  const url = `https://crystal.test/api/similar?q=${encodeURIComponent(q)}&limit=10`;
  const res = await app.fetch(new Request(url), makeEnv(rows));
  assert.equal(res.status, 200);
  const json = (await res.json()) as { data: Array<{ id: string; status: string }> };
  return json.data;
}

async function main(): Promise<void> {
  await test('api/similar only returns replied or closed public tickets', async () => {
    const data = await similar(
      [
        makeTicket({ id: 'replied-public', title: 'Duplicate public answer', status: 'replied' }),
        makeTicket({
          id: 'pending-public',
          title: 'Secret draft duplicate title',
          status: 'pending',
          replied_at: null,
        }),
        makeTicket({
          id: 'pending-private',
          title: 'Duplicate private draft',
          is_public_reply_allowed: 0,
          status: 'pending',
          replied_at: null,
        }),
      ],
      'duplicate',
    );

    assert.deepEqual(data.map((ticket) => ticket.id), ['replied-public']);
  });

  await test('api/similar does not expose pending body matches as a keyword oracle', async () => {
    const data = await similar(
      [
        makeTicket({
          id: 'pending-body-match',
          title: 'Unrelated pending title',
          body: 'The hidden oracle token is only in the body.',
          status: 'pending',
          replied_at: null,
        }),
        makeTicket({ id: 'replied-nonmatch', title: 'Visible public answer', body: 'No matching token here.' }),
      ],
      'oracle',
    );

    assert.deepEqual(data, []);
  });
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
