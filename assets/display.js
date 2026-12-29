/* 작은미술관 감상일기 — 전시장 모니터 화면 (assets/display.js) */
(function () {
  'use strict';

  var cfg = window.GUESTBOOK_CONFIG || {};
  var ex = cfg.exhibition || {};
  var wcfg = cfg.wall || {};
  var store = window.GuestbookStore;

  var SPEED = Math.max(1, Number(wcfg.scrollSpeedPxPerSec) || 42);       // px/초 (기본 84 · 설정 단계가 있으면 그 값으로)
  var MAX_RECENT = Math.max(1, Math.min(100, Number(wcfg.maxVisibleRecent) || 50));      // 최근 50개(2026-12-30 30 → 50 · 1~100)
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
  var leaderEl = $('moodLeader');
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

  // 2026-12-30: 맨 아래 '실시간 연결 · Firebase · Space 일시정지 · F 전체 화면 · R 회전 방향'
  // 안내 줄은 평상시 표시하지 않습니다(요소를 비워 두면 display.css의 .d-mode:empty/기본
  // display:none 으로 숨김). 연결이 끊겼을 때만 showOffline()이 '인터넷 연결 끊김' 경고를
  // 띄우고, 그때만 .stage.is-offline이 경고 줄 자리를 따로 냅니다. 헤더 LIVE 점은 그대로.
  var mode = (cfg.mode === 'firebase' || cfg.mode === 'supabase') ? cfg.mode : 'local';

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

  /* ── 1·2등 마음 왕관과 하단 리더 문구 ──────────────────────────────
     보이는(숨김 아닌) 감상일기만 셉니다. 글이 0개면 왕관·문구 모두 숨김.
     1등 = 가장 많은 마음(동률이면 동률 마음 모두 금관).
     2등 = 그다음으로 많은 마음(동률이면 동률 마음 모두 은관, 2등 집계가 0이면 은관 없음).
     하단 문구는 1등만 적습니다: '지금 가장 많은 마음 · 감동'(동률이면 ' · 설렘'처럼 이어 씀). */

  var goldMoods = [];
  var silverMoods = [];
  var lastLeadKey = '';
  var crownSeq = 0;

  function computeLeaders(list) {
    var order = [];
    var counts = {};
    var moods = (cfg.entry && cfg.entry.moods) || [];
    var i, key;
    // 마음 순서는 설정(config.entry.moods: 설렘·감동·여운·평온·위로) 순 — 동률 표기도 이 순서로
    for (i = 0; i < moods.length; i++) {
      key = moods[i] && moods[i].key;
      if (key && !counts.hasOwnProperty(key)) { order.push(key); counts[key] = 0; }
    }
    for (i = 0; i < list.length; i++) {
      key = list[i] && list[i].mood;
      if (key == null || key === '') continue;
      if (!counts.hasOwnProperty(key)) { order.push(key); counts[key] = 0; }
      counts[key] += 1;
    }
    var top = 0, second = 0;
    for (i = 0; i < order.length; i++) {
      if (counts[order[i]] > top) top = counts[order[i]];
    }
    for (i = 0; i < order.length; i++) {
      var c = counts[order[i]];
      if (c < top && c > second) second = c;
    }
    goldMoods = [];
    silverMoods = [];
    if (top > 0) {
      for (i = 0; i < order.length; i++) if (counts[order[i]] === top) goldMoods.push(order[i]);
    }
    if (second > 0) {
      for (i = 0; i < order.length; i++) if (counts[order[i]] === second) silverMoods.push(order[i]);
    }
  }

  function moodRank(mood) {
    if (goldMoods.indexOf(mood) >= 0) return 1;
    if (silverMoods.indexOf(mood) >= 0) return 2;
    return 0;
  }

  // 인라인 SVG 왕관 — 이모지 폰트에 기대지 않고 구형 TV Chromium에서도 똑같이 그려집니다.
  // rank 1 = 금관(#ffd24a 계열), rank 2 = 은관(#dfe4ee·#c3ccda 계열). 같은 모양, 다른 색·크기.
  function crownMarkup(rank, gid) {
    var gold = rank === 1;
    var hi = gold ? '#fff3b0' : '#ffffff';
    var mid = gold ? '#ffd24a' : '#dfe4ee';
    var lo = gold ? '#f2a51f' : '#aeb8c9';
    var band = gold ? '#ffb92e' : '#c3ccda';
    var dark = gold ? '#7a4a00' : '#4a5265';
    var pearl = gold ? '#fff6c9' : '#f5f8fd';
    var gem = gold ? '#ff6f91' : '#7f9bd8';
    return '<svg viewBox="0 0 40 32" aria-hidden="true" focusable="false">' +
      '<defs><linearGradient id="' + gid + '" x1="0" y1="0" x2="0" y2="1">' +
        '<stop offset="0" stop-color="' + hi + '"/><stop offset=".55" stop-color="' + mid + '"/><stop offset="1" stop-color="' + lo + '"/>' +
      '</linearGradient></defs>' +
      '<path d="M6 24 L3.5 10.5 L13.5 17.5 L20 4.5 L26.5 17.5 L36.5 10.5 L34 24 Z" fill="url(#' + gid + ')" stroke="' + dark + '" stroke-width="2.2" stroke-linejoin="round"/>' +
      '<rect x="5.5" y="22.5" width="29" height="7" rx="3.5" fill="' + band + '" stroke="' + dark + '" stroke-width="2.2"/>' +
      '<circle cx="20" cy="26" r="2.1" fill="' + gem + '"/>' +
      '<circle cx="12" cy="26" r="1.4" fill="' + pearl + '"/>' +
      '<circle cx="28" cy="26" r="1.4" fill="' + pearl + '"/>' +
      '<circle cx="3.5" cy="10.5" r="2.9" fill="' + pearl + '" stroke="' + dark + '" stroke-width="1.8"/>' +
      '<circle cx="20" cy="4.5" r="3.1" fill="' + pearl + '" stroke="' + dark + '" stroke-width="1.8"/>' +
      '<circle cx="36.5" cy="10.5" r="2.9" fill="' + pearl + '" stroke="' + dark + '" stroke-width="1.8"/>' +
      '</svg>';
  }

  function buildCrown(rank) {
    var gold = rank === 1;
    var crown = make('span', 'mood-crown ' + (gold ? 'is-gold' : 'is-silver'));
    crown.setAttribute('data-rank', String(rank));
    crown.setAttribute('role', 'img');
    crown.setAttribute('aria-label', gold ? '지금 가장 많은 마음 왕관 (1위)' : '두 번째로 많은 마음 왕관 (2위)');
    crownSeq += 1;
    crown.innerHTML = crownMarkup(rank, 'mood-crown-grad-' + crownSeq);
    return crown;
  }

  function renderLeader() {
    if (!leaderEl) return;
    leaderEl.textContent = '';
    if (!goldMoods.length) { leaderEl.hidden = true; return; }
    leaderEl.hidden = false;
    leaderEl.appendChild(make('span', 'd-leader-label', '지금 가장 많은 마음'));
    var moods = make('span', 'd-leader-moods');
    for (var i = 0; i < goldMoods.length; i++) {
      moods.appendChild(document.createTextNode(' · '));
      moods.appendChild(make('span', 'd-leader-mood', goldMoods[i]));
    }
    leaderEl.appendChild(moods);
  }

  function buildCard(entry) {
    var card = document.createElement('article');
    card.className = 'note-card d-card' + (newIds[entry.id] ? ' is-new' : '');
    var moodColor = store.moodColor(entry.mood);
    card.style.setProperty('--mood', moodColor);
    // 카드 뒤 마음 색 은은한 글로우(display.css .d-card box-shadow) — rgba로 넘겨 구형 브라우저 안전
    // 2026-12-30: TV 스크롤 끊김을 덜려고 큰 52px 번짐 레이어를 빼고 작은 한 겹(18px 1px)만 남겼습니다.
    // 한 겹만 남기면 시인성이 떨어져 α는 0.24 → 0.36으로 조정(전체 번짐은 이전보다 작거나 같음, CSS 주석 참고).
    card.style.setProperty('--mood-glow', hexToRgba(moodColor, 0.36));
    card.setAttribute('data-id', entry.id);
    // 왼쪽: 마음 배지(원). 오른쪽 한 열: 닉네임 위, 감상 글 아래.
    // 카드 높이는 내용(배지 96px / 오른쪽 글줄)만큼만 자동으로 늘고 줄어든다.
    // 1·2등 마음 카드에는 배지 꼭대기 위에 작은 왕관(금·은)을 얹는다.
    var pill = make('span', 'mood-pill', entry.mood);
    var rank = moodRank(entry.mood);
    if (rank) pill.appendChild(buildCrown(rank));
    card.appendChild(pill);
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
    // 연결이 끊겼을 때만 맨 아래에 경고 한 줄을 띄웁니다. (평상시 모드·키 안내 줄은 없음)
    modeBadge.textContent = '인터넷 연결 끊김' + reason;
    modeBadge.classList.add('is-offline');
    stage.classList.add('is-offline');
  }

  function showOnline() {
    liveBadge.classList.remove('is-offline');
    if (liveBadge.textContent !== 'LIVE') {
      liveBadge.textContent = '';
      liveBadge.appendChild(make('i', 'live-dot'));
      liveBadge.appendChild(document.createTextNode('LIVE'));
    }
    modeBadge.classList.remove('is-offline');
    modeBadge.textContent = '';
    stage.classList.remove('is-offline');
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

      computeLeaders(list);
      renderLeader();
      var leadKey = goldMoods.join(',') + '|' + silverMoods.join(',');
      var leadChanged = leadKey !== lastLeadKey;
      lastLeadKey = leadKey;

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
        } else if (changed || leadChanged) {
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

  /* ── 모니터 설정 (관리자 화면 → RTDB settings/wall · 2026-12-30) ────────
     maxVisibleRecent (1~100) → MAX_RECENT. 바뀌면 refresh()가 목록을 새 개수로 다시 잘라
       rebuild 합니다. rebuild는 offset(스크롤 위치)을 그대로 두므로 보던 자리가 유지됩니다.
     scrollSpeedStep (1~10) → SPEED = 표로 환산한 px/초(1단계 30 · 5단계 84 · 10단계 150).
       이 값은 다음 프레임부터 바로 쓰이므로 rebuild 없이 SPEED 변수만 바꿉니다.
     설정이 없거나(기본값) 읽을 수 없으면 config.js의 wall.maxVisibleRecent / scrollSpeedPxPerSec를 씁니다. */

  var settingsReady = false;
  var settingsTimer = null;

  function clampRecent(v) {
    var n = parseInt(v, 10);
    if (!isFinite(n)) n = Number(wcfg.maxVisibleRecent) || 50;
    if (n < 1) n = 1;
    if (n > 100) n = 100;
    return n;
  }

  function applySettings(s, trigger) {
    if (!s) return;
    if (s.scrollSpeedStep != null && store && typeof store.speedPxForStep === 'function') {
      var px = store.speedPxForStep(s.scrollSpeedStep);
      if (px) SPEED = px;
    }
    var nextMax = clampRecent(s.maxVisibleRecent != null ? s.maxVisibleRecent : (Number(wcfg.maxVisibleRecent) || 50));
    if (nextMax !== MAX_RECENT) {
      MAX_RECENT = nextMax;
      if (trigger && settingsReady) refresh();
    }
  }

  function pullSettings(trigger) {
    if (!store || typeof store.getSettings !== 'function') return Promise.resolve();
    return store.getSettings().then(function (s) { applySettings(s, trigger); }).catch(function () {
      /* 설정 읽기 실패(Firebase 규칙 미게시 등) → config 기본값 유지, 화면은 그대로 흘러갑니다 */
    });
  }

  function scheduleSettings() {
    if (settingsTimer) clearTimeout(settingsTimer);
    settingsTimer = window.setTimeout(function () { settingsTimer = null; pullSettings(true); }, 200);
  }

  /* ── 시작 ───────────────────────────────────────────────────────── */

  if (store) {
    store.init().then(function () {
      store.subscribe(scheduleRefresh);
      if (typeof store.subscribeSettings === 'function') store.subscribeSettings(scheduleSettings);
      // 첫 화면을 그리기 전에 설정을 한 번 읽어 MAX_RECENT/SPEED를 맞춥니다.
      return pullSettings(false).then(function () { return refresh(); }).then(function () { settingsReady = true; });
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
