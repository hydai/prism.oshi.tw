import type {
  AuthUser,
  Song,
  Stream,
  ListResponse,
  PaginatedResponse,
  DashboardStats,
  CreateSongBody,
  UpdateSongBody,
  CreateStreamBody,
  Status,
  StatusUpdateBody,
  StampPerformance,
  StreamWithPending,
  StampStats,
  CreateStampPerformanceBody,
  UpdateTimestampsBody,
  UpdateStreamBody,
  UpdateSongDetailsBody,
  PasteImportBody,
  PasteImportResponse,
  StreamDetail,
  DiscoverStreamsResponse,
  ImportStreamsBody,
  ImportStreamsResponse,
  ExtractResponse,
  ExtractImportBody,
  ExtractImportResponse,
  BulkApproveResponse,
  DeleteStreamResponse,
  NovaSubmission,
  NovaSubmissionUpdateBody,
  NovaStatus,
  NovaVodListItem,
  NovaVodSubmission,
  NovaVodSong,
  NovaVodUpdateBody,
  StreamerInfo,
  CrystalTicket,
  CrystalTicketStatus,
  HarmonizeSongsResponse,
  HarmonizeArtistsResponse,
  HarmonizeApplyBody,
  HarmonizeDistinctBody,
  HarmonizeDistinctResponse,
  HarmonizeDistinctUndoBody,
  HarmonizeDistinctUndoResponse,
  HarmonizeMergeBody,
  HarmonizeMergeResponse,
  HarmonizeMatchType,
  BulkFetchSubscribersResponse,
  GlobalWorksResponse,
  WorkMatchCandidatesResponse,
  WorkMatchFilter,
  WorkMatchMergeBody,
  WorkMatchMergeResponse,
  WorkMatchReviewBody,
  UpdateWorkTagsBody,
  BulkUpdateWorkTagsBody,
  WorkTagsResult,
  BulkUpdateWorkTagsResponse,
} from '../../../shared/types';
import { REQUEST_AUTHENTICITY_HEADER, REQUEST_AUTHENTICITY_VALUE } from '../../../shared/csrf';
import type {
  CorrectionApplyBody,
  CorrectionApplyResult,
  NovaVodCorrectionView,
} from '../../../shared/vod-correction';
import type {
  VodExportCandidateResponse,
  VodExportCapacityDiagnostic,
  VodExportDownload,
  VodExportPreviewResponse,
  VodExportPublishResponse,
  VodExportReconcileResponse,
  VodExportRepairRecord,
  VodExportStatusResponse,
} from './vodExportTypes';

// --- Streamer selection (module-level) ---

const STREAMER_STORAGE_KEY = 'prism_admin_streamer';

function getBrowserStorage(): Storage | undefined {
  try {
    return typeof localStorage === 'undefined' ? undefined : localStorage;
  } catch {
    return undefined;
  }
}

function loadCurrentStreamer(): string {
  try {
    return getBrowserStorage()?.getItem(STREAMER_STORAGE_KEY) || 'mizuki';
  } catch {
    return 'mizuki';
  }
}

let _currentStreamer = loadCurrentStreamer();
const _listeners = new Set<(s: string) => void>();

export function getCurrentStreamer(): string {
  return _currentStreamer;
}

/**
 * `useSyncExternalStore` wants a server snapshot; a render outside the browser
 * simply reads the same module value, which is the storage-free default there.
 */
export function getStreamerServerSnapshot(): string {
  return _currentStreamer;
}

export function setCurrentStreamer(slug: string): void {
  _currentStreamer = slug;
  try {
    getBrowserStorage()?.setItem(STREAMER_STORAGE_KEY, slug);
  } catch {
    // Storage can be blocked while the in-memory selection remains usable.
  }
  _listeners.forEach((fn) => fn(slug));
}

export function onStreamerChange(fn: (s: string) => void): () => void {
  _listeners.add(fn);
  return () => _listeners.delete(fn);
}

// --- API client ---

class ApiError extends Error {
  constructor(
    public status: number,
    message: string,
    public code?: string,
    public diagnostics: VodExportCapacityDiagnostic[] = [],
    /**
     * The response body, parsed, when it is a JSON object: what an error carries beyond its message (an
     * `invalid_operations` refusal's `details`, say). Undefined for any other body.
     */
    readonly payload?: Readonly<Record<string, unknown>>,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function jsonObject(value: unknown): Readonly<Record<string, unknown>> | undefined {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function isCapacityDiagnostic(value: unknown): value is VodExportCapacityDiagnostic {
  if (!value || typeof value !== 'object') return false;
  const item = value as Record<string, unknown>;
  return (
    typeof item.resource === 'string' &&
    typeof item.actual === 'number' &&
    typeof item.limit === 'number' &&
    typeof item.ratio === 'number' &&
    (item.state === 'ok' || item.state === 'warning' || item.state === 'exceeded')
  );
}

async function responseError(res: Response): Promise<ApiError> {
  const body = await res.text().catch(() => '');
  let message = body || res.statusText;
  let code: string | undefined;
  let diagnostics: VodExportCapacityDiagnostic[] = [];
  let payload: Readonly<Record<string, unknown>> | undefined;

  try {
    const parsed: unknown = JSON.parse(body);
    payload = jsonObject(parsed);
    const json = parsed as Record<string, unknown>;
    if (typeof json.error === 'string') message = json.error;
    if (typeof json.code === 'string') code = json.code;
    const rawDiagnostics = Array.isArray(json.diagnostics)
      ? json.diagnostics
      : Array.isArray(json.capacity)
        ? json.capacity
        : [];
    diagnostics = rawDiagnostics.filter(isCapacityDiagnostic);
  } catch {
    // The existing APIs are also allowed to return a plain-text error.
  }

  // A blank message — no body and an empty `statusText` (real for a bodyless HTTP/2 response
  // through Cloudflare), a whitespace-only plain-text body, or a JSON `error` of `""`/whitespace —
  // would otherwise reach the UI as an empty error. Fall back to a status-coded message; a real
  // message is kept exactly as received.
  if (message.trim() === '') message = `Request failed (HTTP ${res.status})`;

  return new ApiError(res.status, message, code, diagnostics, payload);
}

/** Inject ?streamer= into all /api/ paths */
function withStreamer(path: string): string {
  const sep = path.includes('?') ? '&' : '?';
  return `${path}${sep}streamer=${encodeURIComponent(_currentStreamer)}`;
}

async function request<T>(
  path: string,
  init?: RequestInit,
  options?: { skipStreamer?: boolean },
): Promise<T> {
  const url = path.startsWith('/api/') && !options?.skipStreamer ? withStreamer(path) : path;
  const res = await fetch(url, {
    ...init,
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      [REQUEST_AUTHENTICITY_HEADER]: REQUEST_AUTHENTICITY_VALUE,
      ...init?.headers,
    },
  });

  if (!res.ok) {
    throw await responseError(res);
  }

  return res.json() as Promise<T>;
}

async function downloadCandidate(candidateId: string, sha256: string): Promise<VodExportDownload> {
  const res = await fetch(
    `/api/vod-export/candidates/${encodeURIComponent(candidateId)}/download`,
    {
      credentials: 'same-origin',
      headers: {
        [REQUEST_AUTHENTICITY_HEADER]: REQUEST_AUTHENTICITY_VALUE,
      },
    },
  );

  if (!res.ok) throw await responseError(res);

  const fallback = `vod-export-v1-${sha256}.json`;
  const disposition = res.headers.get('Content-Disposition') ?? '';
  const headerFilename = disposition.match(/filename="(vod-export-v1-[0-9a-f]{64}\.json)"/i)?.[1];

  return {
    blob: await res.blob(),
    filename: headerFilename?.toLowerCase() ?? fallback,
  };
}

export const api = {
  // Auth
  me: () => request<AuthUser>('/api/me'),

  // Streamers
  listStreamers: () => request<{ data: StreamerInfo[] }>('/api/streamers'),

  // Dashboard
  stats: () => request<DashboardStats>('/api/stats'),

  // Songs
  listSongs: (params?: {
    status?: string;
    search?: string;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
  }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.search) sp.set('search', params.search);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    if (params?.sortBy) sp.set('sortBy', params.sortBy);
    if (params?.sortDir) sp.set('sortDir', params.sortDir);
    const qs = sp.toString();
    return request<PaginatedResponse<Song>>(`/api/songs${qs ? `?${qs}` : ''}`);
  },

  // Cross-streamer global song library
  listGlobalWorks: (params?: {
    search?: string;
    sharedOnly?: boolean;
    tag?: string;
    untaggedOnly?: boolean;
    page?: number;
    pageSize?: number;
    sortBy?: string;
    sortDir?: 'asc' | 'desc';
  }) => {
    const sp = new URLSearchParams();
    if (params?.search) sp.set('search', params.search);
    if (params?.sharedOnly) sp.set('sharedOnly', 'true');
    if (params?.tag) sp.set('tag', params.tag);
    if (params?.untaggedOnly) sp.set('untaggedOnly', 'true');
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    if (params?.sortBy) sp.set('sortBy', params.sortBy);
    if (params?.sortDir) sp.set('sortDir', params.sortDir);
    const qs = sp.toString();
    return request<GlobalWorksResponse>(
      `/api/works${qs ? `?${qs}` : ''}`,
      undefined,
      { skipStreamer: true },
    );
  },

  updateWorkTags: (id: string, body: UpdateWorkTagsBody) =>
    request<WorkTagsResult>(
      `/api/works/${encodeURIComponent(id)}/tags`,
      { method: 'PUT', body: JSON.stringify(body) },
      { skipStreamer: true },
    ),

  bulkUpdateWorkTags: (body: BulkUpdateWorkTagsBody) =>
    request<BulkUpdateWorkTagsResponse>(
      '/api/works/tags/bulk',
      { method: 'POST', body: JSON.stringify(body) },
      { skipStreamer: true },
    ),

  listWorkMatches: (params?: {
    filter?: WorkMatchFilter;
    page?: number;
    pageSize?: number;
  }) => {
    const sp = new URLSearchParams();
    if (params?.filter) sp.set('filter', params.filter);
    if (params?.page) sp.set('page', String(params.page));
    if (params?.pageSize) sp.set('pageSize', String(params.pageSize));
    const qs = sp.toString();
    return request<WorkMatchCandidatesResponse>(
      `/api/work-matches${qs ? `?${qs}` : ''}`,
      undefined,
      { skipStreamer: true },
    );
  },

  reviewWorkMatch: (body: WorkMatchReviewBody) =>
    request<{ ok: true }>(
      '/api/work-matches/review',
      { method: 'POST', body: JSON.stringify(body) },
      { skipStreamer: true },
    ),

  mergeWorkMatch: (body: WorkMatchMergeBody) =>
    request<WorkMatchMergeResponse>(
      '/api/work-matches/merge',
      { method: 'POST', body: JSON.stringify(body) },
      { skipStreamer: true },
    ),

  getSong: (id: string) => request<Song>(`/api/songs/${id}`),

  createSong: (body: CreateSongBody) =>
    request<Song>('/api/songs', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updateSong: (id: string, body: UpdateSongBody) =>
    request<Song>(`/api/songs/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  updateSongStatus: (id: string, body: StatusUpdateBody) =>
    request<Song>(`/api/songs/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // Streams
  listStreams: (params?: { status?: string; search?: string }) => {
    const sp = new URLSearchParams();
    if (params?.status) sp.set('status', params.status);
    if (params?.search) sp.set('search', params.search);
    const qs = sp.toString();
    return request<ListResponse<Stream>>(`/api/streams${qs ? `?${qs}` : ''}`);
  },

  createStream: (body: CreateStreamBody) =>
    request<Stream>('/api/streams', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // The worker answers with the id and the new status only, not the whole stream.
  updateStreamStatus: (id: string, body: StatusUpdateBody) =>
    request<Pick<Stream, 'id' | 'status'>>(`/api/streams/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updateStream: (id: string, body: UpdateStreamBody) =>
    request<Stream>(`/api/streams/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteStream: (id: string) =>
    request<DeleteStreamResponse>(`/api/streams/${id}`, {
      method: 'DELETE',
    }),

  // Stamp editor — extended
  listStampStreams: () =>
    request<ListResponse<StreamWithPending>>('/api/stamp/streams'),

  stampStats: () => request<StampStats>('/api/stamp/stats'),

  clearAllEndTimestamps: (streamId: string) =>
    request<{ ok: boolean; cleared: number }>(`/api/streams/${streamId}/end-timestamps`, {
      method: 'DELETE',
    }),

  // Stamp editor
  listStreamPerformances: (streamId: string) =>
    request<ListResponse<StampPerformance>>(`/api/streams/${streamId}/performances`),

  createStampPerformance: (streamId: string, body: CreateStampPerformanceBody) =>
    request<{ songId: string; performanceId: string }>(`/api/streams/${streamId}/performances`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  updatePerformanceStatus: (id: string, status: Status) =>
    request<{ ok: boolean }>(`/api/performances/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  updatePerformanceTimestamps: (id: string, body: UpdateTimestampsBody) =>
    request<{ ok: boolean }>(`/api/performances/${id}/timestamps`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  updatePerformanceDetails: (id: string, body: UpdateSongDetailsBody) =>
    request<{ ok: boolean }>(`/api/performances/${id}/details`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deletePerformance: (id: string) =>
    request<{ ok: boolean }>(`/api/performances/${id}`, {
      method: 'DELETE',
    }),

  // Bulk approve
  approveAllForStream: (streamId: string) =>
    request<BulkApproveResponse>(`/api/streams/${streamId}/approve-all`, {
      method: 'POST',
    }),

  // Bulk unapprove
  unapproveAllForStream: (streamId: string) =>
    request<BulkApproveResponse>(`/api/streams/${streamId}/unapprove-all`, {
      method: 'POST',
    }),

  // Paste import
  pasteImport: (streamId: string, body: PasteImportBody) =>
    request<PasteImportResponse>(`/api/streams/${streamId}/paste-import`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Stream detail
  getStreamDetail: (streamId: string) =>
    request<StreamDetail>(`/api/streams/${streamId}/detail`),

  // Performance note
  updatePerformanceNote: (id: string, note: string) =>
    request<{ ok: boolean }>(`/api/performances/${id}/note`, {
      method: 'PATCH',
      body: JSON.stringify({ note }),
    }),

  // Pipeline
  discoverStreams: () =>
    request<DiscoverStreamsResponse>('/api/pipeline/discover', {
      method: 'POST',
    }),

  importStreams: (body: ImportStreamsBody) =>
    request<ImportStreamsResponse>('/api/pipeline/import-streams', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  extractTimestamps: (streamId: string) =>
    request<ExtractResponse>('/api/pipeline/extract', {
      method: 'POST',
      body: JSON.stringify({ streamId }),
    }),

  extractImport: (body: ExtractImportBody) =>
    request<ExtractImportResponse>('/api/pipeline/extract-import', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // Nova submissions
  listNovaSubmissions: () =>
    request<ListResponse<NovaSubmission>>('/api/nova/submissions', undefined, {
      skipStreamer: true,
    }),

  updateNovaSubmission: (id: string, body: NovaSubmissionUpdateBody) =>
    request<NovaSubmission>(`/api/nova/submissions/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  updateNovaStatus: (id: string, body: { status: NovaStatus; reviewer_note?: string }) =>
    request<NovaSubmission>(`/api/nova/submissions/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  deleteNovaSubmission: (id: string) =>
    request<{ ok: boolean }>(`/api/nova/submissions/${id}`, {
      method: 'DELETE',
    }),

  fetchNovaSubscribers: (id: string) =>
    request<NovaSubmission>(`/api/nova/submissions/${id}/fetch-subscribers`, {
      method: 'POST',
    }),

  verifyNovaYoutubeChannel: (id: string) =>
    request<NovaSubmission>(`/api/nova/submissions/${id}/verify-youtube-channel`, {
      method: 'POST',
    }),

  fetchAllNovaSubscribers: () =>
    request<BulkFetchSubscribersResponse>('/api/nova/submissions/fetch-all-subscribers', {
      method: 'POST',
    }),

  // Nova VOD submissions
  listNovaVods: () =>
    request<ListResponse<NovaVodListItem>>('/api/nova/vods', undefined, {
      skipStreamer: true,
    }),

  getNovaVod: (id: string) =>
    request<NovaVodSubmission & { songs: NovaVodSong[] }>(`/api/nova/vods/${id}`),

  // `without_applying` approves a VOD whose video already has a stream and applies nothing to it; the worker
  // refuses any other approval of such a VOD (409 use_correction_review). `expected_status` is the status the page
  // shows: once the VOD no longer has it (reviewed in another tab, or by another curator), the worker changes
  // nothing and answers 409 status_changed with the status it has. One exception: a plain Approve sent with
  // `pending` for a VOD that is approved with no stream retries the import that approval failed. The worker then
  // imports, leaves the status and note as they are, and answers the submission.
  updateNovaVodStatus: (
    id: string,
    body: { status: NovaStatus; expected_status?: NovaStatus; reviewer_note?: string; without_applying?: boolean },
  ) =>
    request<NovaVodSubmission>(`/api/nova/vods/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    }),

  // The correction review: a VOD's own request (the VOD says whose it is), so no `?streamer=`.
  getNovaVodCorrection: (id: string) =>
    request<NovaVodCorrectionView>(`/api/nova/vods/${id}/correction`, undefined, {
      skipStreamer: true,
    }),

  applyNovaVodCorrection: (id: string, body: CorrectionApplyBody) =>
    request<CorrectionApplyResult>(
      `/api/nova/vods/${id}/apply`,
      { method: 'POST', body: JSON.stringify(body) },
      { skipStreamer: true },
    ),

  // The approved songs of `streamer` matching `search`, then the pending ones, 20 at most: the only songs a relink
  // can land on. Each status is asked for on its own, so rejected or excluded matches never take up the window. The
  // streamer is the one the VOD belongs to, not the one picked in the sidebar, so it is named here.
  searchStreamerSongs: async (streamer: string, search: string) => {
    const pageOf = (status: 'approved' | 'pending') =>
      request<PaginatedResponse<Song>>(
        `/api/songs?${new URLSearchParams({ streamer, search, status, pageSize: '20' }).toString()}`,
        undefined,
        { skipStreamer: true },
      );
    const [approved, pending] = await Promise.all([pageOf('approved'), pageOf('pending')]);
    return [...approved.data, ...pending.data].slice(0, 20);
  },

  updateNovaVod: (id: string, body: NovaVodUpdateBody) =>
    request<NovaVodSubmission>(`/api/nova/vods/${id}`, {
      method: 'PUT',
      body: JSON.stringify(body),
    }),

  deleteNovaVod: (id: string) =>
    request<{ ok: boolean }>(`/api/nova/vods/${id}`, {
      method: 'DELETE',
    }),

  // Crystal tickets
  listCrystalTickets: () =>
    request<ListResponse<CrystalTicket>>('/api/crystal/tickets', undefined, {
      skipStreamer: true,
    }),

  getCrystalTicket: (id: string) =>
    request<CrystalTicket>(`/api/crystal/tickets/${id}`),

  replyCrystalTicket: (id: string, admin_reply: string) =>
    request<CrystalTicket>(`/api/crystal/tickets/${id}/reply`, {
      method: 'POST',
      body: JSON.stringify({ admin_reply }),
    }),

  updateCrystalTicketStatus: (id: string, status: CrystalTicketStatus) =>
    request<CrystalTicket>(`/api/crystal/tickets/${id}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status }),
    }),

  // Harmonizer
  harmonizeSongs: (params?: { mode?: HarmonizeMatchType; threshold?: number }) => {
    const sp = new URLSearchParams();
    if (params?.mode) sp.set('mode', params.mode);
    if (params?.threshold) sp.set('threshold', String(params.threshold));
    const qs = sp.toString();
    return request<HarmonizeSongsResponse>(`/api/harmonize/songs${qs ? `?${qs}` : ''}`);
  },

  harmonizeArtists: (params?: { mode?: HarmonizeMatchType; threshold?: number }) => {
    const sp = new URLSearchParams();
    if (params?.mode) sp.set('mode', params.mode);
    if (params?.threshold) sp.set('threshold', String(params.threshold));
    const qs = sp.toString();
    return request<HarmonizeArtistsResponse>(`/api/harmonize/artists${qs ? `?${qs}` : ''}`);
  },

  harmonizeApply: (body: HarmonizeApplyBody) =>
    request<{ ok: boolean; updated: number }>('/api/harmonize/apply', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  harmonizeMerge: (body: HarmonizeMergeBody) =>
    request<HarmonizeMergeResponse>('/api/harmonize/merge', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  harmonizeMarkDistinct: (body: HarmonizeDistinctBody) =>
    request<HarmonizeDistinctResponse>('/api/harmonize/distinct-works', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  harmonizeUndoDistinct: (body: HarmonizeDistinctUndoBody) =>
    request<HarmonizeDistinctUndoResponse>('/api/harmonize/distinct-works/undo', {
      method: 'POST',
      body: JSON.stringify(body),
    }),

  // VOD export (curator-only, global rather than per-streamer)
  vodExportStatus: () =>
    request<VodExportStatusResponse>('/api/vod-export/status', undefined, {
      skipStreamer: true,
    }),

  generateVodExportPreview: () =>
    request<VodExportPreviewResponse>(
      '/api/vod-export/preview',
      { method: 'POST' },
      { skipStreamer: true },
    ),

  getVodExportCandidate: (candidateId: string) =>
    request<VodExportCandidateResponse>(
      `/api/vod-export/candidates/${encodeURIComponent(candidateId)}`,
      undefined,
      { skipStreamer: true },
    ),

  getVodExportRepairRecord: (entity: 'performance' | 'song' | 'vod' | 'streamer', rowId: number) =>
    request<VodExportRepairRecord>(
      `/api/vod-export/repair/${entity}/${rowId}`,
      undefined,
      { skipStreamer: true },
    ),

  downloadVodExportCandidate: (candidateId: string, sha256: string) =>
    downloadCandidate(candidateId, sha256),

  publishVodExportCandidate: (candidateId: string) =>
    request<VodExportPublishResponse>(
      `/api/vod-export/candidates/${encodeURIComponent(candidateId)}/publish`,
      { method: 'POST' },
      { skipStreamer: true },
    ),

  reconcileVodExportPublication: () =>
    request<VodExportReconcileResponse>(
      '/api/vod-export/reconcile',
      { method: 'POST' },
      { skipStreamer: true },
    ),
};

export { ApiError };
