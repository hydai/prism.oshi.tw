import { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { groupSimilarSongs } from '../../../../shared/song-groups';
import type { DistinctWorkPair, HarmonizeSongEntry, SimilarityGroup } from '../../../../shared/types';
import { api } from '../../api/client';
import { useHarmonizeScan, type HarmonizeScanRequest } from '../../hooks/useHarmonizeScan';
import { errorMessage } from '../../lib/apiResource';
import { distinctMarkFor, markedRowsIn, pairKey } from '../../lib/harmonizer-distinct-works';
import {
  buildWorkAwareMergeRequest,
  getWorkAwareMergeBatch,
  getWorkMergePlan,
} from '../../lib/harmonizer-work-merge';
import { counted, groupsSummary, mergeActionLabel, mergeConfirmationMessage } from '../../lib/harmonizer-presentation';
import { Button } from '../ui/Button';
import { useConfirm } from '../ui/confirm';
import { EmptyState, GlassCard } from '../ui/Display';
import { Note } from '../ui/Note';
import { Pill } from '../ui/Pill';
import { QueueLayout } from '../ui/QueueLayout';
import { nextQueueKey, queueSelection } from '../ui/queue';
import { useToast } from '../ui/toast';
import GroupRow from './GroupRow';
import KeptApart from './KeptApart';
import NoGroupsFound from './NoGroupsFound';
import ScanControls from './ScanControls';
import SimilarSongGroupCard from './SimilarSongGroupCard';

type SongScanStats = { totalSongs: number; groupCount: number; affectedSongs: number };
type SongGroup = SimilarityGroup<HarmonizeSongEntry>;

const groupKeyOf = (group: SongGroup): string => group.id;

/** The ticks of a group whose rows the curator has not touched. */
const NO_TICKS: ReadonlySet<string> = new Set();

/** What the list, and the detail beside it, say while no group is listed. */
const NO_GROUPS = 'No similar song titles found.';

/** Whether merging `group` into `canonicalId` merges global works too: the list row's "Global merge". */
function needsGlobalMerge(group: SongGroup, canonicalId: string | undefined): boolean {
  if (canonicalId === undefined) return false;
  const batch = getWorkAwareMergeBatch(group.items, canonicalId);
  return getWorkMergePlan(batch.items, canonicalId).requiresGlobalMerge;
}

/**
 * Similar songs (spec §8.7): a scan for song records that are the same song, as a review queue —
 * the groups in a list beside the selected group's `SimilarSongGroupCard`. While `active` the tab
 * portals its scan controls into the page header's `controlsSlot` and listens to J / K; hidden, it
 * keeps its scan and its selection. Skip moves on and keeps the group; a confirmed merge drops the
 * group and selects the one after it; "Not the same song" marks the group's works as different songs,
 * the ticked ones against the rest, and leaves in its place whatever still is a group; `KeptApart`,
 * below the queue, lists the channel's marks, each with its Undo. A failed write is an error toast that
 * changes nothing. One request runs at a time, as on the artists tab — no scan during a write, no write
 * during a scan — so a count or a selection never lands on the wrong list. Its handlers — scan, merge
 * and mark, never an effect — report the group count through `onGroupCountChange`; the header's summary
 * counts the groups still listed.
 */
export default function SimilarSongsTab({
  active,
  controlsSlot,
  onGroupCountChange,
}: {
  active: boolean;
  controlsSlot: HTMLElement | null;
  onGroupCountChange: (count: number | null) => void;
}) {
  // Catalog revision of the displayed scan, sent with every write, and the request that scan was
  // made with, by which a mark groups again. Read only by the handlers, so refs rather than
  // render-triggering state.
  const scannedRevision = useRef<number | null>(null);
  const scannedRequest = useRef<HarmonizeScanRequest | null>(null);
  /** The channel's songs marked as different: what the scan found, then what each write answered. */
  const [distinctPairs, setDistinctPairs] = useState<DistinctWorkPair[]>([]);
  const scanState = useHarmonizeScan<HarmonizeSongEntry, SongScanStats>(
    async (request) => {
      const res = await api.harmonizeSongs(request);
      scannedRevision.current = res.revision;
      scannedRequest.current = request;
      setDistinctPairs(res.distinctPairs);
      return res;
    },
    (items) => pickBestCanonical(items).id,
  );
  const { groups, stats, mode, thresholdIsValid, loading, error, setError, canonicals, setCanonical, scan, replaceGroup } = scanState;
  /** The works ticked as another song, by the ID of their group. */
  const [ticks, setTicks] = useState<ReadonlyMap<string, ReadonlySet<string>>>(new Map());
  /** The write in flight: `merge:` or `mark:` and the group's ID, or `undo:` and the pair's key; empty while none is. */
  const [applying, setApplying] = useState<Set<string>>(new Set());
  /** The group the curator moved to; `null` follows the list's first group. */
  const [picked, setPicked] = useState<string | null>(null);
  /** When the scan on screen landed; `null` until one has. */
  const [scannedAt, setScannedAt] = useState<number | null>(null);
  const confirm = useConfirm();
  const toast = useToast();

  const keys = groups.map(groupKeyOf);
  // Derived as the rows render, so the selection never trails them: the first group is selected in
  // the render its scan lands in, and a group no longer listed hands the selection to the first.
  const { selectedKey, selectedIndex, previousKey, nextKey } = queueSelection(keys, picked);
  const selected = groups[selectedIndex];

  const handleScan = async () => {
    if (applying.size > 0) return;
    const res = await scan();
    if (res === null) return;
    // A fresh scan is a fresh queue: it starts at its first group, with nothing ticked.
    setScannedAt(Date.now());
    setPicked(null);
    setTicks(new Map());
    onGroupCountChange(res.groups.length);
  };

  const ticksOf = (group: SongGroup) => ticks.get(group.id) ?? NO_TICKS;

  const tickOtherSong = (groupId: string, workId: string, ticked: boolean) => {
    setTicks((prev) => {
      const works = new Set(prev.get(groupId));
      if (ticked) works.add(workId);
      else works.delete(workId);
      return new Map(prev).set(groupId, works);
    });
  };

  /**
   * Puts `parts`, what a write left of `group`, where the group was in the queue. The first part, or
   * else the group after it in the list as it stood before, takes the selection — unless the curator
   * has moved to another group while the write ran. `keys` is that list as it stood at the click,
   * still the one on screen: no scan can run while a write does (handleScan and Scan wait for it), so
   * none has replaced it. The group's ticks are spent, and a part may go by the group's ID.
   */
  const replaceInQueue = (group: SongGroup, parts: SongGroup[]) => {
    const following = parts[0]?.id ?? nextQueueKey(keys, group.id, () => false);
    setPicked((current) => (current === null || current === group.id ? following : current));
    replaceGroup(group.id, parts);
    setTicks((prev) => new Map(prev).set(group.id, NO_TICKS));
    onGroupCountChange(keys.length - 1 + parts.length);
  };

  /**
   * Runs one write, shown as running under `key`. A failure is a toast, not the note above the queue,
   * which is out of sight once the curator has scrolled down to the button. No Retry: a merge is not
   * idempotent. The groups, the selection and the scanned revision all stay as they were.
   */
  const write = async (key: string, failure: string, run: () => Promise<void>) => {
    setError(null);
    setApplying((prev) => new Set(prev).add(key));
    try {
      await run();
    } catch (err) {
      toast.error(errorMessage(err, failure));
    } finally {
      setApplying((prev) => {
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }
  };

  const handleApplyGroup = async (group: SongGroup) => {
    const canonicalId = canonicals.get(group.id);
    const revision = scannedRevision.current;
    if (!canonicalId || revision === null) return;
    // Writes are serialized: each request must carry the revision the previous
    // one returned, so a second group confirmed while one is in flight would
    // send a revision the server has already advanced past (a needless 409).
    // Nor does one start during a scan, whose list is about to replace this one.
    if (applying.size > 0 || loading) return;

    const canonical = group.items.find((i) => i.id === canonicalId);
    if (!canonical) return;
    const mergeBatch = getWorkAwareMergeBatch(group.items, canonicalId);
    const workPlan = getWorkMergePlan(mergeBatch.items, canonicalId);
    const mergeRequest = buildWorkAwareMergeRequest(group.items, canonicalId, revision);

    if (mergeRequest === null) {
      setError('Every selected song must have a workId before it can be merged.');
      return;
    }

    const { sourceSongIds } = mergeRequest;
    const action = mergeActionLabel(mergeBatch.deferredSourceCount, workPlan.requiresGlobalMerge);
    const confirmed = await confirm({
      title: `${action}?`,
      body: (
        <p className="whitespace-pre-line">
          {mergeConfirmationMessage(canonical, mergeBatch, workPlan, sourceSongIds.length)}
        </p>
      ),
      confirmLabel: action,
      tone: 'danger',
      icon: 'merge',
    });
    if (!confirmed) return;

    const performanceCount = mergeBatch.items.reduce((sum, item) => sum + item.performanceCount, 0);
    await write(`merge:${group.id}`, 'Failed to merge', async () => {
      const merged = await api.harmonizeMerge(mergeRequest);
      // Adopt the revision this merge left behind so the remaining groups of
      // the same scan stay mergeable; anyone else's edit still fails closed.
      scannedRevision.current = merged.revision;
      setDistinctPairs(merged.distinctPairs);
      replaceInQueue(group, []);
      toast.success(
        `Merged ${counted(merged.mergedSongs, 'song record', 'song records')}; all ${counted(performanceCount, 'performance', 'performances')} kept.`,
      );
    });
  };

  const handleMarkDistinct = async (group: SongGroup) => {
    const mark = distinctMarkFor(group.items, ticksOf(group));
    const revision = scannedRevision.current;
    const request = scannedRequest.current;
    if (mark === null || revision === null || request === null) return;
    if (applying.size > 0 || loading) return;

    await write(`mark:${group.id}`, 'Failed to mark the songs as different', async () => {
      const marked = await api.harmonizeMarkDistinct({ ...mark, revision });
      scannedRevision.current = marked.revision;
      setDistinctPairs(marked.distinctPairs);
      // Grouped as the scan on screen was, not by what the header's controls say by now.
      replaceInQueue(group, groupSimilarSongs(group.items, marked.distinctPairs, request));
      toast.success('Marked as different songs. Undo it under Kept apart.');
    });
  };

  const handleUndoMark = async (pair: DistinctWorkPair) => {
    const revision = scannedRevision.current;
    if (revision === null || applying.size > 0 || loading) return;

    await write(`undo:${pairKey(pair)}`, 'Failed to undo the mark', async () => {
      const [left, right] = pair.works;
      const undone = await api.harmonizeUndoDistinct({ workIds: [left.id, right.id], revision });
      scannedRevision.current = undone.revision;
      // Only the mark goes. The songs it kept apart come back with the next scan, which sees the whole channel.
      setDistinctPairs((pairs) => pairs.filter((other) => other !== pair));
      toast.success('Mark removed. The next scan can suggest the two songs again.');
    });
  };

  const scanned = stats !== null;
  const summary = scanned ? groupsSummary(groups, 'song', 'songs') : null;

  return (
    <div className="flex flex-col gap-3.5">
      {active && controlsSlot
        ? createPortal(
            <ScanControls
              scan={scanState}
              thresholdId="song-harmonizer-threshold"
              scanned={scanned}
              summary={summary}
              scannedAt={scannedAt}
              onScan={() => void handleScan()}
              disabled={applying.size > 0}
            />,
            controlsSlot,
          )
        : null}

      {error ? (
        <Note tone="danger" icon="alert" role="alert">
          {error}
        </Note>
      ) : null}

      {scanned ? (
        <QueueLayout
          listLabel="Similar song groups"
          listTitle="Groups"
          listCount={groups.length}
          items={groups}
          getKey={groupKeyOf}
          selectedKey={selectedKey}
          onSelect={setPicked}
          renderItem={(group) => (
            <GroupRow group={group}>
              {needsGlobalMerge(group, canonicals.get(group.id)) ? <Pill tone="warn">Global merge</Pill> : null}
            </GroupRow>
          )}
          hint="next / previous group"
          emptyList={<p className="px-3.5 py-6 text-center text-token-sm text-fg-muted">{NO_GROUPS}</p>}
          detail={
            // With a group listed one is always selected, so no selection means an empty list.
            selected ? (
              <SimilarSongGroupCard
                group={selected}
                canonicalId={canonicals.get(selected.id)}
                ticked={ticksOf(selected)}
                markedRows={markedRowsIn(selected.items, distinctPairs)}
                isApplying={applying.has(`merge:${selected.id}`)}
                isMarking={applying.has(`mark:${selected.id}`)}
                writePending={applying.size > 0}
                scanPending={loading}
                onSelectCanonical={(songId) => setCanonical(selected.id, songId)}
                onTickOtherSong={(workId, ticked) => tickOtherSong(selected.id, workId, ticked)}
                onMerge={() => void handleApplyGroup(selected)}
                onMarkDistinct={() => void handleMarkDistinct(selected)}
                onSkip={() => setPicked(nextQueueKey(keys, selectedKey, () => false))}
                onPrevious={previousKey === undefined ? undefined : () => setPicked(previousKey)}
                onNext={nextKey === undefined ? undefined : () => setPicked(nextKey)}
              />
            ) : (
              <NoGroupsFound title={NO_GROUPS} />
            )
          }
          keyboardEnabled={active}
        />
      ) : (
        <GlassCard>
          <EmptyState
            icon="merge"
            title="Find duplicate songs"
            body="Merge duplicate song records without losing performances."
            action={
              <Button
                variant="primary"
                icon="refresh"
                busy={loading}
                disabled={mode === 'fuzzy' && !thresholdIsValid}
                onClick={() => void handleScan()}
              >
                Scan now
              </Button>
            }
          />
        </GlassCard>
      )}

      {/* Also under an empty queue: marking its last group must not hide the way back. */}
      <KeptApart
        pairs={distinctPairs}
        isUndoing={(pair) => applying.has(`undo:${pairKey(pair)}`)}
        writePending={applying.size > 0}
        scanPending={loading}
        onUndo={(pair) => void handleUndoMark(pair)}
      />
    </div>
  );
}

function pickBestCanonical(items: HarmonizeSongEntry[]): HarmonizeSongEntry {
  return items.reduce((best, item) => {
    // Prefer approved songs
    if (item.status === 'approved' && best.status !== 'approved') return item;
    if (best.status === 'approved' && item.status !== 'approved') return best;
    // Then prefer more performances
    if (item.performanceCount > best.performanceCount) return item;
    return best;
  });
}
