/**
 * Grouping for the Harmonizer's song scan: which songs of one channel a curator
 * reviews together as merge candidates.
 *
 * The worker groups what it reads from D1, and the UI groups the songs of one
 * group again after a mark, so both run this one function. It touches neither D1
 * nor the network.
 */
import { unionSimilarKeys } from './fuzzy-grouping';
import { normalizeAggressive, normalizeForMatching } from './normalize';
import type { DistinctWorkPair, HarmonizeMatchType, HarmonizeSongEntry, SimilarityGroup } from './types';
import { UnionFind } from './union-find';

export interface SongGroupingOptions {
  mode: HarmonizeMatchType;
  /** Lowest similarity that joins two titles in fuzzy mode; exact matching ignores it. */
  threshold: number | undefined;
}

/** What `songName` needs of a song or of a global work. */
export interface NamedSong {
  title: string;
  originalArtist: string;
}

/** A song by title and artist, where a sentence has to tell two songs of one title apart. */
export function songName({ title, originalArtist }: NamedSong): string {
  return `${title} / ${originalArtist || 'unknown artist'}`;
}

/** Tells whether two songs are on works marked as different songs. A song without a work never is. */
function markLookup(
  distinctPairs: readonly DistinctWorkPair[],
): (left: HarmonizeSongEntry, right: HarmonizeSongEntry) => boolean {
  const marks = new Map<string, Set<string>>();
  const add = (workId: string, otherId: string) => {
    const others = marks.get(workId);
    if (others) others.add(otherId);
    else marks.set(workId, new Set([otherId]));
  };
  for (const { works: [left, right] } of distinctPairs) {
    add(left.id, right.id);
    add(right.id, left.id);
  }
  return (left, right) =>
    left.workId !== null && right.workId !== null && (marks.get(left.workId)?.has(right.workId) ?? false);
}

/** The components of two or more songs, each in the order of `entries`, by their first song. */
function componentsOf(entries: readonly HarmonizeSongEntry[], components: UnionFind): HarmonizeSongEntry[][] {
  const byRoot = new Map<number, HarmonizeSongEntry[]>();
  entries.forEach((entry, index) => {
    const root = components.find(index);
    const items = byRoot.get(root);
    if (items) items.push(entry);
    else byRoot.set(root, [entry]);
  });
  return [...byRoot.values()].filter((items) => items.length >= 2);
}

/**
 * Group `entries` by work ID and by title, largest group first. Two songs on
 * works marked as different are never joined to each other; a third song that
 * matches both can still bring them into one group.
 */
export function groupSimilarSongs(
  entries: readonly HarmonizeSongEntry[],
  distinctPairs: readonly DistinctWorkPair[],
  { mode, threshold }: SongGroupingOptions,
): SimilarityGroup<HarmonizeSongEntry>[] {
  const areMarked = markLookup(distinctPairs);

  // Pass 1: build connected components from either authoritative work IDs or
  // conservative title normalization. This keeps same-work local duplicates
  // discoverable even when their display text has drifted significantly. A song
  // meets every earlier song of its title, not only the first: the first may be
  // the one it is marked against.
  const exactComponents = new UnionFind(entries.length);
  const byTitle = new Map<string, number[]>();
  const firstByWork = new Map<string, number>();
  entries.forEach((entry, index) => {
    const titleKey = normalizeForMatching(entry.title);
    const sameTitle = byTitle.get(titleKey);
    if (sameTitle === undefined) byTitle.set(titleKey, [index]);
    else {
      for (const earlier of sameTitle) {
        if (!areMarked(entries[earlier]!, entry)) exactComponents.union(index, earlier);
      }
      sameTitle.push(index);
    }

    if (entry.workId) {
      const workMatch = firstByWork.get(entry.workId);
      if (workMatch === undefined) firstByWork.set(entry.workId, index);
      else exactComponents.union(index, workMatch);
    }
  });

  const result: SimilarityGroup<HarmonizeSongEntry>[] = [];
  const grouped = new Set<string>();
  for (const items of componentsOf(entries, exactComponents)) {
    const first = items[0]!;
    const sharedWorkId = items.every((item) => item.workId === first.workId) ? first.workId : null;
    result.push({
      id: first.id,
      normalizedKey: sharedWorkId ? `work:${sharedWorkId}` : normalizeForMatching(first.title),
      matchType: sharedWorkId ? 'work_id' : 'exact',
      items,
    });
    for (const item of items) grouped.add(item.id);
  }

  // Pass 2: fuzzy matching on the songs pass 1 left alone (only if mode is fuzzy)
  if (mode === 'fuzzy' && threshold !== undefined) {
    const singles = entries.filter((entry) => !grouped.has(entry.id));
    const fuzzyComponents = new UnionFind(singles.length);
    unionSimilarKeys(singles.map((entry) => normalizeAggressive(entry.title)), threshold, {
      union(left, right) {
        if (!areMarked(singles[left]!, singles[right]!)) fuzzyComponents.union(left, right);
      },
    });

    for (const items of componentsOf(singles, fuzzyComponents)) {
      const first = items[0]!;
      if (items.every((item) => item.title === first.title)) continue;
      result.push({ id: first.id, normalizedKey: normalizeAggressive(first.title), matchType: 'fuzzy', items });
    }
  }

  // Sort by group size descending
  return result.sort((a, b) => b.items.length - a.items.length);
}
