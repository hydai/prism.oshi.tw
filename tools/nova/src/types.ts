import type { ToolOriginEnv } from '../../shared/web/tool-nav';

export type Bindings = {
  DB: D1Database;
  ADMIN_DB: D1Database;
  TURNSTILE_SITE_KEY: string;
  TURNSTILE_SECRET_KEY: string;
  YOUTUBE_API_KEY: string;
  /**
   * Origin the channel-page scrape fetches from. Unset everywhere but the tests
   * — production falls back to `https://www.youtube.com`. It exists so
   * `channel-info.workerd.test.ts` can point the scrape at a local fixture
   * server instead of reaching YouTube. Only the origin is swapped; the path
   * still comes from the validated canonical channel URL.
   */
  YOUTUBE_ORIGIN?: string;
} & ToolOriginEnv;

export type SubmissionStatus = 'pending' | 'approved' | 'rejected';

export interface SubmissionRow {
  id: string;
  youtube_channel_url: string;
  youtube_channel_url_normalized: string;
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
  status: SubmissionStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_note: string;
}

export interface SubmitBody {
  youtube_channel_url: string;
  display_name: string;
  group?: string;
  description?: string;
  avatar_url?: string;
  subscriber_count?: string;
  link_youtube?: string;
  link_twitter?: string;
  link_facebook?: string;
  link_instagram?: string;
  link_twitch?: string;
  turnstile_token: string;
}

// --- VOD Submission types ---

export type VodSubmissionKind = 'new' | 'correction';

export interface VodSongRow {
  id: string;
  vod_submission_id: string;
  song_title: string;
  original_artist: string;
  start_timestamp: number;
  end_timestamp: number | null;
  sort_order: number;
}

export interface VodSongInput {
  song_title: string;
  original_artist?: string;
  start_timestamp: string | number; // accepts "H:MM:SS" or seconds
  end_timestamp?: string | number | null;
}

export interface VodSubmitBody {
  streamer_slug: string;
  video_url: string;
  stream_title?: string;
  stream_date?: string;
  submitter_note?: string;
  songs?: VodSongInput[];
  /**
   * The revision /vod/api/current gave with the list the form loaded; absent unless the form holds a list loaded,
   * with its revision, for this streamer and video.
   */
  base_revision?: string;
  turnstile_token: string;
}

export interface ApprovedStreamer {
  slug: string;
  display_name: string;
  avatar_url: string;
}

/** A VTuber as the `/vod` form's picker lists one: with the group (`''` for none), which it shows and searches. */
export type PickerStreamer = ApprovedStreamer & { group: string };

export interface SubmissionSummary {
  id: string;
  slug: string;
  display_name: string;
  avatar_url: string;
  status: SubmissionStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_note: string;
}

export interface VodSubmissionSummary {
  id: string;
  streamer_slug: string;
  video_id: string;
  stream_title: string;
  stream_date: string;
  status: SubmissionStatus;
  submitted_at: string;
  reviewed_at: string | null;
  reviewer_note: string;
  /** As stored (migration 0015). The page reads it through publicVodKind, never directly. */
  kind: VodSubmissionKind;
  /** Null only when the matching archived stream supplies the displayed count. */
  song_count: number | null;
}

// --- Admin DB types ---

export type AdminStreamStatus = 'pending' | 'approved' | 'rejected' | 'excluded' | 'extracted';

export interface AdminStreamSummary {
  id: string;
  streamer_id: string;
  video_id: string;
  title: string;
  date: string;
  status: AdminStreamStatus;
  song_count: number;
}

/** One row of a stream's public song list (stream, performance and song all approved). */
export interface PublicStreamSong {
  /** The admin performance the row is. A submission's base records it; the paste text leaves it out. */
  performance_id: string;
  song_title: string;
  original_artist: string;
  start_timestamp: number;
  end_timestamp: number | null;
}
