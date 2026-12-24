import assert from 'node:assert/strict';
import {
  loadNovaArchived,
  loadNovaCurrentList,
  loadNovaStreamers,
  loadNovaVideoInfo,
  NOVA_ORIGIN,
  submitOutcome,
} from '../src/lib/nova';
import { TURNSTILE_SITE_KEY } from '../src/lib/origins';

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

async function main(): Promise<void> {
  // With no import.meta.env, as under tsx, Aurora talks to production.
  assert.equal(NOVA_ORIGIN, 'https://nova.oshi.tw');
  assert.equal(TURNSTILE_SITE_KEY, '0x4AAAAAAClisXs99lkojH74');

  const controller = new AbortController();
  let requestedUrl = '';
  let requestedSignal: AbortSignal | null = null;
  const streamers = await loadNovaStreamers(controller.signal, async (input, init) => {
    requestedUrl = String(input);
    requestedSignal = init?.signal as AbortSignal;
    return jsonResponse([{
      slug: 'mizuki',
      display_name: 'Mizuki',
      avatar_url: 'https://example.com/mizuki.png',
    }]);
  });

  assert.equal(requestedUrl, 'https://nova.oshi.tw/vod/api/streamers');
  assert.ok(requestedSignal === controller.signal, 'the request gets the signal that cancels it');
  assert.equal(streamers[0]?.slug, 'mizuki');

  await assert.rejects(
    loadNovaStreamers(controller.signal, async () => jsonResponse({ error: 'unavailable' }, 503)),
    /status 503/,
  );
  await assert.rejects(
    loadNovaStreamers(controller.signal, async () => jsonResponse([{ slug: 'missing-fields' }])),
    /invalid shape/,
  );

  // The title and the date are each null unless Nova gave one: this route sends '' for what it does not know.
  let infoUrl = '';
  let infoSignal: AbortSignal | null = null;
  const videoInfo = await loadNovaVideoInfo(
    'https://www.youtube.com/watch?v=qgMiX4lw2TQ',
    controller.signal,
    async (input, init) => {
      infoUrl = String(input);
      infoSignal = init?.signal as AbortSignal;
      return jsonResponse({ title: '【歌回】唱歌', thumbnail: 'https://example.com/t.jpg', date: '2026-08-13' });
    },
  );
  assert.equal(infoUrl, 'https://nova.oshi.tw/vod/api/video-info?url=https%3A%2F%2Fwww.youtube.com%2Fwatch%3Fv%3DqgMiX4lw2TQ');
  assert.ok(infoSignal === controller.signal, 'the request gets the signal that cancels it');
  assert.deepEqual(videoInfo, { title: '【歌回】唱歌', date: '2026-08-13' });

  for (const [body, expected] of [
    [{ title: 'Video without a date', thumbnail: '', date: '' }, { title: 'Video without a date', date: null }],
    [{ title: '', date: '2026-08-13' }, { title: null, date: '2026-08-13' }],
    [{ title: 42, date: ['2026-08-13'] }, { title: null, date: null }],
    [{}, { title: null, date: null }],
    [null, { title: null, date: null }],
  ] as const) {
    assert.deepEqual(
      await loadNovaVideoInfo('https://youtu.be/qgMiX4lw2TQ', controller.signal, async () => jsonResponse(body)),
      expected,
      JSON.stringify(body),
    );
  }
  await assert.rejects(
    loadNovaVideoInfo('https://youtu.be/qgMiX4lw2TQ', controller.signal, async () => jsonResponse({ error: 'Forbidden' }, 403)),
    /status 403/,
  );

  console.log('✓ Aurora Nova requests validate responses and forward cancellation');

  const archivedText = '01. 0:01:00 ~ 0:04:30 Song A / Artist A\n02. 0:05:00 Song B / Artist B';
  const revision = '0123456789abcdef'.repeat(4);
  let currentUrl = '';
  let currentSignal: AbortSignal | null = null;
  const archived = await loadNovaCurrentList(
    'mizuki',
    'https://youtu.be/x',
    controller.signal,
    async (input, init) => {
      currentUrl = String(input);
      currentSignal = init?.signal as AbortSignal;
      return jsonResponse({ archived: true, text: archivedText, revision });
    },
  );
  assert.equal(
    currentUrl,
    'https://nova.oshi.tw/vod/api/current?streamer_slug=mizuki&url=https%3A%2F%2Fyoutu.be%2Fx',
  );
  assert.ok(currentSignal === controller.signal, 'the request gets the signal that cancels it');
  assert.deepEqual(archived, { archived: true, text: archivedText, revision }, 'the list comes with its revision');

  const notArchived = await loadNovaCurrentList(
    'mizuki',
    'https://youtu.be/x',
    controller.signal,
    async () => jsonResponse({ archived: false, text: '' }),
  );
  assert.deepEqual(notArchived, { archived: false, text: '', revision: null }, 'nothing archived, no revision');
  // A Nova from before revisions answers an archived VOD without one.
  assert.deepEqual(
    await loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ archived: true, text: archivedText })),
    { archived: true, text: archivedText, revision: null },
  );
  // A revision is optional, but when there is one it is text.
  for (const bad of [42, null, ['x']]) {
    await assert.rejects(
      loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ archived: true, text: archivedText, revision: bad })),
      /invalid shape/,
      `revision ${JSON.stringify(bad)}`,
    );
  }

  await assert.rejects(
    loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ archived: 'yes' })),
    /invalid shape/,
  );
  await assert.rejects(
    loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ archived: true })),
    /invalid shape/,
  );
  await assert.rejects(
    loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse(null)),
    /invalid shape/,
  );
  await assert.rejects(
    loadNovaCurrentList('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ error: 'Forbidden' }, 403)),
    /status 403/,
  );

  // Whether the video is in the archive for the VTuber: true or false, and nothing else is an answer.
  let checkUrl = '';
  let checkSignal: AbortSignal | null = null;
  assert.equal(
    await loadNovaArchived('mizuki', 'https://youtu.be/x', controller.signal, async (input, init) => {
      checkUrl = String(input);
      checkSignal = init?.signal as AbortSignal;
      return jsonResponse({ exists: true, archived: true, count: 0, hasApproved: false, pendingCount: 0, rejectedCount: 0, latestStatus: null });
    }),
    true,
  );
  assert.equal(checkUrl, 'https://nova.oshi.tw/vod/api/check?streamer_slug=mizuki&url=https%3A%2F%2Fyoutu.be%2Fx');
  assert.ok(checkSignal === controller.signal, 'the request gets the signal that cancels it');
  // Submitted but not archived yet: `exists` is about the submissions, too.
  assert.equal(
    await loadNovaArchived('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ exists: true, archived: false, count: 1 })),
    false,
  );
  // An address Nova cannot read gets { exists: false }, with no `archived`: that is no answer, as a malformed body is none.
  for (const bad of [{ exists: false }, { archived: 'yes' }, { archived: null }, null, [], 'archived']) {
    await assert.rejects(
      loadNovaArchived('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse(bad)),
      /invalid shape/,
      JSON.stringify(bad),
    );
  }
  await assert.rejects(
    loadNovaArchived('mizuki', 'https://youtu.be/x', controller.signal, async () => jsonResponse({ archived: true }, 500)),
    /status 500/,
  );

  // A 201 is a receipt, which shows the id and links to it: Nova has the submission.
  assert.deepEqual(submitOutcome(201, { id: 'vod-0123abcd', kind: 'new' }), { type: 'receipt', id: 'vod-0123abcd', correction: false });
  assert.deepEqual(submitOutcome(201, { id: 'vod-89abcdef', kind: 'correction' }), { type: 'receipt', id: 'vod-89abcdef', correction: true });
  // A Nova that names no kind has taken a new submission.
  assert.deepEqual(submitOutcome(201, { id: 'vod-0123abcd' }), { type: 'receipt', id: 'vod-0123abcd', correction: false });
  const failed = { type: 'error', message: '提交失敗，請稍後再試' };
  // Whatever Nova gives as the id is shown: a second attempt would send the list a second time.
  for (const id of ['vod-7', 'sub-0123abcd', 'vod-0123ABCD', 'x', ' ', 'vod-0123abcd?x']) {
    assert.deepEqual(submitOutcome(201, { id }), { type: 'receipt', id, correction: false }, JSON.stringify(id));
  }
  // Only a 201 without one is a failure.
  for (const body of [{ id: '' }, { id: ['vod-0123abcd'] }, { id: 7 }, { id: null }, {}, null, 'vod-0123abcd']) {
    assert.deepEqual(submitOutcome(201, body), failed, JSON.stringify(body));
  }
  // Only a 201 is a receipt.
  assert.deepEqual(submitOutcome(200, { id: 'vod-0123abcd' }), failed);
  assert.deepEqual(
    submitOutcome(422, { error: 'no_changes' }),
    { type: 'notice', message: '與目前歌單相同，沒有需要修正的地方' },
  );
  assert.deepEqual(submitOutcome(500, {}), failed);
  // The server's own words win over the fallback, and only no_changes is special on a 422.
  assert.deepEqual(
    submitOutcome(400, { error: '歌曲 "X" 的開始時間格式無效' }),
    { type: 'error', message: '歌曲 "X" 的開始時間格式無效' },
  );
  assert.deepEqual(
    submitOutcome(422, { error: 'something_else' }),
    { type: 'error', message: 'something_else' },
  );
  // The list changed after it was loaded: an error that asks for a reload, and says the reload replaces the editor.
  assert.deepEqual(
    submitOutcome(409, { error: 'list_changed' }),
    { type: 'error', message: '目前歌單在你載入之後更新過了。請按「載入目前歌單」重新載入（會取代編輯器裡的內容），再修正一次。' },
  );
  // Only list_changed is special on a 409.
  assert.deepEqual(submitOutcome(409, { error: 'something_else' }), { type: 'error', message: 'something_else' });
  // A body that is not an object (or an error that is not text) falls back instead of throwing.
  assert.deepEqual(submitOutcome(502, null), failed);
  assert.deepEqual(submitOutcome(500, { error: 42 }), failed);

  console.log('✓ Aurora loads the current song list, asks whether a video is archived and words every submit answer');
}

await main();
