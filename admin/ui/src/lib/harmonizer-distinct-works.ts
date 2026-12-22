import type { HarmonizeDistinctBody, HarmonizeSongEntry } from '../../../shared/types';

/** The two sides of a mark: every work on one is a different song from every work on the other. */
export type DistinctMark = Pick<HarmonizeDistinctBody, 'workIds' | 'otherWorkIds'>;

/** The works of a group in the order of its rows, each once. A song without a work adds none. */
export function groupWorkIds(items: readonly HarmonizeSongEntry[]): string[] {
  return [...new Set(items.flatMap((item) => (item.workId === null ? [] : [item.workId])))];
}

/**
 * What "Not the same song" sends for a group, or `null` while it cannot be pressed. Two works need no
 * tick: there is one way to tell them apart. Of three or more, the works in `ticked` are marked
 * against the rest, so at least one has to be ticked and one not. A song without a work blocks the
 * mark, as it blocks the merge.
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
  return workIds.length > 0 && otherWorkIds.length > 0 ? { workIds, otherWorkIds } : null;
}
