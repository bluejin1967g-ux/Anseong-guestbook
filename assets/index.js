/* 작은미술관 감상일기 — 방문자 휴대폰 화면 (assets/index.js) */
(function () {
  'use strict';

  var cfg = window.GUESTBOOK_CONFIG || {};
  var ex = cfg.exhibition || {};
  var store = window.GuestbookStore;
  var ec = store ? store.entryConfig() : { maxLength: 120, nicknameMaxLength: 12, defaultNickname: '익명', moods: [] };

  function $(id) { return document.getElementById(id); }

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  /* ── 전시 정보 반영 ─────────────────────────────────────────────── */

  document.title = (ex.label || '감상일기') + ' · ' + (ex.title || '감상일기');

  var bindings = {
    label: ex.label,
    museum: ex.museum,
    subtitle: ex.subtitle,
    // 2026-12-30: 폰 머리말에서도 전시 기간 줄(.gb-period)을 빼기로 해 period 바인딩도 없앰.
    venues: (ex.venues || []).map(function (v) { return v.name; }).join(' · '),
    venueAddresses: (ex.venues || []).map(function (v) { return v.name + ' ' + v.address; }).join(' · ')
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-bind]'), function (node) {
    var key = node.getAttribute('data-bind');
    if (bindings[key]) node.textContent = bindings[key];
  });

  var titleEl = $('gbTitle');
  var titleLines = ex.titleLinesMobile || ex.titleLines || [ex.title];
  // 포스터에서 뽑은 제목 이미지(hero-title.png)가 있으면 글자로 다시 그리지 않습니다.
  if (titleEl && !titleEl.querySelector('img') && titleLines && titleLines.length) {
    titleEl.textContent = '';
    titleLines.forEach(function (line) { titleEl.appendChild(make('span', null, line)); });
    if (ex.title) titleEl.setAttribute('aria-label', ex.title);
  }

  /* ── 요소 ───────────────────────────────────────────────────────── */

  var form = $('entryForm');
  var moodField = $('moodField');
  var moodGrid = $('moodGrid');
  var textarea = $('entryText');
  var textBox = textarea ? textarea.closest('.text-box') : null;
  var nickname = $('nickname');
  var charCount = $('charCount');
  var submitBtn = $('submitBtn');
  var formError = $('formError');
  var connectError = $('connectError');
  var doneView = $('doneView');
  var doneCard = $('doneCard');

  var selectedMood = null;
  var moodButtons = [];
  var busy = false;

  /* ── 느낌 선택 버튼 ─────────────────────────────────────────────── */

  /* config의 파스텔 색에서 버튼 밑면(어두운 톤)과 글씨 대비색(#261e50 또는 #fff)을 계산합니다. */
  function parseHex(hex) {
    var h = String(hex || '').trim().replace('#', '');
    if (h.length === 3) h = h[0] + h[0] + h[1] + h[1] + h[2] + h[2];
    if (!/^[0-9a-f]{6}$/i.test(h)) return null;
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }

  function rgbToHex(rgb) {
    return '#' + rgb.map(function (v) {
      var n = Math.max(0, Math.min(255, Math.round(v)));
      return (n < 16 ? '0' : '') + n.toString(16);
    }).join('');
  }

  function rgbToHsl(rgb) {
    var r = rgb[0] / 255, g = rgb[1] / 255, b = rgb[2] / 255;
    var max = Math.max(r, g, b), min = Math.min(r, g, b);
    var h = 0, s = 0, l = (max + min) / 2;
    if (max !== min) {
      var d = max - min;
      s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
      if (max === r) h = (g - b) / d + (g < b ? 6 : 0);
      else if (max === g) h = (b - r) / d + 2;
      else h = (r - g) / d + 4;
      h /= 6;
    }
    return [h, s, l];
  }

  function hslToRgb(h, s, l) {
    function hue(p, q, t) {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    }
    if (s === 0) { var v = Math.round(l * 255); return [v, v, v]; }
    var q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    var p = 2 * l - q;
    return [hue(p, q, h + 1 / 3) * 255, hue(p, q, h) * 255, hue(p, q, h - 1 / 3) * 255];
  }

  function luminance(rgb) {
    var a = rgb.map(function (v) {
      v /= 255;
      return v <= 0.03928 ? v / 12.92 : Math.pow((v + 0.055) / 1.055, 2.4);
    });
    return 0.2126 * a[0] + 0.7152 * a[1] + 0.0722 * a[2];
  }

  function contrastRatio(a, b) {
    var la = luminance(a), lb = luminance(b);
    return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
  }

  function moodShade(rgb) {
    var hsl = rgbToHsl(rgb);
    return rgbToHex(hslToRgb(hsl[0], Math.min(1, hsl[1] * 0.65), Math.max(0, Math.min(1, hsl[2] * 0.72))));
  }

  function moodInk(rgb) {
    var ink = [0x26, 0x1e, 0x50], white = [255, 255, 255];
    return contrastRatio(rgb, ink) >= contrastRatio(rgb, white) ? '#261e50' : '#ffffff';
  }

  function buildMoods() {
    (ec.moods || []).forEach(function (m, index) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'mood-opt';
      b.setAttribute('role', 'radio');
      b.setAttribute('aria-checked', 'false');
      b.setAttribute('data-mood', m.key);
      b.tabIndex = index === 0 ? 0 : -1;
      b.style.setProperty('--mood-color', m.color);
      var rgb = parseHex(m.color);
      if (rgb) {
        b.style.setProperty('--mood-deep', moodShade(rgb));
        b.style.setProperty('--mood-ink', moodInk(rgb));
      }
      b.appendChild(make('span', 'mood-name', m.key));

      b.addEventListener('click', function () { selectMood(m.key); });
      b.addEventListener('keydown', function (ev) {
        if (ev.key === 'ArrowRight' || ev.key === 'ArrowDown') { ev.preventDefault(); moveMoodFocus(1); }
        else if (ev.key === 'ArrowLeft' || ev.key === 'ArrowUp') { ev.preventDefault(); moveMoodFocus(-1); }
        else if (ev.key === ' ' || ev.key === 'Enter') { ev.preventDefault(); selectMood(m.key); }
      });

      moodGrid.appendChild(b);
      moodButtons.push(b);
    });
  }

  function selectMood(key) {
    selectedMood = key;
    moodButtons.forEach(function (b) {
      var on = b.getAttribute('data-mood') === key;
      b.setAttribute('aria-checked', on ? 'true' : 'false');
      b.tabIndex = on ? 0 : -1;
    });
    /* 안내 문구: 선택 전 "👇 마음을 눌러 주세요" → 선택 후 "✓ 좋아요, 그 마음이에요" */
    if (moodField) moodField.classList.toggle('is-picked', !!key);
    hideError();
  }

  function moveMoodFocus(step) {
    if (!moodButtons.length) return;
    var current = moodButtons.findIndex(function (b) { return b.getAttribute('data-mood') === selectedMood; });
    var next = (current + step + moodButtons.length) % moodButtons.length;
    selectMood(moodButtons[next].getAttribute('data-mood'));
    moodButtons[next].focus();
  }

  /* ── 글자 수 / 입력 처리 ───────────────────────────────────────── */

  function updateCounter() {
    var len = textarea.value.length;
    charCount.textContent = len + ' / ' + ec.maxLength;
    charCount.classList.toggle('is-near', len >= ec.maxLength - 15);
  }

  function normalizeTextarea() {
    if (textarea.value.indexOf('\n') >= 0 || textarea.value.indexOf('\r') >= 0) {
      var pos = textarea.selectionStart;
      textarea.value = textarea.value.replace(/[\r\n]+/g, ' ');
      try { textarea.setSelectionRange(pos, pos); } catch (e) { /* ignore */ }
    }
    if (textarea.value.length > ec.maxLength) textarea.value = textarea.value.slice(0, ec.maxLength);
    updateCounter();
  }

  /* ── 오류 표시 ──────────────────────────────────────────────────── */

  function showError(message, field) {
    formError.textContent = message;
    formError.hidden = false;
    if (field === 'text') {
      if (textBox) textBox.classList.add('has-error');
      textarea.focus();
    } else if (field === 'nickname') {
      nickname.classList.add('has-error');
      nickname.focus();
    } else if (field === 'mood') {
      var first = moodButtons[0];
      if (first) first.focus();
    }
  }

  function hideError() {
    formError.hidden = true;
    if (textBox) textBox.classList.remove('has-error');
    nickname.classList.remove('has-error');
  }

  /* ── 완료 화면 ──────────────────────────────────────────────────── */

  function showDone(entry) {
    doneCard.textContent = '';
    var card = document.createElement('article');
    card.className = 'note-card';
    card.style.setProperty('--mood', store.moodColor(entry.mood));
    card.appendChild(make('p', 'note-text', entry.text));
    var meta = make('div', 'note-meta');
    meta.appendChild(make('span', 'mood-pill', entry.mood));
    meta.appendChild(make('span', 'note-nick', '— ' + entry.nickname));
    card.appendChild(meta);
    doneCard.appendChild(card);

    form.hidden = true;
    doneView.hidden = false;
    document.body.classList.add('is-done');
    hideError();

    if (navigator.vibrate) { try { navigator.vibrate(40); } catch (e) { /* ignore */ } }
    try { doneView.scrollIntoView({ behavior: 'smooth', block: 'center' }); } catch (e) { doneView.scrollIntoView(); }
  }

  /* ── 전송 ───────────────────────────────────────────────────────── */

  function setBusy(on) {
    busy = on;
    submitBtn.disabled = on;
    submitBtn.classList.toggle('is-busy', on);
    submitBtn.textContent = on ? '기록하는 중' : '오늘의 감상일기 쓰기';
  }

  function handleSubmit(ev) {
    if (ev) ev.preventDefault();
    if (busy) return;
    hideError();

    var res = store.validateEntry({
      text: textarea.value,
      nickname: nickname.value,
      mood: selectedMood
    });
    if (!res.ok) { showError(res.message, res.field); return; }

    setBusy(true);
    store.init()
      .then(function () { return store.add(res.value); })
      .then(function (entry) {
        setBusy(false);
        showDone(entry);
      })
      .catch(function (err) {
        setBusy(false);
        if (err && err.validation) {
          showError(err.message, err.field);
        } else {
          if (window.console) console.error(err);
          showError('잠시 문제가 생겼어요. 다시 한 번 눌러 주세요.', null);
        }
      });
  }

  /* ── 초기화 ─────────────────────────────────────────────────────── */

  function init() {
    if (!store) return;

    textarea.setAttribute('maxlength', String(ec.maxLength));
    nickname.setAttribute('maxlength', String(ec.nicknameMaxLength));
    updateCounter();

    buildMoods();

    textarea.addEventListener('input', function () { normalizeTextarea(); hideError(); });
    textarea.addEventListener('keydown', function (ev) {
      if (ev.key === 'Enter' && !ev.isComposing && ev.keyCode !== 229 && !ev.shiftKey) {
        ev.preventDefault();
        handleSubmit();
      }
    });
    nickname.addEventListener('input', hideError);

    form.addEventListener('submit', handleSubmit);

    store.init().catch(function (err) {
      if (window.console) console.error(err);
      connectError.hidden = false;
      connectError.textContent = '저장소에 연결하지 못했어요. config.js 설정을 확인해 주세요. (' + (err && err.message ? err.message : '알 수 없는 오류') + ')';
      submitBtn.disabled = true;
    });
  }

  init();
})();
