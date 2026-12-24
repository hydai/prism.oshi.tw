import assert from 'node:assert/strict';
import { test } from 'node:test';
import { taiwanDate, taiwanTime } from './taiwan-time';

test('a stored time is given in Taiwan, eight hours ahead of UTC', () => {
  assert.equal(taiwanTime('2026-12-20 10:00:00'), '2026-12-20 18:00', 'as SQLite writes it');
  assert.equal(taiwanTime('2026-12-20T10:00:59.999Z'), '2026-12-20 18:00', 'as toISOString does');
});

test("a date is Taiwan's, where a day begins eight hours before UTC's", () => {
  assert.equal(taiwanDate('2026-12-31T15:59:59Z'), '2026-12-31', 'a second before midnight');
  assert.equal(taiwanDate('2026-12-31T16:00:00Z'), '2027-01-01', 'midnight');
  assert.equal(taiwanDate('2024-02-28 23:59:59'), '2024-02-29', 'a minute to eight in the morning, on a leap day');
  assert.equal(taiwanDate('2024-02-29 00:00:00'), '2024-02-29', 'eight in the morning, when both days are the same');
});

test('what is no time gives neither', () => {
  for (const stored of [null, '', '2026-12-20', '2026-13-45T99:99:00Z']) {
    assert.equal(taiwanTime(stored), '', `the time of ${stored}`);
    assert.equal(taiwanDate(stored), '', `the date of ${stored}`);
  }
});
