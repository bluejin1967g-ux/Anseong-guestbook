/*
 * 작은미술관 감상일기 — 설정 파일
 * 이 파일 하나만 고치면 index.html / display.html / admin.html 모두에 반영됩니다.
 */
window.GUESTBOOK_CONFIG = {
  /* ── 전시 기본 정보 ─────────────────────────────────────────── */
  exhibition: {
    label: '감상일기',
    museum: '작은미술관',
    title: '어느 날, 공예가 내 삶으로 들어왔다',
    // 전시장 모니터(세로) 제목 줄바꿈
    titleLines: ['어느 날, 공예가', '내 삶으로 들어왔다'],
    // 방문자 휴대폰 제목 줄바꿈 (포스터처럼 큰 글씨 4줄)
    titleLinesMobile: ['어느 날,', '공예가', '내 삶으로', '들어왔다'],
    subtitle: '문화도시 안성 아카이빙 특별전',
    period: '2027. 1. 9.(토) – 3. 28.(일)',
    sections: ['① 공예의 씨앗을 틔우다', '② 공예, 시민의 삶 속으로 흘러들다'],
    venues: [
      { name: '결갤러리', address: '경기 안성시 강변로 88' },
      { name: '시옷갤러리', address: '안성 공도읍 공도3로 9-4' }
    ]
  },

  /* ── 저장소 모드 ────────────────────────────────────────────── */
  // 'local'    : 서버 없이 이 브라우저 탭끼리 실시간 동기화 (시연용)
  // 'firebase' : Firebase Realtime Database — 여러 휴대폰 → 모니터 실시간 (운영)
  // 'supabase' : Supabase — REST + 실시간(가능하면) / 3초 폴링
  mode: 'firebase',

  // Firebase 운영 시: Realtime Database 주소만 넣으면 됩니다.
  // 예) 'https://anseong-guestbook-default-rtdb.firebaseio.com'
  firebase: {
    databaseURL: 'https://anseong-guestbook-default-rtdb.asia-southeast1.firebasedatabase.app'
  },

  // Supabase 운영 시: 프로젝트 주소와 anon public key 를 넣습니다.
  supabase: {
    url: '',            // 예) 'https://abcd1234.supabase.co'
    anonKey: '',        // Settings → API → anon public
    table: 'entries',
    realtime: true      // false 로 두면 실시간 라이브러리 대신 3초 폴링만 사용
  },

  /* ── 방문자 입력 규칙 ───────────────────────────────────────── */
  entry: {
    maxLength: 120,
    nicknameMaxLength: 12,
    defaultNickname: '익명',
    moods: [
      { key: '설렘', color: '#ffaacd' },
      { key: '감동', color: '#ffd082' },
      { key: '여운', color: '#bca5ff' },
      { key: '평온', color: '#8cd6ff' },
      { key: '위로', color: '#a7e0be' }
    ],
    // 비속어·금칙어 (입력에서 공백을 뺀 글자 기준으로 부분 일치 검사)
    bannedWords: [
      '씨발', '시발', '씨바', '시바', 'ㅅㅂ', 'ㅆㅂ',
      '개새끼', '새끼야', '개년', '개놈', '병신', '븅신', 'ㅂㅅ',
      '지랄', '염병', '좆', '좃', '존나', 'ㅈㄴ', '닥쳐', '꺼져',
      '엿먹', '대가리', '또라이', '틀딱', '급식충',
      '야동', '섹스', '창녀', '매춘', 'fuck', 'shit', 'bitch', 'asshole', 'porn'
    ],
    blockLinks: true // 인터넷 주소(링크)가 들어간 글은 막습니다.
  },

  /* ── 전시장 모니터 화면(display.html) ───────────────────────── */
  wall: {
    maxVisibleRecent: 50,        // 모니터에 돌릴 최근 감상일기 수 (나머지는 보관만 · 2026-12-30 30 → 50)
    scrollSpeedPxPerSec: 84,     // 위로 흘러 올라가는 속도 (px/초) — 2배 상향
    newEntryHighlightMs: 12000,  // 새 글이 도착했을 때 강조 표시하는 시간
    showModeBadge: true,         // (2026-12-30부터 사용 안 함 — 맨 아래 모드 줄은 연결 끊김 경고만 표시)
    publicUrl: 'https://is.gd/anseong'  // QR에 담을 방문자 주소(짧은 주소 → index.html로 리다이렉트). 비우면 현재 모니터 주소 기준으로 index.html 자동 사용
  },

  /* ── 관리자 페이지(admin.html) ──────────────────────────────── */
  admin: {
    pin: '',                     // 2027-01-01 대표님 요청으로 PIN 문 닫음 — 구글 로그인만 사용합니다. (값을 넣으면 PIN도 다시 열림)

    /* 2027-01-01 추가 — 구글 로그인 (Firebase Authentication · Google 공급업체)
       Firebase 콘솔에서 Google 공급업체를 켜고 승인된 도메인에
       bluejin1967g-ux.github.io 를 추가한 뒤 아래 값을 넣었습니다.
       allowedEmails 에 있는 구글 계정만 관리자 화면이 열립니다.
       (apiKey 는 Firebase 웹 앱 공개 설정값이라 공개돼 있어도 괜찮습니다.) */
    google: {
      enabled: true,
      apiKey: 'AIzaSyBOrNEOguYA3_8ONI8uG_1Bw-qb8WQogAA',
      authDomain: 'anseong-guestbook.firebaseapp.com',
      projectId: 'anseong-guestbook',
      allowedEmails: [
        'bluejin1967g@gmail.com',   // 대표님
        '225namu@gmail.com'         // 클라이언트
      ]
    }
  },

  /* ── 데모용 샘플 데이터 ─────────────────────────────────────── */
  seedSampleInLocalMode: true    // 로컬 모드에서 처음 열었을 때 샘플 감상일기를 채웁니다.
};
