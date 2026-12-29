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
    period: ex.period,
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
  var doneAuto = $('doneAuto');
  var againBtn = $('againBtn');

  var selectedMood = null;
  var moodButtons = [];
  var busy = false;
  var resetTimer = null;
  var countdownTimer = null;

  /* ── 느낌 선택 버튼 ─────────────────────────────────────────────── */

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
      b.appendChild(make('span', 'mood-dot'));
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

    startCountdown(20);
  }

  function startCountdown(seconds) {
    stopTimers();
    var left = seconds;
    doneAuto.textContent = left + '초 뒤 처음 화면으로 돌아갑니다';
    countdownTimer = window.setInterval(function () {
      left -= 1;
      if (left <= 0) { resetForm(false); return; }
      doneAuto.textContent = left + '초 뒤 처음 화면으로 돌아갑니다';
    }, 1000);
  }

  function stopTimers() {
    if (resetTimer) { clearTimeout(resetTimer); resetTimer = null; }
    if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  }

  function resetForm(focusText) {
    stopTimers();
    form.reset();
    selectedMood = null;
    moodButtons.forEach(function (b) {
      b.setAttribute('aria-checked', 'false');
      b.tabIndex = b === moodButtons[0] ? 0 : -1;
    });
    updateCounter();
    hideError();
    doneCard.textContent = '';
    doneView.hidden = true;
    form.hidden = false;
    document.body.classList.remove('is-done');
    window.scrollTo({ top: 0, behavior: 'smooth' });
    if (focusText) {
      try { textarea.focus({ preventScroll: true }); } catch (e) { textarea.focus(); }
    }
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
    againBtn.addEventListener('click', function () { resetForm(true); });

    store.init().catch(function (err) {
      if (window.console) console.error(err);
      connectError.hidden = false;
      connectError.textContent = '저장소에 연결하지 못했어요. config.js 설정을 확인해 주세요. (' + (err && err.message ? err.message : '알 수 없는 오류') + ')';
      submitBtn.disabled = true;
    });
  }

  init();
})();
