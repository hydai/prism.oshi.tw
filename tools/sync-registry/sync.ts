#!/usr/bin/env npx tsx
/**
 * sync-registry: Dump approved Nova DB submissions → data/registry.json + lib/streamer-slugs.ts
 *
 * Usage: npx tsx tools/sync-registry/sync.ts
 *
 * Follows the repository's "source → static JSON" sync pattern.
 * Runs wrangler from tools/nova/ where wrangler.toml binds oshi-prism-nova.
 */

import * as fs from 'node:fs';
import * as path from 'node:path';

import { sanitizeExternalUrl } from '../../lib/safe-links.ts';
import type { SocialLinkKey, SocialLinks, StreamerConfig, StreamerTheme } from '../../lib/types.ts';
import { sanitizeNovaUrl, type NovaUrlProvider } from '../../admin/shared/nova-url-safety.ts';
import { isMain, readJsonOr, repoRoot } from '../shared/cli.ts';
import { DEFAULT_THEME_SLUG } from '../shared/config.ts';
import { queryD1 } from '../shared/d1.ts';
import { assertValidSlug } from '../shared/slug.ts';
import { seedIfMissing } from '../shared/sync-state.ts';

import { newStreamerEmbed, subscriberDigestEmbed } from '../../admin/shared/discord.ts';
import { enqueueAnnouncements, hashSources, loadAnnounceWebhook, type PendingBatch } from '../shared/announce.ts';

// --- Paths ---

const ROOT = repoRoot();
const REGISTRY_PATH = path.resolve(ROOT, 'data/registry.json');
const SLUGS_PATH = path.resolve(ROOT, 'lib/streamer-slugs.ts');

// --- DB row type (matches Nova schema) ---

export interface SubmissionRow {
  slug: string;
  display_name: unknown;
  description: unknown;
  avatar_url: unknown;
  brand_name: unknown;
  subscriber_count: unknown;
  group: unknown;
  enabled: number;
  display_order: number;
  theme_json: string;
  link_youtube: unknown;
  link_twitter: unknown;
  link_facebook: unknown;
  link_instagram: unknown;
  link_twitch: unknown;
  external_url: unknown;
}

// --- Registry types (match data/registry.json) ---
//
// SocialLinks, StreamerTheme, StreamerConfig, and SocialLinkKey are the
// frontend's own types (lib/types.ts) — imported above rather than
// re-declared here, since they describe the exact shape this script writes
// to data/registry.json.

// --- Query Nova D1 ---

function queryNovaDb(): SubmissionRow[] {
  const sql = [
    'SELECT slug, display_name, description, avatar_url, brand_name,',
    'subscriber_count, "group", enabled, display_order, theme_json,',
    'link_youtube, link_twitter, link_facebook, link_instagram, link_twitch, external_url',
    "FROM submissions WHERE status = 'approved' AND enabled = 1 ORDER BY display_order, slug",
  ].join(' ');

  return queryD1<SubmissionRow>('nova', sql);
}

// --- Transform DB row → registry config ---

const SOCIAL_LINK_FIELDS = [
  ['youtube', 'link_youtube', 'youtube'],
  ['twitter', 'link_twitter', 'twitter'],
  ['facebook', 'link_facebook', 'facebook'],
  ['instagram', 'link_instagram', 'instagram'],
  ['twitch', 'link_twitch', 'twitch'],
] as const satisfies ReadonlyArray<readonly [SocialLinkKey, keyof SubmissionRow, NovaUrlProvider]>;

export const THEME_COLOR_KEYS = [
  'accentPrimary',
  'accentPrimaryDark',
  'accentPrimaryLight',
  'accentSecondary',
  'accentSecondaryLight',
  'bgPageStart',
  'bgPageMid',
  'bgPageEnd',
  'bgAccentPrimary',
  'bgAccentPrimaryMuted',
  'borderAccentPrimary',
  'borderAccentSecondary',
] as const satisfies ReadonlyArray<keyof StreamerTheme>;

const THEME_COLOR_RE = /^#[0-9a-fA-F]{6}$/;

function requireStringField(value: unknown, context: string): string {
  if (typeof value === 'string') return value;
  throw new Error(`Invalid ${context}: expected a string, got ${value === null ? 'null' : typeof value}.`);
}

function safeNovaUrl(value: unknown, provider: NovaUrlProvider, context: string): string | undefined {
  const trimmed = requireStringField(value, context).trim();
  if (!trimmed) return undefined;

  const safeUrl = sanitizeNovaUrl(trimmed, provider);
  if (!safeUrl) {
    throw new Error(`Invalid ${context}: URL must be parseable, use HTTPS, include no credentials, and use an allowed ${provider} host.`);
  }

  return safeUrl;
}

function safeExternalUrl(value: unknown, context: string): string | undefined {
  const trimmed = requireStringField(value, context).trim();
  if (!trimmed) return undefined;

  const safeUrl = sanitizeExternalUrl(trimmed);
  if (!safeUrl) {
    throw new Error(`Invalid ${context}: URL must use HTTP(S) and cannot include credentials.`);
  }

  return safeUrl;
}

function buildSocialLinks(row: SubmissionRow): SocialLinks {
  const links: SocialLinks = {};
  for (const [key, field, provider] of SOCIAL_LINK_FIELDS) {
    const safeUrl = safeNovaUrl(row[field], provider, `${row.slug}.${field}`);
    if (safeUrl) links[key] = safeUrl;
  }
  return links;
}

function isAllBlackTheme(theme: StreamerTheme): boolean {
  return Object.values(theme).every((v) => v === '#000000');
}

/**
 * The colours the curator chose for a streamer, or null when they chose none: an empty theme_json (the schema
 * default, which the admin UI keeps when a save leaves the colours untouched) or twelve #000000 (what the admin
 * UI saved for an untouched theme until 2026-10).
 *
 * `row` is narrower than SubmissionRow so tools/theme-fill can pass D1's NULL: it counts as unset, like an empty string.
 */
export function parseTheme(row: { slug: string; theme_json: string | null }): StreamerTheme | null {
  if (!row.theme_json) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(row.theme_json);
  } catch {
    throw new Error(`Streamer "${row.slug}" has invalid theme_json: ${row.theme_json}`);
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) {
    throw new Error(`Streamer "${row.slug}" has invalid theme_json: expected an object.`);
  }

  const theme = parsed as Partial<Record<keyof StreamerTheme, unknown>>;
  const sanitized: Partial<StreamerTheme> = {};
  for (const key of THEME_COLOR_KEYS) {
    const value = theme[key];
    if (typeof value !== 'string' || !THEME_COLOR_RE.test(value)) {
      throw new Error(`Streamer "${row.slug}" has invalid theme color ${key}: ${JSON.stringify(value)}`);
    }
    sanitized[key] = value;
  }

  const chosen = sanitized as StreamerTheme;
  return isAllBlackTheme(chosen) ? null : chosen;
}

function themeOrDefault(row: SubmissionRow, defaultTheme: StreamerTheme | undefined): StreamerTheme {
  const theme = parseTheme(row);
  if (theme) return theme;
  if (!defaultTheme) {
    throw new Error(
      `Streamer "${row.slug}" has no theme colors and there is no ${DEFAULT_THEME_SLUG} theme to default to — curator must set theme colors before sync.`,
    );
  }
  console.log(`  ⚠ ${row.slug} has no theme colors (empty or all #000000), using ${DEFAULT_THEME_SLUG} theme as default`);
  return { ...defaultTheme };
}

/**
 * `defaultTheme` is the theme for a streamer whose curator chose no colours (see parseTheme); main() passes the
 * DEFAULT_THEME_SLUG streamer's. Without one, such a streamer cannot be synced.
 */
export function rowToConfig(row: SubmissionRow, defaultTheme?: StreamerTheme): StreamerConfig {
  assertValidSlug(row.slug, 'Nova submissions.slug');

  const config: StreamerConfig = {
    slug: row.slug,
    displayName: requireStringField(row.display_name, `${row.slug}.display_name`),
    description: requireStringField(row.description, `${row.slug}.description`),
    avatarUrl: safeNovaUrl(row.avatar_url, 'image', `${row.slug}.avatar_url`) ?? '',
    brandName: requireStringField(row.brand_name, `${row.slug}.brand_name`),
    subscriberCount: requireStringField(row.subscriber_count, `${row.slug}.subscriber_count`),
    group: requireStringField(row.group, `${row.slug}.group`),
    socialLinks: buildSocialLinks(row),
    theme: themeOrDefault(row, defaultTheme),
    enabled: true, // only enabled rows are queried
  };
  const externalUrl = safeExternalUrl(row.external_url, `${row.slug}.external_url`);
  if (externalUrl) {
    config.externalUrl = externalUrl;
  }
  return config;
}

// --- Announce diff (publish-time, fan channel) ---

interface SubscriberChange {
  displayName: string;
  from: string;
  to: string;
}

export interface StreamerDiff {
  newStreamers: StreamerConfig[];
  subscriberChanges: SubscriberChange[];
}

/** Diff previously-published streamers vs the freshly-built list. */
export function diffStreamers(oldStreamers: StreamerConfig[], newStreamers: StreamerConfig[]): StreamerDiff {
  const oldBySlug = new Map(oldStreamers.map((s) => [s.slug, s]));
  const result: StreamerDiff = { newStreamers: [], subscriberChanges: [] };
  for (const s of newStreamers) {
    const prev = oldBySlug.get(s.slug);
    if (!prev) {
      result.newStreamers.push(s);
    } else if (s.subscriberCount && prev.subscriberCount && s.subscriberCount !== prev.subscriberCount) {
      result.subscriberChanges.push({ displayName: s.displayName, from: prev.subscriberCount, to: s.subscriberCount });
    }
  }
  return result;
}

function readExistingStreamers(): StreamerConfig[] {
  // A present-but-unreadable/corrupt registry is an operator problem — readJsonOr
  // rethrows on anything but ENOENT, so we fail loud rather than announce from a
  // bogus baseline.
  const parsed = readJsonOr<{ streamers?: StreamerConfig[] }>(REGISTRY_PATH, {});
  return parsed.streamers ?? [];
}

/**
 * Build the fan-announcement batches for a registry diff. The batch shape is a deterministic function
 * of `diff`; the only I/O is `computeHash`, which defaults to `hashSources` (reads the source files)
 * but is injectable so tests run disk-free.
 * Each new streamer gets its OWN batch: registry.json is the hashed `sources` (the streamer's link &
 * slug live there); the data files scaffolded for it are `presenceSources` (must be live on
 * origin/master, so a partial push that omits the streamer's data dir drops the 🎉 instead of posting
 * to a page that 404s, but excluded from the hash/liveKey search); and `liveKeys:[slug]` (the unique
 * registry key) lets a no-link (tokenless) streamer verify by slug presence in registry.json instead
 * of the brittle hash (#16). The subscriber digest is a plain registry.json batch carrying the new
 * count values as `liveKeys`, so it verifies the announced counts are live — not merely that the
 * streamers still exist.
 */
export function registryAnnouncementBatches(
  diff: StreamerDiff,
  computeHash: (sources: string[]) => string = hashSources,
): PendingBatch[] {
  if (diff.newStreamers.length === 0 && diff.subscriberChanges.length === 0) return []; // nothing to hash
  // Every registry announcement is hashed over registry.json (streamer links, slugs, and subscriber
  // counts all live there); a new streamer's scaffolded data files ride along as presence-only.
  const sources = ['data/registry.json'];
  const hash = computeHash(sources);
  const batches: PendingBatch[] = [];
  for (const s of diff.newStreamers) {
    const presenceSources = [`data/${s.slug}/songs.json`, `data/${s.slug}/streams.json`];
    const embed = newStreamerEmbed({ displayName: s.displayName, group: s.group, link: s.socialLinks.youtube ?? s.externalUrl ?? '' });
    // liveKeys=[slug] (the unique registry key — display_name is not unique) verifies a no-link
    // streamer, whose embed is tokenless; a token-bearing streamer ignores it (its link wins).
    batches.push({ embeds: [embed], sources, presenceSources, liveKeys: [s.slug], hash });
  }
  if (diff.subscriberChanges.length > 0) {
    // The digest announces the new counts, so it verifies those are live in registry.json (not merely
    // that the streamer still exists) — a reverted count drops it.
    const liveKeys = diff.subscriberChanges.map((c) => c.to);
    batches.push({ embeds: [subscriberDigestEmbed(diff.subscriberChanges)], sources, liveKeys, hash });
  }
  return batches;
}

// Queue fan announcements for posting after registry.json is committed + pushed
// (via `npm run announce:flush`). Gated on the webhook so the feature is dormant
// when unset.
function announceRegistry(diff: StreamerDiff): void {
  if (!loadAnnounceWebhook()) return;

  const batches = registryAnnouncementBatches(diff);
  if (batches.length === 0) return;

  for (const batch of batches) enqueueAnnouncements(batch);
  console.log(`  📥 queued ${diff.newStreamers.length} new streamer(s) + ${diff.subscriberChanges.length} subscriber change(s) — posted after push (npm run announce:flush)`);
}

// --- Write output files ---

function writeRegistry(streamers: StreamerConfig[]): void {
  const registry = { version: 1, streamers };
  const json = JSON.stringify(registry, null, 2) + '\n';
  fs.writeFileSync(REGISTRY_PATH, json, 'utf-8');
  console.log(`  wrote ${REGISTRY_PATH} (${streamers.length} streamers)`);
}

function writeSlugs(streamers: StreamerConfig[]): void {
  const slugs = streamers.map((s) => s.slug);
  const content = [
    '// Auto-generated by tools/sync-registry/sync.ts — do not edit manually.',
    '// Must stay in sync with data/registry.json.',
    `export const ALL_STREAMER_SLUGS: string[] = ${JSON.stringify(slugs)};`,
    '',
  ].join('\n');
  fs.writeFileSync(SLUGS_PATH, content, 'utf-8');
  console.log(`  wrote ${SLUGS_PATH}`);
}

function scaffoldDataDirs(streamers: StreamerConfig[]): void {
  for (const s of streamers) {
    assertValidSlug(s.slug, 'registry streamers');
    const dir = path.resolve(ROOT, 'data', s.slug);
    if (!fs.existsSync(dir)) {
      console.log(`  scaffolding data/${s.slug}/`);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, 'songs.json'), '[]\n', 'utf-8');
      fs.writeFileSync(path.join(dir, 'streams.json'), '[]\n', 'utf-8');
    }
    if (seedIfMissing(ROOT, s.slug)) {
      console.log(`  seeded sync-state entry for ${s.slug}`);
    }
  }
}

// --- Main ---

async function main(): Promise<void> {
  console.log('sync-registry: querying Nova DB for approved submissions...');
  const rows = queryNovaDb();

  if (rows.length === 0) {
    console.error('ERROR: No approved+enabled submissions found in Nova DB.');
    process.exit(1);
  }

  console.log(`  found ${rows.length} approved streamer(s): ${rows.map((r) => r.slug).join(', ')}`);

  // Read the previously-published registry before writeRegistry overwrites it.
  const oldStreamers = readExistingStreamers();
  // A streamer whose curator chose no colours gets the DEFAULT_THEME_SLUG streamer's theme.
  const donorRow = rows.find((r) => r.slug === DEFAULT_THEME_SLUG);
  const defaultTheme = donorRow ? (parseTheme(donorRow) ?? undefined) : undefined;
  const streamers = rows.map((row) => rowToConfig(row, defaultTheme));

  writeRegistry(streamers);
  writeSlugs(streamers);
  scaffoldDataDirs(streamers);

  announceRegistry(diffStreamers(oldStreamers, streamers));

  console.log('sync-registry: done.');
}

if (isMain(import.meta.url)) {
  main().catch((err: unknown) => {
    console.error(err);
    process.exit(1);
  });
}
