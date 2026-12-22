// Shared types between Workers API and Admin UI
// Derived from lib/types.ts (fan site) with admin-specific additions

export type Status = 'pending' | 'approved' | 'rejected' | 'excluded' | 'extracted';

// --- Database row types (match D1 schema) ---

export interface SongRow {
  id: string;
  work_id: string | null;
  title: string;
  original_artist: string;
  tags: string;       // JSON array string
  status: Status;
  submitted_by: string | null;
  reviewed_by: string | null;
  created_at: string;
  updated_at: string;
}

export interface PerformanceRow {
  id: string;
  song_id: string;
  stream_id: string;
  date: string;
  stream_title: string;
  video_id: string;
  timestamp: number;
  end_timestamp: number | null;
  note: string;
  status: Status;
  submitted_by: string | null;
  created_at: string;
}

export interface StreamRow {
  id: string;
  streamer_id: string;
  title: string;
  date: string;
  video_id: string;
  youtube_url: string;
  credit: string;     // JSON object string
  status: Status;
  submitted_by: string | null;
  reviewed_by: string | null;
  created_at: string;
}

// --- API response types (parsed JSON fields) ---

export interface Song {
  id: string;
  workId: string | null;
  title: string;
  originalArtist: string;
  tags: string[];
  status: Status;
  submittedBy: string | null;
  reviewedBy: string | null;
  createdAt: string;
  updatedAt: string;
  performances?: Performance[];
}

export interface Performance {
  id: string;
  songId: string;
  streamId: string;
  date: string;
  streamTitle: string;
  videoId: string;
  timestamp: number;
  endTimestamp: number | null;
  note: string;
  status: Status;
  submittedBy: string | null;
  createdAt: string;
}

export interface StreamCredit {
  author?: string;
  authorUrl?: string;
  commentUrl?: string;
}

export interface Stream {
  id: string;
  streamerId: string;
  title: string;
  date: string;
  videoId: string;
  youtubeUrl: string;
  credit: StreamCredit;
  status: Status;
  submittedBy: string | null;
  reviewedBy: string | null;
  createdAt: string;
}

// --- Request body types ---

export interface CreateSongBody {
  title: string;
  originalArtist: string;
  /** Performances of streams that already exist. The song they belong to has no id yet, so they carry no `songId`. */
  performances?: Omit<CreatePerformanceBody, 'songId'>[];
}

export interface UpdateSongBody {
  title?: string;
  originalArtist?: string;
}

export interface CreatePerformanceBody {
  songId: string;
  streamId: string;
  date?: string;
  streamTitle?: string;
  videoId?: string;
  timestamp: number;
  endTimestamp?: number | null;
  note?: string;
}

export interface CreateStreamBody {
  title: string;
  date: string;
  videoId: string;
  youtubeUrl: string;
  credit?: StreamCredit;
}

export interface UpdateStreamBody {
  title?: string;
  date?: string;
  videoId?: string;
  youtubeUrl?: string;
}

export interface StatusUpdateBody {
  status: Status;
}

// --- Auth types ---

export type Role = 'curator' | 'contributor';

export interface AuthUser {
  email: string;
  role: Role;
}

// --- API list response ---

export interface ListResponse<T> {
  data: T[];
  total: number;
}

export interface PaginatedResponse<T> extends ListResponse<T> {
  page: number;
  pageSize: number;
  totalPages: number;
}

// --- Stamp editor types ---

export interface StampPerformance {
  id: string;
  songId: string;
  title: string;
  originalArtist: string;
  timestamp: number;
  endTimestamp: number | null;
  note: string;
  status: Status;
}

export interface CreateStampPerformanceBody {
  title: string;
  originalArtist: string;
  timestamp: number;
  endTimestamp?: number | null;
  note?: string;
}

export interface UpdateTimestampsBody {
  timestamp?: number;
  endTimestamp?: number | null;
}

export interface UpdateSongDetailsBody {
  title?: string;
  originalArtist?: string;
}

// --- Stamp editor extended types ---

export interface StreamWithPending extends Stream {
  pendingCount: number;
}

export interface StampStats {
  total: number;
  filled: number;
  remaining: number;
}

export interface FetchDurationResponse {
  ok: boolean;
  durationSec: number | null;
  endTimestamp: number | null;
  matchConfidence: string | null;
}

// --- Stream detail response ---

export interface StreamDetail extends Stream {
  performances: StampPerformance[];
}

// --- Paste import types ---

export interface PasteImportBody {
  text: string;
  replace?: boolean;
}

export interface PasteImportParsedSong {
  orderIndex: number;
  songName: string;
  artist: string;
  startSeconds: number;
  endSeconds: number | null;
  startTimestamp: string;
  endTimestamp: string | null;
}

export interface PasteImportResponse {
  ok: boolean;
  parsed: number;
  created: number;
  replaced: boolean;
  errors: string[];
}

// --- Dashboard stats ---

export interface StatusCounts {
  pending: number;
  approved: number;
  rejected: number;
  excluded: number;
  extracted: number;
}

export interface DashboardStats {
  songs: StatusCounts;
  streams: StatusCounts;
  performances: StatusCounts;
  recentSubmissions: (Song | Stream)[];
}

// --- Pipeline types (YouTube fetch & extract) ---

export interface DiscoveredStream {
  videoId: string;
  title: string;
  date: string;
  isNew: boolean;
  existingStreamId?: string;
  existingStatus?: Status;
}

export interface DiscoverStreamsResponse {
  streams: DiscoveredStream[];
  total: number;
}

export interface ImportStreamsBody {
  videoIds: string[];
}

export interface ImportStreamsResponse {
  created: number;
  imported: string[];
  skippedExisting: string[];
}

export interface CandidateComment {
  commentId: string;
  text: string;
  author: string;
  likes: number;
  timestampCount: number;
  isPinned: boolean;
}

export interface ExtractResponse {
  source: 'comment' | 'description' | null;
  candidateComment: CandidateComment | null;
  allCandidates: CandidateComment[];
  parsedSongs: PasteImportParsedSong[];
  credit: StreamCredit | null;
}

export interface ExtractImportBody {
  streamId: string;
  songs: Array<{
    songName: string;
    artist: string;
    startSeconds: number;
    endSeconds: number | null;
  }>;
  credit?: StreamCredit;
  replace?: boolean;
}

export interface ExtractImportResponse {
  ok: boolean;
  created: number;
}

export interface BulkApproveResponse {
  ok: boolean;
  songs: number;
  performances: number;
}

export interface DeleteStreamResponse {
  ok: boolean;
  songs: number;
  performances: number;
}

// --- Nova submission types ---

export type NovaStatus = 'pending' | 'approved' | 'rejected';

// Single source of truth for valid Nova statuses, derived from the NovaStatus
// union via `satisfies` so the two can never silently drift apart. Route-level
// validation (`new Set(NOVA_STATUSES)`) and nova-db.ts's write-path guard both
// read from this constant instead of hand-maintaining their own literal lists.
export const NOVA_STATUSES = ['pending', 'approved', 'rejected'] as const satisfies readonly NovaStatus[];

export type NovaVodKind = 'new' | 'correction';

export interface NovaVodSubmission {
  id: string;
  streamer_slug: string;
  video_id: string;
  video_url: string;
  stream_title: string;
  stream_date: string;
  thumbnail_url: string;
  submitter_note: string;
  status: NovaStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_note: string;
  kind: NovaVodKind;
}

/**
 * A row of `GET /api/nova/vods`: the submission plus the admin stream its (streamer, video) already
 * has, of any status. A row with a target stream is reviewed as a correction of that stream.
 */
export interface NovaVodListItem extends NovaVodSubmission {
  target_stream: { id: string; status: Status } | null;
  /**
   * An apply of this pending submission reached the catalog and was never announced (502 `appliedToCatalog`): its
   * changes are in, and only the approval that recovers that apply may follow. False for any other status.
   */
  open_apply: boolean;
}

export interface NovaVodSong {
  id: string;
  vod_submission_id: string;
  song_title: string;
  original_artist: string;
  start_timestamp: number;
  end_timestamp: number | null;
  sort_order: number;
}

// The PUT /:id allow-lists: every column a curator may set through a request
// body. They live beside the row types so the Admin UI types its request bodies
// from the same list the worker's UPDATE walks — the write path (nova-db.ts)
// and the parser (parse.ts) import these, they are not copies.
export const NOVA_VOD_EDITABLE_FIELDS = [
  'stream_title', 'stream_date', 'submitter_note', 'reviewer_note',
] as const satisfies readonly (keyof NovaVodSubmission)[];

export type NovaVodEditableField = typeof NOVA_VOD_EDITABLE_FIELDS[number];

/** Body of `PUT /api/nova/vods/:id` — any subset of the editable columns. */
export type NovaVodUpdateBody = Partial<Record<NovaVodEditableField, string>>;

export interface NovaSubmission {
  id: string;
  youtube_channel_url: string;
  youtube_channel_id: string;
  youtube_channel_verified_id: string | null;
  youtube_channel_verified_at: string | null;
  slug: string;
  brand_name: string;
  display_name: string;
  description: string;
  avatar_url: string;
  subscriber_count: string;
  link_youtube: string;
  link_twitter: string;
  link_facebook: string;
  link_instagram: string;
  link_twitch: string;
  group: string;
  enabled: number;
  display_order: number;
  theme_json: string;
  external_url: string;
  status: NovaStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_note: string;
}

export const NOVA_SUBMISSION_EDITABLE_FIELDS = [
  'youtube_channel_url', 'youtube_channel_id', 'slug', 'brand_name', 'display_name', 'description',
  'avatar_url', 'subscriber_count', 'link_youtube', 'link_twitter',
  'link_facebook', 'link_instagram', 'link_twitch', 'reviewer_note',
  'group', 'theme_json', 'enabled', 'display_order', 'external_url',
] as const satisfies readonly (keyof NovaSubmission)[];

export type NovaEditableField = typeof NOVA_SUBMISSION_EDITABLE_FIELDS[number];

/** Body of `PUT /api/nova/submissions/:id` — any subset of the editable columns. */
export type NovaSubmissionUpdateBody = Partial<Record<NovaEditableField, string | number>>;

export interface StreamerInfo {
  slug: string;
  displayName: string;
}

export interface BulkFetchSubscribersResult {
  id: string;
  display_name: string;
  subscriber_count: string | null;
  avatar_url: string | null;
  error?: string;
}

export interface BulkFetchSubscribersResponse {
  updated: number;
  failed: number;
  results: BulkFetchSubscribersResult[];
}

// --- Crystal ticket types ---

export type CrystalTicketType = 'bug' | 'feat' | 'ui' | 'other';
export type CrystalTicketStatus = 'pending' | 'replied' | 'closed';

// Crystal twin of NOVA_STATUSES — see its comment above.
export const CRYSTAL_TICKET_STATUSES = ['pending', 'replied', 'closed'] as const satisfies readonly CrystalTicketStatus[];

export interface CrystalTicket {
  id: string;
  type: CrystalTicketType;
  title: string;
  body: string;
  nickname: string;
  contact: string;
  is_public_reply_allowed: number;
  context_url: string;
  status: CrystalTicketStatus;
  admin_reply: string;
  replied_at: string | null;
  submitted_at: string;
  closed_at: string | null;
}

// --- Harmonizer types ---

export const HARMONIZE_MERGE_SOURCE_LIMIT = 50;

export interface HarmonizeSongEntry {
  id: string;
  workId: string | null;
  title: string;
  originalArtist: string;
  status: Status;
  createdAt: string;
  performanceCount: number;
}

export interface HarmonizeArtistEntry {
  originalArtist: string;
  songCount: number;
  songIds: string[];
}

export type HarmonizeMatchType = 'exact' | 'fuzzy';
export type HarmonizeGroupMatchType = HarmonizeMatchType | 'work_id';

export interface SimilarityGroup<T> {
  /** Unique within one scan. `normalizedKey` is only a label: two groups can share it. */
  id: string;
  normalizedKey: string;
  matchType: HarmonizeGroupMatchType;
  items: T[];
}

export interface DistinctWork {
  id: string;
  title: string;
  originalArtist: string;
}

/** Two global works a curator marked as different songs. */
export interface DistinctWorkPair {
  works: [DistinctWork, DistinctWork];
  markedAt: string;
}

export interface HarmonizeSongsResponse {
  groups: SimilarityGroup<HarmonizeSongEntry>[];
  stats: { totalSongs: number; groupCount: number; affectedSongs: number };
  /** Catalog revision this scan saw; a merge must send it back unchanged. */
  revision: number;
  /** The marks on the songs of this channel, newest first. The channel may have only one of the two songs. */
  distinctPairs: DistinctWorkPair[];
}

export interface HarmonizeArtistsResponse {
  groups: SimilarityGroup<HarmonizeArtistEntry>[];
  stats: { totalArtists: number; groupCount: number; affectedEntries: number };
}

export interface HarmonizeApplyBody {
  updates: Array<{ songId: string; title?: string; originalArtist?: string }>;
}

export interface HarmonizeWorkMergeConfirmation {
  canonicalWorkId: string;
  sourceWorkIds: string[];
}

export interface HarmonizeMergeBody {
  canonicalSongId: string;
  sourceSongIds: string[];
  /** The `revision` of the scan this merge was reviewed against. */
  revision: number;
  workMergeConfirmation?: HarmonizeWorkMergeConfirmation;
}

export interface HarmonizeMergeResponse {
  ok: true;
  canonicalSongId: string;
  canonicalWorkId: string;
  mergedSongs: number;
  movedPerformances: number;
  mergedWorks: number;
  relinkedSongs: number;
  /** Catalog revision this merge left behind; send it with the next merge. */
  revision: number;
  /** The channel's marked pairs now: a merge moves the marks of a retired work to the one that stays. */
  distinctPairs: DistinctWorkPair[];
}

export interface HarmonizeDistinctBody {
  /** Every work here is a different song from every work in `otherWorkIds`. */
  workIds: string[];
  otherWorkIds: string[];
  /** The `revision` of the scan the curator judged. */
  revision: number;
}

export interface HarmonizeDistinctResponse {
  ok: true;
  /** The channel's marked pairs now, newest first. */
  distinctPairs: DistinctWorkPair[];
  /** Catalog revision this mark left behind; send it with the next request. */
  revision: number;
}

export interface HarmonizeDistinctUndoBody {
  /** The two works of one marked pair, in either order. */
  workIds: [string, string];
  revision: number;
}

export interface HarmonizeDistinctUndoResponse {
  ok: true;
  /** Catalog revision this undo left behind; send it with the next request. */
  revision: number;
}

// --- Global song library ---

export interface GlobalWorkSummary {
  id: string;
  title: string;
  originalArtist: string;
  tags: string[];
  streamerCount: number;
  songCount: number;
  performanceCount: number;
  streamerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface GlobalWorkStats {
  totalWorks: number;
  sharedWorks: number;
  linkedSongs: number;
  linkedPerformances: number;
  unlinkedSongs: number;
}

export interface GlobalWorksResponse extends PaginatedResponse<GlobalWorkSummary> {
  stats: GlobalWorkStats;
}

export interface UpdateWorkTagsBody {
  tags: string[];
  /**
   * The work's `updatedAt` the editor was opened with; when present the save is refused
   * (409) if the row changed since. A revision token rather than the tags themselves, so
   * a row still carrying a legacy ID can be cleaned up instead of being unsaveable.
   */
  expectedUpdatedAt?: string;
}

export interface BulkUpdateWorkTagsBody {
  workIds: string[];
  add: string[];
  remove: string[];
}

export interface WorkTagsResult {
  id: string;
  tags: string[];
}

export interface BulkUpdateWorkTagsResponse {
  updated: WorkTagsResult[];
  /** Works whose tags changed between the read and the write; nothing was written to them. */
  skipped: string[];
}

// --- Global work duplicate review ---

export const GLOBAL_WORK_MERGE_SOURCE_LIMIT = 50;

export type WorkMatchReason =
  | 'case_width_whitespace'
  | 'punctuation_spacing'
  | 'diacritic_variant';

export type WorkMatchDecision = 'not_duplicate' | 'needs_research';
export type WorkMatchFilter = 'pending' | WorkMatchDecision | 'all';

export interface WorkMatchCandidateWork {
  id: string;
  title: string;
  originalArtist: string;
  tags: string[];
  streamerCount: number;
  songCount: number;
  performanceCount: number;
  approvedSongCount: number;
  pendingSongCount: number;
  streamerIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface WorkMatchLocalDuplicate {
  streamerId: string;
  songCount: number;
}

export interface WorkMatchCandidate {
  candidateKey: string;
  fingerprint: string;
  catalogRevision: number;
  confidence: 'high';
  reasons: WorkMatchReason[];
  works: WorkMatchCandidateWork[];
  suggestedCanonicalWorkId: string;
  streamerCount: number;
  songCount: number;
  performanceCount: number;
  localDuplicates: WorkMatchLocalDuplicate[];
  decision: WorkMatchDecision | null;
  reviewNote: string;
  reviewVersion: number | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
}

export interface WorkMatchStats {
  candidateCount: number;
  pendingCount: number;
  notDuplicateCount: number;
  needsResearchCount: number;
  affectedWorks: number;
}

export interface WorkMatchCandidatesResponse extends PaginatedResponse<WorkMatchCandidate> {
  stats: WorkMatchStats;
}

export interface WorkMatchReviewBody {
  candidateKey: string;
  fingerprint: string;
  workIds: string[];
  decision: WorkMatchDecision;
  expectedReviewVersion: number | null;
  note?: string;
}

export interface WorkMatchMergeBody {
  candidateKey: string;
  fingerprint: string;
  catalogRevision: number;
  expectedReviewVersion: number | null;
  canonicalWorkId: string;
  sourceWorkIds: string[];
  note?: string;
}

export interface WorkMatchMergeResponse {
  ok: true;
  canonicalWorkId: string;
  mergedWorks: number;
  relinkedSongs: number;
  preservedSongs: number;
  preservedPerformances: number;
}
