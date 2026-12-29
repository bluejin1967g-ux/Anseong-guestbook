/* 작은미술관 감상일기 — 전시장 모니터 화면 (assets/display.js) */
(function () {
  'use strict';

  var cfg = window.GUESTBOOK_CONFIG || {};
  var ex = cfg.exhibition || {};
  var wcfg = cfg.wall || {};
  var store = window.GuestbookStore;

  var SPEED = Math.max(1, Number(wcfg.scrollSpeedPxPerSec) || 42);       // px/초
  var MAX_RECENT = Math.max(1, Number(wcfg.maxVisibleRecent) || 30);
  var HIGHLIGHT_MS = Math.max(1000, Number(wcfg.newEntryHighlightMs) || 12000);

  function $(id) { return document.getElementById(id); }

  function tsNow() {
    return (window.performance && window.performance.now) ? window.performance.now() : Date.now();
  }

  function make(tag, cls, text) {
    var node = document.createElement(tag);
    if (cls) node.className = cls;
    if (text != null) node.textContent = text;
    return node;
  }

  var stage = $('stage');
  var wall = $('wall');
  var track = $('track');
  var emptyState = $('emptyState');
  var arrivalBadge = $('arrivalBadge');
  var pausedBadge = $('pausedBadge');
  var liveBadge = $('liveBadge');
  var totalCountEl = $('totalCount');
  var qrBox = $('qrBox');
  var modeBadge = $('modeBadge');

  /* ── 전시 정보 반영 ─────────────────────────────────────────────── */

  document.title = (ex.title || '감상일기') + ' · 감상일기 모니터';

  var bindings = {
    // 2026-12-30: 전시 기간 줄(.d-period)은 모니터에서 빼기로 해 period 바인딩도 없앰(제목·부제·구역만).
    label: ex.label,
    museum: ex.museum,
    subtitle: ex.subtitle,
    venues: (ex.venues || []).map(function (v) { return v.name; }).join(' · '),
    venueAddresses: (ex.venues || []).map(function (v) { return v.name + ' ' + v.address; }).join(' · ')
  };
  Array.prototype.forEach.call(document.querySelectorAll('[data-bind]'), function (node) {
    var key = node.getAttribute('data-bind');
    if (bindings[key]) node.textContent = bindings[key];
  });

  // 장소 주소는 두 줄로 정갈하게 (결갤러리 / 시옷갤러리)
  var addrEl = document.querySelector('.d-venues small');
  if (addrEl && ex.venues && ex.venues.length) {
    addrEl.textContent = '';
    ex.venues.forEach(function (v, i) {
      if (i) addrEl.appendChild(document.createElement('br'));
      addrEl.appendChild(document.createTextNode(v.name + ' ' + v.address));
    });
  }

  var titleEl = $('dTitle');
  if (titleEl && ex.titleLines && ex.titleLines.length) {
    titleEl.textContent = '';
    ex.titleLines.forEach(function (line) { titleEl.appendChild(make('span', null, line)); });
    if (ex.title) titleEl.setAttribute('aria-label', ex.title);
  }

  var sectionsEl = $('dSections');
  if (sectionsEl && ex.sections && ex.sections.length) {
    ex.sections.forEach(function (s) { sectionsEl.appendChild(make('span', null, s)); });
  }

  /* ── 1080×1920 무대를 화면에 맞춰 확대/축소 ────────────────────── */

  function fitStage() {
    var scale = Math.min(window.innerWidth / 1080, window.innerHeight / 1920);
    stage.style.transform = 'translate(-50%, -50%) scale(' + scale + ')';
  }
  fitStage();
  window.addEventListener('resize', fitStage);

  /* ── QR 코드 ─────────────────────────────────────────────────────── */

  var publicUrl = store ? store.resolvePublicUrl() : '';
  try {
    window.GuestbookQR.render(qrBox, publicUrl, {
      margin: 2, ecc: 'M', dark: '#261e50', light: '#ffffff', label: '감상일기 남기기 QR 코드'
    });
  } catch (e) {
    if (window.console) console.error(e);
  }

  /* ── 맨 아래 모드 표시 ──────────────────────────────────────────── */

  var mode = (cfg.mode === 'firebase' || cfg.mode === 'supabase') ? cfg.mode : 'local';
  var keyHint = 'Space 일시정지 · F 전체 화면';
  var modeBadgeNormal = keyHint;
  if (wcfg.showModeBadge !== false) {
    var modeLabel = mode === 'firebase' ? '실시간 연결 · Firebase'
      : (mode === 'supabase' ? '실시간 연결 · Supabase' : '미리보기 모드 (이 브라우저 탭끼리 동기화)');
    modeBadgeNormal = modeLabel + ' · ' + keyHint;
  }
  modeBadge.textContent = modeBadgeNormal;

  /* ── 카드 만들기 ─────────────────────────────────────────────────── */

  var entries = [];
  var knownIds = {};
  var newIds = {};
  var firstLoad = true;
  var offset = 0;
  var H = 0;
  var cycleH = 0;

  // 새 카드 맨 위(되감림 위치)에서도 테이프와 카드 윗선이 벽 위쪽 하드 엣지에서 잘리지 않도록,
  // 시작 위치를 트랙을 이만큼 아래로 내린 지점(offset 음수)으로 둡니다.
  // (2026-12-30 상단 페이드 마스크는 없어졌지만 시작 위치 84px은 그대로 유지)
  // 스크롤이 계속 올라가 offset이 H에 닿으면 0으로 되감는데, H는 한 바퀴(cycleH)의
  // 정수배라 되감는 순간에도 화면 내용이 이어져 끊김 없이 반복됩니다.
  var TOP_INSET = 84;
  // 새 글이 도착하면 이만큼 잠깐 멈춰서 새 카드를 읽을 수 있게 둔 뒤 다시 흐릅니다.
  var ARRIVAL_HOLD_MS = 1500;
  var holdUntil = 0;
  var paused = false;
  var lastTs = 0;
  var highlightTimer = null;
  var arrivalHideTimer = null;
  var refreshTimer = null;

  // '#ffaacd' → 'rgba(255, 170, 205, 0.24)'. 색이 이상하면 기본 여운 색으로.
  function hexToRgba(hex, alpha) {
    var h = String(hex || '').replace('#', '');
    if (h.length === 3) h = h.charAt(0) + h.charAt(0) + h.charAt(1) + h.charAt(1) + h.charAt(2) + h.charAt(2);
    if (h.length === 6) {
      var r = parseInt(h.substring(0, 2), 16);
      var g = parseInt(h.substring(2, 4), 16);
      var b = parseInt(h.substring(4, 6), 16);
      if (!isNaN(r) && !isNaN(g) && !isNaN(b)) {
        return 'rgba(' + r + ', ' + g + ', ' + b + ', ' + alpha + ')';
      }
    }
    return 'rgba(188, 165, 255, ' + alpha + ')';
  }

  function buildCard(entry) {
    var card = document.createElement('article');
    card.className = 'note-card d-card' + (newIds[entry.id] ? ' is-new' : '');
    var moodColor = store.moodColor(entry.mood);
    card.style.setProperty('--mood', moodColor);
    // 카드 뒤 마음 색 은은한 글로우(display.css .d-card box-shadow) — rgba로 넘겨 구형 브라우저 안전
    // 2026-12-30: "약간 강하다" 피드백으로 α 0.42/0.20 → 0.24/0.10 (절반 수준, 은은하게)
    card.style.setProperty('--mood-glow', hexToRgba(moodColor, 0.24));
    card.style.setProperty('--mood-glow-soft', hexToRgba(moodColor, 0.10));
    card.setAttribute('data-id', entry.id);
    // 왼쪽: 마음 배지(원). 오른쪽 한 열: 닉네임 위, 감상 글 아래.
    // 카드 높이는 내용(배지 96px / 오른쪽 글줄)만큼만 자동으로 늘고 줄어든다.
    card.appendChild(make('span', 'mood-pill', entry.mood));
    var main = make('div', 'd-card-main');
    main.appendChild(make('span', 'note-nick', '— ' + entry.nickname));
    main.appendChild(make('p', 'note-text', entry.text));
    card.appendChild(main);
    return card;
  }

  function makeCycle() {
    var cyc = document.createElement('div');
    cyc.className = 'd-cycle';
    entries.forEach(function (e) { cyc.appendChild(buildCard(e)); });
    return cyc;
  }

  function applyOffset() {
    track.style.transform = 'translate3d(0, ' + (-offset).toFixed(2) + 'px, 0)';
  }

  /* 최근 글 목록을 이어 붙여 끊김 없는 고리를 만든다.
     트랙 = (한 바퀴 사이클 × k) + (같은 묶음 한 번 더). 높이 H 만큼 올라가면 0으로 되감는다. */
  function rebuild() {
    track.textContent = '';
    if (!entries.length) {
      H = 0;
      cycleH = 0;
      offset = 0;
      applyOffset();
      emptyState.hidden = false;
      return;
    }
    emptyState.hidden = true;

    var probe = makeCycle();
    track.appendChild(probe);
    cycleH = probe.offsetHeight;
    var wallH = wall.clientHeight;
    if (!cycleH || !wallH) { H = 0; return; }

    var k = Math.max(1, Math.ceil(wallH / cycleH));
    var i;
    for (i = 1; i < k; i++) track.appendChild(makeCycle());
    H = cycleH * k;
    for (i = 0; i < k; i++) track.appendChild(makeCycle());

    // 시작 위치(offset)는 부르는 쪽에서 정해 둔 값을 그대로 쓴다. (처음 로드·새 글 도착 = -TOP_INSET)
    // 되감림 좌표는 [0, H). 다만 시작 여백(-TOP_INSET)만은 음수로 그대로 둔다.
    if (offset >= H) offset = ((offset % H) + H) % H;
    applyOffset();
  }

  /* ── 위로 흘러 올라가는 애니메이션 ──────────────────────────────── */

  function tick(ts) {
    window.requestAnimationFrame(tick);
    if (!lastTs) lastTs = ts;
    var dt = (ts - lastTs) / 1000;
    lastTs = ts;
    if (dt > 0.1) dt = 0.1; // 탭이 숨겨져 있던 동안의 큰 시간 점프 방지
    if (paused || !H) return;
    if (ts < holdUntil) return; // 새 글 도착 직후 잠깐 멈춤 (TOP_INSET 위치 그대로)
    offset += SPEED * dt;
    if (offset >= H) offset %= H;
    applyOffset();
  }
  window.requestAnimationFrame(tick);

  /* ── 일시정지 / 전체 화면 ───────────────────────────────────────── */

  function setPaused(next) {
    paused = !!next;
    pausedBadge.hidden = !paused;
    wall.classList.toggle('is-paused', paused);
  }

  wall.addEventListener('click', function () { setPaused(!paused); });

  function toggleFullscreen() {
    var el = document.documentElement;
    if (!document.fullscreenElement) {
      if (el.requestFullscreen) {
        var p = el.requestFullscreen();
        if (p && p.catch) p.catch(function () {});
      }
    } else if (document.exitFullscreen) {
      var q = document.exitFullscreen();
      if (q && q.catch) q.catch(function () {});
    }
  }

  window.addEventListener('keydown', function (ev) {
    if (ev.code === 'Space' || ev.key === ' ') {
      ev.preventDefault();
      setPaused(!paused);
    } else if (ev.key === 'f' || ev.key === 'F') {
      toggleFullscreen();
    }
  });

  /* ── 새 글 도착 알림 ────────────────────────────────────────────── */

  function showArrival() {
    arrivalBadge.hidden = false;
    arrivalBadge.classList.remove('show');
    void arrivalBadge.offsetWidth; // 애니메이션 다시 재생
    arrivalBadge.classList.add('show');
    if (arrivalHideTimer) clearTimeout(arrivalHideTimer);
    arrivalHideTimer = window.setTimeout(function () {
      arrivalBadge.classList.remove('show');
      arrivalHideTimer = window.setTimeout(function () { arrivalBadge.hidden = true; }, 350);
    }, 3800);
  }

  function hideArrival() {
    if (arrivalHideTimer) clearTimeout(arrivalHideTimer);
    arrivalBadge.classList.remove('show');
    arrivalBadge.hidden = true;
  }

  function showOffline(err) {
    liveBadge.classList.add('is-offline');
    liveBadge.textContent = '';
    liveBadge.appendChild(make('i', 'live-dot'));
    liveBadge.appendChild(document.createTextNode('인터넷 연결 끊김'));
    var msg = (err && err.message) ? String(err.message) : '';
    var reason = '';
    if (/Firebase\s+401|Permission denied/i.test(msg)) {
      reason = ' · Firebase 권한 거부 (Realtime Database 규칙 게시 필요)';
    } else if (mode === 'firebase') {
      reason = ' · Firebase 연결 끊김';
    }
    modeBadge.textContent = wcfg.showModeBadge !== false
      ? ('인터넷 연결 끊김' + reason + ' · ' + keyHint)
      : keyHint;
  }

  function showOnline() {
    liveBadge.classList.remove('is-offline');
    if (liveBadge.textContent === 'LIVE') return;
    liveBadge.textContent = '';
    liveBadge.appendChild(make('i', 'live-dot'));
    liveBadge.appendChild(document.createTextNode('LIVE'));
    modeBadge.textContent = modeBadgeNormal;
  }

  /* ── 데이터 새로 읽기 ───────────────────────────────────────────── */

  function signature(list) {
    return list.map(function (e) { return e.id + ':' + e.text + ':' + e.mood + ':' + e.nickname; }).join('|');
  }

  function refresh() {
    if (!store) return Promise.resolve();
    return store.list({ includeHidden: false }).then(function (list) {
      totalCountEl.textContent = String(list.length);
      showOnline();

      var loop = list.slice(0, MAX_RECENT);

      if (!loop.length) hideArrival();

      if (firstLoad) {
        entries = loop;
        offset = -TOP_INSET;
        rebuild();
      } else {
        var incoming = loop.filter(function (e) { return !knownIds[e.id]; }).map(function (e) { return e.id; });
        var changed = signature(loop) !== signature(entries);
        if (incoming.length) {
          entries = loop;
          newIds = {};
          incoming.forEach(function (id) { newIds[id] = true; });
          offset = -TOP_INSET;
          holdUntil = tsNow() + ARRIVAL_HOLD_MS;
          rebuild();
          showArrival();
          if (highlightTimer) clearTimeout(highlightTimer);
          highlightTimer = window.setTimeout(function () {
            newIds = {};
            rebuild();
          }, HIGHLIGHT_MS);
        } else if (changed) {
          entries = loop;
          rebuild();
        }
      }

      knownIds = {};
      loop.forEach(function (e) { knownIds[e.id] = true; });
      firstLoad = false;
    }).catch(function (err) {
      if (window.console) console.error(err);
      showOffline(err);
    });
  }

  function scheduleRefresh() {
    if (refreshTimer) clearTimeout(refreshTimer);
    refreshTimer = window.setTimeout(function () { refreshTimer = null; refresh(); }, 60);
  }

  /* ── 시작 ───────────────────────────────────────────────────────── */

  if (store) {
    store.init().then(function () {
      store.subscribe(scheduleRefresh);
      return refresh();
    }).catch(function (err) {
      if (window.console) console.error(err);
      showOffline(err);
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (!document.hidden) refresh();
  });

  // 폰트가 늦게 준비되면 카드 높이가 달라지므로 다시 계산
  if (document.fonts && document.fonts.ready) {
    document.fonts.ready.then(function () {
      if (entries.length) rebuild();
    }).catch(function () {});
  }
})();
