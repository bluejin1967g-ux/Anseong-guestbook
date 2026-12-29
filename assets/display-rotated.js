/* 작은미술관 감상일기 — 세로로 세운 스마트 TV용 회전 모니터 (assets/display-rotated.js)
 *
 * display.html·display.css·display.js 는 손대지 않습니다. (평소 세로 모니터 화면은 그대로)
 * 이 페이지는 가로 출력만 되는 Android TV(TV 브라우저)를 물리적으로 90° 세워 쓰기 위한
 * 바깥 껍데기로, 안쪽 iframe 에 display.html (1080×1920, 배율 1)을 그대로 띄우고:
 *
 *   1) 회전 방향  기본 cw = 시계 방향 +90°  ·  ?rot=ccw 또는 R 키 = 반시계 방향 -90°
 *      - cw  : 내용이 시계 방향으로 90° 누운 모습 → TV를 반시계 방향으로 90° 세우면 바르게 보임
 *              (가로 TV의 오른쪽 가장자리가 위로 가게 세운다)
 *      - ccw : 내용이 반시계 방향으로 90° 누운 모습 → TV를 시계 방향으로 90° 세우면 바르게 보임
 *              (가로 TV의 왼쪽 가장자리가 위로 가게 세운다)
 *   2) 크기/정렬  s = min(창너비/1920, 창높이/1080) — 90° 돌린 가로 블록(1920×1080)을 꼭 맞춰
 *      가운데 놓고, 바깥 여백은 무대와 같은 색(#241a55)으로 채웁니다. 창 크기가 바뀌면 다시 계산.
 *   3) 키  Space(일시정지) · F(전체화면) · R(회전 방향) — iframe 바깥(부모)에 포커스가 있어도,
 *      iframe 안(화면 클릭 뒤)에 포커스가 있어도 똑같이 동작하게 양쪽에서 받아 넘깁니다.
 *   4) 맨 아래 모드 문구에 '· R 회전 방향 (cw)' 안내를 덧붙입니다.
 *
 * ES5 문법만 사용합니다. (구형 Android TV 브라우저 호환)
 */
(function () {
  'use strict';

  var DESIGN_W = 1080;   // display.html 세로 무대
  var DESIGN_H = 1920;
  var LOGICAL_W = 1920;  // 90° 돌린 뒤 가로 화면에서 차지하는 논리 크기
  var LOGICAL_H = 1080;

  var block = document.getElementById('rotBlock');
  var frame = document.getElementById('rotFrame');
  var direction = 'cw';
  var badgeObserver = null;
  var badgeTimer = null;

  /* ── 회전 방향 (?rot=ccw) ─────────────────────────────────────── */

  function readRotParam() {
    var m = /[?&]rot=([^&#]+)/.exec(window.location.search || '');
    var v = '';
    if (m) {
      try { v = decodeURIComponent(m[1]); } catch (e) { v = m[1]; }
    }
    // 'ccw' / '반시계' 느낌으로 들어와도 받아 주도록 ccw 로 시작하면 ccw
    v = String(v || '').toLowerCase();
    return v.indexOf('ccw') === 0 ? 'ccw' : 'cw';
  }

  function writeRotParam() {
    try {
      if (!window.history || !window.history.replaceState) return;
      var q = (window.location.search || '').replace(/^\?/, '');
      var parts = q ? q.split('&') : [];
      var kept = [];
      for (var i = 0; i < parts.length; i++) {
        if (parts[i] && !/^rot=/i.test(parts[i])) kept.push(parts[i]);
      }
      kept.push('rot=' + direction);
      var url = window.location.pathname + '?' + kept.join('&') + (window.location.hash || '');
      window.history.replaceState(null, '', url);
    } catch (e) { /* file:// 등에서 막히면 URL 유지 없이 동작만 */ }
  }

  /* ── 회전 + 화면에 꼭 맞추기 ──────────────────────────────────── */

  function computeScale() {
    var W = window.innerWidth || (document.documentElement && document.documentElement.clientWidth) || LOGICAL_W;
    var H = window.innerHeight || (document.documentElement && document.documentElement.clientHeight) || LOGICAL_H;
    var s = Math.min(W / LOGICAL_W, H / LOGICAL_H);
    if (!(s > 0) || !isFinite(s)) s = 1;
    return Math.round(s * 1000000) / 1000000; // 소수점 6자리 (style 문자열이 길어지지 않게)
  }

  function fit() {
    var s = computeScale();
    var deg = direction === 'ccw' ? -90 : 90;
    var tf = 'rotate(' + deg + 'deg) scale(' + s + ')';
    block.style.webkitTransform = tf;
    block.style.transform = tf;
  }

  function toggleDirection() {
    direction = (direction === 'cw') ? 'ccw' : 'cw';
    fit();
    writeRotParam();
    patchBadge();
  }

  /* ── 전체 화면 (F) ────────────────────────────────────────────── */

  function toggleFullscreen() {
    var doc = document;
    var el = doc.documentElement;
    var fsEl = doc.fullscreenElement || doc.webkitFullscreenElement || doc.msFullscreenElement;
    if (!fsEl) {
      var req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
      if (req) {
        try {
          var p = req.call(el);
          if (p && p['catch']) p['catch'](function () {});
        } catch (e) {}
      }
    } else {
      var exit = doc.exitFullscreen || doc.webkitExitFullscreen || doc.msExitFullscreen;
      if (exit) {
        try {
          var q = exit.call(doc);
          if (q && q['catch']) q['catch'](function () {});
        } catch (e2) {}
      }
    }
  }

  /* ── 부모 페이지의 키 → iframe(display.js)으로 Space 전달 ─────── */

  function forwardKeyToFrame(key, code) {
    var cw = null;
    try { cw = frame.contentWindow; } catch (e) { return; }
    if (!cw) return;
    var ev = null;
    try {
      var KC = cw.KeyboardEvent || window.KeyboardEvent;
      if (KC) {
        ev = new KC('keydown', { key: key, code: code, keyCode: code === 'Space' ? 32 : 0, which: code === 'Space' ? 32 : 0, bubbles: true, cancelable: true });
        if (ev.key !== key) ev = null;
      }
    } catch (e2) { ev = null; }
    if (!ev) {
      try {
        ev = cw.document.createEvent('Event');
        ev.initEvent('keydown', true, true);
        ev.key = key;
        ev.code = code;
      } catch (e3) { return; }
    }
    try { ev.__rotForwarded = true; } catch (e4) {}
    try { cw.dispatchEvent(ev); } catch (e5) {}
  }

  document.addEventListener('keydown', function (ev) {
    if (!ev) return;
    var k = ev.key;
    if (ev.code === 'Space' || k === ' ' || k === 'Spacebar' || k === 'Space') {
      ev.preventDefault();
      forwardKeyToFrame(' ', 'Space');
    } else if (k === 'f' || k === 'F') {
      ev.preventDefault();
      toggleFullscreen();
    } else if (k === 'r' || k === 'R') {
      ev.preventDefault();
      toggleDirection();
    }
  });

  /* ── iframe 안쪽 훅: 그쪽에 포커스가 있을 때의 키 + 모드 문구 ── */

  function onFrameKeydown(ev) {
    if (!ev) return;
    // 부모가 넘긴 합성 키(Space)는 display.js 의 원래 처리로 흘려보냄
    if (ev.__rotForwarded || ev.isTrusted === false) return;
    var k = ev.key;
    if (k === 'f' || k === 'F') {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      else if (ev.stopPropagation) ev.stopPropagation();
      toggleFullscreen();
    } else if (k === 'r' || k === 'R') {
      if (ev.preventDefault) ev.preventDefault();
      if (ev.stopImmediatePropagation) ev.stopImmediatePropagation();
      else if (ev.stopPropagation) ev.stopPropagation();
      toggleDirection();
    }
  }

  function getFrameDoc() {
    try {
      return frame.contentDocument || (frame.contentWindow && frame.contentWindow.document) || null;
    } catch (e) { return null; }
  }

  // display.html 의 맨 아래 문구(modeBadge)에 ' · R 회전 방향 (cw)' 를 덧붙인다.
  // display.js 가 LIVE/연결 오류/모드 변경으로 문구를 다시 써도 따라 붙는다.
  function patchBadge() {
    var cd = getFrameDoc();
    if (!cd) return;
    var badge = cd.getElementById('modeBadge');
    if (!badge) return;
    var raw = badge.textContent || '';
    var base = raw.replace(/\s*·\s*R 회전 방향\s*(\([^)]*\))?/g, '').replace(/\s+$/, '');
    var want = base + (base ? ' · ' : '') + 'R 회전 방향 (' + direction + ')';
    if (raw !== want) badge.textContent = want;
  }

  function installFrameHooks() {
    var cw = null;
    var cd = getFrameDoc();
    try { cw = frame.contentWindow; } catch (e) { return; }
    if (!cw || !cd) return;

    try {
      if (!cw.__rotHooksInstalled) {
        cw.addEventListener('keydown', onFrameKeydown, true);
        cw.__rotHooksInstalled = true;
      }
    } catch (e2) {}

    if (badgeObserver) { try { badgeObserver.disconnect(); } catch (e3) {} badgeObserver = null; }
    if (badgeTimer) { window.clearInterval(badgeTimer); badgeTimer = null; }

    patchBadge();
    var badge = cd.getElementById('modeBadge');
    if (badge && typeof MutationObserver !== 'undefined') {
      try {
        badgeObserver = new MutationObserver(function () { patchBadge(); });
        badgeObserver.observe(badge, { childList: true, characterData: true, subtree: true });
      } catch (e4) { badgeObserver = null; }
    }
    if (!badgeObserver) badgeTimer = window.setInterval(patchBadge, 500);
  }

  frame.addEventListener('load', installFrameHooks);

  /* ── 시작 ─────────────────────────────────────────────────────── */

  direction = readRotParam();
  fit();

  window.addEventListener('resize', fit);
  window.addEventListener('orientationchange', fit);
  document.addEventListener('fullscreenchange', fit);
  document.addEventListener('webkitfullscreenchange', fit);

  // 일부 TV 브라우저가 첫 레이아웃 뒤에 창 크기를 확정하는 경우 대비
  window.setTimeout(fit, 120);
  window.setTimeout(fit, 600);

  // iframe 이 이미 로드된 뒤에 이 스크립트가 도는 경우(캐시 등) 대비
  try {
    if (frame.contentDocument && frame.contentDocument.readyState === 'complete') installFrameHooks();
  } catch (e) {}
})();
