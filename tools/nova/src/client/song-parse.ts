/**
 * Client module: reading a pasted song list, for Nova's VOD form. For what a client module is, see
 * tools/shared/web/client/storage.ts. It reads no page and builds nothing.
 *
 * The parser is a port of lib/parse.ts, which Aurora runs, so the two must read a line alike
 * (../vod-page.test.ts compares them). The line order is not in lib/parse.ts.
 *
 * Declares:
 * - `secondsToTimestamp(sec)`: `m:ss`, or `h:mm:ss` from an hour on, as the form shows a time.
 * - `splitArtist(info)`: `[songName, artist]`, the artist being `''` when nothing separates one.
 * - `parseSongLine(line)`: `{ startSeconds, endSeconds, songName, artist }`, with `endSeconds` `null` when the
 *   line gives no end; `null` for a line with no start time, or with nothing after its times.
 * - `parseTextToSongs(text)`: a `{ songName, artist, startSeconds, endSeconds, startTimestamp, endTimestamp }`
 *   for each readable line, in the order of the text. A line that gives no end takes the start of the next one;
 *   the last keeps `null` for both of its ends.
 * - `sortSongLines(text)`: the readable lines of `text` in time order, to be parsed after that.
 * - `secondsToHMS(sec)`: always `h:mm:ss`, as Nova's submit route reads a time.
 */
export const SONG_PARSE_JS = String.raw`
var LINE_TS_RE = /^(?:(\d{1,2}):)?(\d{1,2}):(\d{2})/;
var RANGE_END_RE = /^(?:~|-|\u2013|\u2014)\s*(?:(\d{1,2}):)?(\d{1,2}):(\d{2})/;

function secondsToTimestamp(sec) {
  var h = Math.floor(sec / 3600);
  var rem = sec % 3600;
  var m = Math.floor(rem / 60);
  var s = rem % 60;
  var mm = String(m).padStart(2, '0');
  var ss = String(s).padStart(2, '0');
  return h ? h + ':' + mm + ':' + ss : m + ':' + ss;
}

function splitArtist(info) {
  var slashM = info.match(/\s*\/\s+|\s+\/\s*/);
  if (slashM) return [info.slice(0, slashM.index).trim(), info.slice(slashM.index + slashM[0].length).trim()];
  var dashM = info.match(/\s+-\s+/);
  if (dashM) return [info.slice(0, dashM.index).trim(), info.slice(dashM.index + dashM[0].length).trim()];
  var bare = info.indexOf('/');
  if (bare !== -1) {
    var n = info.slice(0, bare).trim(), a = info.slice(bare + 1).trim();
    if (n && a) return [n, a];
  }
  return [info.trim(), ''];
}

function parseSongLine(line) {
  line = line.trim();
  if (!line) return null;
  line = line.replace(/^[\u2500-\u257F\s]+/, '');
  if (!line) return null;
  line = line.replace(/^(?:\d+\.\s*|\d+\)\s+|#\d+\s+)/, '');
  line = line.replace(/^[-*+]\s+/, '');
  var tsM = line.match(LINE_TS_RE);
  if (!tsM) return null;
  var h = tsM[1] ? parseInt(tsM[1], 10) : 0;
  var startSec = h * 3600 + parseInt(tsM[2], 10) * 60 + parseInt(tsM[3], 10);
  var rest = line.slice(tsM[0].length).trim();
  var endSec = null;
  var rangeM = rest.match(RANGE_END_RE);
  if (rangeM) {
    var rh = rangeM[1] ? parseInt(rangeM[1], 10) : 0;
    endSec = rh * 3600 + parseInt(rangeM[2], 10) * 60 + parseInt(rangeM[3], 10);
    rest = rest.slice(rangeM[0].length).trim();
  }
  var sepM = rest.match(/^(?:-\s+|\u2013\s+|\u2014\s+)/);
  if (sepM) rest = rest.slice(sepM[0].length).trim();
  if (!rest) return null;
  var parts = splitArtist(rest);
  return { startSeconds: startSec, endSeconds: endSec, songName: parts[0], artist: parts[1] };
}

function parseTextToSongs(text) {
  var raw = [];
  var lines = text.split('\n');
  for (var i = 0; i < lines.length; i++) {
    var p = parseSongLine(lines[i]);
    if (p) raw.push(p);
  }
  var result = [];
  for (var i = 0; i < raw.length; i++) {
    var s = raw[i];
    var end = s.endSeconds;
    if (end === null && i + 1 < raw.length) end = raw[i + 1].startSeconds;
    result.push({
      songName: s.songName,
      artist: s.artist,
      startSeconds: s.startSeconds,
      endSeconds: end,
      startTimestamp: secondsToTimestamp(s.startSeconds),
      endTimestamp: end !== null ? secondsToTimestamp(end) : null,
    });
  }
  return result;
}

// --- Line order (not in lib/parse.ts) ---
// The parser ends a line where the next line starts, so a song missed and typed out of its place would end across
// the rows after it, and one appended below a start-only paste would end before its own start. The readable lines
// are put in time order first and then read, so each end is filled from the next row in time. A line sorts by the
// start parseSongLine reads and comes back as typed. Lines that start together keep their order: the index breaks
// the tie, whatever the engine's sort does. A line the parser cannot read is dropped, as parseTextToSongs drops it.
// Aurora's parseTextToSongsByStart (tools/aurora/src/lib/parse.ts) sorts the same way: the two must behave alike.
function sortSongLines(text) {
  var lines = text.split('\n');
  var readable = [];
  for (var i = 0; i < lines.length; i++) {
    var song = parseSongLine(lines[i]);
    if (song) readable.push({ line: lines[i], start: song.startSeconds, index: i });
  }
  readable.sort(function(a, b) { return a.start - b.start || a.index - b.index; });
  return readable.map(function(entry) { return entry.line; }).join('\n');
}

function secondsToHMS(sec) {
  var h = Math.floor(sec / 3600);
  var m = Math.floor((sec % 3600) / 60);
  var s = sec % 60;
  return h + ':' + String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0');
}
`;
