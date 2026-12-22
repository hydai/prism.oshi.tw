/**
 * Pairs of global works that a curator marked as different songs in the
 * Harmonizer (table `distinct_work_pairs`, migration 0014). The scan does not
 * suggest a marked pair, and both merges refuse it until the mark is undone. A
 * mark is about works, so it holds in every channel.
 *
 * Both writes are bound to the catalog revision of the scan that the curator
 * judged, as a merge is: they answer `null`, and write nothing, once the
 * catalog has changed. The revision they return is read in the same batch, so
 * the scan on screen stays usable for the next request.
 */
import { songName } from '../shared/song-groups';
import type { NamedSong } from '../shared/song-groups';
import type { DistinctWorkPair, HarmonizeDistinctBody, HarmonizeDistinctUndoBody } from '../shared/types';

interface DistinctPairRow {
  low_work_id: string;
  low_title: string;
  low_artist: string;
  high_work_id: string;
  high_title: string;
  high_artist: string;
  marked_at: string;
}

const REVISION_SQL = 'SELECT revision FROM work_match_state WHERE id = 1';

function revisionOf(result: D1Result | undefined): number {
  const state = result?.results[0] as { revision?: number | string } | undefined;
  const revision = Number(state?.revision);
  if (!Number.isSafeInteger(revision) || revision < 0) {
    throw new Error('Global work review state is missing or invalid; apply migration 0006');
  }
  return revision;
}

/**
 * Reads the marks on the songs of this channel, newest first. One of the two songs is enough: an edit
 * can leave no channel with both, and the mark must still be found somewhere to be undone. The CROSS JOIN
 * keeps SQLite from going through all songs of the channel for every mark.
 */
export function distinctPairsStatement(db: D1Database, streamerId: string): D1PreparedStatement {
  return db.prepare(
    `SELECT pair.low_work_id, low.title AS low_title, low.original_artist AS low_artist,
            pair.high_work_id, high.title AS high_title, high.original_artist AS high_artist,
            pair.marked_at
     FROM distinct_work_pairs AS pair
     JOIN works AS low ON low.id = pair.low_work_id
     JOIN works AS high ON high.id = pair.high_work_id
     WHERE EXISTS (
       SELECT 1
       FROM song_work_links AS link
       CROSS JOIN songs AS song ON song.id = link.song_id
       WHERE link.work_id IN (pair.low_work_id, pair.high_work_id) AND song.streamer_id = ?
     )
     ORDER BY pair.marked_at DESC, pair.low_work_id, pair.high_work_id`,
  ).bind(streamerId);
}

/** The pairs `distinctPairsStatement` read. Who marked them stays in the database. */
export function distinctPairsOf(result: D1Result): DistinctWorkPair[] {
  return (result.results as unknown as DistinctPairRow[]).map((row) => ({
    works: [
      { id: row.low_work_id, title: row.low_title, originalArtist: row.low_artist },
      { id: row.high_work_id, title: row.high_title, originalArtist: row.high_artist },
    ],
    markedAt: row.marked_at,
  }));
}

/**
 * Marks every work on one side as a different song from every work on the other.
 * A pair that is marked already keeps its mark. The IDs are inserted as sent, so
 * one without a work fails on its foreign key and takes the whole batch with it.
 */
export async function markDistinctWorks(
  db: D1Database,
  streamerId: string,
  { workIds, otherWorkIds, revision }: HarmonizeDistinctBody,
  markedBy: string,
): Promise<{ distinctPairs: DistinctWorkPair[]; revision: number } | null> {
  const [before, , pairs, after] = await db.batch([
    db.prepare(REVISION_SQL),
    db.prepare(
      `INSERT INTO distinct_work_pairs (low_work_id, high_work_id, marked_by)
       SELECT min(a.value, b.value), max(a.value, b.value), ?
       FROM json_each(?) AS a JOIN json_each(?) AS b
       WHERE (${REVISION_SQL}) = ?
       ON CONFLICT DO NOTHING`,
    ).bind(markedBy, JSON.stringify(workIds), JSON.stringify(otherWorkIds), revision),
    distinctPairsStatement(db, streamerId),
    db.prepare(REVISION_SQL),
  ]);
  if (revisionOf(before) !== revision) return null;
  return { distinctPairs: distinctPairsOf(pairs), revision: revisionOf(after) };
}

/** Removes the mark on two works, named in either order. Without one there is nothing to remove. */
export async function undoDistinctWorks(
  db: D1Database,
  { workIds: [first, second], revision }: HarmonizeDistinctUndoBody,
): Promise<{ revision: number } | null> {
  const [before, , after] = await db.batch([
    db.prepare(REVISION_SQL),
    db.prepare(
      `DELETE FROM distinct_work_pairs
       WHERE low_work_id = min(?, ?) AND high_work_id = max(?, ?)
         AND (${REVISION_SQL}) = ?`,
    ).bind(first, second, first, second, revision),
    db.prepare(REVISION_SQL),
  ]);
  if (revisionOf(before) !== revision) return null;
  return { revision: revisionOf(after) };
}

/**
 * The first marked pair among the works a merge would join, the lower ID first.
 * A merge looks before its batch: a mark written in between raises the catalog
 * revision, which the batch refuses.
 */
export async function findMarkedPair(
  db: D1Database,
  workIds: readonly string[],
): Promise<[low: string, high: string] | null> {
  if (workIds.length < 2) return null;
  const ids = JSON.stringify(workIds);
  const { results } = await db.prepare(
    `SELECT low_work_id, high_work_id
     FROM distinct_work_pairs
     WHERE low_work_id IN (SELECT value FROM json_each(?))
       AND high_work_id IN (SELECT value FROM json_each(?))
     ORDER BY low_work_id, high_work_id
     LIMIT 1`,
  ).bind(ids, ids).all<{ low_work_id: string; high_work_id: string }>();
  const pair = results[0];
  return pair ? [pair.low_work_id, pair.high_work_id] : null;
}

/** Why a merge of two marked songs is refused, and what lifts it. */
export function markedDifferentMessage(a: NamedSong, b: NamedSong): string {
  return `"${songName(a)}" and "${songName(b)}" are marked as different songs. To merge them, undo that mark under Kept apart in the Harmonizer.`;
}
