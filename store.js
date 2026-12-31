/*!
 * 작은미술관 감상일기 — 저장소 추상화 (store.js)
 *
 * 같은 API로 세 가지 저장소를 씁니다. (config.js의 mode 로 선택)
 *   local    : localStorage + BroadcastChannel — 서버 없이 같은 브라우저 탭끼리 실시간 동기화
 *   firebase : Firebase Realtime Database (REST + EventSource 실시간 스트림, SDK 불필요)
 *   supabase : Supabase REST (3초 폴링 + 가능하면 supabase-js 실시간 구독)
 *
 * 데이터 모양(Entry)
 *   { id, text, mood, nickname, hidden, vip, createdAt(ISO) }
 *   vip: 관리자가 VIP로 지정한 글 — 모니터가 돌리는 개수(최근 N개) 안에 늘 포함된다. (2026-12-30 밤)
 */
(function (global) {
  'use strict';

  var STORAGE_KEY = 'anseong-guestbook:v1:entries';
  var CHANNEL_NAME = 'anseong-guestbook:v1';
  var SETTINGS_KEY = 'anseong-guestbook:v1:settings';
  var TAB_ID = 'tab-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);

  /* 예약 키(2026-12-30) — id가 '__'로 시작하는 기록은 방명록이 아닙니다.
     지금은 모니터 설정(__settings) 하나만 씁니다. Firebase 라이브 규칙은 entries 아래만
     읽고 쓰기를 허용하므로(규칙을 다시 게시하지 않아도 되도록) 설정도 entries/__settings에
     방명록 검증을 통과하는 모양(text 120자 이내·nickname 12자 이내·mood 5종 중 하나)으로
     저장합니다. text 안에 JSON 문자열 {maxVisibleRecent, scrollSpeedStep}을 넣습니다.
     이 접두사가 붙은 기록은 목록·개수·CSV·모니터·알림 어디에도 방명록으로 나오지 않으며
     (store.list에서 한 곳에 걸러 냄) 숨김·삭제로 바꿀 수 없습니다. */
  var RESERVED_ID_PREFIX = '__';
  var SETTINGS_ENTRY_ID = '__settings';
  var SETTINGS_ENTRY_NICKNAME = '설정';
  var SETTINGS_ENTRY_MOOD = '평온';

  /* 모니터 설정(2026-12-30) — 관리자 화면에서 바꾸는 값. Firebase 모드에서는 RTDB의
     entries/__settings (방명록 모양의 예약 키, text에 JSON)에 저장하고, 로컬(미리보기) 모드에서는
     이 브라우저의 localStorage에만 저장합니다(다른 기기·실제 모니터에는 반영되지 않음).
     scrollSpeedStep 은 1~10단계 정수, px/초 환산은 아래 표(1단계 30 · 5단계 84 · 10단계 150). */
  var SPEED_STEP_PX = [30, 44, 57, 71, 84, 98, 111, 125, 138, 150];

  var listeners = [];
  var settingsListeners = [];
  var adapter = null;
  var currentMode = 'local';
  var watchStarted = false;
  var settingsWatchStarted = false;
  var initPromise = null;

  var store = {};

  /* 2027-01-01 추가 — 관리자 화면이 구글 로그인(ID 토큰)을 Firebase 요청에 실어 보냅니다.
     방문자·모니터 화면은 이 공급자가 없어서 예전처럼 토큰 없이 요청합니다. */
  var authTokenProvider = null;
  store.setAuthTokenProvider = function (fn) {
    authTokenProvider = typeof fn === 'function' ? fn : null;
  };

  /* ───────────────────────── 공용 도우미 ───────────────────────── */

  function getConfig() {
    return global.GUESTBOOK_CONFIG || {};
  }

  function entryConfig() {
    var c = getConfig().entry || {};
    return {
      maxLength: c.maxLength || 120,
      nicknameMaxLength: c.nicknameMaxLength || 12,
      defaultNickname: c.defaultNickname || '익명',
      moods: c.moods && c.moods.length ? c.moods : [
        { key: '설렘', color: '#ffaacd' }, { key: '감동', color: '#ffd082' },
        { key: '여운', color: '#bca5ff' }, { key: '평온', color: '#8cd6ff' },
        { key: '위로', color: '#a7e0be' }
      ],
      bannedWords: c.bannedWords || [],
      blockLinks: c.blockLinks !== false
    };
  }

  function makeId() {
    return 'g' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function isReservedId(id) {
    return String(id == null ? '' : id).indexOf(RESERVED_ID_PREFIX) === 0;
  }

  function isReservedEntry(entry) {
    return !entry || isReservedId(entry.id);
  }

  /* settings 객체 → entries/__settings.text 에 넣을 JSON 문자열.
     라이브 규칙의 text 길이 제한(120자) 안에 넉넉히 들어갑니다(두 값 모두 최대여도 44자). */
  function encodeSettingsText(s) {
    var out = {};
    var n = toIntInRange(s && s.maxVisibleRecent, 1, 100);
    var st = toIntInRange(s && s.scrollSpeedStep, 1, 10);
    if (n !== null) out.maxVisibleRecent = n;
    if (st !== null) out.scrollSpeedStep = st;
    return JSON.stringify(out);
  }

  function decodeSettingsText(text) {
    if (typeof text !== 'string') return {};
    try {
      var o = JSON.parse(text);
      return (o && typeof o === 'object') ? o : {};
    } catch (e) { return {}; }
  }

  function normalizeText(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  function normalizeEntry(raw) {
    raw = raw || {};
    var ec = entryConfig();
    var moods = ec.moods.map(function (m) { return m.key; });
    var text = normalizeText(raw.text);
    var mood = moods.indexOf(raw.mood) >= 0 ? raw.mood : moods[0];
    var nickname = normalizeText(raw.nickname) || ec.defaultNickname;
    if (nickname.length > ec.nicknameMaxLength) nickname = nickname.slice(0, ec.nicknameMaxLength);
    var created = raw.createdAt || raw.created_at || new Date().toISOString();
    var d = new Date(created);
    if (isNaN(d.getTime())) d = new Date();
    return {
      id: raw.id != null && raw.id !== '' ? String(raw.id) : makeId(),
      text: text,
      mood: mood,
      nickname: nickname,
      hidden: raw.hidden === true || raw.hidden === 'true',
      vip: raw.vip === true || raw.vip === 'true',
      createdAt: d.toISOString()
    };
  }

  function sortEntries(list) {
    return list.sort(function (a, b) {
      if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
      return a.id < b.id ? 1 : (a.id > b.id ? -1 : 0);
    });
  }

  function notify() {
    listeners.slice().forEach(function (cb) {
      try { cb(); } catch (e) { if (global.console) console.error(e); }
    });
  }

  function ensureWatching() {
    if (watchStarted) return;
    watchStarted = true;
    if (adapter && typeof adapter.startWatching === 'function') adapter.startWatching();
  }

  function notifySettings() {
    settingsListeners.slice().forEach(function (cb) {
      try { cb(); } catch (e) { if (global.console) console.error(e); }
    });
  }

  function ensureSettingsWatching() {
    if (settingsWatchStarted) return;
    settingsWatchStarted = true;
    if (adapter && typeof adapter.startSettingsWatching === 'function') adapter.startSettingsWatching();
  }

  function toIntInRange(value, lo, hi) {
    if (value === null || value === undefined || typeof value === 'boolean') return null;
    var s = String(value).trim();
    if (!/^[0-9]+$/.test(s)) return null;
    var n = parseInt(s, 10);
    if (!isFinite(n) || n < lo || n > hi) return null;
    return n;
  }

  function normalizeSettings(raw) {
    raw = raw || {};
    return {
      maxVisibleRecent: toIntInRange(raw.maxVisibleRecent, 1, 100),
      scrollSpeedStep: toIntInRange(raw.scrollSpeedStep, 1, 10)
    };
  }

  /* ───────────────────────── 입력 검사 ───────────────────────── */

  var LINK_RE = /https?:\/\/|www\.|[a-z0-9-]+\.(?:com|net|org|kr|co|io|me|ly|gl|gg|app|dev|link|shop|store)\b|t\.me|bit\.ly|@[a-z0-9_.]{2,}/i;

  function findBanned(text) {
    var words = entryConfig().bannedWords;
    // '시발점', '시발역' 같은 정상 단어는 통과시킨다.
    var compact = String(text).toLowerCase().replace(/\s+/g, '').replace(/시발점|시발역|시발지|시발부/g, '');
    for (var i = 0; i < words.length; i++) {
      var w = String(words[i]).toLowerCase().replace(/\s+/g, '');
      if (w && compact.indexOf(w) >= 0) return words[i];
    }
    return null;
  }

  function validateEntry(input) {
    input = input || {};
    var ec = entryConfig();
    var text = normalizeText(input.text);
    if (!text) return { ok: false, field: 'text', message: '한 줄 감상을 적어 주세요.' };
    if (text.length > ec.maxLength) {
      return { ok: false, field: 'text', message: '감상일기는 ' + ec.maxLength + '자까지 남길 수 있어요.' };
    }
    if (ec.blockLinks && LINK_RE.test(text)) {
      return { ok: false, field: 'text', message: '링크(인터넷 주소)나 아이디는 남길 수 없어요.' };
    }
    if (findBanned(text)) {
      return { ok: false, field: 'text', message: '조금 더 순한 표현으로 다시 적어 주세요.' };
    }
    var nickname = normalizeText(input.nickname) || ec.defaultNickname;
    if (nickname.length > ec.nicknameMaxLength) {
      return { ok: false, field: 'nickname', message: '닉네임은 ' + ec.nicknameMaxLength + '자까지 쓸 수 있어요.' };
    }
    if (ec.blockLinks && LINK_RE.test(nickname)) {
      return { ok: false, field: 'nickname', message: '닉네임에는 링크나 아이디를 넣을 수 없어요.' };
    }
    if (findBanned(nickname)) {
      return { ok: false, field: 'nickname', message: '닉네임에 쓸 수 없는 표현이 있어요.' };
    }
    var moodKeys = ec.moods.map(function (m) { return m.key; });
    if (!input.mood || moodKeys.indexOf(input.mood) < 0) {
      return { ok: false, field: 'mood', message: '마음에 남은 느낌을 하나 골라 주세요.' };
    }
    return { ok: true, value: { text: text, nickname: nickname, mood: input.mood } };
  }

  /* ───────────────────────── 샘플 데이터 ───────────────────────── */

  var SAMPLES = [
    ['마지막 작품 앞에서 한참 서 있었어요. 흙냄새가 아직도 남아 있어요.', '지나가는 사람', '여운'],
    ['아이와 함께 왔는데, 아이가 더 오래 봤어요.', '꽃다발', '감동'],
    ['흙의 냄새가 이렇게 좋은 줄 몰랐어요.', '말린 은행잎', '설렘'],
    ['지친 하루를 잠시 내려놓고 왔는데, 마음이 한결 따뜻해졌어요.', '작은 위로', '위로'],
    ['조용히 앉아 한참 있었어요. 마음이 차분해졌어요.', '익명', '평온'],
    ['올해 마지막 전시가 이거라서 다행이에요.', '하루', '설렘'],
    ['손때 묻은 그릇에서 오래된 시간이 느껴졌어요.', '그림 보는 사람', '여운'],
    ['공예가의 삶이 고스란히 담긴 작품들이 따뜻하게 느껴졌어요.', '공방 친구', '감동'],
    ['물레 위에서 도는 흙을 보니 시간이 멈춘 것 같았어요.', '느린 오후', '평온'],
    ['실 한 올 한 올에 마음이 차분히 놓여요.', '실타래', '여운'],
    ['우리 엄마가 아끼던 놋그릇이 생각났어요.', '딸', '감동'],
    ['손끝에서 전해지는 온기가 마음까지 데워 주네요.', '겨울 손난로', '위로'],
    ['나도 뭔가 만들고 싶어졌어요. 내일 당장 공방을 찾을 거예요!', '새벽', '설렘'],
    ['작은 전시인데 마음은 꽤 오래 머물다 갑니다.', '모퉁이', '여운'],
    ['빛이 드는 창가에 놓인 그릇들이 참 고왔어요.', '빛', '설렘'],
    ['천천히 걷는 마음으로 봤어요. 좋은 저녁이었습니다.', '익명', '평온'],
    ['손끝이 닿은 자리마다 이야기가 있네요.', '손', '감동'],
    ['다음에는 엄마랑 꼭 같이 오고 싶어요.', '작은 손', '설렘'],
    ['두 번째 오는데도 또 새롭게 보이는 작품이 있어요.', '단골', '설렘'],
    ['오늘 하루가 힘들었는데, 이 그릇 하나로 괜찮아졌어요.', '괜찮아', '위로'],
    ['머리로 그린 그림이 아니라 손으로 만져 낸 시간이라 더 좋았어요.', '시간', '평온']
  ];
  var SAMPLE_MINUTES_AGO = [3, 17, 36, 46, 58, 83, 115, 152, 198, 247, 305, 338, 372, 448, 530, 625, 735, 860, 1010, 1090, 1180];

  function buildSampleEntries() {
    var now = Date.now();
    return SAMPLES.map(function (s, i) {
      var mins = SAMPLE_MINUTES_AGO[i % SAMPLE_MINUTES_AGO.length];
      var when = new Date(now - mins * 60000 - i * 1000);
      return normalizeEntry({
        id: makeId() + '-' + i.toString(36),
        text: s[0], nickname: s[1], mood: s[2],
        hidden: false, createdAt: when.toISOString()
      });
    });
  }

  /* ───────────────────────── 로컬 어댑터 ───────────────────────── */

  function createLocalAdapter() {
    var channel = null;
    try {
      if (typeof global.BroadcastChannel !== 'undefined') channel = new global.BroadcastChannel(CHANNEL_NAME);
    } catch (e) { channel = null; }

    var cache = null;
    var lastRaw = null;
    var lastSettingsRaw = null;
    var pollTimer = null;
    var storageHandler = null;

    function readRaw() {
      try { return global.localStorage.getItem(STORAGE_KEY); } catch (e) { return null; }
    }

    function readSettingsRaw() {
      try { return global.localStorage.getItem(SETTINGS_KEY); } catch (e) { return null; }
    }

    function parseSettingsRaw(raw) {
      if (raw == null) return {};
      try { var o = JSON.parse(raw); return (o && typeof o === 'object') ? o : {}; } catch (e) { return {}; }
    }

    function parseRaw(raw) {
      if (raw == null) return [];
      try {
        var arr = JSON.parse(raw);
        return Array.isArray(arr) ? arr.map(normalizeEntry).filter(function (e) { return !isReservedEntry(e); }) : [];
      } catch (e) { return []; }
    }

    function readCache() {
      var raw = readRaw();
      if (raw !== null && raw !== lastRaw) {
        lastRaw = raw;
        cache = parseRaw(raw);
      }
      if (cache === null) cache = [];
      return cache.slice();
    }

    function persist(entries, reason) {
      var norm = sortEntries(entries.map(normalizeEntry));
      cache = norm;
      var raw = JSON.stringify(norm);
      try {
        global.localStorage.setItem(STORAGE_KEY, raw);
        lastRaw = raw;
      } catch (e) { /* 저장 공간을 못 쓰면 탭끼리 채널 전송으로만 동기화 */ }
      if (channel) {
        try {
          channel.postMessage({ type: 'entries-changed', reason: reason || 'write', source: TAB_ID, entries: norm });
        } catch (e) { /* ignore */ }
      }
      notify();
    }

    function boot() {
      var raw = readRaw();
      if (raw === null) {
        if (getConfig().seedSampleInLocalMode !== false) {
          var samples = buildSampleEntries();
          cache = samples;
          try { global.localStorage.setItem(STORAGE_KEY, JSON.stringify(samples)); lastRaw = JSON.stringify(samples); } catch (e) { lastRaw = null; }
        } else {
          cache = [];
          try { global.localStorage.setItem(STORAGE_KEY, '[]'); lastRaw = '[]'; } catch (e) { lastRaw = null; }
        }
      } else {
        lastRaw = raw;
        cache = parseRaw(raw);
      }

      lastSettingsRaw = readSettingsRaw();

      if (channel && typeof channel.addEventListener === 'function') {
        channel.addEventListener('message', function (ev) {
          var d = ev && ev.data;
          if (!d || d.source === TAB_ID) return;
          if (d.type === 'settings-changed') { lastSettingsRaw = null; notifySettings(); return; }
          if (d.type !== 'entries-changed') return;
          if (Array.isArray(d.entries)) cache = d.entries.map(normalizeEntry);
          var r = readRaw();
          if (r !== null) {
            if (r !== lastRaw) cache = parseRaw(r);
            lastRaw = r;
          }
          notify();
        });
      }

      storageHandler = function (ev) {
        if (ev && ev.key !== null && ev.key !== STORAGE_KEY && ev.key !== SETTINGS_KEY) return;
        if (!ev || ev.key === null || ev.key === SETTINGS_KEY) {
          var sr = readSettingsRaw();
          if (sr !== lastSettingsRaw) { lastSettingsRaw = sr; notifySettings(); }
        }
        if (ev && ev.key === SETTINGS_KEY) return;
        var r = readRaw();
        if (r === lastRaw) return;
        lastRaw = r;
        cache = parseRaw(r);
        notify();
      };
      global.addEventListener('storage', storageHandler);

      // BroadcastChannel / storage 이벤트가 막히는 환경(일부 file:// 등)을 위한 조용한 폴링
      pollTimer = global.setInterval(function () {
        var sr = readSettingsRaw();
        if (sr !== lastSettingsRaw) { lastSettingsRaw = sr; notifySettings(); }
        var r = readRaw();
        if (r === null || r === lastRaw) return;
        lastRaw = r;
        cache = parseRaw(r);
        notify();
      }, 1500);
    }

    return {
      boot: boot,
      list: function () { return Promise.resolve(readCache()); },
      add: function (entry) {
        var cur = readCache();
        cur.push(entry);
        persist(cur, 'add');
        return Promise.resolve(entry);
      },
      setHidden: function (id, hidden) {
        var cur = readCache().map(function (e) { return e.id === id ? Object.assign({}, e, { hidden: !!hidden }) : e; });
        persist(cur, 'hide');
        return Promise.resolve();
      },
      setVip: function (id, vip) {
        var cur = readCache().map(function (e) { return e.id === id ? Object.assign({}, e, { vip: !!vip }) : e; });
        persist(cur, 'vip');
        return Promise.resolve();
      },
      remove: function (id) {
        persist(readCache().filter(function (e) { return e.id !== id; }), 'remove');
        return Promise.resolve();
      },
      clearAll: function () {
        persist([], 'clear');
        return Promise.resolve();
      },
      seedSample: function (entries, opts) {
        var cur = (opts && opts.append) ? readCache() : [];
        persist(cur.concat(entries), 'seed');
        return Promise.resolve(entries.length);
      },
      getSettings: function () {
        return Promise.resolve(normalizeSettings(parseSettingsRaw(readSettingsRaw())));
      },
      saveSettings: function (patch) {
        var cur = parseSettingsRaw(readSettingsRaw());
        var p = patch || {};
        if (p.maxVisibleRecent !== undefined) cur.maxVisibleRecent = p.maxVisibleRecent;
        if (p.scrollSpeedStep !== undefined) cur.scrollSpeedStep = p.scrollSpeedStep;
        var raw = JSON.stringify(cur);
        try { global.localStorage.setItem(SETTINGS_KEY, raw); } catch (e) { /* ignore */ }
        lastSettingsRaw = raw;
        if (channel) {
          try { channel.postMessage({ type: 'settings-changed', source: TAB_ID, settings: cur }); } catch (e2) { /* ignore */ }
        }
        notifySettings();
        return Promise.resolve(normalizeSettings(cur));
      }
    };
  }

  /* ───────────────────────── Supabase 어댑터 ───────────────────────── */

  function createSupabaseAdapter(cfg) {
    cfg = cfg || {};
    var base = String(cfg.url || '').replace(/\/+$/, '');
    var anonKey = String(cfg.anonKey || '');
    var table = cfg.table || 'entries';
    if (!base || !anonKey) throw new Error('config.js의 supabase.url / supabase.anonKey를 채워 주세요.');
    var lastSig = null;
    var pollTimer = null;
    var started = false;

    function request(path, opts) {
      opts = opts || {};
      var headers = {
        'apikey': anonKey,
        'Authorization': 'Bearer ' + anonKey,
        'Content-Type': 'application/json'
      };
      if (opts.prefer) headers['Prefer'] = opts.prefer;
      return global.fetch(base + '/rest/v1/' + table + path, {
        method: opts.method || 'GET',
        headers: headers,
        body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
      }).then(function (res) {
        return res.text().then(function (txt) {
          if (!res.ok) throw new Error('Supabase ' + res.status + ' ' + String(txt || '').slice(0, 200));
          if (!txt) return null;
          try { return JSON.parse(txt); } catch (e) { return null; }
        });
      });
    }

    function fromRow(r) {
      return normalizeEntry({
        id: r.id, text: r.text, mood: r.mood, nickname: r.nickname,
        hidden: r.hidden, createdAt: r.created_at || r.createdAt
      });
    }

    function signature(list) {
      return list.map(function (e) { return e.id + (e.hidden ? 'h' : 'v'); }).join(',');
    }

    function check() {
      return api.list().then(function (list) {
        var sig = signature(list);
        if (lastSig === null) { lastSig = sig; return; }
        if (sig !== lastSig) { lastSig = sig; notify(); }
      }).catch(function () { /* 일시적인 네트워크 오류는 다음 차례에 다시 확인 */ });
    }

    var api = {
      list: function () {
        return request('?select=*&order=created_at.desc&limit=1000').then(function (rows) {
          return (rows || []).map(fromRow);
        });
      },
      add: function (entry) {
        return request('', {
          method: 'POST',
          prefer: 'return=representation',
          body: { text: entry.text, mood: entry.mood, nickname: entry.nickname, hidden: false }
        }).then(function (rows) {
          var row = Array.isArray(rows) ? rows[0] : rows;
          return row ? fromRow(row) : normalizeEntry(entry);
        });
      },
      setHidden: function (id, hidden) {
        return request('?id=eq.' + encodeURIComponent(id), {
          method: 'PATCH', prefer: 'return=minimal', body: { hidden: !!hidden }
        });
      },
      setVip: function () {
        return Promise.reject(new Error('VIP 지정은 Firebase 모드에서만 지원해요.'));
      },
      remove: function (id) {
        return request('?id=eq.' + encodeURIComponent(id), { method: 'DELETE', prefer: 'return=minimal' });
      },
      clearAll: function () {
        return request('?id=not.is.null', { method: 'DELETE', prefer: 'return=minimal' });
      },
      seedSample: function (entries) {
        return Promise.all(entries.map(function (e) { return api.add(e); })).then(function () { return entries.length; });
      },
      // Supabase 모드에서는 모니터 설정을 지원하지 않습니다 — 읽기는 빈 값, 저장은 안내 오류
      getSettings: function () { return Promise.resolve({}); },
      saveSettings: function () { return Promise.reject(new Error('모니터 설정 저장은 Firebase 모드에서만 지원해요.')); },
      startWatching: function () {
        if (started) return;
        started = true;
        api.list().then(function (list) { lastSig = signature(list); }).catch(function () {});
        pollTimer = global.setInterval(check, 3000);

        // supabase-js 실시간 구독 (인터넷이 되면 자동 시도, 실패해도 3초 폴링은 계속 동작)
        if (cfg.realtime !== false) {
          try {
            global.import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm').then(function (mod) {
              if (!mod || typeof mod.createClient !== 'function') return;
              var client = mod.createClient(base, anonKey);
              client.channel('anseong-guestbook-changes')
                .on('postgres_changes', { event: '*', schema: 'public', table: table }, function () { check(); })
                .subscribe();
            }).catch(function () { /* 폴링만 사용 */ });
          } catch (e) { /* 폴링만 사용 */ }
        }
      }
    };
    return api;
  }

  /* ───────────────────────── Firebase Realtime DB 어댑터 ───────────────────────── */

  function createFirebaseAdapter(cfg) {
    cfg = cfg || {};
    var base = String(cfg.databaseURL || '').replace(/\/+$/, '');
    if (!base) throw new Error('config.js의 firebase.databaseURL을 채워 주세요.');
    var endpoint = base + '/entries';
    // 모니터 설정은 규칙상 쓰기가 열린 entries 아래의 예약 키(__settings)에 방명록 모양으로 저장합니다.
    var settingsEntryPath = endpoint + '/' + SETTINGS_ENTRY_ID;
    var lastSig = null;
    var started = false;
    var source = null;
    var pollTimer = null;
    var settingsStarted = false;
    var settingsSource = null;
    var settingsPoll = null;

    function request(url, opts) {
      opts = opts || {};
      var tokenP = Promise.resolve(null);
      if (authTokenProvider) {
        try { tokenP = Promise.resolve(authTokenProvider()).catch(function () { return null; }); }
        catch (e) { tokenP = Promise.resolve(null); }
      }
      return tokenP.then(function (tok) {
        var full = url;
        if (tok) full += (url.indexOf('?') >= 0 ? '&' : '?') + 'auth=' + encodeURIComponent(tok);
        return global.fetch(full, {
          method: opts.method || 'GET',
          headers: opts.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
        });
      }).then(function (res) {
        return res.text().then(function (txt) {
          if (!res.ok) throw new Error('Firebase ' + res.status + ' ' + String(txt || '').slice(0, 200));
          if (!txt || txt === 'null') return null;
          try { return JSON.parse(txt); } catch (e) { return null; }
        });
      });
    }

    function parseMap(map) {
      var out = [];
      if (map && typeof map === 'object') {
        Object.keys(map).forEach(function (key) {
          if (isReservedId(key)) return; // __settings 같은 예약 키는 방명록이 아님
          var v = map[key];
          if (v && typeof v === 'object') {
            out.push(normalizeEntry({
              id: key, text: v.text, mood: v.mood, nickname: v.nickname,
              hidden: v.hidden, vip: v.vip, createdAt: v.createdAt || v.created_at
            }));
          }
        });
      }
      return out;
    }

    function signature(list) {
      return list.map(function (e) { return e.id + (e.hidden ? 'h' : 'v') + (e.vip ? '★' : ''); }).join(',');
    }

    function check() {
      return api.list().then(function (list) {
        var sig = signature(list);
        // 처음 연결에 실패했다가(예: 규칙 게시 전 401) 나중에 성공하면 화면에 알려 준다.
        if (lastSig === null) { lastSig = sig; notify(); return; }
        if (sig !== lastSig) { lastSig = sig; notify(); }
      }).catch(function () {});
    }

    var api = {
      list: function () {
        return request(endpoint + '.json').then(parseMap);
      },
      add: function (entry) {
        var body = {
          text: entry.text, mood: entry.mood, nickname: entry.nickname,
          hidden: false, createdAt: entry.createdAt
        };
        return request(endpoint + '/' + encodeURIComponent(entry.id) + '.json', { method: 'PUT', body: body })
          .then(function () { return normalizeEntry(entry); });
      },
      setHidden: function (id, hidden) {
        return request(endpoint + '/' + encodeURIComponent(id) + '.json', { method: 'PATCH', body: { hidden: !!hidden } });
      },
      setVip: function (id, vip) {
        // PATCH 병합이라 규칙의 newData 검증(text·nickname·mood)은 기존 값 그대로 통과합니다.
        return request(endpoint + '/' + encodeURIComponent(id) + '.json', { method: 'PATCH', body: { vip: !!vip } });
      },
      remove: function (id) {
        return request(endpoint + '/' + encodeURIComponent(id) + '.json', { method: 'DELETE' });
      },
      clearAll: function () {
        // entries 루트 삭제는 규칙상 거부되므로(id별로만 쓰기 허용) 하나씩 지웁니다.
        // 예약 키(__settings)는 지우지 않고 남겨 모니터 설정을 보존합니다.
        return request(endpoint + '.json').then(function (map) {
          var keys = (map && typeof map === 'object') ? Object.keys(map).filter(function (k) { return !isReservedId(k); }) : [];
          return Promise.all(keys.map(function (k) {
            return request(endpoint + '/' + encodeURIComponent(k) + '.json', { method: 'DELETE' });
          }));
        });
      },
      seedSample: function (entries) {
        return Promise.all(entries.map(function (e) { return api.add(e); })).then(function () { return entries.length; });
      },
      // 모니터 설정: RTDB entries/__settings (방명록 모양 — text에 JSON 문자열)
      getSettings: function () {
        return request(settingsEntryPath + '.json').then(function (node) {
          if (!node || typeof node !== 'object') return {};
          return decodeSettingsText(node.text);
        });
      },
      saveSettings: function (patch) {
        // 지금 값 위에 바꾸는 값만 얹어 __settings를 통째로 다시 씁니다(PUT = 규칙의 newData 검증 통과).
        return api.getSettings().then(function (cur) {
          var next = normalizeSettings(cur);
          var p = patch || {};
          if (p.maxVisibleRecent !== undefined) next.maxVisibleRecent = p.maxVisibleRecent;
          if (p.scrollSpeedStep !== undefined) next.scrollSpeedStep = p.scrollSpeedStep;
          var body = {
            text: encodeSettingsText(next),
            nickname: SETTINGS_ENTRY_NICKNAME,
            mood: SETTINGS_ENTRY_MOOD,
            hidden: false,
            createdAt: new Date().toISOString()
          };
          return request(settingsEntryPath + '.json', { method: 'PUT', body: body }).then(function () { return next; });
        });
      },
      startSettingsWatching: function () {
        if (settingsStarted) return;
        settingsStarted = true;
        var last = null;
        function checkS() {
          api.getSettings().then(function (s) {
            var sig = JSON.stringify(s || {});
            if (last === null) { last = sig; return; }
            if (sig !== last) { last = sig; notifySettings(); }
          }).catch(function () {});
        }
        checkS();
        settingsPoll = global.setInterval(checkS, 12000);
        try {
          if (typeof global.EventSource !== 'undefined') {
            settingsSource = new global.EventSource(settingsEntryPath + '.json');
            var onSettings = function (ev) {
              if (!ev || !ev.data || String(ev.data).indexOf('keep-alive') >= 0) return;
              notifySettings();
            };
            settingsSource.addEventListener('put', onSettings);
            settingsSource.addEventListener('patch', onSettings);
          }
        } catch (e) { settingsSource = null; }
      },
      startWatching: function () {
        if (started) return;
        started = true;
        api.list().then(function (list) { lastSig = signature(list); }).catch(function () {});
        // 안전망: 12초마다 한 번 더 확인
        pollTimer = global.setInterval(check, 12000);
        // Firebase REST 스트리밍(EventSource)으로 즉시 반영
        try {
          if (typeof global.EventSource !== 'undefined') {
            source = new global.EventSource(endpoint + '.json');
            var onMessage = function (ev) {
              if (!ev || !ev.data || String(ev.data).indexOf('keep-alive') >= 0) return;
              check();
            };
            source.addEventListener('put', onMessage);
            source.addEventListener('patch', onMessage);
          }
        } catch (e) { source = null; }
      }
    };
    return api;
  }

  /* ───────────────────────── store 공개 API ───────────────────────── */

  function setup() {
    var cfg = getConfig();
    currentMode = cfg.mode || 'local';
    if (currentMode === 'firebase') {
      adapter = createFirebaseAdapter(cfg.firebase || {});
      return Promise.resolve();
    }
    if (currentMode === 'supabase') {
      adapter = createSupabaseAdapter(cfg.supabase || {});
      return Promise.resolve();
    }
    currentMode = 'local';
    adapter = createLocalAdapter();
    adapter.boot();
    return Promise.resolve();
  }

  store.init = function () {
    if (!initPromise) initPromise = Promise.resolve().then(setup);
    return initPromise;
  };

  store.getMode = function () { return currentMode; };

  store.list = function (opts) {
    var includeHidden = !opts || opts.includeHidden !== false;
    return Promise.resolve()
      .then(function () { return adapter.list(); })
      .then(function (list) {
        // 예약 키(__settings 등)는 방명록이 아니므로 모든 화면·집계·CSV가 이 목록을 씁니다.
        var out = (list || []).filter(function (e) { return e && !isReservedId(e.id); });
        out = sortEntries(out.map(normalizeEntry));
        if (!includeHidden) out = out.filter(function (e) { return !e.hidden; });
        return out;
      });
  };

  store.add = function (input) {
    return Promise.resolve().then(function () {
      var res = validateEntry(input);
      if (!res.ok) {
        var err = new Error(res.message);
        err.validation = true;
        err.field = res.field;
        throw err;
      }
      var entry = normalizeEntry({
        text: res.value.text, mood: res.value.mood, nickname: res.value.nickname,
        hidden: false, createdAt: new Date().toISOString()
      });
      return adapter.add(entry);
    });
  };

  function reservedError() {
    var err = new Error('예약된 항목은 방명록으로 바꿀 수 없어요.');
    err.reserved = true;
    return err;
  }

  store.setHidden = function (id, hidden) {
    return Promise.resolve().then(function () {
      if (isReservedId(id)) throw reservedError();
      return adapter.setHidden(String(id), !!hidden);
    });
  };

  store.setVip = function (id, vip) {
    return Promise.resolve().then(function () {
      if (isReservedId(id)) throw reservedError();
      return adapter.setVip(String(id), !!vip);
    });
  };

  store.remove = function (id) {
    return Promise.resolve().then(function () {
      if (isReservedId(id)) throw reservedError();
      return adapter.remove(String(id));
    });
  };

  store.clearAll = function () {
    return Promise.resolve().then(function () { return adapter.clearAll(); });
  };

  store.seedSample = function (opts) {
    var append = !opts || opts.append !== false;
    return Promise.resolve().then(function () {
      return adapter.seedSample(buildSampleEntries(), { append: append });
    });
  };

  store.subscribe = function (cb) {
    if (typeof cb !== 'function') return function () {};
    listeners.push(cb);
    ensureWatching();
    return function () {
      var i = listeners.indexOf(cb);
      if (i >= 0) listeners.splice(i, 1);
    };
  };

  /* ───────────────────────── 모니터 설정 (2026-12-30) ─────────────────────────
     maxVisibleRecent : 모니터에 돌릴 최근 감상일기 수 (1~100 정수)
     scrollSpeedStep  : 스크롤 속도 단계 (1~10 정수) → SPEED_STEP_PX 표로 px/초 환산
     자세한 한계·표는 store.settingsLimits / store.scrollSpeedStepPx 참고. */

  store.settingsLimits = { maxVisibleRecent: { min: 1, max: 100 }, scrollSpeedStep: { min: 1, max: 10 } };
  store.scrollSpeedStepPx = SPEED_STEP_PX.slice();

  store.speedPxForStep = function (step) {
    var n = toIntInRange(step, 1, 10);
    return n === null ? null : SPEED_STEP_PX[n - 1];
  };

  store.stepForSpeedPx = function (px) {
    var p = Number(px);
    if (!isFinite(p)) return null;
    var best = 1, diff = Infinity;
    for (var i = 0; i < SPEED_STEP_PX.length; i++) {
      var d = Math.abs(SPEED_STEP_PX[i] - p);
      if (d < diff) { diff = d; best = i + 1; }
    }
    return best;
  };

  store.getSettings = function () {
    return Promise.resolve()
      .then(function () { return adapter && typeof adapter.getSettings === 'function' ? adapter.getSettings() : null; })
      .then(normalizeSettings);
  };

  store.saveSettings = function (patch) {
    return Promise.resolve().then(function () {
      patch = patch || {};
      var out = {};
      if (patch.maxVisibleRecent !== undefined) {
        var n = toIntInRange(patch.maxVisibleRecent, 1, 100);
        if (n === null) {
          var e1 = new Error('모니터에 돌릴 글 수는 1~100 사이 정수로 넣어 주세요.');
          e1.validation = true; e1.field = 'maxVisibleRecent';
          throw e1;
        }
        out.maxVisibleRecent = n;
      }
      if (patch.scrollSpeedStep !== undefined) {
        var s = toIntInRange(patch.scrollSpeedStep, 1, 10);
        if (s === null) {
          var e2 = new Error('스크롤 속도는 1~10단계 중에서 골라 주세요.');
          e2.validation = true; e2.field = 'scrollSpeedStep';
          throw e2;
        }
        out.scrollSpeedStep = s;
      }
      if (out.maxVisibleRecent === undefined && out.scrollSpeedStep === undefined) {
        var e3 = new Error('저장할 설정 값이 없어요.');
        e3.validation = true;
        throw e3;
      }
      if (!adapter || typeof adapter.saveSettings !== 'function') {
        throw new Error('이 저장소에서는 설정을 저장할 수 없어요.');
      }
      return adapter.saveSettings(out);
    }).then(function () { notifySettings(); });
  };

  store.subscribeSettings = function (cb) {
    if (typeof cb !== 'function') return function () {};
    settingsListeners.push(cb);
    ensureSettingsWatching();
    return function () {
      var i = settingsListeners.indexOf(cb);
      if (i >= 0) settingsListeners.splice(i, 1);
    };
  };

  /* ───────────────────────── 화면용 도우미 ───────────────────────── */

  store.resolvePublicUrl = function () {
    var wall = getConfig().wall || {};
    var custom = String(wall.publicUrl || '').trim();
    if (custom) return custom;
    try {
      var u = new global.URL('index.html', global.location.href);
      if (u.protocol === 'http:' || u.protocol === 'https:') return u.href.split('#')[0].split('?')[0];
    } catch (e) { /* ignore */ }
    return 'https://example.com/anseong-guestbook/';
  };

  store.moodColor = function (mood) {
    var moods = entryConfig().moods;
    for (var i = 0; i < moods.length; i++) if (moods[i].key === mood) return moods[i].color;
    return '#bca5ff';
  };

  store.formatDateTime = function (iso) {
    var d = new Date(iso);
    if (isNaN(d.getTime())) return '';
    function p(n) { return n < 10 ? '0' + n : '' + n; }
    return d.getFullYear() + '.' + p(d.getMonth() + 1) + '.' + p(d.getDate()) + ' ' + p(d.getHours()) + ':' + p(d.getMinutes());
  };

  store.isReservedId = isReservedId;
  store.settingsEntryId = SETTINGS_ENTRY_ID;
  store.validateEntry = validateEntry;
  store.entryConfig = entryConfig;
  store.sampleCount = SAMPLES.length;

  global.GuestbookStore = store;
})(window);
