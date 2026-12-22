import { HARMONIZE_MERGE_SOURCE_LIMIT } from '../../../shared/types';
import type { DistinctWorkPair, HarmonizeDistinctBody, HarmonizeSongEntry } from '../../../shared/types';

/** The two sides of a mark: every work on one is a different song from every work on the other. */
export type DistinctMark = Pick<HarmonizeDistinctBody, 'workIds' | 'otherWorkIds'>;

/** The works of a group in the order of its rows, each once. A song without a work adds none. */
export function groupWorkIds(items: readonly HarmonizeSongEntry[]): string[] {
  return [...new Set(items.flatMap((item) => (item.workId === null ? [] : [item.workId])))];
}

/**
 * What "Not the same song" sends for a group, or `null` while it cannot be pressed. Two works need no
 * tick: there is one way to tell them apart. Of three or more, the works in `ticked` are marked
 * against the rest, so at least one has to be ticked and one not, and neither side may have more than
 * the server takes. A song without a work blocks the mark, as it blocks the merge.
 */
export function distinctMarkFor(
  items: readonly HarmonizeSongEntry[],
  ticked: ReadonlySet<string>,
): DistinctMark | null {
  if (items.some((item) => item.workId === null)) return null;
  const all = groupWorkIds(items);
  const oneSide = all.length === 2 ? new Set(all.slice(0, 1)) : ticked;
  const workIds = all.filter((workId) => oneSide.has(workId));
  const otherWorkIds = all.filter((workId) => !oneSide.has(workId));
  const fits = (side: string[]) => side.length > 0 && side.length <= HARMONIZE_MERGE_SOURCE_LIMIT;
  return fits(workIds) && fits(otherWorkIds) ? { workIds, otherWorkIds } : null;
}

/** What a marked pair is known by: its two works, in the order the server lists them. */
export function pairKey({ works: [left, right] }: DistinctWorkPair): string {
  return `${left.id}:${right.id}`;
}

/**
 * Two songs of a group that are marked as different, each by the first row of its work: a third song
 * that matches both can still bring them together. `null` when the group holds no marked pair.
 */
export function markedRowsIn(
  items: readonly HarmonizeSongEntry[],
  distinctPairs: readonly DistinctWorkPair[],
): [HarmonizeSongEntry, HarmonizeSongEntry] | null {
  const rowOn = (workId: string) => items.find((item) => item.workId === workId);
  for (const { works: [left, right] } of distinctPairs) {
    const leftRow = rowOn(left.id);
    const rightRow = rowOn(right.id);
    if (leftRow && rightRow) return [leftRow, rightRow];
  }
  return null;
}
