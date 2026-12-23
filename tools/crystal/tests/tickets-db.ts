// Crystal's schema.sql over real SQL, for tests that run the production queries: the node:sqlite D1 shim of the admin
// tests, with D1's limit on LIKE patterns, which plain SQLite does not have.
import { URL } from 'node:url';
import { SQLiteD1 } from '../../../admin/tests/sqlite-d1';
import type { TicketRow } from '../src/types';

/** A new database that holds `rows`. */
export function ticketsDb(rows: TicketRow[]): D1Database {
  const db = new SQLiteD1(new URL('../schema.sql', import.meta.url));
  db.enforceD1LikeLimit();
  for (const row of rows) {
    const columns = Object.keys(row);
    db.sqlite
      .prepare(`INSERT INTO tickets (${columns.join(', ')}) VALUES (${columns.map(() => '?').join(', ')})`)
      .run(...Object.values(row));
  }
  return db.binding;
}
