import { Hono, type Context } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { requireApiRequestAuthenticity, requireAuth, requireCurator } from './auth';
import { getRouteParam, getStreamerId, readJsonBody } from './http';
import { canHardDeleteStream, isValidTransition, shouldImportVod, VALID_STATUSES } from './status';
import {
  listSongsPaginated,
  listGlobalWorksPaginated,
  getSongById,
  songBelongsToStreamer,
  updateWorkTags,
  bulkUpdateWorkTags,
  insertSong,
  updateSong,
  updateSongStatus,
  generateSongId,
  listPerformances,
  insertPerformance,
  insertPerformances,
  type PerformanceInsert,
  getPerformanceStatus as db_getPerformanceStatus,
  updatePerformanceStatus,
  generatePerformanceId,
  listStreams,
  getStreamById,
  insertStream,
  insertStreams,
  type StreamInsert,
  findExistingStreamImportKeys,
  updateStream,
  updateStreamStatus,
  generateStreamId,
  generateStreamIdFallback,
  streamIdExists,
  videoIdExists,
  getDashboardStats,
  exportSongs,
  exportStreams,
  listPerformancesForStream,
  createSongAndPerformance,
  updatePerformanceTimestamps,
  getPerformanceTimestamps,
  fillPerformanceDuration,
  updatePerformanceSongDetails,
  deletePerformanceAndOrphanSong,
  listStreamsWithPendingCounts,
  getStampStats,
  clearAllEndTimestamps,
  getPerformanceWithSong,
  appendStreamPerformances,
  replaceStreamPerformances,
  bulkApproveStream,
  bulkUnapproveStream,
  deleteStreamCascade,
  getStreamDetail,
  updatePerformanceNote,
  importVodToAdminDb,
  getSongSimilarityGroups,
  getArtistSimilarityGroups,
  batchUpdateSongs,
  mergeSongs,
  SongMergeError,
} from './db';
import { isKnownTagId, validateTags } from '../../lib/tags';
import { fetchItunesDuration } from './itunes';
import { parseTextToSongs } from '../shared/parse';
import { formatSubscriberCount } from '../shared/format';
import { feedbackEmbedForSubmission, feedbackEmbedForVod, postDiscord } from '../shared/discord';
import type { DiscordEmbed } from '../shared/discord';
import { sanitizeNovaUrl, type NovaUrlProvider } from '../shared/nova-url-safety';
import { discoverStreams, getVideoDetails, fetchComments, findCandidateComment, countTimestamps, fetchChannelInfo, verifyChannelId, YouTubeApiError } from './youtube';
import { refreshSubscriberCounts } from './subscriber-refresh';
import {
  listSubmissions,
  getSubmissionById,
  getSubmissionForUpdate,
  getSubmissionChannelId,
  getSubmissionStatus,
  submissionExists,
  deleteSubmission,
  NOVA_SUBMISSION_EDITABLE_FIELDS,
  type NovaEditableField,
  updateSubmissionFields,
  updateSubmissionStatus,
  updateSubmissionVerification,
  updateSubmissionSubscriberInfo,
  listApprovedSubmissionsWithChannel,
  listVods,
  getVodById,
  countOtherPendingVods,
  vodExists,
  deleteVod,
  listVodSongs,
  parseVodBase,
  updateVodStatus,
  updateVodFields,
} from './nova-db';
import {
  applyCorrection,
  claimApply,
  claimOpenApplies,
  correctionFingerprint,
  findOpenApplies,
  findTargetStreams,
  findUnannouncedApply,
  loadCorrectionTarget,
  resolveExistingSongs,
  streamKey,
} from './vod-correction-db';
import type { CorrectionApplyRecord } from './vod-correction-db';
import { matchCorrectionWithBase, summarizeCorrection } from '../shared/vod-correction';
import type { CorrectionApplyResult, CorrectionProposedRow, NovaVodCorrectionView } from '../shared/vod-correction';
import {
  listTickets,
  getTicketById,
  ticketExists,
  replyToTicket,
  updateTicketStatus,
} from './crystal-db';
import { markDistinctWorks, undoDistinctWorks } from './distinct-works';
import { NOVA_STATUSES, CRYSTAL_TICKET_STATUSES } from '../shared/types';
import {
  parseCreateSongBody,
  parseUpdateSongBody,
  parseCreatePerformanceBody,
  parseUpdateTimestampsBody,
  parseUpdateSongDetailsBody,
  parseNoteBody,
  parseCreateStreamBody,
  parseUpdateStreamBody,
  parseImportStreamsBody,
  parseStatusUpdateBody,
  parseVodStatusUpdateBody,
  parseExtractImportBody,
  parsePasteImportBody,
  parseHarmonizeApplyBody,
  parseHarmonizeDistinctBody,
  parseHarmonizeDistinctUndoBody,
  parsePipelineExtractBody,
  parseCreateStampPerformanceBody,
  parseNovaSubmissionUpdateBody,
  type NovaSubmissionUpdateFields,
  parseNovaVodUpdateBody,
  parseCorrectionApplyBody,
  parseCrystalReplyBody,
} from './parse';
import { isCanonicalTimestamp } from './vod-export/guards';
import vodExportRoutes from './vod-export/routes';
import {
  listWorkMatchCandidates,
  mergeWorkMatchCandidate,
  reviewWorkMatchCandidate,
  WorkMatchError,
} from './work-review';
import type { AppEnv } from './env';
import type {
  StatusUpdateBody,
  FetchDurationResponse,
  PasteImportBody,
  PasteImportResponse,
  DiscoverStreamsResponse,
  DiscoveredStream,
  ImportStreamsResponse,
  ExtractResponse,
  ExtractImportBody,
  ExtractImportResponse,
  BulkApproveResponse,
  DeleteStreamResponse,
  HarmonizeSongsResponse,
  HarmonizeArtistsResponse,
  HarmonizeApplyBody,
  HarmonizeMergeBody,
  HarmonizeMergeResponse,
  HarmonizeDistinctResponse,
  HarmonizeDistinctUndoResponse,
  HarmonizeMatchType,
  NovaSubmission,
  NovaStatus,
  NovaVodListItem,
  NovaVodSubmission,
  Status,
  StreamerInfo,
  CrystalTicketStatus,
  BulkFetchSubscribersResponse,
  GlobalWorksResponse,
  UpdateWorkTagsBody,
  BulkUpdateWorkTagsBody,
  WorkTagsResult,
  BulkUpdateWorkTagsResponse,
  WorkMatchCandidatesResponse,
  WorkMatchFilter,
  WorkMatchMergeBody,
  WorkMatchReviewBody,
} from '../shared/types';

const novaUrlFields = [
  ['youtube_channel_url', 'youtube'],
  ['avatar_url', 'image'],
  ['link_youtube', 'youtube'],
  ['link_twitter', 'twitter'],
  ['link_facebook', 'facebook'],
  ['link_instagram', 'instagram'],
  ['link_twitch', 'twitch'],
] as const satisfies ReadonlyArray<readonly [keyof NovaSubmissionUpdateFields, NovaUrlProvider]>;

function validateNovaUrlUpdates(body: NovaSubmissionUpdateFields): string | null {
  for (const [field, provider] of novaUrlFields) {
    const value = body[field];
    if (value === undefined) continue;
    if (typeof value !== 'string') {
      return `Invalid ${field}: expected a URL string`;
    }

    const trimmed = value.trim();
    if (!trimmed) {
      body[field] = '';
      continue;
    }

    const safeUrl = sanitizeNovaUrl(trimmed, provider);
    if (!safeUrl) {
      return `Invalid ${field}: URL must use HTTPS and an allowed ${provider} host`;
    }

    body[field] = safeUrl;
  }

  return null;
}

function isUnknownRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseHarmonizeMergeBody(value: unknown): HarmonizeMergeBody | null {
  if (!isUnknownRecord(value)) return null;
  const body = value;
  if (
    typeof body.canonicalSongId !== 'string'
    || body.canonicalSongId.trim().length === 0
    || typeof body.revision !== 'number'
    || !Number.isSafeInteger(body.revision)
    || body.revision < 0
    || !Array.isArray(body.sourceSongIds)
    || body.sourceSongIds.length === 0
    || !body.sourceSongIds.every(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    )
    || 'mergeGlobalWorks' in body
  ) return null;

  let workMergeConfirmation: HarmonizeMergeBody['workMergeConfirmation'];
  if (body.workMergeConfirmation !== undefined) {
    if (!isUnknownRecord(body.workMergeConfirmation)) return null;
    const confirmation = body.workMergeConfirmation;
    if (
      typeof confirmation.canonicalWorkId !== 'string'
      || confirmation.canonicalWorkId.trim().length === 0
      || !Array.isArray(confirmation.sourceWorkIds)
      || confirmation.sourceWorkIds.length === 0
      || !confirmation.sourceWorkIds.every(
        (id): id is string => typeof id === 'string' && id.trim().length > 0,
      )
    ) return null;

    const canonicalWorkId = confirmation.canonicalWorkId.trim();
    const sourceWorkIds = confirmation.sourceWorkIds.map((id) => id.trim());
    if (
      new Set(sourceWorkIds).size !== sourceWorkIds.length
      || sourceWorkIds.includes(canonicalWorkId)
    ) return null;

    workMergeConfirmation = { canonicalWorkId, sourceWorkIds };
  }

  return {
    canonicalSongId: body.canonicalSongId.trim(),
    sourceSongIds: body.sourceSongIds.map((id) => id.trim()),
    revision: body.revision,
    ...(workMergeConfirmation === undefined ? {} : { workMergeConfirmation }),
  };
}

function parseWorkMatchReviewBody(value: unknown): WorkMatchReviewBody | null {
  if (!isUnknownRecord(value)) return null;
  if (
    typeof value.candidateKey !== 'string'
    || typeof value.fingerprint !== 'string'
    || !Array.isArray(value.workIds)
    || value.workIds.length < 2
    || !value.workIds.every((id): id is string => typeof id === 'string' && id.trim().length > 0)
    || (value.decision !== 'not_duplicate' && value.decision !== 'needs_research')
    || (value.expectedReviewVersion !== null && (
      typeof value.expectedReviewVersion !== 'number'
      || !Number.isSafeInteger(value.expectedReviewVersion)
      || value.expectedReviewVersion < 1
    ))
    || (value.note !== undefined && typeof value.note !== 'string')
  ) return null;

  const workIds = value.workIds.map((id) => id.trim());
  if (new Set(workIds).size !== workIds.length) return null;
  return {
    candidateKey: value.candidateKey.trim(),
    fingerprint: value.fingerprint.trim(),
    workIds,
    decision: value.decision,
    expectedReviewVersion: value.expectedReviewVersion,
    ...(value.note === undefined ? {} : { note: value.note }),
  };
}

function parseWorkMatchMergeBody(value: unknown): WorkMatchMergeBody | null {
  if (!isUnknownRecord(value)) return null;
  if (
    typeof value.candidateKey !== 'string'
    || typeof value.fingerprint !== 'string'
    || typeof value.catalogRevision !== 'number'
    || !Number.isSafeInteger(value.catalogRevision)
    || value.catalogRevision < 0
    || (value.expectedReviewVersion !== null && (
      typeof value.expectedReviewVersion !== 'number'
      || !Number.isSafeInteger(value.expectedReviewVersion)
      || value.expectedReviewVersion < 1
    ))
    || typeof value.canonicalWorkId !== 'string'
    || value.canonicalWorkId.trim().length === 0
    || !Array.isArray(value.sourceWorkIds)
    || value.sourceWorkIds.length === 0
    || !value.sourceWorkIds.every(
      (id): id is string => typeof id === 'string' && id.trim().length > 0,
    )
    || (value.note !== undefined && typeof value.note !== 'string')
  ) return null;

  const canonicalWorkId = value.canonicalWorkId.trim();
  const sourceWorkIds = value.sourceWorkIds.map((id) => id.trim());
  if (
    new Set(sourceWorkIds).size !== sourceWorkIds.length
    || sourceWorkIds.includes(canonicalWorkId)
  ) return null;
  return {
    candidateKey: value.candidateKey.trim(),
    fingerprint: value.fingerprint.trim(),
    catalogRevision: value.catalogRevision,
    expectedReviewVersion: value.expectedReviewVersion,
    canonicalWorkId,
    sourceWorkIds,
    ...(value.note === undefined ? {} : { note: value.note }),
  };
}

// A stored verification counts only when it names the CURRENT channel ID and
// carries the exact `Date#toISOString` spelling — the same shape/round-trip
// pair the vod-export readers apply to their persisted timestamps, so it reuses
// that guard rather than re-deriving it.
function hasCurrentChannelVerification(value: {
  youtube_channel_id: string;
  youtube_channel_verified_id: string | null;
  youtube_channel_verified_at: string | null;
}): boolean {
  return value.youtube_channel_verified_id === value.youtube_channel_id
    && isCanonicalTimestamp(value.youtube_channel_verified_at);
}

// Nova submission/VOD status transitions both fire a best-effort Discord
// notification, built by a different embed function per entity but posted
// through this one waitUntil block (audit 4.3): a null embed (no real status
// transition, or a transition that isn't approved/rejected) is a no-op.
function notifyDiscordFeedback(
  c: Context<AppEnv>,
  embed: DiscordEmbed | null,
): void {
  if (!embed) return;
  c.executionCtx.waitUntil(
    postDiscord(c.env.DISCORD_WEBHOOK_FEEDBACK, [embed]).catch((err) =>
      console.error('discord feedback notify failed', err),
    ),
  );
}

// Every VOD feedback embed claims the submission's open apply records before it is posted: once the contributor is
// told an outcome, no record may announce or write its note back after it. Resolves with the tokens this request
// closed, or null when the claim failed, which is logged; the embed is posted anyway, since a duplicate announcement
// is better than a lost one.
async function claimBeforePosting(c: Context<AppEnv>, submissionId: string): Promise<string[] | null> {
  try {
    return await claimOpenApplies(c.env.DB, submissionId);
  } catch (error) {
    console.error('Could not claim the open apply records of a VOD submission; posting its feedback anyway', error);
    return null;
  }
}

// An applied correction's announcement, posted by the apply once it marks the submission reviewed, or by the
// approval that recovers an apply which could not (502 appliedToCatalog): one embed for both. It claims the open
// records first and posts only when this request closed the apply's own record, or when the claim itself failed (a
// duplicate announcement is better than a lost one). A record closed already was closed by a request that told the
// contributor an outcome first, or by its own apply when another review landed while it ran; that apply closes its
// own record only, so it never takes the one a recovery is about to announce. `streamStatus` is the status of the
// stream the apply changed: the embed calls it a correction only while that stream is approved (feedbackEmbedForVod).
async function announceAppliedCorrection(
  c: Context<AppEnv>,
  submission: NovaVodSubmission,
  apply: Pick<CorrectionApplyRecord, 'token' | 'summary'>,
  streamStatus: Status | null,
): Promise<void> {
  const claimed = await claimBeforePosting(c, submission.id);
  if (claimed === null || claimed.includes(apply.token)) {
    notifyDiscordFeedback(c, feedbackEmbedForVod('pending', 'approved', submission, streamStatus, apply.summary));
  }
}

// The status of the stream a VOD submission's (streamer, video) has now, or null for none, read as its feedback embed
// is built (feedbackEmbedForVod). The status route reads it once Nova has the new status, so a read that fails must
// not lose the embed: it is logged and reads as no stream, the reading that never reveals one.
async function feedbackStreamStatus(c: Context<AppEnv>, vod: NovaVodSubmission): Promise<Status | null> {
  try {
    const targets = await findTargetStreams(c.env.DB, [{ streamerId: vod.streamer_slug, videoId: vod.video_id }]);
    return targets.get(streamKey(vod.streamer_slug, vod.video_id))?.status ?? null;
  } catch (error) {
    console.error('Could not read the stream of a VOD submission for its feedback; announcing it as a new submission', error);
    return null;
  }
}

/**
 * What marking a corrected VOD reviewed came to: approved with its apply's note; another review there, with the
 * status it left, which the mark did not overwrite; or unconfirmed.
 */
type CorrectedVodMark =
  | { kind: 'approved'; submission: NovaVodSubmission }
  | { kind: 'statusChanged'; status: NovaStatus }
  | { kind: 'unconfirmed' };

// Mark a corrected VOD approved with its apply's note, only while it is still pending (a compare-and-set), and read
// it back. A write that threw, or that changed nothing, is followed by one more read: approved with exactly this
// note, the mark is this apply's (D1 can commit a write and still reject the call, and a recovery racing the apply
// can write the same note first). Otherwise a write that changed nothing found another review there, which it did
// not overwrite, while one that threw leaves the mark unconfirmed, as does a read-back that fails.
async function approveCorrectedVod(db: D1Database, id: string, reviewerNote: string): Promise<CorrectedVodMark> {
  let wrote: boolean | undefined;
  try {
    wrote = await updateVodStatus(db, id, 'approved', reviewerNote, 'pending');
    if (wrote) {
      const approved = await getVodById(db, id);
      if (approved) return { kind: 'approved', submission: approved };
    }
  } catch (error) {
    console.error('VOD correction applied, but marking its submission reviewed failed', error);
  }
  try {
    const row = await getVodById(db, id);
    if (row?.status === 'approved' && row.reviewer_note === reviewerNote) return { kind: 'approved', submission: row };
    return wrote === false && row ? { kind: 'statusChanged', status: row.status } : { kind: 'unconfirmed' };
  } catch (error) {
    console.error('VOD correction applied, but its submission could not be read back', error);
    return { kind: 'unconfirmed' };
  }
}

// Import an approved VOD's songs into the admin DB as pending records, unless its video already has a stream there.
// The gate is that existence (videoIdExists), not the Nova status transition, because an approval writes Nova first:
// a re-approval of an imported VOD won't delete/recreate its curated performances (present → skip), and an import that
// failed stays owed (absent → import) for the next plain Approve, the list's included (see the status route).
// importVodToAdminDb writes via an atomic db.batch(), so a failed import leaves no admin rows and the retry re-imports
// cleanly. vod_songs is fetched only once we know we're importing.
async function importApprovedVod(c: Context<AppEnv>, vod: NovaVodSubmission): Promise<void> {
  if (!shouldImportVod('approved', await videoIdExists(c.env.DB, vod.video_id, vod.streamer_slug))) return;
  const vodSongs = await listVodSongs(c.env.NOVA_DB, vod.id);
  if (vodSongs.length > 0) await importVodToAdminDb(c.env.DB, vod, vodSongs, c.get('user').email);
}

const app = new Hono<AppEnv>();

// Replaces Hono's default plain-text 500 with the { error, code } JSON
// contract ui/src/api/client.ts already has to tolerate (client.ts:132-153
// falls back to a plain-text error only because nothing better exists yet).
// An HTTPException (getRouteParam/getStreamerId in http.ts) already carries
// its own correct status and JSON body, so it's returned as-is; anything
// else is an unexpected failure — the real error is logged server-side, but
// only a generic message and code ever reach the client (no message/stack
// leakage). vod-export routes never reach this: the mounted sub-app
// (vod-export/routes.ts) carries its own .onError, which Hono copies onto its
// routes at mount time.
app.onError((err, c) => {
  if (err instanceof HTTPException) {
    return err.getResponse();
  }
  console.error('Unhandled error in admin API', err);
  return c.json({ error: 'Internal server error', code: 'INTERNAL_ERROR' }, 500);
});

// All routes require authentication, and state-changing requests must carry an
// app-issued authenticity header (CSRF defense). See admin/shared/csrf.ts.
app.use('/api/*', requireAuth);
app.use('/api/*', requireApiRequestAuthenticity);

// --- Auth info ---

app.get('/api/me', async (c) => {
  return c.json(c.get('user'));
});

// --- Streamers (from NOVA DB) ---

app.get('/api/streamers', async (c) => {
  const result = await c.env.NOVA_DB
    .prepare('SELECT slug, display_name FROM submissions WHERE status = ? AND enabled = 1 ORDER BY display_order ASC')
    .bind('approved')
    .all<{ slug: string; display_name: string }>();

  const data: StreamerInfo[] = result.results.map((r) => ({
    slug: r.slug,
    displayName: r.display_name,
  }));

  return c.json({ data });
});

// --- Global works (cross-streamer) ---

app.get('/api/works', requireCurator, async (c) => {
  const search = c.req.query('search')?.trim() || undefined;
  const page = Number.parseInt(c.req.query('page') || '1', 10);
  const pageSize = Number.parseInt(c.req.query('pageSize') || '50', 10);
  const sortBy = c.req.query('sortBy');
  const sortDir = c.req.query('sortDir') as 'asc' | 'desc' | undefined;
  const sharedOnlyValue = c.req.query('sharedOnly');
  const sharedOnly = sharedOnlyValue === 'true' || sharedOnlyValue === '1';
  const tag = c.req.query('tag')?.trim() || undefined;
  if (tag !== undefined && !isKnownTagId(tag)) return c.json({ error: 'Unknown tag filter' }, 400);
  const untaggedValue = c.req.query('untaggedOnly');
  const untaggedOnly = untaggedValue === 'true' || untaggedValue === '1';

  const result = await listGlobalWorksPaginated(c.env.DB, {
    search,
    sharedOnly,
    tag,
    untaggedOnly,
    page,
    pageSize,
    sortBy,
    sortDir,
  });
  const response: GlobalWorksResponse = {
    data: result.works,
    total: result.total,
    page: result.page,
    pageSize: result.pageSize,
    totalPages: Math.ceil(result.total / result.pageSize),
    stats: result.stats,
  };
  return c.json(response);
});

app.put('/api/works/:id/tags', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = await readJsonBody<Partial<UpdateWorkTagsBody> | null>(c);
  const selection = validateTags(body?.tags);
  if (!selection.ok) return c.json({ error: selection.error }, 400);
  const expectedUpdatedAt = body?.expectedUpdatedAt;
  if (expectedUpdatedAt !== undefined && (typeof expectedUpdatedAt !== 'string' || expectedUpdatedAt === '')) {
    return c.json({ error: 'expectedUpdatedAt must be a non-empty string' }, 400);
  }

  const outcome = await updateWorkTags(c.env.DB, id, selection.tags, expectedUpdatedAt);
  if (outcome.status === 'missing') return c.json({ error: 'Work not found' }, 404);
  if (outcome.status === 'conflict') {
    return c.json({ error: 'Work tags changed since they were loaded', tags: outcome.currentTags }, 409);
  }
  const response: WorkTagsResult = { id, tags: selection.tags };
  return c.json(response);
});

app.post('/api/works/tags/bulk', requireCurator, async (c) => {
  const body = await readJsonBody<Partial<BulkUpdateWorkTagsBody> | null>(c);
  const workIds = body?.workIds;
  if (!Array.isArray(workIds) || workIds.length === 0 || workIds.length > 100) {
    return c.json({ error: 'workIds must contain between 1 and 100 IDs' }, 400);
  }
  if (workIds.some((workId) => typeof workId !== 'string' || workId.trim() === '')) {
    return c.json({ error: 'every work ID must be a non-empty string' }, 400);
  }
  if (new Set(workIds).size !== workIds.length) {
    return c.json({ error: 'workIds must not contain duplicates' }, 400);
  }
  const add = validateTags(body?.add ?? []);
  if (!add.ok) return c.json({ error: `add: ${add.error}` }, 400);
  const remove = validateTags(body?.remove ?? []);
  if (!remove.ok) return c.json({ error: `remove: ${remove.error}` }, 400);
  if (add.tags.length === 0 && remove.tags.length === 0) {
    return c.json({ error: 'at least one tag must be added or removed' }, 400);
  }
  const removed = new Set(remove.tags);
  if (add.tags.some((tag) => removed.has(tag))) {
    return c.json({ error: 'the same tag cannot be both added and removed' }, 400);
  }

  const outcome = await bulkUpdateWorkTags(c.env.DB, workIds, add.tags, remove.tags);
  if (!outcome) return c.json({ error: 'One or more works were not found' }, 404);
  const response: BulkUpdateWorkTagsResponse = { updated: outcome.updated, skipped: outcome.skipped };
  return c.json(response);
});

// --- Global work duplicate review (site-wide) ---

app.get('/api/work-matches', requireCurator, async (c) => {
  const requestedFilter = c.req.query('filter') ?? 'pending';
  const allowedFilters = new Set<WorkMatchFilter>([
    'pending',
    'not_duplicate',
    'needs_research',
    'all',
  ]);
  if (!allowedFilters.has(requestedFilter as WorkMatchFilter)) {
    return c.json({ error: 'Invalid work-match filter' }, 400);
  }
  const page = Number.parseInt(c.req.query('page') || '1', 10);
  const pageSize = Number.parseInt(c.req.query('pageSize') || '25', 10);
  const result = await listWorkMatchCandidates(c.env.DB, {
    filter: requestedFilter as WorkMatchFilter,
    page,
    pageSize,
  });
  const response: WorkMatchCandidatesResponse = {
    ...result,
    totalPages: Math.ceil(result.total / result.pageSize),
  };
  return c.json(response);
});

app.post('/api/work-matches/review', requireCurator, async (c) => {
  const body = parseWorkMatchReviewBody(await readJsonBody<unknown>(c));
  if (!body) return c.json({ error: 'Invalid global work review request' }, 400);

  try {
    await reviewWorkMatchCandidate(c.env.DB, body, c.get('user').email);
    return c.json({ ok: true });
  } catch (error) {
    if (error instanceof WorkMatchError) {
      const status = error.code === 'work_match_stale' ? 409 : 400;
      return c.json({ error: error.message, code: error.code }, status);
    }
    throw error;
  }
});

app.post('/api/work-matches/merge', requireCurator, async (c) => {
  const body = parseWorkMatchMergeBody(await readJsonBody<unknown>(c));
  if (!body) return c.json({ error: 'Invalid global work merge request' }, 400);

  try {
    const result = await mergeWorkMatchCandidate(c.env.DB, body, c.get('user').email);
    return c.json(result);
  } catch (error) {
    if (error instanceof WorkMatchError) {
      const status = error.code === 'invalid_request' ? 400 : 409;
      return c.json({ error: error.message, code: error.code }, status);
    }
    throw error;
  }
});

// --- Songs ---

app.get('/api/songs', async (c) => {
  const streamerId = getStreamerId(c);
  const status = c.req.query('status');
  const search = c.req.query('search');
  const page = parseInt(c.req.query('page') || '1', 10);
  const pageSize = parseInt(c.req.query('pageSize') || '50', 10);
  const sortBy = c.req.query('sortBy');
  const sortDir = c.req.query('sortDir') as 'asc' | 'desc' | undefined;

  const { songs, total } = await listSongsPaginated(c.env.DB, streamerId, {
    status,
    search,
    page,
    pageSize,
    sortBy,
    sortDir,
  });

  const totalPages = Math.ceil(total / pageSize);
  return c.json({ data: songs, total, page, pageSize, totalPages });
});

app.get('/api/songs/:id', async (c) => {
  const song = await getSongById(c.env.DB, getRouteParam(c, 'id'));
  if (!song) return c.json({ error: 'Song not found' }, 404);
  return c.json(song);
});

app.post('/api/songs', async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parseCreateSongBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;
  const inline = body.performances ?? [];

  // Inline performances copy stream_title/date/video_id from the stream row, never
  // from the body, and the streamer-scoped lookup rejects another streamer's stream.
  const streamIds = [...new Set(inline.map((perf) => perf.streamId))];
  const streams = await Promise.all(streamIds.map((streamId) => getStreamById(c.env.DB, streamId, streamerId)));
  const streamsById = new Map(streams.flatMap((stream) => (stream ? [[stream.id, stream] as const] : [])));
  const inserts: PerformanceInsert[] = [];
  for (const perf of inline) {
    const stream = streamsById.get(perf.streamId);
    if (!stream) return c.json({ error: `Stream not found: ${perf.streamId}` }, 404);
    inserts.push({
      id: generatePerformanceId(),
      streamId: stream.id,
      date: stream.date,
      streamTitle: stream.title,
      videoId: stream.videoId,
      timestamp: perf.timestamp,
      endTimestamp: perf.endTimestamp ?? null,
      note: perf.note ?? '',
    });
  }

  const user = c.get('user');
  const id = generateSongId();
  await insertSong(c.env.DB, streamerId, id, body.title, body.originalArtist, user.email);
  await insertPerformances(c.env.DB, streamerId, id, inserts, user.email);

  const song = await getSongById(c.env.DB, id);
  return c.json(song, 201);
});

app.put('/api/songs/:id', async (c) => {
  const id = getRouteParam(c, 'id');
  const user = c.get('user');

  const existing = await getSongById(c.env.DB, id);
  if (!existing) return c.json({ error: 'Song not found' }, 404);

  // Contributors can only edit their own pending entries
  if (user.role !== 'curator') {
    if (existing.status !== 'pending') {
      return c.json({ error: 'Can only edit pending songs' }, 403);
    }
    if (existing.submittedBy !== user.email) {
      return c.json({ error: 'Can only edit your own submissions' }, 403);
    }
  }

  const parsedBody = parseUpdateSongBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;
  await updateSong(c.env.DB, id, {
    title: body.title,
    originalArtist: body.originalArtist,
  }, user.email);

  const updated = await getSongById(c.env.DB, id);
  return c.json(updated);
});

app.patch('/api/songs/:id/status', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = parseStatusUpdateBody(await readJsonBody<unknown>(c), VALID_STATUSES);
  if ('error' in body) return c.json({ error: body.error }, 400);

  const existing = await getSongById(c.env.DB, id);
  if (!existing) return c.json({ error: 'Song not found' }, 404);

  // The status it already has: a no-op, so a retried change whose answer was lost succeeds.
  if (existing.status === body.status) return c.json(existing);

  if (!isValidTransition(existing.status, body.status)) {
    return c.json({ error: `Cannot transition from ${existing.status} to ${body.status}` }, 400);
  }

  const user = c.get('user');
  await updateSongStatus(c.env.DB, id, body.status, user.email);
  const song = await getSongById(c.env.DB, id);
  return c.json(song);
});

// --- Performances ---

app.get('/api/performances', async (c) => {
  const streamerId = getStreamerId(c);
  const songId = c.req.query('songId');
  const status = c.req.query('status');
  const performances = await listPerformances(c.env.DB, streamerId, songId, status);
  return c.json({ data: performances, total: performances.length });
});

app.post('/api/performances', async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parseCreatePerformanceBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;

  const stream = await getStreamById(c.env.DB, body.streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);
  // The FK only proves the song exists; the performance must not bind this streamer's
  // stream to another streamer's song (stream-level bulk approve/delete would follow it).
  if (!(await songBelongsToStreamer(c.env.DB, body.songId, streamerId))) {
    return c.json({ error: 'Song not found' }, 404);
  }

  const user = c.get('user');
  const id = generatePerformanceId();
  await insertPerformance(c.env.DB, {
    streamerId,
    id,
    songId: body.songId,
    streamId: body.streamId,
    date: stream.date,
    streamTitle: stream.title,
    videoId: stream.videoId,
    timestamp: body.timestamp,
    endTimestamp: body.endTimestamp ?? null,
    note: body.note ?? '',
    submittedBy: user.email,
  });

  return c.json({ id, status: 'pending' }, 201);
});

app.patch('/api/performances/:id/status', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = parseStatusUpdateBody(await readJsonBody<unknown>(c), VALID_STATUSES);
  if ('error' in body) return c.json({ error: body.error }, 400);

  // Get current status for transition check
  const current = await db_getPerformanceStatus(c.env.DB, id);
  if (!current) return c.json({ error: 'Performance not found' }, 404);

  // The status it already has: a no-op, so a retried change whose answer was lost succeeds.
  if (current === body.status) return c.json({ id, status: current });

  if (!isValidTransition(current, body.status)) {
    return c.json({ error: `Cannot transition from ${current} to ${body.status}` }, 400);
  }

  await updatePerformanceStatus(c.env.DB, id, body.status);
  return c.json({ id, status: body.status });
});

// --- Streams ---

app.get('/api/streams', async (c) => {
  const streamerId = getStreamerId(c);
  const status = c.req.query('status');
  const search = c.req.query('search');
  const streams = await listStreams(c.env.DB, streamerId, status, search);
  return c.json({ data: streams, total: streams.length });
});

app.post('/api/streams', async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parseCreateStreamBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;

  // The UNIQUE(streamer_id, video_id) constraint would otherwise surface this
  // as an opaque 500 from insertStream below.
  if (await videoIdExists(c.env.DB, body.videoId, streamerId)) {
    return c.json({ error: 'A stream with this video already exists', code: 'STREAM_EXISTS' }, 409);
  }

  const user = c.get('user');

  // Generate stream ID: prefer date-based, fallback to UUID if collision
  let id = generateStreamId(body.date);
  if (await streamIdExists(c.env.DB, id)) {
    id = generateStreamIdFallback();
  }

  try {
    await insertStream(c.env.DB, {
      streamerId,
      id,
      title: body.title,
      date: body.date,
      videoId: body.videoId,
      youtubeUrl: body.youtubeUrl,
      credit: JSON.stringify(body.credit || {}),
      submittedBy: user.email,
    });
  } catch (err) {
    // Two concurrent creates can both pass the preflight above; the loser
    // lands on UNIQUE(streamer_id, video_id) — same 409 contract, never a
    // generic 500. Matched on the composite key so an unrelated PK collision
    // still surfaces as the logged internal error it is.
    if (err instanceof Error && err.message.includes('UNIQUE constraint failed') && err.message.includes('streams.video_id')) {
      return c.json({ error: 'A stream with this video already exists', code: 'STREAM_EXISTS' }, 409);
    }
    throw err;
  }

  return c.json({ id, status: 'pending' }, 201);
});

app.patch('/api/streams/:id/status', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const id = getRouteParam(c, 'id');
  const body = parseStatusUpdateBody(await readJsonBody<unknown>(c), VALID_STATUSES);
  if ('error' in body) return c.json({ error: body.error }, 400);

  const existing = await getStreamById(c.env.DB, id, streamerId);
  if (!existing) return c.json({ error: 'Stream not found' }, 404);

  // The status it already has: a no-op, so a retried change whose answer was lost succeeds.
  if (existing.status === body.status) return c.json({ id, status: existing.status });

  if (!isValidTransition(existing.status, body.status)) {
    return c.json({ error: `Cannot transition from ${existing.status} to ${body.status}` }, 400);
  }

  const user = c.get('user');
  await updateStreamStatus(c.env.DB, id, body.status, user.email);
  return c.json({ id, status: body.status });
});

app.patch('/api/streams/:id', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const id = getRouteParam(c, 'id');
  const parsedBody = parseUpdateStreamBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;

  const existing = await getStreamById(c.env.DB, id, streamerId);
  if (!existing) return c.json({ error: 'Stream not found' }, 404);

  const updated = await updateStream(c.env.DB, id, streamerId, {
    title: body.title,
    date: body.date,
    videoId: body.videoId,
    youtubeUrl: body.youtubeUrl,
  });

  return c.json(updated);
});

// --- Stamp editor ---

app.get('/api/streams/:streamId/performances', async (c) => {
  const streamId = getRouteParam(c, 'streamId');
  const performances = await listPerformancesForStream(c.env.DB, streamId);
  return c.json({ data: performances, total: performances.length });
});

app.post('/api/streams/:streamId/performances', async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const parsedBody = parseCreateStampPerformanceBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;

  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const user = c.get('user');
  const result = await createSongAndPerformance(c.env.DB, {
    streamerId,
    streamId,
    date: stream.date,
    streamTitle: stream.title,
    videoId: stream.videoId,
    title: body.title,
    originalArtist: body.originalArtist,
    timestamp: body.timestamp,
    endTimestamp: body.endTimestamp,
    note: body.note,
    submittedBy: user.email,
  });

  return c.json(result, 201);
});

// Bulk approve all pending songs + performances for a stream
app.post('/api/streams/:streamId/approve-all', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const user = c.get('user');
  const { songs, performances } = await bulkApproveStream(c.env.DB, streamId, user.email);
  return c.json({ ok: true, songs, performances } satisfies BulkApproveResponse);
});

// Bulk unapprove all approved songs + performances for a stream
app.post('/api/streams/:streamId/unapprove-all', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const { songs, performances } = await bulkUnapproveStream(c.env.DB, streamId);
  return c.json({ ok: true, songs, performances } satisfies BulkApproveResponse);
});

// Hard-delete a stream with all its performances and orphaned songs.
// Approved (live) streams are blocked — unapprove first.
app.delete('/api/streams/:id', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const id = getRouteParam(c, 'id');
  const stream = await getStreamById(c.env.DB, id, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  if (!canHardDeleteStream(stream.status)) {
    return c.json({ error: 'Cannot delete an approved stream — unapprove it first' }, 409);
  }

  const { songs, performances } = await deleteStreamCascade(c.env.DB, id);
  return c.json({ ok: true, songs, performances } satisfies DeleteStreamResponse);
});

app.patch('/api/performances/:id/timestamps', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const parsedBody = parseUpdateTimestampsBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);

  // The stamp editor deliberately sends one-sided edits, so the end-after-start
  // invariant must hold against the STORED counterpart. This pre-read gives the
  // friendly 404/400 for the common case; the real gate is INSIDE the UPDATE's
  // WHERE (updatePerformanceTimestamps), which re-merges against whatever is
  // stored at write time — two overlapping one-sided edits can both pass this
  // read but only a write leaving a valid range can land.
  const current = await getPerformanceTimestamps(c.env.DB, id);
  if (!current) return c.json({ error: 'Performance not found' }, 404);
  const mergedStart = parsedBody.timestamp ?? current.timestamp;
  const mergedEnd = parsedBody.endTimestamp !== undefined ? parsedBody.endTimestamp : current.endTimestamp;
  if (mergedEnd !== null && mergedEnd <= mergedStart) {
    return c.json({ error: 'endTimestamp must be greater than timestamp (including the stored value for one-sided edits)' }, 400);
  }

  const updated = await updatePerformanceTimestamps(c.env.DB, id, {
    timestamp: parsedBody.timestamp,
    endTimestamp: parsedBody.endTimestamp,
  });
  if (!updated) {
    // The guarded UPDATE wrote nothing: either the row vanished, or a
    // concurrent edit changed the counterpart so this write would have
    // inverted the range.
    const still = await getPerformanceTimestamps(c.env.DB, id);
    if (!still) return c.json({ error: 'Performance not found' }, 404);
    return c.json({ error: 'endTimestamp must be greater than timestamp (a concurrent edit changed the other bound — reload and retry)' }, 409);
  }
  return c.json({ ok: true });
});

app.patch('/api/performances/:id/details', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const parsedBody = parseUpdateSongDetailsBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const updated = await updatePerformanceSongDetails(c.env.DB, id, {
    title: parsedBody.title,
    originalArtist: parsedBody.originalArtist,
  }, c.get('user').email);
  if (!updated) return c.json({ error: 'Performance not found' }, 404);
  return c.json({ ok: true });
});

app.delete('/api/performances/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const deleted = await deletePerformanceAndOrphanSong(c.env.DB, id);
  if (!deleted) return c.json({ error: 'Performance not found' }, 404);
  return c.json({ ok: true });
});

// --- Stamp: streams with pending counts ---

app.get('/api/stamp/streams', async (c) => {
  const streamerId = getStreamerId(c);
  const streams = await listStreamsWithPendingCounts(c.env.DB, streamerId);
  return c.json({ data: streams, total: streams.length });
});

// --- Stamp: stats ---

app.get('/api/stamp/stats', async (c) => {
  const streamerId = getStreamerId(c);
  const stats = await getStampStats(c.env.DB, streamerId);
  return c.json(stats);
});

// --- Stream detail ---

app.get('/api/streams/:streamId/detail', async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const detail = await getStreamDetail(c.env.DB, streamId, streamerId);
  if (!detail) return c.json({ error: 'Stream not found' }, 404);
  return c.json(detail);
});

// --- Performance note update ---

app.patch('/api/performances/:id/note', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const parsedBody = parseNoteBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const updated = await updatePerformanceNote(c.env.DB, id, parsedBody.note);
  if (!updated) return c.json({ error: 'Performance not found' }, 404);
  return c.json({ ok: true });
});

// --- Stamp: paste import ---

app.post('/api/streams/:streamId/paste-import', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const parsedPaste = parsePasteImportBody(await readJsonBody<unknown>(c));
  if ('error' in parsedPaste) return c.json({ error: parsedPaste.error }, 400);
  const body = parsedPaste;

  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const parsed = parseTextToSongs(body.text);
  if (parsed.length === 0) {
    return c.json<PasteImportResponse>({
      ok: false,
      parsed: 0,
      created: 0,
      replaced: false,
      errors: ['No valid song lines found in the pasted text'],
    });
  }

  const user = c.get('user');
  const songs = parsed.map((s) => ({
    songName: s.songName,
    artist: s.artist,
    startSeconds: s.startSeconds,
    endSeconds: s.endSeconds,
  }));

  const importPerformances = body.replace ? replaceStreamPerformances : appendStreamPerformances;
  const { created } = await importPerformances(c.env.DB, {
    streamerId,
    streamId,
    date: stream.date,
    streamTitle: stream.title,
    videoId: stream.videoId,
    songs,
    submittedBy: user.email,
  });

  return c.json<PasteImportResponse>({
    ok: true,
    parsed: parsed.length,
    created,
    replaced: body.replace ?? false,
    errors: [],
  });
});

// --- Stamp: clear all end timestamps ---

app.delete('/api/streams/:streamId/end-timestamps', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const streamId = getRouteParam(c, 'streamId');
  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);
  const cleared = await clearAllEndTimestamps(c.env.DB, streamId);
  return c.json({ ok: true, cleared });
});

// --- Stamp: fetch duration from iTunes ---

app.post('/api/performances/:id/fetch-duration', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const perf = await getPerformanceWithSong(c.env.DB, id);
  if (!perf) return c.json({ error: 'Performance not found' }, 404);

  const { durationSec, matchConfidence } = await fetchItunesDuration(
    perf.originalArtist,
    perf.title,
  );

  let endTimestamp: number | null = null;
  if (durationSec && perf.endTimestamp === null) {
    // The iTunes round-trip is slow, so the row may have changed since the
    // read above. The database computes the end from the start that is
    // current at write time and only fills a still-empty end; the response
    // carries the value that was actually stored, never one computed off
    // the stale read.
    endTimestamp = await fillPerformanceDuration(c.env.DB, id, durationSec);
    if (endTimestamp === null) {
      const still = await getPerformanceTimestamps(c.env.DB, id);
      if (!still) return c.json({ error: 'Performance not found' }, 404);
      return c.json({ error: 'Fetched duration was not saved: an end timestamp was set while it was being fetched — reload and retry' }, 409);
    }
  }

  const resp: FetchDurationResponse = {
    ok: true,
    durationSec,
    endTimestamp,
    matchConfidence,
  };
  return c.json(resp);
});

// --- Export (fan-site format) ---

app.get('/api/export/songs', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const songs = await exportSongs(c.env.DB, streamerId);
  return c.json(songs);
});

app.get('/api/export/streams', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const streams = await exportStreams(c.env.DB, streamerId);
  return c.json(streams);
});

// --- VOD snapshot publication workflow (all operations remain curator-only) ---
// The sub-app owns its own error contract and cache-control middleware; see
// vod-export/routes.ts.

app.route('/api/vod-export', vodExportRoutes);

// --- Pipeline: Discover streams from YouTube ---

app.post('/api/pipeline/discover', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const apiKey = c.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured. Add it to .dev.vars for local dev or use wrangler secret put for production.' }, 500);
  }

  const row = await c.env.NOVA_DB
    .prepare('SELECT youtube_channel_id FROM submissions WHERE slug = ? AND status = ?')
    .bind(streamerId, 'approved')
    .first<{ youtube_channel_id: string }>();
  const channelId = row?.youtube_channel_id;
  if (!channelId) {
    return c.json({ error: `No channel configured for streamer: ${streamerId}` }, 400);
  }

  let videos;
  try {
    videos = await discoverStreams(apiKey, channelId);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown YouTube API error';
    return c.json({ error: msg }, 502);
  }

  // Check which videos already exist in D1 for this streamer (by video_id)
  const existing = await c.env.DB
    .prepare('SELECT id, video_id, status FROM streams WHERE streamer_id = ?')
    .bind(streamerId)
    .all<{ id: string; video_id: string; status: string }>();

  const existingByVideoId = new Map(
    existing.results.map((r) => [r.video_id, { id: r.id, status: r.status }]),
  );

  const streams: DiscoveredStream[] = videos.map((v) => {
    const ex = existingByVideoId.get(v.videoId);
    return {
      videoId: v.videoId,
      title: v.title,
      date: v.date,
      isNew: !ex,
      existingStreamId: ex?.id,
      existingStatus: ex?.status as DiscoveredStream['existingStatus'],
    };
  });

  // Sort: new first, then by date desc
  streams.sort((a, b) => {
    if (a.isNew !== b.isNew) return a.isNew ? -1 : 1;
    return b.date.localeCompare(a.date);
  });

  return c.json<DiscoverStreamsResponse>({ streams, total: streams.length });
});

// --- Pipeline: Import selected streams to D1 ---

app.post('/api/pipeline/import-streams', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parseImportStreamsBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  // A repeated id would put two identical inserts into the batch below and fail
  // the whole request on UNIQUE(streamer_id, video_id) — the preflight only knows
  // DB state, not in-request repeats. parseImportStreamsBody already de-dupes
  // (and is the tested source of truth for it); this stays as a defense-in-depth
  // belt rather than trusting the parser's output alone.
  const videoIds = [...new Set(parsedBody.videoIds)];

  const apiKey = c.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured' }, 500);
  }

  let videos;
  try {
    videos = await getVideoDetails(apiKey, videoIds);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown YouTube API error';
    return c.json({ error: msg }, 502);
  }

  const user = c.get('user');
  const db = c.env.DB;

  // Deterministic date-based candidate id per video, computed up front so the
  // existence preflight below can check both video ids and candidate stream ids in
  // one round trip, before any row is written.
  const candidateIdByVideoId = new Map(videos.map((v) => [v.videoId, generateStreamId(v.date)] as const));

  try {
    const { existingVideoIds, existingStreamIds } = await findExistingStreamImportKeys(
      db,
      streamerId,
      videos.map((v) => v.videoId),
      [...candidateIdByVideoId.values()],
    );

    const imported: string[] = [];
    const skippedExisting: string[] = [];
    // Seeds with the DB's existing ids so a candidate colliding with an already-stored
    // stream falls back too, then grows as candidates are claimed so two videos on the
    // same date within this same request don't collide with each other either.
    const usedStreamIds = new Set(existingStreamIds);
    const streamsToInsert: StreamInsert[] = [];

    for (const v of videos) {
      if (existingVideoIds.has(v.videoId)) {
        skippedExisting.push(v.videoId);
        continue;
      }

      let id = candidateIdByVideoId.get(v.videoId)!;
      if (usedStreamIds.has(id)) {
        id = generateStreamIdFallback();
      }
      usedStreamIds.add(id);

      streamsToInsert.push({
        streamerId,
        id,
        title: v.title,
        date: v.date,
        videoId: v.videoId,
        youtubeUrl: `https://www.youtube.com/watch?v=${v.videoId}`,
        credit: '{}',
        submittedBy: user.email,
      });
      imported.push(id);
    }

    // All-or-nothing: every stream insert lands in one batch, so a mid-import failure
    // can no longer leave some streams imported and others silently dropped.
    await insertStreams(db, streamsToInsert);

    return c.json<ImportStreamsResponse>({ created: imported.length, imported, skippedExisting });
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Database error';
    return c.json({ error: `Failed to import streams: ${msg}` }, 500);
  }
});

// --- Pipeline: Extract timestamps from YouTube comments/description ---

app.post('/api/pipeline/extract', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parsePipelineExtractBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const { streamId } = parsedBody;

  const stream = await getStreamById(c.env.DB, streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const apiKey = c.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured' }, 500);
  }

  // Stage 1: Try comments
  let comments: Awaited<ReturnType<typeof fetchComments>> = [];
  try {
    comments = await fetchComments(apiKey, stream.videoId);
  } catch (err) {
    // commentsDisabled never reaches this catch — fetchComments already turns
    // it into an empty comment list. Everything else reaching here is a real
    // failure, and this log is the only place its detail survives the mapping
    // below — never drop it.
    console.error(
      err instanceof YouTubeApiError
        ? `extract: comments stage failed (reason: ${err.reason}, status: ${err.status})`
        : 'extract: comments stage failed',
      err,
    );
    if (err instanceof YouTubeApiError) {
      // A spent quota is the one failure worth reporting as "try again
      // tomorrow" — the same request succeeds once the day's units reset.
      if (err.reason === 'quota') {
        return c.json({ error: err.message }, 429);
      }
      // A rejected key, a referrer restriction, an upstream 5xx: none of
      // these are fixed by waiting, and silently falling through to the
      // description used to hide exactly that from the curator.
      return c.json({ error: err.message, reason: err.reason }, 502);
    }
    // A non-YouTubeApiError failure (e.g. a network error) falls through to
    // the description stage as before.
  }

  const candidate = findCandidateComment(comments);
  const allCandidates = comments
    .filter((cc) => cc.timestampCount >= 3)
    .sort((a, b) => {
      const pd = (b.isPinned ? 1 : 0) - (a.isPinned ? 1 : 0);
      if (pd !== 0) return pd;
      const ld = b.likes - a.likes;
      if (ld !== 0) return ld;
      return b.timestampCount - a.timestampCount;
    });

  if (candidate) {
    const parsed = parseTextToSongs(candidate.text);
    const credit = {
      author: candidate.author,
      commentUrl: `https://www.youtube.com/watch?v=${stream.videoId}&lc=${candidate.commentId}`,
    };
    return c.json<ExtractResponse>({
      source: 'comment',
      candidateComment: candidate,
      allCandidates,
      parsedSongs: parsed,
      credit,
    });
  }

  // Stage 2: Try video description
  try {
    const details = await getVideoDetails(apiKey, [stream.videoId]);
    const desc = details[0]?.description ?? '';
    const descTimestamps = countTimestamps(desc);

    if (descTimestamps >= 3) {
      const parsed = parseTextToSongs(desc);
      return c.json<ExtractResponse>({
        source: 'description',
        candidateComment: null,
        allCandidates,
        parsedSongs: parsed,
        credit: null,
      });
    }
  } catch (err) {
    if (err instanceof YouTubeApiError) {
      if (err.reason === 'quota') {
        return c.json({ error: err.message }, 429);
      }
      return c.json({ error: err.message, reason: err.reason }, 502);
    }
    // Fall through to "no timestamps found"
  }

  // Stage 3: No timestamps found
  return c.json<ExtractResponse>({
    source: null,
    candidateComment: null,
    allCandidates,
    parsedSongs: [],
    credit: null,
  });
});

// --- Pipeline: Import extracted songs to D1 ---

app.post('/api/pipeline/extract-import', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const parsedBody = parseExtractImportBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);
  const body = parsedBody;

  const stream = await getStreamById(c.env.DB, body.streamId, streamerId);
  if (!stream) return c.json({ error: 'Stream not found' }, 404);

  const existingPerfs = await listPerformancesForStream(c.env.DB, body.streamId);
  if (existingPerfs.length > 0 && !body.replace) {
    return c.json({
      error: `This stream already has ${existingPerfs.length} song(s) imported. Use replace mode to overwrite.`,
      existingCount: existingPerfs.length,
    }, 409);
  }

  const user = c.get('user');

  // Update stream credit if provided
  if (body.credit) {
    await c.env.DB
      .prepare("UPDATE streams SET credit = ?, updated_at = datetime('now') WHERE id = ?")
      .bind(JSON.stringify(body.credit), body.streamId)
      .run();
  }

  const importPerformances = body.replace ? replaceStreamPerformances : appendStreamPerformances;
  const { created } = await importPerformances(c.env.DB, {
    streamerId,
    streamId: body.streamId,
    date: stream.date,
    streamTitle: stream.title,
    videoId: stream.videoId,
    songs: body.songs,
    submittedBy: user.email,
  });

  return c.json<ExtractImportResponse>({ ok: true, created });
});

// --- Harmonizer ---

app.get('/api/harmonize/songs', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const mode = (c.req.query('mode') || 'exact') as HarmonizeMatchType;
  const threshold = parseFloat(c.req.query('threshold') || '0.85');

  const { groups, revision, distinctPairs } = await getSongSimilarityGroups(c.env.DB, streamerId, mode, threshold);
  const affectedSongs = groups.reduce((sum, g) => sum + g.items.length, 0);

  return c.json<HarmonizeSongsResponse>({
    groups,
    stats: {
      totalSongs: affectedSongs,
      groupCount: groups.length,
      affectedSongs,
    },
    revision,
    distinctPairs,
  });
});

app.get('/api/harmonize/artists', requireCurator, async (c) => {
  const streamerId = getStreamerId(c);
  const mode = (c.req.query('mode') || 'exact') as HarmonizeMatchType;
  const threshold = parseFloat(c.req.query('threshold') || '0.85');

  const groups = await getArtistSimilarityGroups(c.env.DB, streamerId, mode, threshold);
  const affectedEntries = groups.reduce((sum, g) => sum + g.items.length, 0);

  return c.json<HarmonizeArtistsResponse>({
    groups,
    stats: {
      totalArtists: affectedEntries,
      groupCount: groups.length,
      affectedEntries,
    },
  });
});

app.post('/api/harmonize/merge', requireCurator, async (c) => {
  const body = parseHarmonizeMergeBody(await readJsonBody<unknown>(c));
  if (!body) return c.json({ error: 'Invalid Harmonizer merge request' }, 400);

  const streamerId = getStreamerId(c);
  const user = c.get('user');
  try {
    const result = await mergeSongs({
      db: c.env.DB,
      streamerId,
      canonicalSongId: body.canonicalSongId,
      sourceSongIds: body.sourceSongIds,
      mergedBy: user.email,
      revision: body.revision,
      workMergeConfirmation: body.workMergeConfirmation,
    });
    return c.json<HarmonizeMergeResponse>({ ok: true, ...result });
  } catch (error) {
    if (error instanceof SongMergeError) {
      const body = { error: error.message, code: error.code };
      if (error.code === 'song_not_found') return c.json(body, 404);
      if (
        error.code === 'work_not_linked'
        || error.code === 'work_merge_required'
        || error.code === 'work_merge_stale'
        || error.code === 'works_marked_different'
      ) {
        return c.json(body, 409);
      }
      return c.json(body, 400);
    }
    throw error;
  }
});

const DISTINCT_WORKS_STALE = {
  error: 'The catalog changed after this scan; scan again first',
  code: 'distinct_works_stale',
};

app.post('/api/harmonize/distinct-works', requireCurator, async (c) => {
  const body = parseHarmonizeDistinctBody(await readJsonBody<unknown>(c));
  if ('error' in body) return c.json({ error: body.error }, 400);

  const marked = await markDistinctWorks(c.env.DB, getStreamerId(c), body, c.get('user').email);
  if (marked === null) return c.json(DISTINCT_WORKS_STALE, 409);
  return c.json<HarmonizeDistinctResponse>({ ok: true, ...marked });
});

app.post('/api/harmonize/distinct-works/undo', requireCurator, async (c) => {
  const body = parseHarmonizeDistinctUndoBody(await readJsonBody<unknown>(c));
  if ('error' in body) return c.json({ error: body.error }, 400);

  const undone = await undoDistinctWorks(c.env.DB, body);
  if (undone === null) return c.json(DISTINCT_WORKS_STALE, 409);
  return c.json<HarmonizeDistinctUndoResponse>({ ok: true, ...undone });
});

app.post('/api/harmonize/apply', requireCurator, async (c) => {
  const body = parseHarmonizeApplyBody(await readJsonBody<unknown>(c));
  if ('error' in body) return c.json({ error: body.error }, 400);

  const updated = await batchUpdateSongs(c.env.DB, body.updates, c.get('user').email);
  return c.json({ ok: true, updated });
});

// --- Nova submissions (separate D1: NOVA_DB) ---

app.get('/api/nova/submissions', requireCurator, async (c) => {
  const status = c.req.query('status');
  const search = c.req.query('search');
  const data = await listSubmissions(c.env.NOVA_DB, { status, search });
  return c.json({ data, total: data.length });
});

// POST /api/nova/submissions/fetch-all-subscribers — bulk fetch for all approved streamers
// Must be registered before /:id routes to avoid Hono matching "fetch-all-subscribers" as :id
app.post('/api/nova/submissions/fetch-all-subscribers', requireCurator, async (c) => {
  const apiKey = c.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured' }, 500);
  }

  const subs = await listApprovedSubmissionsWithChannel(c.env.NOVA_DB);

  const response = await refreshSubscriberCounts(c.env.NOVA_DB, apiKey, subs);
  return c.json<BulkFetchSubscribersResponse>(response);
});

// POST /api/nova/submissions/:id/verify-youtube-channel — verify an existing
// migrated ID without requiring a meaningless edit to that opaque value.
app.post('/api/nova/submissions/:id/verify-youtube-channel', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const sub = await getSubmissionChannelId(c.env.NOVA_DB, id);
  if (!sub) return c.json({ error: 'Submission not found' }, 404);
  if (!sub.youtube_channel_id || sub.youtube_channel_id.trim().length === 0) {
    return c.json({ error: 'Set a YouTube channel ID before verification' }, 400);
  }
  if (!c.env.YOUTUBE_API_KEY) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured for channel verification' }, 503);
  }

  let verifiedId: string | null;
  try {
    verifiedId = await verifyChannelId(c.env.YOUTUBE_API_KEY, sub.youtube_channel_id);
  } catch (error) {
    console.error(JSON.stringify({
      event: 'nova_youtube_channel_verification_failed',
      submissionId: id,
      error: error instanceof Error ? error.message : 'Unknown error',
    }));
    return c.json({ error: 'YouTube channel verification is temporarily unavailable' }, 502);
  }
  if (verifiedId !== sub.youtube_channel_id) {
    return c.json({ error: 'YouTube did not return the exact requested channel ID' }, 400);
  }

  const verifiedAt = new Date().toISOString();
  const ok = await updateSubmissionVerification(c.env.NOVA_DB, id, sub.youtube_channel_id, verifiedId, verifiedAt);
  if (!ok) {
    return c.json({ error: 'YouTube channel ID changed during verification; retry the operation' }, 409);
  }
  const updated = await getSubmissionById(c.env.NOVA_DB, id);
  return c.json(updated);
});

app.get('/api/nova/submissions/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const result = await getSubmissionById(c.env.NOVA_DB, id);

  if (!result) return c.json({ error: 'Submission not found' }, 404);
  return c.json(result);
});

app.put('/api/nova/submissions/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const existing = await getSubmissionForUpdate(c.env.NOVA_DB, id);
  if (!existing) return c.json({ error: 'Submission not found' }, 404);

  const parsedBody = parseNovaSubmissionUpdateBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) {
    return c.json({ error: parsedBody.error }, 400);
  }

  const body: NovaSubmissionUpdateFields = parsedBody;
  const urlError = validateNovaUrlUpdates(body);
  if (urlError) {
    return c.json({ error: urlError }, 400);
  }

  let verifiedChannelId: string | null | undefined;
  let channelVerifiedAt: string | null | undefined;
  if (body.youtube_channel_id !== undefined) {
    if (typeof body.youtube_channel_id !== 'string') {
      return c.json({ error: 'youtube_channel_id must be a string' }, 400);
    }
    if (body.youtube_channel_id.trim().length === 0) {
      body.youtube_channel_id = '';
      verifiedChannelId = null;
      channelVerifiedAt = null;
    } else {
      const verificationIsCurrent = body.youtube_channel_id === existing.youtube_channel_id
        && hasCurrentChannelVerification(existing);
      if (!verificationIsCurrent) {
        if (!c.env.YOUTUBE_API_KEY) {
          return c.json({ error: 'YOUTUBE_API_KEY not configured for channel verification' }, 503);
        }
        try {
          verifiedChannelId = await verifyChannelId(c.env.YOUTUBE_API_KEY, body.youtube_channel_id);
        } catch (error) {
          console.error(JSON.stringify({
            event: 'nova_youtube_channel_verification_failed',
            submissionId: id,
            error: error instanceof Error ? error.message : 'Unknown error',
          }));
          return c.json({ error: 'YouTube channel verification is temporarily unavailable' }, 502);
        }
        if (verifiedChannelId !== body.youtube_channel_id) {
          return c.json({ error: 'YouTube did not return the exact requested channel ID' }, 400);
        }
        channelVerifiedAt = new Date().toISOString();
      }
    }
  }

  const fields: Partial<Record<NovaEditableField, string | number>> = {};
  for (const key of NOVA_SUBMISSION_EDITABLE_FIELDS) {
    if (body[key] !== undefined) {
      fields[key] = body[key] as string | number;
    }
  }

  const verification = (verifiedChannelId !== undefined && channelVerifiedAt !== undefined)
    ? { channelId: verifiedChannelId, verifiedAt: channelVerifiedAt }
    : undefined;

  const updatedAny = await updateSubmissionFields(c.env.NOVA_DB, id, fields, verification);
  if (!updatedAny) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  const updated = await getSubmissionById(c.env.NOVA_DB, id);
  return c.json(updated);
});

app.patch('/api/nova/submissions/:id/status', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = parseStatusUpdateBody(await readJsonBody<unknown>(c), NOVA_STATUSES);
  if ('error' in body) return c.json({ error: body.error }, 400);

  const existing = await getSubmissionStatus(c.env.NOVA_DB, id);
  if (!existing) return c.json({ error: 'Submission not found' }, 404);

  await updateSubmissionStatus(c.env.NOVA_DB, id, body.status, body.reviewerNote);

  const updated = await getSubmissionById(c.env.NOVA_DB, id);

  const feedbackEmbed = updated ? feedbackEmbedForSubmission(existing.status, body.status, updated) : null;
  notifyDiscordFeedback(c, feedbackEmbed);

  return c.json(updated);
});

// DELETE /api/nova/submissions/:id — permanently delete a streamer submission
app.delete('/api/nova/submissions/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  if (!(await submissionExists(c.env.NOVA_DB, id))) return c.json({ error: 'Submission not found' }, 404);

  await deleteSubmission(c.env.NOVA_DB, id);

  return c.json({ ok: true });
});

// POST /api/nova/submissions/:id/fetch-subscribers — fetch subscriber count from YouTube
app.post('/api/nova/submissions/:id/fetch-subscribers', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');

  const sub = await getSubmissionChannelId(c.env.NOVA_DB, id);
  if (!sub) return c.json({ error: 'Submission not found' }, 404);
  if (!sub.youtube_channel_id) {
    return c.json({ error: 'No youtube_channel_id set for this submission. Please add a channel ID first.' }, 400);
  }

  const apiKey = c.env.YOUTUBE_API_KEY;
  if (!apiKey) {
    return c.json({ error: 'YOUTUBE_API_KEY not configured' }, 500);
  }

  let info: Awaited<ReturnType<typeof fetchChannelInfo>>;
  try {
    info = await fetchChannelInfo(apiKey, sub.youtube_channel_id);
  } catch (err) {
    const msg = err instanceof Error ? err.message : 'Unknown YouTube API error';
    return c.json({ error: msg }, 502);
  }

  if (info === null) {
    return c.json({ error: 'Subscriber count is hidden or channel not found' }, 404);
  }
  if (info.channelId !== sub.youtube_channel_id) {
    return c.json({ error: 'YouTube returned a different channel identity' }, 409);
  }

  const formatted = formatSubscriberCount(info.subscriberCount);
  const verifiedAt = new Date().toISOString();

  const ok = await updateSubmissionSubscriberInfo(c.env.NOVA_DB, id, sub.youtube_channel_id, {
    subscriberCount: formatted,
    avatarUrl: info.avatarUrl,
    verifiedChannelId: info.channelId,
    verifiedAt,
  });
  if (!ok) {
    return c.json({ error: 'YouTube channel ID changed during refresh; retry the operation' }, 409);
  }

  const updated = await getSubmissionById(c.env.NOVA_DB, id);

  return c.json(updated);
});

// --- Nova VOD submissions (NOVA_DB) ---

// Each row carries the admin stream its (streamer, video) already has, of any status: a row with
// one is reviewed as a correction of that stream (GET /:id/correction, POST /:id/apply), and the
// plain approve below refuses it. A pending row also says whether an apply of it reached the
// catalog without the submission being marked (open_apply, as its review's openApply does), so
// the list can offer the approval that recovers it in words that say the changes are in.
app.get('/api/nova/vods', requireCurator, async (c) => {
  const status = c.req.query('status');
  const streamer = c.req.query('streamer');
  const vods = await listVods(c.env.NOVA_DB, { status, streamer });
  const [targets, openApplies] = await Promise.all([
    findTargetStreams(
      c.env.DB,
      vods.map((vod) => ({ streamerId: vod.streamer_slug, videoId: vod.video_id })),
    ),
    findOpenApplies(
      c.env.DB,
      vods.filter((vod) => vod.status === 'pending').map((vod) => vod.id),
    ),
  ]);
  const data: NovaVodListItem[] = vods.map((vod) => ({
    ...vod,
    target_stream: targets.get(streamKey(vod.streamer_slug, vod.video_id)) ?? null,
    open_apply: openApplies.has(vod.id),
  }));
  return c.json({ data, total: data.length });
});

app.get('/api/nova/vods/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const vod = await getVodById(c.env.NOVA_DB, id);

  if (!vod) return c.json({ error: 'VOD submission not found' }, 404);

  const songs = await listVodSongs(c.env.NOVA_DB, id);

  return c.json({ ...vod, songs });
});

app.patch('/api/nova/vods/:id/status', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = parseVodStatusUpdateBody(await readJsonBody<unknown>(c));
  if ('error' in body) return c.json({ error: body.error }, 400);

  const existing = await getVodById(c.env.NOVA_DB, id);

  if (!existing) return c.json({ error: 'VOD submission not found' }, 404);

  // The status the caller saw, when it says: a page that went stale (another tab or curator reviewed the submission
  // meanwhile) must not overwrite that review. Checked first, so a stale request writes, imports and posts nothing, but
  // for the one exception below. Nor does it read the catalog, unless it has that exception's shape (a plain Approve
  // that expected pending, of an approved VOD): that reads once whether the video has a stream, then answers. The
  // write below checks the status again. It cannot simply require pending: a Revert and the approval that re-approves
  // after it are status changes too.
  if (body.expectedStatus !== undefined && existing.status !== body.expectedStatus) {
    // One such request is not a stale write but the import an approval still owes: a plain Approve on the pending the
    // list still shows (it reloads nothing after a failure) of a VOD approved with no stream, the approval having
    // written Nova and then failed to import. It imports as that approval would have, and writes and posts nothing,
    // so Nova keeps the status and note it has.
    const retriesImport = body.status === 'approved' && !body.withoutApplying && body.expectedStatus === 'pending'
      && existing.status === 'approved' && !(await videoIdExists(c.env.DB, existing.video_id, existing.streamer_slug));
    if (retriesImport) {
      await importApprovedVod(c, existing);
      return c.json(existing);
    }
    return c.json({ error: 'status_changed', status: existing.status }, 409);
  }

  // An apply that answered 502 appliedToCatalog left its record open: its changes are in the catalog. A rejection of the
  // pending submission would tell the contributor 未採用 while they are, and its embed would close the record, so that
  // nothing could recover it: it is refused, and only the approval that recovers the apply may follow (see below).
  if (body.status === 'rejected' && existing.status === 'pending' && await findUnannouncedApply(c.env.DB, id)) {
    return c.json({ error: 'already_applied', appliedToCatalog: true }, 409);
  }

  // A VOD whose (streamer, video) already has a stream is a correction of it: approving it here
  // would import nothing and drop its changes without a word, so its approval goes through the
  // correction review (POST /:id/apply). `without_applying` is the curator's explicit "approve,
  // apply nothing" (Revert → re-approve, or the recovery of an apply that answered 502
  // appliedToCatalog), and it is only read on an approval. It needs that stream: with none, the
  // approval would import the VOD as a new one, which is applying it.
  const approvesWithoutApplying = body.status === 'approved' && body.withoutApplying === true;
  if (body.status === 'approved') {
    const hasStream = await videoIdExists(c.env.DB, existing.video_id, existing.streamer_slug);
    if (approvesWithoutApplying && !hasStream) return c.json({ error: 'no_target_stream' }, 404);
    if (!approvesWithoutApplying && hasStream) return c.json({ error: 'use_correction_review' }, 409);
  }

  // An apply that answered 502 appliedToCatalog left its record unannounced. The approval without applying that
  // follows recovers it: it writes the apply's note in place of the request's (the list sends none) and posts the
  // apply's announcement.
  const recovered = approvesWithoutApplying ? await findUnannouncedApply(c.env.DB, id) : null;

  // With the status the caller saw, the write is a compare-and-set on it: a review that landed after the check above
  // is not overwritten. Then this request changed nothing, so it imports, posts and closes nothing either.
  const reviewerNote = recovered ? recovered.reviewerNote : body.reviewerNote;
  const wrote = await updateVodStatus(c.env.NOVA_DB, id, body.status, reviewerNote, body.expectedStatus);
  if (!wrote && body.expectedStatus !== undefined) {
    const current = await getVodById(c.env.NOVA_DB, id);
    if (!current) return c.json({ error: 'VOD submission not found' }, 404);
    return c.json({ error: 'status_changed', status: current.status }, 409);
  }

  // A Revert puts the submission back in review, so the records of its earlier applies are spent: closed here, none of
  // them refuses a re-apply or a rejection after it, or is recovered by a later approval. One may be an apply never
  // announced (its mark landed but could not be confirmed, 502), which then never is: at the Revert it cannot be told
  // from a record whose claim failed after its embed was posted. A write of pending on a pending submission is no
  // Revert, and closes nothing. A close that fails is logged, and the Revert stands.
  if (wrote && body.status === 'pending' && existing.status !== 'pending') {
    try {
      await claimOpenApplies(c.env.DB, id);
    } catch (error) {
      console.error('Could not close the open apply records of a reverted VOD submission', error);
    }
  }

  // Read the row back once and reuse it for the import gate, the Discord embed, and the
  // response, so all three see the review metadata the update just wrote.
  const updated = await getVodById(c.env.NOVA_DB, id);

  // A plain approval imports the VOD's songs unless its video has a stream (importApprovedVod, whose gate keeps a
  // failed import retryable: a later plain Approve imports it, the list's stale-looking one included, see above). An
  // approval without applying never imports, even when its stream vanished after the check above.
  if (body.status === 'approved' && !approvesWithoutApplying && updated) await importApprovedVod(c, updated);

  // Each embed reads the stream's status as it is built: it calls the submission a correction only while that stream
  // is approved. A Revert, or a change to the status the submission already has, posts nothing, so it reads no stream.
  if (recovered && updated) {
    await announceAppliedCorrection(c, updated, recovered, await feedbackStreamStatus(c, updated));
  } else if (updated && body.status !== 'pending' && existing.status !== body.status) {
    const streamStatus = await feedbackStreamStatus(c, updated);
    // An approval that applies nothing to an archived VOD (its stream approved) announces nothing, whatever the
    // submission's kind, so a re-approval of one is never announced twice: the VOD is public, so silence tells nothing.
    // One whose stream is not approved, or could not be read, is announced as an unknown video's approval is: silence
    // there would tell a stream in the pipeline from none. An embed that is posted (a rejection, an approval) tells the
    // contributor an outcome, so it closes the open records.
    const silent = approvesWithoutApplying && streamStatus === 'approved';
    const feedbackEmbed = silent ? null : feedbackEmbedForVod(existing.status, body.status, updated, streamStatus);
    if (feedbackEmbed) await claimBeforePosting(c, id);
    notifyDiscordFeedback(c, feedbackEmbed);
  }

  return c.json(updated);
});

// The correction review of a VOD whose (streamer, video) already has a stream: the public list
// the contributor compared against (its base, as Nova recorded it, and whether a revision confirmed
// it: baseVerified), that stream's current rows, the submission's rows sorted by time, the suggested
// pairing, and the fingerprint an apply must send back unchanged. This is the one route that reads a
// submission's base; the submission it returns carries neither the base nor its confirmation, which
// come once each, read. While the submission is pending, it also carries the summary of an apply of
// it that reached the catalog but not the submission (openApply), so a review opened after that apply
// offers only the approval recovering it.
app.get('/api/nova/vods/:id/correction', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const stored = await getVodById(c.env.NOVA_DB, id);
  if (!stored) return c.json({ error: 'VOD submission not found' }, 404);
  const { base_songs: baseSongs, base_verified: baseVerified, ...submission } = stored;

  const target = await loadCorrectionTarget(c.env.DB, submission.streamer_slug, submission.video_id);
  if (!target) return c.json({ error: 'no_target_stream' }, 404);

  // Which ends the parsers filled is read in the order Nova stored the rows (sort order): they end a row where the
  // next submitted row starts, whatever its start. Then one list sorted by time feeds both the song resolution and
  // the matcher, so their indices agree.
  const submitted = await listVodSongs(c.env.NOVA_DB, id);
  const songs = submitted
    .map((song, index) => {
      const next = submitted[index + 1];
      const endFilled = song.end_timestamp !== null && song.end_timestamp === next?.start_timestamp;
      return { song, endFilled, nextSubmittedId: next?.id ?? null };
    })
    .sort((left, right) => left.song.start_timestamp - right.song.start_timestamp);
  // A row submitted with no artist is offered for 改連到新的歌 under the artist of the live row it is paired
  // with, and the curator may pair it with any live row: its title also resolves with each artist the stream has
  // (trimmed, a blank one 'Unknown', as the review sends an artist). It is all one batch, so each identity resolves
  // as the apply would resolve it.
  const liveArtists = [...new Set(target.current.map((row) => row.originalArtist.trim() || 'Unknown'))];
  const liveArtistsTried = songs.map(({ song }) => (song.original_artist.trim() === '' ? liveArtists : []));
  const resolved = await resolveExistingSongs(
    c.env.DB,
    target.stream.streamerId,
    songs.flatMap(({ song }, index) =>
      [song.original_artist, ...liveArtistsTried[index]].map((originalArtist) => ({ title: song.song_title, originalArtist }))),
  );
  // The answers come in the order asked: each row's submitted artist, then the live artists it was tried with.
  let next = 0;
  const proposed: CorrectionProposedRow[] = songs.map(({ song, endFilled, nextSubmittedId }, index) => {
    const existingSong = resolved[next++];
    const existingSongsByLiveArtist = liveArtistsTried[index].map((originalArtist) => ({
      originalArtist,
      existingSong: resolved[next++],
    }));
    return {
      id: song.id,
      title: song.song_title,
      originalArtist: song.original_artist,
      timestamp: song.start_timestamp,
      endTimestamp: song.end_timestamp,
      endFilled,
      nextSubmittedId,
      existingSong,
      ...(existingSongsByLiveArtist.length > 0 ? { existingSongsByLiveArtist } : {}),
    };
  });

  const { stream } = target;
  const base = parseVodBase(baseSongs);
  // Its summary only, never its token or note. A submission that is not pending offers no review to act on.
  const openApply = submission.status === 'pending' ? await findUnannouncedApply(c.env.DB, id) : null;
  const view: NovaVodCorrectionView = {
    submission,
    stream: { id: stream.id, title: stream.title, date: stream.date, videoId: stream.videoId, status: stream.status },
    base,
    baseVerified: baseVerified === 1,
    current: target.current,
    proposed,
    match: matchCorrectionWithBase(target.current, proposed, base),
    fingerprint: await correctionFingerprint(target),
    otherPendingCount: await countOtherPendingVods(c.env.NOVA_DB, submission.streamer_slug, submission.video_id, id),
    openApply: openApply ? { summary: openApply.summary } : null,
  };
  return c.json(view);
});

// Apply the curator's reviewed operations to the target stream in one catalog batch, then mark
// the submission approved with a note that ends in the summary of what was applied. The batch
// records the apply with that note and summary, for the approval that recovers it when the
// submission cannot be marked. The mark is made only while the submission is still pending: a
// review that lands between the batch and the mark stands (409 status_changed, appliedToCatalog).
// While such a record is open, the submission's changes are in the catalog already: another apply
// is refused (409 already_applied), and only that approval may follow.
app.post('/api/nova/vods/:id/apply', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const submission = await getVodById(c.env.NOVA_DB, id);
  if (!submission) return c.json({ error: 'VOD submission not found' }, 404);
  if (submission.status !== 'pending') return c.json({ error: 'not_pending' }, 409);
  if (await findUnannouncedApply(c.env.DB, id)) return c.json({ error: 'already_applied', appliedToCatalog: true }, 409);

  const body = parseCorrectionApplyBody(await readJsonBody<unknown>(c));
  if ('error' in body) return c.json({ error: body.error }, 400);

  const target = await loadCorrectionTarget(c.env.DB, submission.streamer_slug, submission.video_id);
  if (!target) return c.json({ error: 'no_target_stream' }, 404);
  if (await correctionFingerprint(target) !== body.fingerprint) return c.json({ error: 'stale' }, 409);

  const summary = summarizeCorrection(body.operations, body.skipped);
  const reviewerNote = [body.reviewerNote?.trim(), summary].filter(Boolean).join('\n');
  const record: CorrectionApplyRecord = { token: crypto.randomUUID(), submissionId: id, reviewerNote, summary };
  const applied = await applyCorrection(c.env.DB, target, body.operations, c.get('user').email, record);
  if (!applied.ok) {
    if (applied.error === 'invalid_operations') {
      return c.json({ error: applied.error, details: applied.details }, applied.status);
    }
    // The rows moved between the fingerprint check above and the batch: another apply or an edit won. Or a song a relink
    // lands on has another status than the review showed (expectedSongStatus), or than the plan read once the batch began.
    if (applied.error === 'stale') return c.json({ error: applied.error }, applied.status);
    // A relink would take on-site rows of a stream that is not approved off the site.
    if (applied.error === 'would_unpublish') {
      return c.json({ error: applied.error, performanceIds: applied.performanceIds }, applied.status);
    }
    // The apply would publish rows it must not, which it lists: rows of a stream that is not approved
    // (would_publish_hidden), or approved rows with no end, which stop the VOD export (would_publish_endless).
    return c.json({ error: applied.error, performances: applied.performances }, applied.status);
  }

  // The catalog batch has committed. From here a failure must say so, so the page can offer to
  // approve the submission without applying anything again; that approval announces the apply.
  const marked = await approveCorrectedVod(c.env.NOVA_DB, id, reviewerNote);
  // Another review landed meanwhile: its status and note stay, and this apply announces nothing. That review is the
  // submission's outcome, so this apply's record must never announce after it: it is closed, unposted. Only this one
  // (claimApply): a recovery racing this apply may be about to announce an older one.
  if (marked.kind === 'statusChanged') {
    try {
      await claimApply(c.env.DB, record.token);
    } catch (error) {
      console.error('Could not close the apply record of a VOD correction another review reached first', error);
    }
    return c.json({ error: 'status_changed', status: marked.status, appliedToCatalog: true }, 409);
  }
  if (marked.kind === 'unconfirmed') {
    return c.json({ error: 'Catalog updated but the submission could not be marked reviewed', appliedToCatalog: true }, 502);
  }

  // The stream as the apply found it: the fingerprint covers its status, so the batch changed it in that status.
  await announceAppliedCorrection(c, marked.submission, record, target.stream.status);

  const result: CorrectionApplyResult = { submission: marked.submission, summary };
  return c.json(result);
});

app.put('/api/nova/vods/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  if (!(await vodExists(c.env.NOVA_DB, id))) return c.json({ error: 'VOD submission not found' }, 404);

  const parsedBody = parseNovaVodUpdateBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);

  const updatedAny = await updateVodFields(c.env.NOVA_DB, id, parsedBody);
  if (!updatedAny) {
    return c.json({ error: 'No fields to update' }, 400);
  }

  const updated = await getVodById(c.env.NOVA_DB, id);

  return c.json(updated);
});

// DELETE /api/nova/vods/:id — permanently delete a VOD submission (cascades to vod_songs)
app.delete('/api/nova/vods/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  if (!(await vodExists(c.env.NOVA_DB, id))) return c.json({ error: 'VOD submission not found' }, 404);

  await deleteVod(c.env.NOVA_DB, id);

  return c.json({ ok: true });
});

// --- Crystal tickets (separate D1: CRYSTAL_DB) ---

app.get('/api/crystal/tickets', requireCurator, async (c) => {
  const status = c.req.query('status');
  const type = c.req.query('type');
  const data = await listTickets(c.env.CRYSTAL_DB, { status, type });
  return c.json({ data, total: data.length });
});

app.get('/api/crystal/tickets/:id', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const result = await getTicketById(c.env.CRYSTAL_DB, id);

  if (!result) return c.json({ error: 'Ticket not found' }, 404);
  return c.json(result);
});

app.post('/api/crystal/tickets/:id/reply', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const parsedBody = parseCrystalReplyBody(await readJsonBody<unknown>(c));
  if ('error' in parsedBody) return c.json({ error: parsedBody.error }, 400);

  if (!(await ticketExists(c.env.CRYSTAL_DB, id))) return c.json({ error: 'Ticket not found' }, 404);

  await replyToTicket(c.env.CRYSTAL_DB, id, parsedBody.admin_reply);

  const updated = await getTicketById(c.env.CRYSTAL_DB, id);

  return c.json(updated);
});

app.patch('/api/crystal/tickets/:id/status', requireCurator, async (c) => {
  const id = getRouteParam(c, 'id');
  const body = parseStatusUpdateBody(await readJsonBody<unknown>(c), CRYSTAL_TICKET_STATUSES);
  if ('error' in body) return c.json({ error: body.error }, 400);

  if (!(await ticketExists(c.env.CRYSTAL_DB, id))) return c.json({ error: 'Ticket not found' }, 404);

  await updateTicketStatus(c.env.CRYSTAL_DB, id, body.status);

  const updated = await getTicketById(c.env.CRYSTAL_DB, id);

  return c.json(updated);
});

// --- Stats ---

app.get('/api/stats', async (c) => {
  const streamerId = getStreamerId(c);
  const stats = await getDashboardStats(c.env.DB, streamerId);
  return c.json(stats);
});

// Static assets (admin UI) are served automatically by the [assets]
// binding in wrangler.toml for non-API routes.
export default app;
