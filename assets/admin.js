/* 작은미술관 감상일기 — 관리자 화면 (assets/admin.js) */
(function () {
  'use strict';

  var cfg = window.GUESTBOOK_CONFIG || {};
  var store = window.GuestbookStore;
  var SESSION_KEY = 'anseong-guestbook-admin-unlocked';
  var GOOGLE_EMAIL_KEY = 'anseong-guestbook-admin-email';
  var googleCfg = (cfg.admin && cfg.admin.google) || {};
  var googleEnabled = googleCfg.enabled === true && !!googleCfg.apiKey;
  var firebaseAuth = null;
  var googleBusy = false;

  function $(id) { return document.getElementById(id); }

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  var gate = $('gate');
  var gateForm = $('gateForm');
  var pinInput = $('pinInput');
  var gateError = $('gateError');
  var app = $('app');
  var listEl = $('list');
  var listEmpty = $('listEmpty');
  var toastEl = $('toast');
  var googleBtn = $('googleBtn');
  var googleError = $('googleError');
  var gateOr = $('gateOr');

  var state = { entries: [], query: '', filter: 'all', unlocked: false };
  var toastTimer = null;
  var toastHideTimer = null;
  var refreshTimer = null;

  /* ── 알림 토스트 ────────────────────────────────────────────────── */

  function toast(message) {
    toastEl.hidden = false;
    toastEl.textContent = message;
    toastEl.classList.remove('show');
    void toastEl.offsetWidth;
    toastEl.classList.add('show');
    if (toastTimer) clearTimeout(toastTimer);
    if (toastHideTimer) clearTimeout(toastHideTimer);
    toastTimer = setTimeout(function () {
      toastEl.classList.remove('show');
      toastHideTimer = setTimeout(function () { toastEl.hidden = true; }, 300);
    }, 2800);
  }

  /* ── PIN 잠금 ───────────────────────────────────────────────────── */

  function expectedPin() {
    return cfg.admin && cfg.admin.pin != null ? String(cfg.admin.pin) : '';
  }

  function tryUnlock(pin) {
    var want = expectedPin();
    if (want && String(pin).trim() === want) {
      try { sessionStorage.setItem(SESSION_KEY, '1'); } catch (e) { /* ignore */ }
      unlock();
      return true;
    }
    gateError.textContent = want ? 'PIN이 맞지 않아요. 다시 입력해 주세요.' : 'config.js의 admin.pin 이 비어 있어요.';
    gateError.hidden = false;
    pinInput.classList.add('has-error');
    gate.classList.remove('shake');
    void gate.offsetWidth;
    gate.classList.add('shake');
    try { pinInput.select(); } catch (e) { /* ignore */ }
    return false;
  }

  function unlock() {
    state.unlocked = true;
    gate.hidden = true;
    app.hidden = false;
    gateError.hidden = true;
    pinInput.value = '';
    pinInput.classList.remove('has-error');

    var ex = cfg.exhibition || {};
    $('aSub').textContent = (ex.title || '') + ' · ' + (ex.period || '');

    store.init().then(function () {
      var mode = store.getMode();
      $('modeText').textContent = mode === 'local' ? '미리보기 모드 (로컬 저장소)'
        : (mode === 'firebase' ? '실시간 연결 · Firebase' : '실시간 연결 · Supabase');
      store.subscribe(scheduleRefresh);
      buildSpeedButtons();
      if (typeof store.subscribeSettings === 'function') store.subscribeSettings(function () { if (state.unlocked) loadSettings(); });
      loadSettings();
      return load();
    }).catch(function (err) {
      if (window.console) console.error(err);
      toast('저장소에 연결하지 못했어요: ' + (err && err.message ? err.message : '알 수 없는 오류'));
    });
  }

  function lock() {
    state.unlocked = false;
    try { sessionStorage.removeItem(SESSION_KEY); sessionStorage.removeItem(GOOGLE_EMAIL_KEY); } catch (e) { /* ignore */ }
    if (firebaseAuth) { try { firebaseAuth.signOut(); } catch (e) { /* ignore */ } }
    app.hidden = true;
    gate.hidden = false;
    pinInput.value = '';
    pinInput.focus();
  }

  /* ── 목록 읽기 ──────────────────────────────────────────────────── */

  function load() {
    return store.list({ includeHidden: true }).then(function (list) {
      state.entries = list;
      render();
    }).catch(function (err) {
      if (window.console) console.error(err);
      if (err && /Firebase\s+401|Permission denied/i.test(err.message || '')) {
        toast('Firebase 권한 거부 — Realtime Database 규칙을 게시해 주세요.');
      } else {
        toast('목록을 불러오지 못했어요. 잠시 후 다시 시도해 주세요.');
      }
    });
  }

  function scheduleRefresh() {
    if (!state.unlocked) return;
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = setTimeout(function () { refreshTimer = null; load(); }, 250);
  }

  /* ── 모니터 설정 (2026-12-30)
     - 모니터에 돌릴 최근 감상일기 수: 1~100 정수 입력 + ‘저장’ 버튼
     - 스크롤 속도: 1~10단계 버튼 한 줄(줄이 좁으면 5개씩 두 줄), 누르면 바로 저장
     저장 위치: Firebase 모드 RTDB entries/__settings (방명록 모양의 예약 키 — text에 JSON, store.js 참고.
     규칙을 다시 게시하지 않아도 되도록 이미 쓰기가 허용된 entries 아래에 저장)
     (로컬 미리보기 모드는 이 브라우저 localStorage에만 저장 + 안내) */

  var settings = { maxVisibleRecent: null, scrollSpeedStep: null };
  var settingsReadError = '';
  var savingMax = false;
  var savingSpeed = false;
  var maxRecentInput = $('maxRecentInput');
  var maxRecentSaveBtn = $('maxRecentSave');
  var maxRecentMsg = $('maxRecentMsg');
  var speedStepsEl = $('speedSteps');
  var speedMsg = $('speedMsg');

  function defaultMaxRecent() {
    var n = Number(cfg.wall && cfg.wall.maxVisibleRecent);
    if (!isFinite(n) || n < 1) n = 50;
    return Math.min(100, Math.floor(n));
  }

  function defaultStep() {
    var px = Number(cfg.wall && cfg.wall.scrollSpeedPxPerSec) || 84;
    var st = store && typeof store.stepForSpeedPx === 'function' ? store.stepForSpeedPx(px) : null;
    return st || 5;
  }

  function currentMaxRecent() {
    return settings.maxVisibleRecent != null ? settings.maxVisibleRecent : defaultMaxRecent();
  }

  function currentStep() {
    return settings.scrollSpeedStep != null ? settings.scrollSpeedStep : defaultStep();
  }

  function buildSpeedButtons() {
    if (!speedStepsEl || speedStepsEl.children.length) return;
    for (var i = 1; i <= 10; i++) {
      var px = store && typeof store.speedPxForStep === 'function' ? store.speedPxForStep(i) : null;
      var b = make('button', 'speed-btn');
      b.type = 'button';
      b.setAttribute('data-step', String(i));
      b.setAttribute('aria-pressed', 'false');
      b.setAttribute('aria-label', i + '단계' + (px ? ' · 초당 ' + px + '픽셀' : ''));
      b.title = i + '단계' + (px ? ' · ' + px + 'px/초' : '');
      var num = make('span', 'speed-btn-num', String(i));
      var pxEl = make('span', 'speed-btn-px', px ? String(px) : '');
      pxEl.setAttribute('aria-hidden', 'true');
      b.appendChild(num);
      b.appendChild(pxEl);
      speedStepsEl.appendChild(b);
    }
  }

  function renderSettings() {
    var maxN = currentMaxRecent();
    if ($('maxRecentNow')) $('maxRecentNow').textContent = String(maxN);
    if (maxRecentInput && document.activeElement !== maxRecentInput) maxRecentInput.value = String(maxN);
    var st = currentStep();
    var px = store && typeof store.speedPxForStep === 'function' ? store.speedPxForStep(st) : null;
    if ($('speedNow')) $('speedNow').textContent = st + '단계' + (px ? ' · ' + px + 'px/초' : '') + (settings.scrollSpeedStep == null ? ' (기본)' : '');
    if (speedStepsEl) {
      Array.prototype.forEach.call(speedStepsEl.querySelectorAll('.speed-btn'), function (btn) {
        var on = Number(btn.getAttribute('data-step')) === st;
        btn.classList.toggle('is-active', on);
        btn.setAttribute('aria-pressed', on ? 'true' : 'false');
      });
    }
    var mode = store && store.getMode ? store.getMode() : 'local';
    if ($('settingsLocalNote')) $('settingsLocalNote').hidden = mode !== 'local';
    var errEl = $('settingsReadError');
    if (errEl) { errEl.hidden = !settingsReadError; errEl.textContent = settingsReadError || ''; }
  }

  function loadSettings() {
    if (!store || typeof store.getSettings !== 'function') { renderSettings(); return Promise.resolve(); }
    return store.getSettings().then(function (s) {
      settings = s || { maxVisibleRecent: null, scrollSpeedStep: null };
      settingsReadError = '';
      renderSettings();
    }).catch(function (err) {
      if (window.console) console.error(err);
      var m = (err && err.message) ? err.message : '';
      settingsReadError = /Firebase\s+401|Permission denied/i.test(m)
        ? '설정을 읽지 못했어요 — Firebase 규칙에서 entries 읽기가 막혀 있는지 확인해 주세요. (지금은 기본값으로 표시)'
        : '설정을 읽지 못했어요. 잠시 후 다시 시도해 주세요. (지금은 기본값으로 표시)';
      renderSettings();
    });
  }

  function saveFailedText(err) {
    var m = (err && err.message) ? err.message : '';
    if (/Firebase\s+401|Permission denied/i.test(m)) return '저장하지 못했어요 — Firebase 규칙에서 entries 쓰기가 막혀 있는지 확인해 주세요.';
    if (err && err.validation) return m;
    return '저장하지 못했어요. 잠시 후 다시 시도해 주세요.';
  }

  function saveMaxRecent() {
    if (savingMax) return;
    var raw = maxRecentInput ? maxRecentInput.value : '';
    var s = String(raw == null ? '' : raw).trim();
    function fail(text) {
      maxRecentMsg.textContent = text;
      maxRecentMsg.className = 'set-msg is-error';
      maxRecentInput.classList.add('has-error');
    }
    maxRecentInput.classList.remove('has-error');
    if (s === '') { fail('1~100 사이 숫자를 넣어 주세요.'); return; }
    if (!/^[0-9]+$/.test(s)) { fail('숫자(정수)만 넣을 수 있어요. 예) 50'); return; }
    var n = parseInt(s, 10);
    if (n < 1 || n > 100) { fail('1~100 사이로 넣어 주세요. (' + n + '은(는) 범위 밖이에요)'); return; }
    savingMax = true;
    maxRecentSaveBtn.disabled = true;
    maxRecentMsg.textContent = '저장 중…';
    maxRecentMsg.className = 'set-msg';
    store.saveSettings({ maxVisibleRecent: n }).then(function () {
      settings.maxVisibleRecent = n;
      settingsReadError = '';
      maxRecentMsg.textContent = '저장했어요. 이제 모니터에 최근 ' + n + '개까지 돕니다.';
      maxRecentMsg.className = 'set-msg is-ok';
      toast('모니터에 돌릴 글 수를 ' + n + '개로 저장했어요.');
      renderSettings();
    }).catch(function (err) {
      if (window.console) console.error(err);
      fail(saveFailedText(err));
    }).then(function () {
      savingMax = false;
      maxRecentSaveBtn.disabled = false;
    });
  }

  function setSpeedDisabled(dis) {
    if (!speedStepsEl) return;
    Array.prototype.forEach.call(speedStepsEl.querySelectorAll('.speed-btn'), function (b) {
      b.disabled = !!dis;
      b.classList.toggle('is-busy', !!dis);
    });
  }

  function saveSpeedStep(step) {
    if (savingSpeed) return;
    if (!(step >= 1 && step <= 10)) return;
    savingSpeed = true;
    setSpeedDisabled(true);
    speedMsg.textContent = '저장 중…';
    speedMsg.className = 'set-msg';
    store.saveSettings({ scrollSpeedStep: step }).then(function () {
      settings.scrollSpeedStep = step;
      settingsReadError = '';
      var px = store && typeof store.speedPxForStep === 'function' ? store.speedPxForStep(step) : null;
      speedMsg.textContent = '저장했어요. ' + step + '단계' + (px ? ' · ' + px + 'px/초' : '') + '로 바뀌었어요.';
      speedMsg.className = 'set-msg is-ok';
      toast('스크롤 속도를 ' + step + '단계로 바꿨어요.');
      renderSettings();
    }).catch(function (err) {
      if (window.console) console.error(err);
      speedMsg.textContent = saveFailedText(err);
      speedMsg.className = 'set-msg is-error';
    }).then(function () {
      savingSpeed = false;
      setSpeedDisabled(false);
      renderSettings();
    });
  }

  if (maxRecentSaveBtn) maxRecentSaveBtn.addEventListener('click', saveMaxRecent);
  if (maxRecentInput) maxRecentInput.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { ev.preventDefault(); saveMaxRecent(); } });
  if (maxRecentInput) maxRecentInput.addEventListener('input', function () { maxRecentMsg.textContent = ''; maxRecentMsg.className = 'set-msg'; maxRecentInput.classList.remove('has-error'); });
  if (speedStepsEl) speedStepsEl.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('.speed-btn') : null;
    if (!btn || btn.disabled) return;
    saveSpeedStep(Number(btn.getAttribute('data-step')));
  });

  /* ── 통계 · 목록 그리기 ─────────────────────────────────────────── */

  function isToday(iso) {
    var d = new Date(iso);
    var n = new Date();
    return d.getFullYear() === n.getFullYear() && d.getMonth() === n.getMonth() && d.getDate() === n.getDate();
  }

  function render() {
    var all = state.entries;
    var hiddenCount = all.filter(function (e) { return e.hidden; }).length;
    $('statTotal').textContent = String(all.length);
    $('statPublic').textContent = String(all.length - hiddenCount);
    $('statHidden').textContent = String(hiddenCount);
    $('statToday').textContent = String(all.filter(function (e) { return isToday(e.createdAt); }).length);

    var q = state.query.trim().toLowerCase();
    var filtered = all.filter(function (e) {
      if (state.filter === 'public' && e.hidden) return false;
      if (state.filter === 'hidden' && !e.hidden) return false;
      if (q) {
        var hay = (e.text + ' ' + e.nickname + ' ' + e.mood).toLowerCase();
        if (hay.indexOf(q) < 0) return false;
      }
      return true;
    });

    listEl.textContent = '';
    listEmpty.hidden = filtered.length > 0;
    if (!filtered.length) {
      listEmpty.textContent = all.length
        ? '조건에 맞는 감상일기가 없어요.'
        : '아직 감상일기가 없어요. 방문자 화면에서 첫 글을 남겨 보거나 ‘샘플 데이터 넣기’를 눌러 보세요.';
    }

    var frag = document.createDocumentFragment();
    filtered.forEach(function (e) { frag.appendChild(renderCard(e)); });
    listEl.appendChild(frag);
  }

  function renderCard(e) {
    var card = make('article', 'entry-card' + (e.hidden ? ' is-hidden' : ''));
    card.setAttribute('data-id', e.id);

    var top = make('div', 'entry-top');
    var mood = make('span', 'entry-mood', e.mood);
    mood.style.setProperty('--mood', store.moodColor(e.mood));
    top.appendChild(mood);
    top.appendChild(make('span', 'entry-nick', e.nickname));
    top.appendChild(make('span', 'entry-time', store.formatDateTime(e.createdAt)));
    if (e.hidden) top.appendChild(make('span', 'entry-badge', '숨김 — 모니터에 안 보임'));
    if (e.vip) top.appendChild(make('span', 'entry-badge', '늘 보이기 — 모니터에 늘 포함'));
    card.appendChild(top);

    card.appendChild(make('p', 'entry-text', e.text));

    var actions = make('div', 'entry-actions');
    var toggle = make('button', null, e.hidden ? '다시 보이기' : '숨기기');
    toggle.type = 'button';
    toggle.setAttribute('data-act', 'toggle');
    var vipLabel = make('label', 'vip-check' + (e.vip ? ' is-on' : ''));
    var vipBox = document.createElement('input');
    vipBox.type = 'checkbox';
    vipBox.checked = !!e.vip;
    vipBox.setAttribute('data-act', 'vip');
    vipLabel.appendChild(vipBox);
    vipLabel.appendChild(document.createTextNode(' 늘 보이기'));
    var del = make('button', 'is-danger', '삭제');
    del.type = 'button';
    del.setAttribute('data-act', 'delete');
    actions.appendChild(toggle);
    actions.appendChild(vipLabel);
    actions.appendChild(del);
    card.appendChild(actions);
    return card;
  }

  /* ── 숨기기 / 삭제 / 늘 보이기 체크박스 ──────────────────────────────── */

  listEl.addEventListener('change', function (ev) {
    var box = ev.target;
    if (!box || box.getAttribute('data-act') !== 'vip') return;
    var card = box.closest('.entry-card');
    if (!card) return;
    var id = card.getAttribute('data-id');
    var nextVip = box.checked;
    box.disabled = true;
    store.setVip(id, nextVip).then(function () {
      toast(nextVip ? '늘 보이기로 체크했어요. 모니터가 돌리는 목록 안에 늘 포함돼요.' : '늘 보이기를 풀었어요.');
      return load();
    }).catch(function (err) {
      if (window.console) console.error(err);
      box.disabled = false;
      box.checked = !nextVip;
      toast('처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
    });
  });

  listEl.addEventListener('click', function (ev) {
    var btn = ev.target && ev.target.closest ? ev.target.closest('button[data-act]') : null;
    if (!btn) return;
    var card = btn.closest('.entry-card');
    if (!card) return;
    var id = card.getAttribute('data-id');
    var entry = state.entries.filter(function (e) { return e.id === id; })[0];
    if (!entry) return;
    var act = btn.getAttribute('data-act');
    btn.disabled = true;

    if (act === 'toggle') {
      var next = !entry.hidden;
      store.setHidden(id, next).then(function () {
        toast(next ? '감상일기를 숨겼어요. 모니터에서 빠져요.' : '감상일기를 다시 보이게 했어요.');
        return load();
      }).catch(function (err) {
        if (window.console) console.error(err);
        btn.disabled = false;
        toast('처리하지 못했어요. 잠시 후 다시 시도해 주세요.');
      });
    } else if (act === 'delete') {
      var shortText = entry.text.length > 40 ? entry.text.slice(0, 40) + '…' : entry.text;
      var msg = '이 감상일기를 삭제할까요?\n\n“' + shortText + '”\n(' + entry.nickname + ')\n\n삭제한 글은 되돌릴 수 없어요.';
      if (!window.confirm(msg)) { btn.disabled = false; return; }
      store.remove(id).then(function () {
        toast('감상일기를 삭제했어요.');
        return load();
      }).catch(function (err) {
        if (window.console) console.error(err);
        btn.disabled = false;
        toast('삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
      });
    }
  });

  /* ── CSV 내려받기 (UTF-8 BOM → Windows 엑셀 한글 OK) ────────────── */

  function csvCell(value) {
    var s = value == null ? '' : String(value);
    return /[",\r\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  }

  function pad2(n) { return n < 10 ? '0' + n : '' + n; }

  function downloadCsv() {
    var list = state.entries.slice().sort(function (a, b) {
      return a.createdAt < b.createdAt ? -1 : (a.createdAt > b.createdAt ? 1 : 0);
    });
    var header = ['번호', '작성 일시', '기분', '닉네임', '감상일기', '공개 상태', '늘 보이기', 'ID'];
    var lines = [header.map(csvCell).join(',')];
    list.forEach(function (e, i) {
      lines.push([
        i + 1,
        store.formatDateTime(e.createdAt),
        e.mood,
        e.nickname,
        e.text,
        e.hidden ? '숨김' : '공개',
        e.vip ? '늘 보이기' : '',
        e.id
      ].map(csvCell).join(','));
    });

    var csv = '\uFEFF' + lines.join('\r\n') + '\r\n';
    var blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var d = new Date();
    var stamp = '' + d.getFullYear() + pad2(d.getMonth() + 1) + pad2(d.getDate()) + '-' + pad2(d.getHours()) + pad2(d.getMinutes());

    var a = document.createElement('a');
    a.href = url;
    a.download = '감상일기_' + stamp + '.csv';
    a.style.display = 'none';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 5000);

    toast('CSV 파일을 내려받았어요 · ' + list.length + '개' + (list.some(function (e) { return e.hidden; }) ? ' (숨김 글 포함)' : ''));
  }

  /* ── 도구 막대 ──────────────────────────────────────────────────── */

  $('searchInput').addEventListener('input', function (ev) {
    state.query = ev.target.value;
    render();
  });

  $('filterSelect').addEventListener('change', function (ev) {
    state.filter = ev.target.value;
    render();
  });

  $('csvBtn').addEventListener('click', downloadCsv);

  $('seedBtn').addEventListener('click', function () {
    var n = store.sampleCount || 18;
    var ok = window.confirm('샘플 감상일기 ' + n + '개를 목록에 추가할까요?\n\n테스트용 데이터예요. 나중에 하나씩 삭제하거나 ‘전체 삭제’로 지울 수 있어요.');
    if (!ok) return;
    var btn = this;
    btn.disabled = true;
    store.seedSample({ append: true }).then(function (count) {
      toast('샘플 감상일기 ' + count + '개를 넣었어요.');
      return load();
    }).catch(function (err) {
      if (window.console) console.error(err);
      toast('샘플 데이터를 넣지 못했어요. 잠시 후 다시 시도해 주세요.');
    }).then(function () { btn.disabled = false; });
  });

  $('clearBtn').addEventListener('click', function () {
    var btn = this;
    if (btn.disabled) return;
    var total = state.entries.length;
    if (!total) { toast('삭제할 감상일기가 없어요.'); return; }
    btn.disabled = true;

    // 1단계: 한 번 더 확인
    var ok = window.confirm('모든 감상일기 ' + total + '개를 영구 삭제할까요?\n\n삭제 전에 ‘CSV 내려받기’로 백업해 두는 것을 권해요. 되돌릴 수 없어요.');
    if (!ok) { btn.disabled = false; return; }

    // 2단계: ‘삭제’라고 직접 입력해야 진행 (실수로 누르는 것을 막기 위함)
    var answer = window.prompt('마지막 확인이에요.\n\n모든 감상일기 ' + total + '개가 영구 삭제되며 되돌릴 수 없어요.\n계속하려면 아래에 ‘삭제’라고 정확히 입력해 주세요.');
    if (answer === null) {
      btn.disabled = false;
      toast('전체 삭제를 취소했어요.');
      return;
    }
    if (String(answer).trim() !== '삭제') {
      btn.disabled = false;
      toast('‘삭제’라고 정확히 입력하지 않아 취소했어요. 아무것도 지워지지 않았어요.');
      return;
    }

    store.clearAll().then(function () {
      toast('모든 감상일기를 삭제했어요.');
      return load();
    }).catch(function (err) {
      if (window.console) console.error(err);
      toast('전체 삭제하지 못했어요. 잠시 후 다시 시도해 주세요.');
    }).then(function () { btn.disabled = false; });
  });

  /* ── 구글 로그인 (2027-01-01 추가) ─────────────────────────────────
     Firebase Authentication의 Google 공급업체로 로그인하고,
     config.js의 admin.google.allowedEmails에 있는 계정만 관리자 화면을 엽니다.
     PIN은 보조 수단으로 남겨 둡니다. */

  function allowedEmails() {
    var list = googleCfg.allowedEmails || [];
    var out = [];
    for (var i = 0; i < list.length; i++) out.push(String(list[i]).trim().toLowerCase());
    return out;
  }

  function isAllowedEmail(email) {
    return allowedEmails().indexOf(String(email || '').trim().toLowerCase()) !== -1;
  }

  function showGoogleError(text) {
    if (!googleError) return;
    googleError.textContent = text;
    googleError.hidden = false;
  }

  function ensureFirebaseApp() {
    if (!window.firebase.apps || !window.firebase.apps.length) {
      window.firebase.initializeApp({
        apiKey: googleCfg.apiKey,
        authDomain: googleCfg.authDomain,
        projectId: googleCfg.projectId
      });
    }
    firebaseAuth = window.firebase.auth();
    return firebaseAuth;
  }

  function installTokenProvider(auth) {
    if (store && typeof store.setAuthTokenProvider === 'function') {
      store.setAuthTokenProvider(function () {
        var u = auth && auth.currentUser;
        if (!u) return null;
        return u.getIdToken();
      });
    }
    return auth;
  }

  function loadFirebaseAuth() {
    if (window.firebase && window.firebase.auth) {
      return Promise.resolve(ensureFirebaseApp()).then(installTokenProvider);
    }
    var base = 'https://www.gstatic.com/firebasejs/10.12.2/';
    var urls = [base + 'firebase-app-compat.js', base + 'firebase-auth-compat.js'];
    return new Promise(function (resolve, reject) {
      var i = 0;
      function next() {
        if (i >= urls.length) {
          try { resolve(ensureFirebaseApp()); } catch (e) { reject(e); }
          return;
        }
        var s = document.createElement('script');
        s.src = urls[i++];
        s.async = true;
        s.onload = next;
        s.onerror = function () { reject(new Error('sdk-load-failed')); };
        document.head.appendChild(s);
      }
      next();
    }).then(installTokenProvider);
  }

  function openByGoogle(user) {
    if (!user || !isAllowedEmail(user.email)) {
      showGoogleError('관리자로 등록된 계정이 아니에요: ' + (user && user.email ? user.email : '알 수 없는 계정'));
      if (firebaseAuth) { try { firebaseAuth.signOut(); } catch (e) { /* ignore */ } }
      return false;
    }
    try {
      sessionStorage.setItem(SESSION_KEY, '1');
      sessionStorage.setItem(GOOGLE_EMAIL_KEY, user.email);
    } catch (e) { /* ignore */ }
    unlock();
    toast(user.email + ' 계정으로 로그인했어요.');
    return true;
  }

  function signInWithGoogle() {
    if (!googleEnabled || googleBusy) return;
    googleBusy = true;
    var btn = googleBtn;
    if (btn) btn.disabled = true;
    if (googleError) googleError.hidden = true;

    loadFirebaseAuth().then(function (auth) {
      var provider = new window.firebase.auth.GoogleAuthProvider();
      provider.setCustomParameters({ prompt: 'select_account' });
      return auth.signInWithPopup(provider).catch(function (err) {
        var code = (err && err.code) || '';
        if (code === 'auth/popup-blocked' || code === 'auth/operation-not-supported-in-this-environment') {
          return auth.signInWithRedirect(provider);
        }
        throw err;
      });
    }).then(function (result) {
      if (result && result.user) openByGoogle(result.user);
    }).catch(function (err) {
      if (window.console) console.error(err);
      var code = (err && err.code) || '';
      if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') return;
      if (err && err.message === 'sdk-load-failed') showGoogleError('인터넷 연결을 확인한 뒤 다시 눌러 주세요.');
      else if (code === 'auth/network-request-failed') showGoogleError('인터넷 연결이 약해요. 다시 시도해 주세요.');
      else showGoogleError('구글 로그인에 실패했어요. 다시 시도해 주세요.');
    }).then(function () {
      googleBusy = false;
      if (btn) btn.disabled = false;
    });
  }

  function resumeGoogleSession(hadSession) {
    loadFirebaseAuth().then(function (auth) {
      var ready = typeof auth.authStateReady === 'function' ? auth.authStateReady() : Promise.resolve();
      return Promise.resolve(ready).catch(function () {}).then(function () {
        return auth.getRedirectResult().catch(function () { return null; });
      }).then(function (res) {
        var user = (res && res.user) || auth.currentUser;
        if (user && isAllowedEmail(user.email)) {
          if (!state.unlocked) openByGoogle(user);
          return;
        }
        // 로그인 상태가 없으면 세션 표시를 지우고 로그인 화면에 머뭅니다.
        try { sessionStorage.removeItem(SESSION_KEY); } catch (e) { /* ignore */ }
        if (user) showGoogleError('관리자로 등록된 계정이 아니에요: ' + user.email);
      });
    }).catch(function () {
      // 오프라인이거나 SDK를 못 불러오면: 이전 세션이 있으면 화면만 열어 둡니다.
      if (hadSession && !state.unlocked) unlock();
    });
  }

  /* ── 잠금 화면 이벤트 ───────────────────────────────────────────── */

  gateForm.addEventListener('submit', function (ev) {
    ev.preventDefault();
    tryUnlock(pinInput.value);
  });

  pinInput.addEventListener('input', function () {
    gateError.hidden = true;
    pinInput.classList.remove('has-error');
  });

  $('lockBtn').addEventListener('click', lock);

  /* ── 시작 ───────────────────────────────────────────────────────── */

  if (googleBtn) {
    googleBtn.hidden = !googleEnabled;
    googleBtn.addEventListener('click', signInWithGoogle);
  }
  if (gateOr) gateOr.hidden = true;
  // 2027-01-01 대표님 요청 — PIN 문은 닫고 구글 로그인만 남깁니다.
  if (googleEnabled && gateForm) gateForm.hidden = true;

  var startUnlocked = false;
  try { startUnlocked = sessionStorage.getItem(SESSION_KEY) === '1'; } catch (e) { /* ignore */ }
  if (googleEnabled) resumeGoogleSession(startUnlocked);
  else if (startUnlocked) unlock();
})();
