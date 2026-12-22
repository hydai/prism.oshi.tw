import { DRAFTS_JS } from '../../shared/web/client/drafts';
import { escapeHtml } from '../../shared/web/html';
import { studioShell } from '../../shared/web/studio-shell';
import { svgIcon } from '../../shared/web/theme';
import type { ToolOrigins } from '../../shared/web/tool-nav';
import { TICKET_FIELD_LIMITS } from './validate';

// Discord brand mark — lucide ships no Discord icon. Path from Discord's official
// brand assets (same as app/components/DiscordIcon.tsx on the prism site). It takes the card's
// text colour (currentColor), not the brand blue, so every colour on the page is a token.
const DISCORD_SVG = '<svg class="discord-mark" width="22" height="17" viewBox="0 0 127.14 96.36" fill="currentColor" aria-hidden="true"><path d="M107.7,8.07A105.15,105.15,0,0,0,81.47,0a72.06,72.06,0,0,0-3.36,6.83A97.68,97.68,0,0,0,49,6.83,72.37,72.37,0,0,0,45.64,0,105.89,105.89,0,0,0,19.39,8.09C2.79,32.65-1.71,56.6.54,80.21h0A105.73,105.73,0,0,0,32.71,96.36,77.7,77.7,0,0,0,39.6,85.25a68.42,68.42,0,0,1-10.85-5.18c.91-.66,1.8-1.34,2.66-2a75.57,75.57,0,0,0,64.32,0c.87.71,1.76,1.39,2.66,2a68.68,68.68,0,0,1-10.87,5.19,77,77,0,0,0,6.89,11.1A105.25,105.25,0,0,0,126.6,80.22h0C129.24,52.84,122.09,29.11,107.7,8.07ZM42.45,65.69C36.18,65.69,31,60,31,53s5-12.74,11.43-12.74S54,46,53.89,53,48.84,65.69,42.45,65.69Zm42.24,0C78.41,65.69,73.25,60,73.25,53s5-12.74,11.44-12.74S96.23,46,96.12,53,91.08,65.69,84.69,65.69Z"/></svg>';

const TYPE_TILES = [
  { type: 'bug', icon: 'bug', tone: 'danger', label: 'Bug 回報', hint: '功能壞掉或跑出錯誤' },
  { type: 'feat', icon: 'lightbulb', tone: 'violet', label: '功能建議', hint: '想要的新功能' },
  { type: 'ui', icon: 'layout', tone: 'info', label: 'UI 問題', hint: '畫面或操作怪怪的' },
  { type: 'other', icon: 'message', tone: 'neutral', label: '其他', hint: '任何想說的' },
] as const;

/** Four radio tiles: a real radio group under a picture, so the keyboard and the draft work as they are. */
function typeTiles(): string {
  return TYPE_TILES.map(
    ({ type, icon, tone, label, hint }) =>
      `<label class="type-tile"><input type="radio" name="type" value="${type}"${type === 'bug' ? ' checked' : ''} />` +
      `<span class="type-face"><span class="type-icon tone-${tone}">${svgIcon(icon, 16)}</span>` +
      `<span><span class="type-label">${label}</span><span class="type-hint">${hint}</span></span></span></label>`,
  ).join('\n          ');
}

/**
 * What the shell's stylesheet (tools/shared/web/studio-css.ts) has no class for: the type tiles, the
 * similar-reports list, the Discord tip and the confirmation. Colours are tokens only; a tile's icon
 * takes its tone from `.tone-*`, as a pill does.
 */
const PAGE_CSS = `
.type-tiles { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px; }
.type-tile { position: relative; display: block; min-width: 0; }
.type-tile > input {
  position: absolute;
  inset: 0;
  z-index: 1;
  width: 100%;
  height: 100%;
  margin: 0;
  opacity: 0;
  cursor: pointer;
}
.type-face {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 8px;
  height: 100%;
  padding: 12px;
  border: 1px solid var(--field-line);
  border-radius: 14px;
  background: var(--field);
  transition: border-color 0.15s, background-color 0.15s;
}
.type-tile:hover > .type-face { border-color: var(--accent-fg); }
.type-tile > input:checked + .type-face {
  border-color: var(--accent-fg);
  background: var(--selected-bg);
  box-shadow: inset 0 0 0 1px var(--accent-fg);
}
/* Forced colors drop box-shadows, so the focused tile also carries an outline that shows there. */
.type-tile > input:focus-visible + .type-face {
  outline: 2px solid transparent;
  outline-offset: 2px;
  box-shadow: var(--focus-ring);
}
.type-tile > input:checked:focus-visible + .type-face {
  outline: 2px solid transparent;
  outline-offset: 2px;
  box-shadow: inset 0 0 0 1px var(--accent-fg), var(--focus-ring);
}
.type-icon {
  width: 32px;
  height: 32px;
  flex-shrink: 0;
  display: grid;
  place-items: center;
  border-radius: 10px;
  background: var(--tone-bg);
  color: var(--tone-fg);
}
.type-label { display: block; color: var(--fg); font-size: 13px; font-weight: 700; }
.type-hint { display: block; color: var(--fg-subtle); font-size: 12px; }
.field > .seg { align-self: flex-start; }
#similar-list { list-style: none; margin: 4px 0 0; padding: 0; }
#similar-list li { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 8px; min-height: 44px; }
#similar-list a { display: inline-flex; align-items: center; min-height: 44px; }
#similar-count { font-weight: 400; }
#similar-panel .note-actions { align-self: flex-start; }
.discord-tip { display: flex; align-items: flex-start; gap: 12px; color: var(--fg-muted); font-size: 13px; }
.discord-mark { flex-shrink: 0; margin-top: 4px; }
.aside .btn-primary { align-self: stretch; }
.cf-turnstile { min-height: 65px; }
.mobile-bar .btn-primary { flex: 1 1 auto; }
.confirmation { width: 100%; max-width: 640px; margin-inline: auto; padding: 28px 32px; }
.confirmation h2 { font-size: 22px; font-weight: 800; line-height: 1.35; }
.confirmation-id { display: flex; flex-wrap: wrap; align-items: center; gap: 8px 12px; }
.confirmation-id > span { color: var(--fg-muted); font-weight: 650; }
.confirmation code { font-size: 20px; font-weight: 600; letter-spacing: 0.02em; overflow-wrap: anywhere; }
@media (max-width: 639px) {
  .type-tiles { grid-template-columns: repeat(2, minmax(0, 1fr)); }
  /* The phone's bar carries the submit button, so the aside's own would be a second one. */
  .aside #submit-btn { display: none; }
  .confirmation { padding: 20px 16px; }
}
`;

/**
 * The page's own script, run after the shell's (so `shellStorage` and the feedback helpers are there)
 * and after DRAFTS_JS. It sits in a function of its own, so none of its names can shadow one of the
 * shared modules'. Text from the server (the answer's words, the id, a similar report's title) reaches
 * the page only through `textContent` and `setAttribute`: nothing here builds markup.
 */
const FORM_SCRIPT = `
(function () {
  var form = document.getElementById('crystal-form');
  var titleInput = document.getElementById('title');
  var bodyInput = document.getElementById('body');
  var nicknameInput = document.getElementById('nickname');
  var contactInput = document.getElementById('contact');
  var contactWrapper = document.getElementById('contact-wrapper');
  var publicToggle = document.getElementById('public-toggle');
  var replyButtons = form.querySelectorAll('button[data-reply]');
  var submitButtons = form.querySelectorAll('button[type="submit"]');
  var formAlert = document.getElementById('form-alert');
  var formAlertText = document.getElementById('form-alert-text');
  var similarPanel = document.getElementById('similar-panel');
  var similarList = document.getElementById('similar-list');
  var similarCount = document.getElementById('similar-count');
  var draft = null;

  // --- The Note that carries a refusal (and the missing Turnstile token) ---
  function showAlert(message) {
    formAlertText.textContent = message;
    formAlert.hidden = false;
    announce(document, message, 'alert');
    formAlert.scrollIntoView({ block: 'nearest' });
  }

  function hideAlert() {
    formAlert.hidden = true;
    formAlertText.textContent = '';
  }

  // A token is good for one check and the server may already have used it, so every failed send starts the widget over.
  function resetTurnstile() {
    if (window.turnstile) window.turnstile.reset();
  }

  function clearErrors() {
    var invalid = form.querySelectorAll('[aria-invalid="true"]');
    for (var i = 0; i < invalid.length; i++) clearFieldError(invalid[i]);
  }

  // --- The reply switch: two buttons over the hidden checkbox that the form (and the draft) read ---
  function syncReply() {
    var isPublic = publicToggle.checked;
    for (var i = 0; i < replyButtons.length; i++) {
      var forPublic = replyButtons[i].getAttribute('data-reply') === 'public';
      replyButtons[i].setAttribute('aria-pressed', forPublic === isPublic ? 'true' : 'false');
    }
    contactWrapper.hidden = isPublic;
    if (isPublic) {
      contactInput.removeAttribute('required');
      clearFieldError(contactInput);
    } else {
      contactInput.setAttribute('required', '');
    }
  }

  for (var r = 0; r < replyButtons.length; r++) {
    replyButtons[r].addEventListener('click', function (event) {
      var wantPublic = event.currentTarget.getAttribute('data-reply') === 'public';
      if (publicToggle.checked === wantPublic) return;
      publicToggle.checked = wantPublic;
      syncReply();
      // A checkbox changed by script fires no event, so the draft is told.
      if (draft) draft.saveNow();
    });
  }

  // --- The checks the browser's own bubbles would have made (the form is novalidate) ---
  var LABELS = { title: '標題', body: '描述', nickname: '暱稱', contact: '聯絡方式' };

  function problemWith(input, required, emptyMessage) {
    var value = input.value.trim();
    if (required && value === '') return emptyMessage;
    var limit = Number(input.getAttribute('maxlength'));
    if (limit > 0 && value.length > limit) return LABELS[input.name] + '長度上限為 ' + limit + ' 字';
    return '';
  }

  function validateFields() {
    var ok = true;
    var checks = [
      [titleInput, true, '標題為必填'],
      [bodyInput, true, '描述為必填'],
      [contactInput, !publicToggle.checked, '不公開回覆時，聯絡方式為必填（讓我們能回覆你）'],
      [nicknameInput, false, '']
    ];
    for (var i = 0; i < checks.length; i++) {
      var input = checks[i][0];
      // A contact nobody can see is not checked: a message under it would have nowhere to be read.
      var message = input === contactInput && publicToggle.checked ? '' : problemWith(input, checks[i][1], checks[i][2]);
      if (message) {
        showFieldError(input, message);
        ok = false;
      } else {
        clearFieldError(input);
      }
    }
    return ok;
  }

  form.addEventListener('input', function (event) {
    if (event.target.getAttribute('aria-invalid') === 'true') clearFieldError(event.target);
  });

  // --- Similar reports, looked up as the title is typed ---
  var SIMILAR_DEBOUNCE_MS = 250;
  var CJK = /[\\u3400-\\u9fff\\uf900-\\ufaff]/;
  var SIMILAR_STATUS = { pending: ['處理中', 'warn'], replied: ['已回覆', 'ok'], closed: ['已關閉', 'neutral'] };
  var similarTimer = null;
  var similarAbort = null;
  var similarDismissed = false;

  function similarRow(item) {
    var status = Object.prototype.hasOwnProperty.call(SIMILAR_STATUS, item.status) ? item.status : 'pending';
    var title = String(item.title === null || item.title === undefined ? '' : item.title);
    var row = document.createElement('li');
    var label;
    // Only an answered report has a page to read, so only it links; the rest are just named.
    if (status === 'pending') {
      label = document.createElement('span');
    } else {
      label = document.createElement('a');
      label.setAttribute('href', '/qa?q=' + encodeURIComponent(title));
      label.setAttribute('target', '_blank');
      label.setAttribute('rel', 'noopener');
    }
    label.textContent = title;
    var pill = document.createElement('span');
    pill.className = 'pill tone-' + SIMILAR_STATUS[status][1];
    pill.textContent = SIMILAR_STATUS[status][0];
    row.appendChild(label);
    row.appendChild(pill);
    return row;
  }

  function renderSimilar(items) {
    if (similarDismissed) return;
    if (!items.length) {
      similarPanel.hidden = true;
      return;
    }
    similarCount.textContent = '(' + items.length + ')';
    similarList.replaceChildren();
    for (var i = 0; i < items.length; i++) similarList.appendChild(similarRow(items[i]));
    similarPanel.hidden = false;
  }

  async function lookUpSimilar(q) {
    if (similarAbort) similarAbort.abort();
    similarAbort = new AbortController();
    try {
      var res = await fetch('/api/similar?q=' + encodeURIComponent(q) + '&limit=5', { signal: similarAbort.signal });
      if (!res.ok) return;
      var json = await res.json();
      renderSimilar(Array.isArray(json.data) ? json.data : []);
    } catch (e) {
      // The lookup is a courtesy, not a gate: whatever goes wrong, the panel just stays as it was.
    }
  }

  titleInput.addEventListener('input', function () {
    similarDismissed = false;
    if (similarTimer) clearTimeout(similarTimer);
    var q = titleInput.value.trim();
    // Two characters are enough when any of them is CJK, otherwise three.
    var minChars = CJK.test(q) ? 2 : 3;
    if (q.length < minChars) {
      if (similarAbort) similarAbort.abort();
      similarPanel.hidden = true;
      return;
    }
    similarTimer = setTimeout(function () {
      lookUpSimilar(q);
    }, SIMILAR_DEBOUNCE_MS);
  });

  document.getElementById('similar-dismiss').addEventListener('click', function () {
    similarDismissed = true;
    similarPanel.hidden = true;
    titleInput.focus();
  });

  // --- Sending ---
  function setSending(sending) {
    for (var i = 0; i < submitButtons.length; i++) submitButtons[i].disabled = sending;
  }

  function selectText(node) {
    var selection = window.getSelection();
    if (selection) selection.selectAllChildren(node);
  }

  function showConfirmation(id, isPublic) {
    var card = document.createElement('section');
    card.className = 'card confirmation';
    var heading = document.createElement('h2');
    heading.setAttribute('tabindex', '-1');
    heading.textContent = '感謝你的回報';

    var idRow = document.createElement('p');
    idRow.className = 'confirmation-id';
    var idLabel = document.createElement('span');
    idLabel.textContent = '編號';
    var code = document.createElement('code');
    code.className = 'mono';
    code.textContent = id;
    var copyButton = document.createElement('button');
    copyButton.setAttribute('type', 'button');
    copyButton.className = 'btn';
    copyButton.textContent = '複製';
    copyButton.addEventListener('click', function () {
      copyText(window, id).then(function (copied) {
        // A browser that refuses the copy still gets the id selected, ready for a hand copy.
        if (copied) showToast(document, '已複製編號');
        else selectText(code);
      });
    });
    idRow.appendChild(idLabel);
    idRow.appendChild(code);
    idRow.appendChild(copyButton);

    var next = document.createElement('p');
    if (isPublic) {
      var link = document.createElement('a');
      link.setAttribute('href', '/qa');
      link.textContent = 'Q&A';
      next.appendChild(document.createTextNode('回覆後會出現在 '));
      next.appendChild(link);
    } else {
      next.textContent = '我們會用你留下的聯絡方式回覆';
    }

    card.appendChild(heading);
    card.appendChild(idRow);
    card.appendChild(next);
    // The widget goes with the form; taken down first, it does not go on refreshing a token nobody will use.
    var widget = form.querySelector('.cf-turnstile');
    if (window.turnstile && widget) {
      try {
        window.turnstile.remove(widget);
      } catch (e) {
        // The report is sent: whatever Cloudflare's script does here, its id still has to reach the page.
      }
    }
    form.replaceWith(card);
    heading.focus();
  }

  function refusalText(data) {
    if (data && Array.isArray(data.errors) && data.errors.length) return data.errors.join('、');
    return (data && data.error) || '提交失敗';
  }

  form.addEventListener('submit', async function (event) {
    event.preventDefault();
    hideAlert();
    if (!validateFields()) {
      focusFirstError(form);
      return;
    }
    var tokenField = document.querySelector('[name="cf-turnstile-response"]');
    var token = tokenField ? tokenField.value : '';
    if (!token) {
      showAlert('請完成人機驗證');
      return;
    }

    // The body is built from the controls one by one, never from FormData: the API takes these keys.
    var checkedType = form.querySelector('input[name="type"]:checked');
    var payload = {
      type: checkedType ? checkedType.value : 'bug',
      title: titleInput.value,
      body: bodyInput.value,
      nickname: nicknameInput.value,
      contact: contactInput.value,
      is_public_reply_allowed: publicToggle.checked,
      context_url: new URLSearchParams(window.location.search).get('ref') || '',
      turnstile_token: token
    };

    setSending(true);
    var res;
    var data;
    try {
      res = await fetch('/api/submit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      data = await res.json();
    } catch (e) {
      setSending(false);
      showAlert('網路錯誤，請稍後再試');
      resetTurnstile();
      return;
    }
    if (res.ok) {
      showConfirmation(String(data.id), payload.is_public_reply_allowed);
      // Only now that the card with the id is in place: until then the draft is all the visitor has to go by.
      draft.deleteDraft();
      return;
    }
    setSending(false);
    showAlert(refusalText(data));
    resetTurnstile();
  });

  // --- The draft: started last, once the form is in the state a visitor starts from ---
  syncReply();
  draft = initFormDraft({
    win: window,
    doc: document,
    form: form,
    key: 'crystal:draft:report',
    skip: ['contact'],
    noteHost: form.querySelector('.main > .card'),
    onRestore: function () {
      clearErrors();
      hideAlert();
      syncReply();
    }
  });
})();
`;

/** The body of the page: the report form, laid out as `.layout` (the main card and the aside) with the phone's bar. */
function formBody(siteKey: string): string {
  return `    <form id="crystal-form" class="layout" method="post" autocomplete="off" novalidate>
      <div class="main">
        <section class="card">
          <fieldset class="field type-tiles">
            <legend>類型 <span aria-hidden="true">*</span></legend>
          ${typeTiles()}
          </fieldset>
          <div class="field">
            <label for="title">標題 <span aria-hidden="true">*</span></label>
            <input type="text" id="title" name="title" class="input" placeholder="簡短描述問題或建議" maxlength="${TICKET_FIELD_LIMITS.title}" required />
          </div>
          <div id="similar-panel" class="note tone-info" hidden>
            <div>
              <strong>類似的既有回報</strong> <span id="similar-count"></span>
              <ul id="similar-list"></ul>
            </div>
            <div class="note-actions"><button type="button" id="similar-dismiss" class="btn" aria-label="隱藏類似回報">隱藏</button></div>
          </div>
          <div class="field">
            <label for="body">詳細描述 <span aria-hidden="true">*</span></label>
            <textarea id="body" name="body" class="textarea" rows="5" placeholder="請描述你遇到的問題或想要的功能…" maxlength="${TICKET_FIELD_LIMITS.body}" required></textarea>
          </div>
          <fieldset class="field">
            <legend>回覆方式</legend>
            <div class="seg">
              <button type="button" data-reply="public" aria-pressed="true">${svgIcon('globe', 14)}公開在 Q&amp;A</button>
              <button type="button" data-reply="private" aria-pressed="false">${svgIcon('lock', 14)}私下回覆</button>
            </div>
            <input type="checkbox" id="public-toggle" name="public-toggle" class="sr-only" checked tabindex="-1" aria-hidden="true" />
            <p class="hint">你的問題與官方回覆會顯示在 Q&amp;A 頁面；選「私下回覆」會多出聯絡方式欄位（必填），只有管理員看得到。</p>
          </fieldset>
          <div id="contact-wrapper" class="field" hidden>
            <label for="contact">聯絡方式 <span aria-hidden="true">*</span></label>
            <input type="text" id="contact" name="contact" class="input" placeholder="Email / Discord / Twitter 等，讓我們能回覆你" maxlength="${TICKET_FIELD_LIMITS.contact}" aria-describedby="contact-hint" />
            <p class="hint" id="contact-hint">不公開回覆時必須提供聯絡方式</p>
          </div>
          <div class="field">
            <label for="nickname">暱稱（選填）</label>
            <input type="text" id="nickname" name="nickname" class="input" placeholder="選填，Q&amp;A 公開回覆時顯示" maxlength="${TICKET_FIELD_LIMITS.nickname}" />
          </div>
          <div id="form-alert" class="note tone-danger" hidden><span id="form-alert-text"></span></div>
        </section>
      </div>
      <aside class="aside" aria-label="送出">
        <section class="card">
          <p class="discord-tip">${DISCORD_SVG}<span>也可以加入我們的 Discord 伺服器，直接在伺服器裡討論與回覆。</span></p>
          <a class="btn" href="https://discord.gg/bUYva8q7Jr" target="_blank" rel="noopener">加入 Discord ${svgIcon('external', 12)}</a>
        </section>
        <section class="card">
          <div class="cf-turnstile" data-sitekey="${escapeHtml(siteKey)}" data-theme="auto"></div>
          <button type="submit" id="submit-btn" class="btn btn-primary">送出回報${svgIcon('arrowRight', 16)}</button>
        </section>
      </aside>
      <div class="mobile-bar">
        <button type="submit" id="submit-btn-mobile" class="btn btn-primary" form="crystal-form">送出回報${svgIcon('arrowRight', 16)}</button>
      </div>
    </form>`;
}

export function renderFormPage(siteKey: string, nonce: string, origins: ToolOrigins): string {
  return studioShell({
    title: 'Prism Crystal — 回報 / 建議',
    page: 'crystal-report',
    origins,
    eyebrow: 'Crystal · 回報',
    heading: '回報與建議',
    description: '回報問題或建議新功能，幫助我們讓 Prism 更好',
    body: formBody(siteKey),
    pageCss: PAGE_CSS,
    script: `${DRAFTS_JS}\n${FORM_SCRIPT}`,
    turnstile: true,
    nonce,
  });
}
