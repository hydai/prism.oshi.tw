-- Demo streamers for LOCAL development databases only.
-- Without them a fresh local database serves an empty /vod streamer dropdown
-- (and an empty /vod/api/streamers); run this right after `npm run db:migrate:local`.
-- Apply with: npm run db:seed:local   (wrangler d1 execute oshi-prism-nova --local --file=seed.sql)
-- Never run against production: oshi-prism-nova already holds these rows through
-- migrations 0003_seed_existing_streamers.sql and 0011_reseed_streamers.sql, and a
-- bootstrap-era row must not be resurrected as approved/enabled by re-seeding.
-- INSERT OR IGNORE keeps the file idempotent on a database that already has them.

INSERT OR IGNORE INTO submissions (
  id, youtube_channel_url, youtube_channel_url_normalized, youtube_channel_id,
  slug, brand_name, display_name, description,
  avatar_url, subscriber_count,
  link_youtube, link_twitter, link_facebook, link_instagram, link_twitch,
  "group", enabled, display_order, theme_json,
  status, submitted_at, reviewed_at, reviewer_note
) VALUES (
  'seed-mizuki',
  'https://www.youtube.com/c/%E6%B5%A0MizukiChannel',
  'https://www.youtube.com/c/%e6%b5%a0mizukichannel',
  '',
  'mizuki',
  'MizukiPrism',
  '浠Mizuki',
  '歌勢Vtuber，一隻愛吃的薩摩...北極狐，牛奶和義大利麵是她最愛的食物！',
  'https://yt3.ggpht.com/nKjTxjZ2sRN7LFXx_Jr62M_hW0Y0dK3AFjkWpED_wTUCxg6RAchLvSDYuKp3T-yALXo9ozuZtw=s240-c-k-c0x00ffffff-no-rj',
  '21.8萬',
  'https://www.youtube.com/c/%E6%B5%A0MizukiChannel',
  'https://x.com/MizukiVtuberTW',
  'https://www.facebook.com/MizukiVtuber/',
  'https://www.instagram.com/mizukivtubertw/',
  'https://www.twitch.tv/mizukimilk723',
  '子午計畫',
  1,
  1,
  '{"accentPrimary":"#EC4899","accentPrimaryDark":"#DB2777","accentPrimaryLight":"#F472B6","accentSecondary":"#3B82F6","accentSecondaryLight":"#60A5FA","bgPageStart":"#FFF0F5","bgPageMid":"#F0F8FF","bgPageEnd":"#E6E6FA","bgAccentPrimary":"#FDF2F8","bgAccentPrimaryMuted":"#FCE7F3","borderAccentPrimary":"#FBCFE8","borderAccentSecondary":"#BFDBFE"}',
  'approved',
  datetime('now'),
  datetime('now'),
  'Seeded from registry.json'
);

INSERT OR IGNORE INTO submissions (
  id, youtube_channel_url, youtube_channel_url_normalized, youtube_channel_id,
  slug, brand_name, display_name, description,
  avatar_url, subscriber_count,
  link_youtube, link_twitter, link_facebook, link_instagram, link_twitch,
  "group", enabled, display_order, theme_json,
  status, submitted_at, reviewed_at, reviewer_note
) VALUES (
  'seed-gabu',
  'https://www.youtube.com/channel/UCCHsCWNTcGJ8Jml_oZ6nG2Q',
  'https://www.youtube.com/channel/ucchscwntcgj8jml_oz6ng2q',
  '',
  'gabu',
  'GabuPrism',
  'Gabu ch. 加百利 珈咘',
  'Gabu💙左邊日本人右邊台灣人的假的日本人！',
  'https://yt3.ggpht.com/EiXx2rZ6H0vP5277BDSgfPbLCfT24tpVpjR75SnlHuCcwmE_REEDYozWjtN6jr_F5IyF_32G6W4=s240-c-k-c0x00ffffff-no-rj',
  '7.88萬',
  'https://www.youtube.com/channel/UCCHsCWNTcGJ8Jml_oZ6nG2Q',
  'https://x.com/gabu_vt',
  '',
  '',
  '',
  '個人勢',
  1,
  2,
  '{"accentPrimary":"#4A6999","accentPrimaryDark":"#3B598A","accentPrimaryLight":"#6B8AB8","accentSecondary":"#E5C558","accentSecondaryLight":"#F0D87C","bgPageStart":"#F5F6F8","bgPageMid":"#EEF1F7","bgPageEnd":"#E8ECF5","bgAccentPrimary":"#EDF1F7","bgAccentPrimaryMuted":"#DDE4F0","borderAccentPrimary":"#C5D0E3","borderAccentSecondary":"#F0D87C"}',
  'approved',
  datetime('now'),
  datetime('now'),
  'Seeded from registry.json'
);
