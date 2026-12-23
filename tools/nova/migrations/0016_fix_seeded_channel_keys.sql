-- Give the two streamers that migration 0011 inserted the key that Nova finds a channel by.
-- The worker writes and looks up youtube_channel_url_normalized as `https://www.youtube.com/` and the lower-cased path,
-- percent-encoded (normalizeYoutubeChannelUrl). 0011 left out `https://www.`, and wrote 浠 itself, so /api/check
-- answered that Mizuki and Gabu are not there, and anyone could recommend them again.
-- Only a row that still has 0011's key changes, so a second run does nothing. Where someone has already recommended
-- one of them again, that submission has the key, whatever its status, and the unique index refuses this whole file:
-- delete that submission in Admin, then run this again.
UPDATE submissions
SET youtube_channel_url_normalized = 'https://www.youtube.com/c/%e6%b5%a0mizukichannel'
WHERE youtube_channel_url_normalized = 'youtube.com/c/浠mizukichannel';
UPDATE submissions
SET youtube_channel_url_normalized = 'https://www.youtube.com/channel/ucchscwntcgj8jml_oz6ng2q'
WHERE youtube_channel_url_normalized = 'youtube.com/channel/ucchscwntcgj8jml_oz6ng2q';
