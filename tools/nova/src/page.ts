/**
 * Nova's `/` page, 推薦 VTuber: a contributor recommends a VTuber by their YouTube channel. The server renders an
 * empty form; the page's script says what Nova has of the channel once its URL is in, fills in the name, the avatar
 * and the YouTube link from the channel's page, previews the VTuber as Prism would show them, keeps the unsent form
 * as a draft, and shows the receipt in its place once it is sent. `?resend=<id>` starts from what this browser sent
 * as `<id>`. All typed and stored text is data (AGENTS.md): the script writes it as text.
 */
import { SOCIAL_PROVIDERS, type SocialProvider } from '../../../lib/social-providers';
import { DRAFTS_JS } from '../../shared/web/client/drafts';
import { studioShell } from '../../shared/web/studio-shell';
import { SPARKLE_SVG, svgIcon, type IconName } from '../../shared/web/theme';
import { PRISM_URL, type ToolOrigins } from '../../shared/web/tool-nav';
import { AUTOFILL_JS } from './client/autofill';
import { CHANNEL_URL_JS } from './client/channel-url';
import { DOM_JS } from './client/dom';
import { FORM_SEND_JS } from './client/form-send';
import { IMAGE_FALLBACK_JS } from './client/image-fallback';
import { PRECHECK_JS } from './client/precheck';
import { RECEIPT_JS } from './client/receipt';
import { RESEND_JS } from './client/resend';
import { STEPS_JS } from './client/steps';
import { TRACKING_JS } from './client/tracking';
import { FORM_PARTS_CSS, precheckHtml, turnstileHtml } from './form-parts';
import { LINK_URL_LIMIT, SUBMISSION_FIELD_LIMITS } from './validate';

// Presentation for each provider in lib/social-providers.ts. `key` is typed
// against that list, so a platform this form knows about but the rest of the
// stack does not cannot compile.
const SOCIAL_LINKS: Array<{ key: SocialProvider; label: string; icon: IconName; brand: string }> = [
  { key: 'youtube', label: 'YouTube', icon: 'youtube', brand: '#FF0000' },
  { key: 'twitter', label: 'Twitter / X', icon: 'twitter', brand: '#1DA1F2' },
  { key: 'facebook', label: 'Facebook', icon: 'facebook', brand: '#1877F2' },
  { key: 'instagram', label: 'Instagram', icon: 'instagram', brand: '#E4405F' },
  { key: 'twitch', label: 'Twitch', icon: 'twitch', brand: '#9146FF' },
];

/** What the form says at first. The script takes the words from here too, whenever they hold again. */
const COPY = {
  submit: '送出推薦',
  channel: '貼上頻道網址',
  name: '填寫顯示名稱',
} as const;

/**
 * What the shell's stylesheet (tools/shared/web/studio-css.ts) has no class for: the fields side by side, and the
 * preview card.
 */
const PAGE_CSS = `
.pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); align-items: start; gap: 16px; }
.input.mono, .input.mono::placeholder { font-size: 12.5px; }
#f-youtube_channel_url { min-height: 52px; }
#url-hint { margin-top: -8px; }

.preview { display: flex; flex-direction: column; align-items: flex-start; gap: 10px; }
.preview-avatar { width: 96px; height: 96px; flex-shrink: 0; border-radius: 18px; object-fit: cover; }
span.preview-avatar { display: grid; place-items: center; background: var(--accent-gradient); color: #fff; }
span.preview-avatar > svg { width: 36px; height: 36px; }
.preview-text { display: flex; flex-direction: column; gap: 4px; width: 100%; min-width: 0; overflow-wrap: anywhere; }
.preview-text > .pill { align-self: flex-start; }
#preview-name { font-size: 20px; font-weight: 800; line-height: 1.25; }
.preview-meta { color: var(--fg-muted); font-size: 13px; }
.preview-meta strong { color: var(--fg); font-weight: 600; }
#preview-desc { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 6; overflow: hidden; color: var(--fg-muted); font-size: 13px; line-height: 1.5; white-space: pre-line; }
#preview-desc:empty { display: none; }
.preview-socials { display: flex; flex-wrap: wrap; gap: 10px; margin-top: 4px; }
.preview-socials > span { display: inline-flex; }

/* The aside's two cards are too tall to stay in a short window together, and what stays there cannot be scrolled to:
   there the preview goes up with the form, and the card with the button and its Note stays. */
@media (min-width: 960px) and (max-height: 999px) {
  .aside { position: static; align-self: stretch; }
  #submit-card { position: sticky; top: inherit; }
}
@media (max-width: 639px) {
  .pair { grid-template-columns: minmax(0, 1fr); gap: 12px; }
}
`;

/**
 * The page's own script, run after the shell's and the client modules. It sits in a function of its own, so
 * none of its names can shadow one of theirs. What a visitor or the server wrote reaches the page only through
 * `textContent` and `setAttribute`: nothing here builds markup.
 */
const VTUBER_SCRIPT = String.raw`
(function () {
  var store = createTrackingStore(shellStorage, Date.now);
  var copy = ${JSON.stringify(COPY)};
  var providers = ${JSON.stringify(SOCIAL_PROVIDERS)};
  var unreadableUrl = '無效的 YouTube 頻道網址';
  var badLink = '無效的連結';
  var sendingText = '提交中…';

  var form = document.getElementById('nova-form');
  var channelCard = document.getElementById('channel-card');
  var urlInput = document.getElementById('f-youtube_channel_url');
  var nameInput = document.getElementById('f-display_name');
  var groupInput = document.getElementById('f-group');
  var descInput = document.getElementById('f-description');
  var avatarInput = document.getElementById('f-avatar_url');
  var subsInput = document.getElementById('f-subscriber_count');
  var youtubeInput = document.getElementById('f-link_youtube');
  var linkInputs = providers.map(function (key) {
    return document.getElementById('f-link_' + key);
  });
  var channelState = document.getElementById('channel-state');
  var channelPill = document.getElementById('channel-pill');
  var channelSentence = document.getElementById('channel-sentence');
  var previewAvatar = document.getElementById('preview-avatar');
  var previewName = document.getElementById('preview-name');
  var previewGroup = document.getElementById('preview-group');
  var previewSubs = document.getElementById('preview-subs');
  var previewDesc = document.getElementById('preview-desc');
  var previewSocials = providers.map(function (key) {
    return document.getElementById('preview-social-' + key);
  });
  var refusalNote = document.getElementById('refusal-note');
  var refusalText = document.getElementById('refusal-text');
  var statusLink = document.getElementById('refusal-link');
  var submitButtons = form.querySelectorAll('button[type="submit"]');
  var submitLabels = form.querySelectorAll('.submit-label');

  // What Nova has of a channel, { channel, pill, tone, sentence, open }, open being whether it can be
  // recommended; or null.
  var checked = null;
  // The URL whose channel page was last read to fill the form in: each once, until the field names another channel.
  var filledFrom = '';
  // What the URL field named when the Note was shown, or null while it is hidden.
  var noteOf = null;
  // The address the preview's picture was given, '' for none.
  var pictureAddress = '';
  // ?resend= (client/resend.ts): the stored submission that this form answers, and the start from what was sent.
  var resend = null;
  var sending = false;
  var draft = null;

  var pressOver = domPressGuard(document);
  // Which of the name, the avatar and the YouTube link hold what the channel's page gave, and so go with the channel
  // (client/autofill.ts).
  var autofill = initAutofill([nameInput, avatarInput, youtubeInput]);

  // --- The channel ---

  // What the URL field names: { url, canonical, channel }, the last two null for text that no channel is read
  // from. channel is what Nova tells duplicates by, so the same one written another way is the same.
  function target() {
    var url = urlInput.value.trim();
    var read = parseYoutubeChannelUrl(url);
    return { url: url, canonical: read && read.canonical, channel: read && read.normalized };
  }

  // Whether the form is still there and the URL field holds what was asked about. An answer that comes later than
  // that is dropped, whatever it says.
  function isStill(asked) {
    return form.isConnected && urlInput.value.trim() === asked.url;
  }

  // What an answer of /api/check, or the 409 of a submission, says of a channel.
  function readingOf(channel, data) {
    var date = String(data.submittedAt || '').slice(0, 10);
    var state;
    if (!data.exists) state = ['可推薦', 'ok', '此頻道尚未被提交'];
    else if (data.canResubmit) state = ['先前未通過 · 可重新推薦 · ' + date, 'danger', '此頻道先前的提交未通過，你可以重新提交'];
    else if (data.status === 'approved') state = ['已通過 · ' + date, 'ok', '此頻道已於 ' + date + ' 提交並通過審核'];
    else state = ['審核中 · ' + date, 'warn', '此頻道已於 ' + date + ' 提交，正在審核中'];
    return { channel: channel, pill: state[0], tone: state[1], sentence: state[2], open: !data.exists || !!data.canResubmit };
  }

  // Shows what is known of the channel in the URL field, and nothing about any other.
  function showChannel() {
    var now = target();
    var known = checked && checked.channel === now.channel ? checked : null;
    if (known) {
      channelPill.className = 'pill tone-' + known.tone;
      channelPill.textContent = known.pill;
      channelSentence.textContent = known.sentence;
    }
    channelState.hidden = !known;
    if (known) setCheck(document, 'channel', known.open ? 'ok' : 'warn', known.open ? '頻道網址可推薦' : '此頻道已提交過');
    else if (now.channel) setCheck(document, 'channel', 'ok', '已貼上頻道網址');
    else setCheck(document, 'channel', 'todo', copy.channel);
    if (noteOf && noteOf.channel !== now.channel) hideNote();
  }

  // A lookup is a courtesy: whatever goes wrong with one, the form does without its answer.
  async function lookUpCheck(asked) {
    var data = null;
    try {
      var res = await fetch('/api/check?url=' + encodeURIComponent(asked.url));
      if (res.ok) data = await res.json();
    } catch (e) {
      // Then nothing is shown.
    }
    await pressOver();
    if (!data || !isStill(asked)) return;
    var reading = readingOf(asked.channel, data);
    // Leaving the field again asks again, but the same answer is not read out twice.
    var isNews = !checked || checked.channel !== reading.channel || checked.sentence !== reading.sentence;
    checked = reading;
    showChannel();
    if (isNews) announce(document, reading.sentence);
  }

  // Reads the channel's page for the name, the avatar and the YouTube link, and writes over nothing typed. Any
  // answer of Nova's gives the link, which needs nothing from the page.
  async function fillFromChannel(asked) {
    var info = null;
    try {
      var res = await fetch('/api/channel-info?url=' + encodeURIComponent(asked.url));
      info = await res.json();
    } catch (e) {
      // Then nothing is filled in.
    }
    await pressOver();
    if (!info || !isStill(asked)) return;
    // Nova refuses a bare handle as a link, so the channel's address is written out.
    autofill.fill({ display_name: info.displayName, avatar_url: info.avatarUrl, link_youtube: readableChannelUrl(asked.canonical) });
    syncPreview();
    // No event tells the draft of these, and a restore reads no channel page to bring them back.
    if (draft.hasDraft()) draft.saveNow();
  }

  urlInput.addEventListener('blur', async function () {
    var asked = target();
    if (asked.channel) {
      lookUpCheck(asked);
      if (asked.url !== filledFrom) {
        filledFrom = asked.url;
        fillFromChannel(asked);
      }
      return;
    }
    // Nova would answer that nobody has recommended such a channel, so it is not asked.
    if (!asked.url) return;
    await pressOver();
    if (!isStill(asked)) return;
    // Focus has moved on by now, so the error is said too, and politely: what has focus is named first. Leaving the
    // field again with the error still there is no news.
    var isNews = urlInput.getAttribute('aria-invalid') !== 'true';
    showFieldError(urlInput, unreadableUrl);
    if (isNews) announce(document, unreadableUrl);
  });

  // --- The preview and 送出前檢查 ---

  // The picture only from an https address, and only as that address changes: one that failed to load stays
  // swapped for the tile until then (initImageFallback).
  function showPicture() {
    var address = avatarInput.value.trim();
    if (!/^https:\/\//.test(address)) address = '';
    if (address === pictureAddress) return;
    pictureAddress = address;
    if (address) previewAvatar.setAttribute('src', address);
    else previewAvatar.removeAttribute('src');
    previewAvatar.hidden = !address;
    previewAvatar.nextElementSibling.hidden = !!address;
  }

  // Mirrors the fields into the preview card and the name's line of 送出前檢查.
  function syncPreview() {
    var name = nameInput.value.trim();
    previewName.textContent = name || '—';
    previewGroup.textContent = groupInput.value.trim() || '—';
    previewSubs.textContent = subsInput.value.trim() || '—';
    previewDesc.textContent = descInput.value.trim();
    showPicture();
    linkInputs.forEach(function (input, i) {
      previewSocials[i].hidden = !input.value.trim();
    });
    setCheck(document, 'name', name ? 'ok' : 'todo', name ? '已填顯示名稱' : copy.name);
  }

  previewSocials.forEach(function (icon) {
    icon.style.color = icon.getAttribute('data-brand');
  });

  form.addEventListener('input', function (event) {
    if (event.target.getAttribute('aria-invalid') === 'true') clearFieldError(event.target);
    // What the last channel's page gave goes as soon as the URL field names another one: Enter sends the form from
    // there. Back at the first, its page is read again.
    if (autofill.follow(target().channel)) filledFrom = '';
    syncPreview();
    showChannel();
  });

  // --- The Note that carries a refusal ---

  function showNote(tone, message, kind, offersStatus) {
    noteOf = target();
    refusalNote.className = 'note tone-' + tone;
    refusalText.textContent = message;
    statusLink.hidden = !offersStatus;
    refusalNote.hidden = false;
    announce(document, message, kind);
    refusalNote.scrollIntoView({ block: 'nearest' });
  }

  function hideNote() {
    noteOf = null;
    refusalNote.hidden = true;
  }

  // --- Sending ---

  function setSending(next) {
    sending = next;
    setBusy(submitButtons, next);
    submitLabels.forEach(function (node) {
      node.textContent = next ? sendingText : copy.submit;
    });
    // Said as the request goes out, and taken back with the answer: the live region keeps what it was given last.
    announce(document, next ? sendingText : '');
  }

  function clearErrors() {
    form.querySelectorAll('[aria-invalid="true"]').forEach(clearFieldError);
  }

  // Marks what is missing, and each link that is none, under its own field, and says whether anything is. The
  // form is novalidate, so the browser marks nothing by itself.
  function markFields(now) {
    clearErrors();
    if (!now.channel) showFieldError(urlInput, now.url ? unreadableUrl : '請填寫 YouTube 頻道網址');
    if (!nameInput.value.trim()) showFieldError(nameInput, '請填寫顯示名稱');
    [avatarInput].concat(linkInputs).forEach(function (input) {
      if (input.validity.typeMismatch) showFieldError(input, badLink);
    });
    return focusFirstError(form) !== null;
  }

  ignoreHeldEnter(form);

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    if (sending) return;
    hideNote();
    var now = target();
    if (markFields(now)) return;
    var tokenField = form.querySelector('[name="cf-turnstile-response"]');
    var token = tokenField ? tokenField.value : '';
    if (!token) {
      showNote('danger', '請完成人機驗證', 'alert', false);
      return;
    }

    // Everything that the answer is read with is taken now: the fields may change while the request is out. They
    // are sent as they are, save the URL, trimmed as it was read.
    var fields = collectDraftFields(form, []);
    fields.youtube_channel_url = now.url;
    var sent = { target: now, fields: fields, filled: autofill.kept(), resendOf: resend.id() };

    setSending(true);
    var answer = await postForm(window, document, '/api/submit', Object.assign({}, fields, { turnstile_token: token }));
    var res = answer.res;
    var data = answer.data;
    await pressOver();
    setSending(false);
    if (res && !res.ok) showRefusal(res, data || {}, sent);
    else if (data) showReceipt(data, sent);
    else showNote('danger', '網路錯誤，請檢查連線後再試', 'alert', false);
  });

  function showRefusal(res, data, sent) {
    if (res.status === 409 && data.error === 'duplicate') {
      // The field may name another channel by now, or none: what is shown of that one stays, and the Note says which
      // channel it means. The one that was sent was recommended before, maybe since the check answered: while the
      // field names it, its state says what Nova has now.
      var same = target().channel === sent.target.channel;
      if (same) {
        checked = readingOf(sent.target.channel, { exists: true, status: data.status, submittedAt: data.submittedAt });
        showChannel();
      }
      var date = String(data.submittedAt || '').slice(0, 10);
      var label = data.status === 'approved' ? '已通過' : '審核中';
      showNote('warn', (same ? '此頻道' : '剛才送出的頻道') + '已於 ' + date + ' 提交過（' + label + '）', 'alert', true);
      return;
    }
    var message = data.error || '提交失敗，請稍後再試';
    // Nova names a link of the wrong site by its field: the Note names it by its label, and the field says so while
    // it still holds what was sent.
    var refused = /^無效的連結：(avatar_url|link_[a-z]+)$/.exec(message);
    var input = refused && form.querySelector('[name="' + refused[1] + '"]');
    if (!input) {
      showNote('danger', message, 'alert', false);
      return;
    }
    showNote('danger', badLink + '：' + form.querySelector('label[for="' + input.id + '"]').textContent, 'alert', false);
    if (input.value !== sent.fields[input.name]) return;
    showFieldError(input, badLink);
    focusFirstError(form);
  }

  function showReceipt(data, sent) {
    var id = String(data.id);
    var name = sent.fields.display_name.trim();
    // A recommendation sent again keeps its ID: added anew, with the time of this answer, which /status reads to
    // tell a row that the cached list has not caught up on yet.
    var stored = store.add({
      id: id,
      kind: 'vtuber',
      correction: false,
      addedAt: Date.now(),
      source: 'own',
      vtuber: { slug: '', name: name },
      label: name,
      songCount: null,
      videoId: null,
      resend: Object.assign({}, sent.fields, sent.filled),
      resentAs: null
    });
    if (sent.resendOf) store.markResent(sent.resendOf, id);
    var receipt = buildReceipt(document, {
      id: id,
      kind: 'vtuber',
      variant: data.resubmitted ? 'resubmitted' : 'new',
      lead: '謝謝你的推薦！審核通過後，Prism 會為這位 VTuber 建立歌單頁面，頁面會在下次更新時上線。',
      summary: [
        ['頻道', readableChannelUrl(sent.target.canonical)],
        ['顯示名稱', name],
        ['所屬', sent.fields.group.trim()]
      ],
      warnings: [],
      stored: stored,
      againLabel: '再推薦一位',
      againHref: '/',
      prismHref: ${JSON.stringify(PRISM_URL)}
    });
    putReceipt(window, form, receipt, draft);
  }

  // --- The draft, and ?resend= ---

  // Brings the page in line with fields that were filled or emptied without an event.
  function resync() {
    clearErrors();
    hideNote();
    checked = null;
    filledFrom = '';
    autofill.follow(target().channel);
    syncPreview();
    showChannel();
    // What Nova has of the channel is asked again; its page is not read again.
    var now = target();
    if (now.channel) lookUpCheck(now);
  }

  initImageFallback(document);
  initTurnstileCheck(window, document);
  resend = initResend({
    win: window,
    form: form,
    host: channelCard,
    kind: 'vtuber',
    fieldsOf: function (id) {
      var entry = store.get(id);
      return entry && entry.kind === 'vtuber' ? entry.resend : null;
    },
    onFill: function (fields) {
      autofill.take(fields);
      resync();
    }
  });
  draft = initFormDraft({
    win: window,
    doc: document,
    form: form,
    key: 'nova:draft:vtuber',
    skip: [],
    noteHost: channelCard,
    getExtra: function () {
      var answering = resend.id();
      var filled = autofill.kept();
      return answering || filled ? Object.assign({ resendOf: answering }, filled) : null;
    },
    setExtra: function (extra) {
      autofill.take(extra);
      resend.take(extra);
    },
    onRestore: resync
  });
  resend.start(draft);
})();
`;

/** The star of a field that says `required` itself. */
const REQUIRED = '<span aria-hidden="true">*</span>';

function channelCard(): string {
  return `<section class="card" id="channel-card" aria-labelledby="channel-heading">
          <div class="card-head">${svgIcon('youtube')}<h2 class="card-title" id="channel-heading">頻道</h2></div>
          <div class="field">
            <label for="f-youtube_channel_url">YouTube 頻道網址 ${REQUIRED}</label>
            <input type="url" id="f-youtube_channel_url" name="youtube_channel_url" class="input mono" placeholder="https://www.youtube.com/@ChannelName" maxlength="${SUBMISSION_FIELD_LIMITS.youtube_channel_url}" aria-describedby="url-hint" required />
            <div id="channel-state" hidden><span class="pill" id="channel-pill"></span><span class="hint" id="channel-sentence"></span></div>
          </div>
          <p class="hint" id="url-hint">輸入後會自動帶入頻道名稱、頭像與 YouTube 連結，都可以再修改。</p>
        </section>`;
}

function introCard(): string {
  return `<section class="card" aria-labelledby="intro-heading">
          <div class="card-head">${svgIcon('user')}<h2 class="card-title" id="intro-heading">介紹</h2></div>
          <div class="pair">
            <div class="field">
              <label for="f-display_name">顯示名稱 ${REQUIRED}</label>
              <input type="text" id="f-display_name" name="display_name" class="input" placeholder="例：浠Mizuki" maxlength="${SUBMISSION_FIELD_LIMITS.display_name}" required />
            </div>
            <div class="field">
              <label for="f-group">箱 / 所屬公司 / 個人勢</label>
              <input type="text" id="f-group" name="group" class="input" placeholder="例：個人勢、hololive" maxlength="${SUBMISSION_FIELD_LIMITS.group}" />
            </div>
          </div>
          <div class="field">
            <label for="f-description">簡介</label>
            <textarea id="f-description" name="description" class="textarea" rows="3" placeholder="關於這位 VTuber 的簡短介紹…" maxlength="${SUBMISSION_FIELD_LIMITS.description}"></textarea>
          </div>
          <div class="pair">
            <div class="field">
              <label for="f-avatar_url">頭像圖片網址</label>
              <input type="url" id="f-avatar_url" name="avatar_url" class="input mono" placeholder="https://..." maxlength="${SUBMISSION_FIELD_LIMITS.avatar_url}" />
            </div>
            <div class="field">
              <label for="f-subscriber_count">訂閱數</label>
              <input type="text" id="f-subscriber_count" name="subscriber_count" class="input" placeholder="例：21.8萬" maxlength="${SUBMISSION_FIELD_LIMITS.subscriber_count}" />
            </div>
          </div>
        </section>`;
}

function linksCard(): string {
  const fields = SOCIAL_LINKS.map(
    ({ key, label }) => `
            <div class="field">
              <label for="f-link_${key}">${label}</label>
              <input type="url" id="f-link_${key}" name="link_${key}" class="input mono" placeholder="https://..." maxlength="${LINK_URL_LIMIT}" />
            </div>`,
  ).join('');
  return `<section class="card" aria-labelledby="links-heading">
          <div class="card-head">${svgIcon('globe')}<h2 class="card-title" id="links-heading">社群連結（選填）</h2></div>
          <div class="pair">${fields}
          </div>
        </section>`;
}

/** The VTuber as Prism would show them: the script fills it in from the fields. */
function previewCard(): string {
  const socials = SOCIAL_LINKS.map(
    ({ key, label, icon, brand }) =>
      `<span id="preview-social-${key}" data-brand="${brand}" hidden>${svgIcon(icon, 16)}<span class="sr-only">${label}</span></span>`,
  ).join('');
  return `<section class="card" aria-labelledby="preview-heading">
          <h2 class="card-title" id="preview-heading">預覽</h2>
          <div class="preview">
            <img class="preview-avatar" id="preview-avatar" alt="" data-fallback hidden /><span class="preview-avatar" id="preview-avatar-fallback" aria-hidden="true">${SPARKLE_SVG}</span>
            <div class="preview-text">
              <span class="pill tone-info">${SPARKLE_SVG}VTuber</span>
              <p id="preview-name">—</p>
              <p class="preview-meta"><span id="preview-group">—</span> · <strong id="preview-subs">—</strong> 訂閱者</p>
              <p id="preview-desc"></p>
              <div class="preview-socials">${socials}</div>
            </div>
          </div>
          <p class="hint">審核通過後，Prism 首頁會以這個樣子呈現這位 VTuber。</p>
        </section>`;
}

/** 送出前檢查, the widget, what Nova answers a refused recommendation with, and the button. */
function submitCard(siteKey: string): string {
  const precheck = precheckHtml([
    ['channel', COPY.channel],
    ['name', COPY.name],
  ]);
  return `<section class="card" id="submit-card" aria-labelledby="precheck-heading">
          <h2 class="card-title" id="precheck-heading">送出前檢查</h2>
          ${precheck}
          ${turnstileHtml(siteKey)}
          <div class="note" id="refusal-note" hidden>
            <span id="refusal-text"></span>
            <a class="btn" id="refusal-link" href="/status?view=vtuber" hidden>在提交狀態查看</a>
          </div>
          <button type="submit" id="submit-btn" class="btn btn-primary"><span class="submit-label">${COPY.submit}</span></button>
        </section>`;
}

/** The body of the page: the form, laid out as `.layout` (the three cards and the aside) with the phone's bar. */
function formBody(siteKey: string): string {
  return `    <form id="nova-form" class="layout" method="post" autocomplete="off" novalidate>
      <div class="main">
        ${channelCard()}
        ${introCard()}
        ${linksCard()}
      </div>
      <aside class="aside" aria-label="送出">
        ${previewCard()}
        ${submitCard(siteKey)}
      </aside>
      <div class="mobile-bar">
        <button type="submit" class="btn btn-primary" form="nova-form"><span class="submit-label">${COPY.submit}</span></button>
      </div>
    </form>`;
}

export function renderPage(siteKey: string, nonce: string, origins: ToolOrigins): string {
  return studioShell({
    title: 'Prism Nova — VTuber 提交',
    page: 'nova-vtuber',
    origins,
    eyebrow: 'Nova · 投稿',
    heading: '推薦 VTuber',
    description: '提交你喜愛的 VTuber，讓我們為他／她建立 Prism 頁面',
    headerAction: `<a href="/status">查看我的提交狀態${svgIcon('arrowRight', 15)}</a>`,
    body: formBody(siteKey),
    pageCss: `${PAGE_CSS}${FORM_PARTS_CSS}`,
    script: `${DRAFTS_JS}${DOM_JS}${IMAGE_FALLBACK_JS}${TRACKING_JS}${STEPS_JS}${RECEIPT_JS}${CHANNEL_URL_JS}${PRECHECK_JS}${AUTOFILL_JS}${FORM_SEND_JS}${RESEND_JS}${VTUBER_SCRIPT}`,
    turnstile: true,
    nonce,
  });
}
