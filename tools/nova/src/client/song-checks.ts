/**
 * Client module: what is worth a look in a list of songs before it is sent, for Nova's VOD form (spec
 * §6.4.1). For what a client module is, see tools/shared/web/client/storage.ts. It reads no page and builds
 * nothing.
 *
 * A row is `{ name, artist, startSeconds, endSeconds }`, `endSeconds` being `null` for none. The rows are those
 * of the form's table, in its order, and a message calls a row by its number there, counted from 1.
 *
 * Declares:
 * - `checkSongRows(rows)`: one `{ issues }` per row, in order, each issue `{ code, tone, text }`:
 *   - `no-title` (warn), 沒有歌名（會略過）: the title is blank, so the row is not stored. It is the row's only
 *     issue: Nova drops such a row and reads nothing else of it, so nothing else of it may hold a list back.
 *   - `end-not-after-start` (danger), 結束不晚於開始: a titled row has an end, and it does not come after its
 *     start. The end is read as Nova's submit route reads it (the song loop in ../index.ts): where the row right
 *     below is untitled and starts exactly where this one ends, the end is the next titled row's start, or none.
 *   - `no-artist` (warn), 缺原唱: a titled row whose artist is blank.
 *   - `duplicate` (warn), 與第 n 首重複: a titled row whose title and artist an earlier titled row has,
 *     ignoring case and all spacing; n is the number of the first such row.
 *   Rows are not checked for order: the form sorts its lines by start.
 * - `isSubmitBlocked(checks)`: whether any row has a danger issue.
 * - `checkSummary(checks)`: `{ parsed, warnings, errors }`: how many rows have a title, how many warn issues
 *   there are (an untitled row's among them, so that a line about to be skipped never reads as no warning),
 *   and how many danger issues.
 * - `receiptWarnings(checks)`: what was sent along despite a warning, a sentence each, row by row.
 * - `rowFromRefusal(message, sentRows)`: the row that a refusal `第 n 首：…` of Nova's names, as
 *   `sentRows[n - 1]`, `sentRows` being the table row of each song sent, in order. The form sends every row it
 *   parsed, the untitled ones too (Nova drops them), so that is normally every row of the table. `null` for a
 *   message that names none.
 *
 * Helpers carry the `songChecks` prefix.
 */
export const SONG_CHECKS_JS = String.raw`
function songChecksIssue(code, tone, text) {
  return { code: code, tone: tone, text: text };
}

// Title and artist without case or spacing, kept apart by a line break, which the spacing rule leaves in neither.
function songChecksKey(row) {
  return [row.name, row.artist].map(function (text) {
    return text.toLowerCase().replace(/\s+/g, '');
  }).join('\n');
}

// The end Nova reads for a titled row. The parsers end a line where the next one starts, so a row can end at the
// start of an untitled line right below it, which Nova drops: it then takes the next titled row's start, or none.
function songChecksEnd(rows, index) {
  var end = rows[index].endSeconds;
  var below = rows[index + 1];
  if (below === undefined || below.name.trim() !== '' || below.startSeconds !== end) return end;
  for (var next = index + 2; next < rows.length; next += 1) {
    if (rows[next].name.trim() !== '') return rows[next].startSeconds;
  }
  return null;
}

function checkSongRows(rows) {
  var firstNumbers = {};
  return rows.map(function (row, index) {
    if (row.name.trim() === '') return { issues: [songChecksIssue('no-title', 'warn', '沒有歌名（會略過）')] };
    var issues = [];
    var end = songChecksEnd(rows, index);
    if (end !== null && end <= row.startSeconds) {
      issues.push(songChecksIssue('end-not-after-start', 'danger', '結束不晚於開始'));
    }
    if (row.artist.trim() === '') issues.push(songChecksIssue('no-artist', 'warn', '缺原唱'));
    var key = songChecksKey(row);
    if (firstNumbers[key] === undefined) {
      firstNumbers[key] = index + 1;
    } else {
      issues.push(songChecksIssue('duplicate', 'warn', '與第 ' + firstNumbers[key] + ' 首重複'));
    }
    return { issues: issues };
  });
}

function isSubmitBlocked(checks) {
  return checks.some(function (check) {
    return check.issues.some(function (issue) {
      return issue.tone === 'danger';
    });
  });
}

function checkSummary(checks) {
  var summary = { parsed: 0, warnings: 0, errors: 0 };
  checks.forEach(function (check) {
    var titled = true;
    check.issues.forEach(function (issue) {
      if (issue.code === 'no-title') titled = false;
      if (issue.tone === 'warn') summary.warnings += 1;
      if (issue.tone === 'danger') summary.errors += 1;
    });
    if (titled) summary.parsed += 1;
  });
  return summary;
}

function receiptWarnings(checks) {
  var warnings = [];
  checks.forEach(function (check, index) {
    var number = index + 1;
    check.issues.forEach(function (issue) {
      if (issue.code === 'no-title') warnings.push('第 ' + number + ' 行沒有歌名，已略過');
      if (issue.code === 'no-artist') warnings.push('第 ' + number + ' 首沒有填原唱');
      // The issue's own text names the earlier song: 與第 n 首重複.
      if (issue.code === 'duplicate') warnings.push('第 ' + number + ' 首' + issue.text);
    });
  });
  return warnings;
}

function rowFromRefusal(message, sentRows) {
  var named = /^第 (\d+) 首：/.exec(message);
  var row = named ? sentRows[Number(named[1]) - 1] : undefined;
  return row === undefined ? null : row;
}
`;
