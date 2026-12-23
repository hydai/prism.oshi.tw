/**
 * Client module: what a contributor has sent or follows, kept in this browser only (spec §6.5). For
 * what a client module is, see tools/shared/web/client/storage.ts.
 *
 * The store is one value under `nova:mine`: a JSON array of entries, newest first, at most 30, one per
 * id. Nothing in it is ever sent. An entry is
 * `{ id, kind, correction, addedAt, source, vtuber, label, songCount, videoId, resend, resentAs }`:
 * - `id`: `sub-` or `vod-` and 8 lower-case hex digits. `kind` is what the id says: `'vtuber'` or
 *   `'vod'`.
 * - `correction`: whether the submission corrects an archived list, which its id does not say. It is
 *   `true` only when stored as exactly `true`, and it comes from Nova's own answer to the
 *   contributor's submission (`kind: 'correction'`), so a `?track=` entry never has it.
 * - `addedAt`: ms, when it was stored. `source`: `'own'` (sent from here), `'track'` (a `?track=`
 *   link) or `'lookup'` (typed in).
 * - `vtuber`: `{ slug, name }` or `null`. `label`: the stream title, or the VTuber's name.
 * - `songCount` (a number) and `videoId` (a string), or `null`.
 * - `resend`: what the form held when it was sent, by field name, kept so that 重新提交 can refill it, or `null`.
 *   Its `autofill` says which of those values a lookup had filled in, and of which video or channel (./autofill.ts);
 *   without it, all of them are the contributor's own.
 * - `resentAs`: the id of the submission that replaced this one, or `null`.
 *
 * Declares:
 * - `isTrackableId(text)`: whether `text` is such an id, exactly: nothing is trimmed or lower-cased.
 * - `trackKindOf(id)`: `'vod'` for a `vod-` id, else `'vtuber'`.
 * - `createTrackingStore(storage, now)`: `{ usable, list(), get(id), add(entry), fullOfOwn(),
 *   update(id, patch), remove(id), markResent(oldId, newId) }` over the object `openStorage` returns,
 *   or `null`, which makes `usable` false and the store inert; `now()` returns ms, like `Date.now`.
 *   Every call reads storage again, because another tab may have written since. None of them throws.
 *   - `list()`: the entries, newest first. An entry with a bad id, a `kind` that does not match its id
 *     or no finite `addedAt` is left out, as is a later entry with an id already seen, and everything
 *     past 30. A stored value that is not an array lists nothing. A field of the wrong type reads as its
 *     empty value (`''` for `label`, `false` for `correction`, `null` for the rest) and an unknown
 *     `source` as `'track'`, so that a page never prints "undefined" or trips over what storage holds.
 *     The next write stores only what `list()` gave.
 *   - `get(id)`: the entry, or `null`.
 *   - `add(entry)`: puts it first, in place of any entry with the same id; an entry with no finite
 *     `addedAt` is stamped with `now()`. When 30 others are stored, the oldest one whose source is
 *     not `'own'` makes room for it; when all 30 are own entries, an own entry takes the place of the
 *     oldest one, and any other is not stored. Returns whether it was stored: `false` for that, for a
 *     bad id or kind, unusable storage or a refused write.
 *   - `fullOfOwn()`: whether it holds 30 own entries, so that `add` stores no `'track'` or `'lookup'`
 *     entry with a new id.
 *   - `update(id, patch)`: copies the patch's properties onto the entry, passing over those whose value
 *     is `undefined`. It cannot change `id` or `kind`, and an `addedAt` that is not a finite number is
 *     ignored. Any other value of the wrong type is stored as `list()` would read it, so it clears the
 *     field: `{ label: 5 }` leaves `''`.
 *   - `remove(id)`: takes the entry out.
 *   - `markResent(oldId, newId)`: sets `resentAs` on `oldId`'s entry; nothing when the two are equal.
 *   - `update`, `remove` and `markResent` on an id that is not stored write nothing.
 *
 * Helpers and variables carry the `tracking` prefix.
 */
export const TRACKING_JS = `
var trackingKey = 'nova:mine';
var trackingCap = 30;

function isTrackableId(text) {
  return typeof text === 'string' && /^(sub|vod)-[0-9a-f]{8}$/.test(text);
}

function trackKindOf(id) {
  return id.indexOf('vod-') === 0 ? 'vod' : 'vtuber';
}

function trackingIsObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function trackingNumber(value) {
  return typeof value === 'number' && isFinite(value) ? value : null;
}

function trackingText(value) {
  return typeof value === 'string' ? value : null;
}

function trackingVtuber(value) {
  if (!trackingIsObject(value) || typeof value.slug !== 'string' || typeof value.name !== 'string') return null;
  return { slug: value.slug, name: value.name };
}

function trackingEntry(value) {
  if (!trackingIsObject(value) || !isTrackableId(value.id) || value.kind !== trackKindOf(value.id)) return null;
  if (trackingNumber(value.addedAt) === null) return null;
  return {
    id: value.id,
    kind: value.kind,
    correction: value.correction === true,
    addedAt: value.addedAt,
    source: value.source === 'own' || value.source === 'lookup' ? value.source : 'track',
    vtuber: trackingVtuber(value.vtuber),
    label: trackingText(value.label) || '',
    songCount: trackingNumber(value.songCount),
    videoId: trackingText(value.videoId),
    resend: trackingIsObject(value.resend) ? value.resend : null,
    resentAs: trackingText(value.resentAs)
  };
}

function trackingRead(storage) {
  var raw = storage ? storage.get(trackingKey) : null;
  if (raw === null) return [];
  var data;
  try {
    data = JSON.parse(raw);
  } catch (e) {
    return [];
  }
  if (!Array.isArray(data)) return [];
  var entries = [];
  var seen = {};
  for (var i = 0; i < data.length && entries.length < trackingCap; i++) {
    var entry = trackingEntry(data[i]);
    if (entry && !seen[entry.id]) {
      seen[entry.id] = true;
      entries.push(entry);
    }
  }
  return entries;
}

/**
 * The index, in a full list (newest first), of the entry that makes room for one from source: the
 * oldest that was not sent from here, else, for one that was, the oldest of all. -1 when there is
 * none to give up.
 */
function trackingEvictee(entries, source) {
  for (var i = entries.length - 1; i >= 0; i--) {
    if (entries[i].source !== 'own') return i;
  }
  return source === 'own' ? entries.length - 1 : -1;
}

function trackingWrite(storage, entries) {
  if (!storage) return false;
  var text;
  try {
    text = JSON.stringify(entries);
  } catch (e) {
    return false;
  }
  return storage.set(trackingKey, text);
}

function trackingFind(entries, id) {
  for (var i = 0; i < entries.length; i++) {
    if (entries[i].id === id) return i;
  }
  return -1;
}

function createTrackingStore(storage, now) {
  var store = {
    usable: !!storage,
    list: function () {
      return trackingRead(storage);
    },
    get: function (id) {
      var entries = trackingRead(storage);
      var at = trackingFind(entries, id);
      return at === -1 ? null : entries[at];
    },
    add: function (entry) {
      var candidate = Object.assign({}, entry);
      if (trackingNumber(candidate.addedAt) === null) candidate.addedAt = now();
      var clean = trackingEntry(candidate);
      if (!clean) return false;
      var others = trackingRead(storage).filter(function (other) {
        return other.id !== clean.id;
      });
      if (others.length === trackingCap) {
        var out = trackingEvictee(others, clean.source);
        if (out === -1) return false;
        others.splice(out, 1);
      }
      return trackingWrite(storage, [clean].concat(others));
    },
    fullOfOwn: function () {
      var entries = trackingRead(storage);
      return entries.length === trackingCap && trackingEvictee(entries, 'lookup') === -1;
    },
    update: function (id, patch) {
      var entries = trackingRead(storage);
      var at = trackingFind(entries, id);
      if (at === -1) return;
      var old = entries[at];
      var changes = patch || {};
      var merged = Object.assign({}, old);
      Object.keys(changes).forEach(function (name) {
        if (changes[name] !== undefined) merged[name] = changes[name];
      });
      merged.id = old.id;
      merged.kind = old.kind;
      if (trackingNumber(merged.addedAt) === null) merged.addedAt = old.addedAt;
      entries[at] = trackingEntry(merged);
      trackingWrite(storage, entries);
    },
    remove: function (id) {
      var entries = trackingRead(storage);
      var kept = entries.filter(function (entry) {
        return entry.id !== id;
      });
      if (kept.length < entries.length) trackingWrite(storage, kept);
    },
    markResent: function (oldId, newId) {
      if (oldId !== newId) store.update(oldId, { resentAs: newId });
    }
  };
  return store;
}
`;
