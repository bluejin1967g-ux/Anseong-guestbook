# 작은미술관 감상일기 — QR 방명록 웹앱

전시 **《어느 날, 공예가 내 삶으로 들어왔다》** (문화도시 안성 아카이빙 특별전, 2027. 1. 9.(토) – 3. 28.(일))을 위한 QR 방명록입니다.

- 관람객이 전시장 **QR 코드**를 찍어 휴대폰으로 한 줄 감상 + 느낌(설렘·감동·여운·평온·위로)을 남기면
- 전시장 **세로 모니터(1080×1920)** 에 감상일기 카드가 **위로 흘러 올라가며** 실시간으로 걸리고
- **관리자 페이지**에서 숨김·삭제·CSV 보관을 할 수 있습니다.

장소는 **결갤러리**(경기 안성시 강변로 88)와 **시옷갤러리**(안성 공도읍 공도3로 9-4) 두 곳이지만, QR·방명록·모니터는 **하나로 통합**되어 있습니다.

---

## 1. 파일 구조

```
anseong-guestbook/
├── index.html              방문자 휴대폰 화면 (QR을 찍으면 열리는 페이지)
├── display.html            전시장 세로 모니터 화면 (1080×1920)
├── display-rotated.html    세로로 세운 스마트 TV용 회전판 (가로 출력 위에서 90° 돌려 꽉 채움)
├── admin.html              관리자 화면 (PIN 잠금 · 숨김/삭제 · CSV · 샘플)
├── config.js               ★ 설정 한 곳 (전시 정보·모드·문구 규칙·속도·PIN)
├── store.js                저장소 추상화 (local / firebase / supabase)
├── qr.js                   QR 코드 SVG 그리기 (외부 CDN 없음)
├── vendor/
│   └── qrcode-generator.js QR 생성 라이브러리 (MIT, 오프라인 동작)
├── assets/
│   ├── theme.css           공통 색·질감·메모지·테이프 스타일 / 폰트 변수
│   ├── index.css · index.js
│   ├── display.css · display.js
│   ├── display-rotated.css · display-rotated.js  (회전판 바깥 껍데기 — display.html을 iframe으로 그대로 씀)
│   ├── admin.css · admin.js
│   ├── brand.js            로고 파일을 자동으로 인식해 적용 (폰트는 theme.css의 @font-face)
│   ├── fonts/
│   │   ├── KBLJump-Regular.woff2       KBL 점프체 R (400) · 감상일기·본문
│   │   ├── KBLJump-Bold.woff2          KBL 점프체 B (700) · 버튼·강조
│   │   ├── KBLJump-EB-Condensed.woff2  KBL 점프체 EB Condensed (800) · 부제·날짜
│   │   ├── KBLJump-EB-Extended.woff2   KBL 점프체 EB Extended (900) · 제목·테이프
│   │   ├── Pretendard-Bold.subset.woff2 Pretendard Bold (700) · 느낌 버튼 글씨 (작은 원 안)
│   │   ├── Pretendard-LICENSE.txt       Pretendard 라이선스 (SIL Open Font License 1.1)
│   │   └── README.txt
│   └── logo/
│       ├── culturecity-logo.png  문화도시 안성 공식 BI (투명 배경 컬러, 2185×527) · 모니터 부제 옆 흰 칩
│       ├── logo-white.svg        어두운 배경용 (지금은 자리표시용)
│       ├── logo-color.svg        밝은 배경용 (지금은 자리표시용)
│       └── README.txt
└── README.md
```

외부 인터넷 의존은 **없습니다** (로컬 모드 기준). 서체는 **KBL 점프체**와 느낌 버튼 전용 **Pretendard Bold**를 `assets/fonts/` 안에 직접 번들해 두었습니다. (외부 CDN·웹폰트 서비스 없음)

> **KBL 점프체** — 한국농구연맹(KBL)이 공식 무료 배포하는 서체입니다. 개인·기업 사용자를 포함해 자유롭게 배포할 수 있고 **상업적 이용·웹 임베딩이 가능**합니다. (글꼴 자체를 유료로 판매하는 것만 금지) 자세한 내용과 원본: <https://www.kbl.or.kr/intro/font>

---

## 2. 먼저 미리보기 (서버 없이 이 컴퓨터에서)

터미널(또는 명령 프롬프트)에서 이 폴더로 이동한 뒤 간단한 로컬 서버를 켭니다.

```bash
# macOS / Linux
python3 -m http.server 8080

# Windows (Python이 설치되어 있다면)
py -m http.server 8080
```

브라우저에서 아래 주소를 엽니다.

| 화면 | 주소 | 설명 |
|---|---|---|
| 방문자 휴대폰 | http://localhost:8080/index.html | 휴대폰 크기(390px)로 열면 실제와 비슷합니다 |
| 전시장 모니터 | http://localhost:8080/display.html | 1080×1920 세로 창 · `F` 전체화면 · `Space`/클릭 일시정지 |
| 회전 모니터 (세로로 세운 TV) | http://localhost:8080/display-rotated.html | 가로 화면 위에 90° 돌려 꽉 채움 · `R` 회전 방향 · `?rot=ccw` |
| 관리자 | http://localhost:8080/admin.html | 기본 PIN **`2027`** (`config.js`의 `admin.pin`) |

### 실시간 동기화 확인 (1분)

1. **모니터 탭**과 **방문자 탭**을 나란히 엽니다. (같은 브라우저, 같은 주소 `localhost:8080`)
2. 방문자 탭에서 느낌을 고르고 감상일기를 남깁니다.
3. 모니터 탭에 **"새 감상일기가 도착했어요!"** 알림과 함께 새 카드가 톡 튀어나오며 맨 위에 걸립니다. 아래쪽 "지금까지 N개의 감상일기" 숫자도 늘어납니다.
4. 관리자 탭에서 **숨기기**를 누르면 모니터에서 바로 사라지고, **다시 보이기**를 누르면 돌아옵니다.

> **왜 파일을 더블클릭(`file://`)하지 않나요?**
> 브라우저는 `http://localhost:8080` 같은 주소 단위로 저장 공간을 나눕니다. 파일을 직접 열면 탭끼리 실시간 동기화가 되지 않습니다. 위처럼 로컬 서버를 한 번 켜 두면 인터넷 없이도 완벽하게 동작합니다.

### 미리보기 모드의 QR 코드

로컬 서버로 열면 모니터의 QR에는 `127.0.0.1:8080/index.html` 주소가 들어갑니다(다른 휴대폰으로는 찍히지 않는 시연용 주소). 실제 배포 주소가 생기면 QR이 자동으로 그 주소를 담습니다. (§4 참고)

### 샘플 데이터

로컬 모드로 처음 열면 감상일기 21개가 자동으로 채워집니다. 관리자 화면에서 **샘플 데이터 넣기**(21개 추가) · **전체 삭제**로 초기화할 수 있습니다. **전체 삭제**는 실수로 지우지 않도록 두 번 확인하며, 두 번째 확인창에는 `삭제`라고 직접 입력해야 진행됩니다.

---

## 3. 실제 운영 배포 — GitHub Pages + 무료 실시간 DB

휴대폰(관람객)과 모니터는 서로 다른 기기라서, 실제 운영에는 **인터넷에 있는 무료 저장소**가 하나 필요합니다. 구성은 두 단계입니다.

1. **GitHub Pages** — 이 폴더의 웹페이지를 무료 주소(`https://아이디.github.io/저장소이름/`)로 올립니다.
2. **무료 실시간 DB** — Firebase Realtime Database(추천) 또는 Supabase를 연결합니다.

> **배포 완료 (2026-12-29)** — GitHub 공개 저장소 `bluejin1967g-ux/Anseong-guestbook` (main, GitHub Pages)에 올라가 있으며, 주소는 <https://bluejin1967g-ux.github.io/Anseong-guestbook/> 입니다. 저장소 이름의 `A`가 대문자이므로 Pages 주소도 대소문자를 구분합니다(소문자 `anseong-guestbook` 주소는 404).
> **Firebase 연결 (2026-12-29) · 규칙 게시 완료 (2026-12-30 확인)** — `config.js`를 `mode: 'firebase'`, Realtime Database 주소 `https://anseong-guestbook-default-rtdb.asia-southeast1.firebasedatabase.app`로 설정해 배포했고, §3-2의 `entries` 규칙이 Firebase 콘솔에 게시되어 방명록 읽기·쓰기·실시간 반영이 정상 동작합니다. 만약 규칙이 게시되지 않은 새 프로젝트라면 콘솔 → Realtime Database → 규칙 탭에 §3-2 규칙을 붙여넣고 **게시**를 누르세요. 게시 전에는 모니터 상단 `LIVE` 배지가 `인터넷 연결 끊김`·`Firebase 권한 거부 (Realtime Database 규칙 게시 필요)`로 표시되고, 게시하면 모니터를 새로고침하지 않아도 자동으로 `LIVE`로 돌아옵니다. 모니터 설정은 이 규칙을 바꾸지 않고도 저장됩니다(아래 참고).

### 3-1. GitHub Pages에 올리기

1. GitHub에 새 저장소(Public)를 만듭니다. 예: `anseong-guestbook`
2. 이 폴더의 파일 전체를 저장소 최상위에 업로드합니다. (`index.html`이 바로 루트에 오도록)
3. 저장소 **Settings → Pages → Build and deployment → Source: Deploy from a branch → Branch: `main` / `(root)` → Save**
4. 1~2분 뒤 주소가 생깁니다: `https://<아이디>.github.io/<저장소이름>/` (저장소 이름의 대소문자를 그대로 씁니다)

현재 배포된 주소에서 세 화면이 아래처럼 열립니다.

- 방문자: `https://bluejin1967g-ux.github.io/Anseong-guestbook/index.html`
- 모니터: `https://bluejin1967g-ux.github.io/Anseong-guestbook/display.html`
- 관리자: `https://bluejin1967g-ux.github.io/Anseong-guestbook/admin.html`

### 3-2. Firebase Realtime Database 연결 (추천 · 약 5분)

무료 Spark 요금제로 전시 규모(수백~수천 개) 감당이 되고, 실시간 반영이 즉시 됩니다.

1. [console.firebase.google.com](https://console.firebase.google.com) → 프로젝트 만들기
2. 왼쪽 **빌드 → Realtime Database → 데이터베이스 만들기** (위치: 예 `asia-southeast1`) → **잠금 모드**로 시작
3. **규칙(Rules)** 탭에 아래를 붙여넣고 게시합니다. **2027-01-01 강화본** — 방문자는 새 글 쓰기만(고치기·지우기 불가), 숨김·VIP·삭제·모니터 설정은 관리자 구글 계정만 할 수 있습니다.

```json
{
  "rules": {
    "entries": {
      ".read": true,
      ".indexOn": ["createdAt"],
      "$id": {
        ".write": "(auth != null && auth.token.email_verified == true && (auth.token.email == 'bluejin1967g@gmail.com' || auth.token.email == '225namu@gmail.com')) || ($id.beginsWith('g') && !data.exists() && newData.exists() && newData.child('text').isString() && newData.child('text').val().length > 0 && newData.child('text').val().length <= 120 && newData.child('nickname').isString() && newData.child('nickname').val().length <= 12 && (newData.child('mood').val() === '설렘' || newData.child('mood').val() === '감동' || newData.child('mood').val() === '여운' || newData.child('mood').val() === '평온' || newData.child('mood').val() === '위로') && newData.child('hidden').val() == false && newData.child('vip').val() == null && newData.child('createdAt').isString())"
      }
    }
  }
}
```

> **2026-12-30 — 모니터 설정도 같은 규칙 안에서 저장합니다**: 관리자 화면의 ‘모니터 설정’(돌림 글 수 1~100 · 스크롤 속도 1~10단계)은 별도 `settings` 노드를 만들지 않고, 이미 읽기·쓰기가 허용된 `entries` 아래의 **예약 키 `entries/__settings`** 에 방명록과 같은 모양(`text`에 설정 JSON 문자열 120자 이내, `nickname: '설정'`, `mood: '평온'`)으로 저장합니다. 2027-01-01 규칙 강화본에서는 `__settings` 쓰기도 관리자 구글 계정만 할 수 있습니다. `__`로 시작하는 키는 방명록 목록·개수·CSV·모니터·새 글 알림에서 모두 제외되며, 숨김·삭제로 바뀌지 않습니다(전체 삭제를 해도 `__settings`는 남아 설정이 보존됩니다). 설정이 없거나 읽을 수 없으면 모니터는 `config.js`의 기본값(`maxVisibleRecent` 50 · `scrollSpeedPxPerSec` 84)으로 돕니다.

4. **데이터** 탭에서 데이터베이스 주소를 확인합니다. 예: `https://anseong-guestbook-default-rtdb.firebaseio.com` (지역을 `asia-southeast1`로 만들면 `https://anseong-guestbook-default-rtdb.asia-southeast1.firebasedatabase.app` 형태입니다.)
5. `config.js`를 아래처럼 고쳐 저장(커밋)합니다. (이 저장소는 이미 아래 주소로 설정되어 있습니다.)

```js
mode: 'firebase',
firebase: {
  databaseURL: 'https://anseong-guestbook-default-rtdb.asia-southeast1.firebasedatabase.app'
},
```

모니터 화면 맨 아래 표시가 **"미리보기 모드" → "실시간 연결 · Firebase"** 로 바뀌고 `LIVE` 점이 빨갛게 뛰면 연결된 것입니다. 이제 관람객 각자의 휴대폰에서 남긴 글이 모니터에 바로 뜹니다.

### 3-3. Supabase로 연결하기 (대안)

1. [supabase.com](https://supabase.com) → 새 프로젝트 만들기
2. **SQL Editor**에서 아래를 실행합니다.

```sql
create table if not exists public.entries (
  id uuid primary key default gen_random_uuid(),
  text text not null check (char_length(text) between 1 and 120),
  mood text not null check (mood in ('설렘','감동','여운','평온','위로')),
  nickname text not null default '익명' check (char_length(nickname) <= 12),
  hidden boolean not null default false,
  created_at timestamptz not null default now()
);

alter table public.entries enable row level security;

create policy "public read"   on public.entries for select using (true);
create policy "public insert" on public.entries for insert with check (
  char_length(text) between 1 and 120
  and char_length(nickname) <= 12
  and mood in ('설렘','감동','여운','평온','위로')
);
create policy "public update" on public.entries for update using (true) with check (true);
create policy "public delete" on public.entries for delete using (true);
```

3. 실시간 구독을 쓰려면 **Database → Replication → `supabase_realtime`** 에 `entries` 테이블을 추가합니다. (안 켜도 3초마다 새 글을 확인하는 폴링으로 동작합니다.)
4. **Project Settings → API** 에서 `Project URL`과 `anon public` 키를 복사해 `config.js`에 넣습니다.

```js
mode: 'supabase',
supabase: {
  url: 'https://abcd1234.supabase.co',
  anonKey: 'eyJhbGciOi...',   // anon public 키 (공개되어도 되는 키)
  table: 'entries',
  realtime: true
},
```

### 3-4. QR 주소 바꾸기

- **현재 `config.js`의 `wall.publicUrl`은 `'https://is.gd/anseong'`** — 타이핑하기 좋은 짧은 주소입니다. 이 주소는 `https://bluejin1967g-ux.github.io/Anseong-guestbook/index.html`로 301 리다이렉트되며, 모니터 QR에는 이 짧은 주소가 그대로 담깁니다.
- `wall.publicUrl`을 **비워 두면** 모니터 페이지 주소를 기준으로 `index.html` 주소가 자동으로 QR에 들어갑니다.
- 다른 주소(짧은 주소, 커스텀 도메인 등)를 쓰려면 `wall.publicUrl: 'https://...'` 에 직접 적습니다.
- 바꾼 뒤 모니터를 새로고침하고, 휴대폰 카메라로 QR을 찍어 방문자 화면이 열리는지 확인하세요.

### 3-5. 전시장 모니터 세팅

- 세로 고정 모니터(1920×1080을 세로로 세운 1080×1920)에 연결된 PC/스마트TV 브라우저(크롬·엣지 권장)에서 `display.html`을 엽니다.
- **`F`** 키(또는 브라우저 F11)로 전체 화면, **`Space` 또는 화면 클릭**으로 일시정지/재개.
- 화면 크기가 어떤 비율이어도 1080×1920 세로 무대가 자동으로 맞춰집니다. (가로 모니터에서 열어도 세로 비율 그대로 가운데 미리보기로 보입니다.)
- **스크립트 캐시 대응 (2026-12-30)** — `display.html`·`display-rotated.html`·`index.html`·`admin.html` 은 정적 `<script src>` 대신 인라인 부트스트랩으로 `config.js`·`store.js`·화면 스크립트를 `?v=현재시각` 쿼리를 붙여 순서대로 불러옵니다(회전판은 iframe `display.html` 주소에도 같은 쿼리를 붙임). 그래서 TV 브라우저나 GitHub Pages CDN에 HTML·스크립트가 캐시되어 있어도 페이지를 새로고침하면 최신 코드를 받습니다. 화면 스크립트(`display.js`)에서도 `id`가 `__`로 시작하는 예약 키를 한 번 더 걸러 냅니다.
- PC 절전 모드·화면 꺼짐을 끄고, 브라우저를 켜면 `display.html`이 바로 열리도록 시작 페이지로 설정해 두세요.
- **현장에 와이파이가 없어도** 관람객은 각자 휴대폰 LTE/5G로 QR 페이지에 접속합니다. 모니터 PC만 인터넷(유선·핫스팟 등)에 연결되어 있으면 됩니다.
- 꼬리말 바로 위에 따뜻한 한 줄 **"여러분의 한 줄이 이 전시의 이야기가 됩니다"** 가 항상 고정으로 보이고, 카드 뒤에는 각 글의 마음(느낌) 색 은은한 글로우가 번집니다. 스크롤 벽은 위쪽 30px만 부드러운 페이드이고 아래는 경계에서 딱 잘리는 하드 엣지이며, 벽 바로 아래에는 2px 얇은 구분선이 한 줄 있습니다. 화면 위에는 제목·부제("문화도시 안성 아카이빙 특별전")·구역만 보이고 전시 기간 줄은 표시하지 않으며, 부제 바로 오른쪽에는 문화도시 안성 공식 BI 로고가 흰 둥근 칩 안에 나란히 있습니다. 지금 가장 많은 마음(1등) 카드의 마음 배지 꼭대기에는 **금관**이 얹히고(동률이면 동률 마음 모두 금관, 2등 이하에는 관 없음 — 2026-12-30 대표님 지시로 은관은 뺐습니다), 푸터 카운트 알약 바로 오른쪽에 작은 글씨로 **"지금 가장 많은 마음 · 감동"** 한 줄이 붙습니다. 맨 아래 실시간 연결·키 안내 줄은 없고, 인터넷이 끊겼을 때만 '인터넷 연결 끊김' 경고가 뜹니다. 모두 `display.html`에 있어 회전판에도 자동 반영됩니다.

### 3-6. 세로로 세운 스마트 TV용 회전판 (`display-rotated.html`)

화면 회전 설정이 없는 스마트 TV(이노스 등 Android TV · TV 브라우저)는 늘 가로로만 출력됩니다. 그래서 TV를 **물리적으로 90° 세워** 쓸 때는 `display.html` 대신 이 주소를 여세요. (기존 `display.html` 세로 모니터 화면은 그대로 둡니다.)

- 짧은 주소(기본 `cw`): **<https://is.gd/anseongtv2>** → `https://bluejin1967g-ux.github.io/Anseong-guestbook/display-rotated.html`
- 반대 방향(`ccw`) 짧은 주소: **<https://is.gd/anseongtv2b>** → `https://bluejin1967g-ux.github.io/Anseong-guestbook/display-rotated.html?rot=ccw` (is.gd는 뒤에 붙인 `?rot=`를 넘기지 않으므로 전용 주소를 따로 만들어 두었습니다.)
- 내용·디자인은 `display.html`과 똑같고, 1080×1920 세로 화면을 가로 출력 위에서 **90° 돌려** TV 화면에 꼭 맞춥니다. (창 크기가 어떻든 `s = min(너비/1920, 높이/1080)`로 자동 맞춤, 남는 여백은 같은 보라색 `#241a55`)
- **기본 `cw`** = 내용이 시계 방향으로 90° 누워 있음 → TV의 **오른쪽 가장자리가 위로** 가게 세우면(화면 앞에서 볼 때 반시계 방향으로 90° 돌려 세우면) 바르게 보입니다.
- 반대로 TV의 **왼쪽 가장자리가 위로** 가게 세웠으면 **`R` 키 한 번**(또는 `?rot=ccw`, 리모컨만 있으면 **<https://is.gd/anseongtv2b>** 로 열기) → `ccw`. 다시 `R`을 누르면 `cw`로 돌아오고, 고른 방향은 주소에 남아 새로고침해도 유지됩니다.
- `Space`/화면 클릭 = 일시정지, `F` = 전체 화면, `R` = 회전 방향 — 화면을 눌러 포커스가 안쪽에 있어도 똑같이 동작합니다. (2026-12-30부터 맨 아래 모드·키 안내 줄과 `R 회전 방향 (cw)` 표시는 없앴습니다. 키 동작은 그대로이고, 연결이 끊겼을 때만 '인터넷 연결 끊김' 경고가 뜹니다.)

---

## 4. 폰트 · 로고 (KBL 점프체 번들 · 포스터 `.ai` 파일을 받으면)

### 지금 들어 있는 폰트 — KBL 점프체

전시 포스터(키비주얼)의 굵고 넓은 제목 글씨에 맞춰, **KBL 점프체** 네 가지 굵기를 `assets/fonts/` 안에 로컬 파일(woff2)로 번들했습니다. `assets/theme.css`의 `@font-face`가 직접 불러오며, 외부 CDN은 쓰지 않습니다.

| 파일 | 글꼴 | CSS 굵기 | 쓰임 |
|---|---|---|---|
| `KBLJump-EB-Extended.woff2` | KBL 점프체 EB Extended | 900 | 포스터 제목(`어느 날, 공예가 내 삶으로 들어왔다`), `감상일기` 테이프, 숫자, 큰 버튼 |
| `KBLJump-EB-Condensed.woff2` | KBL 점프체 EB Condensed | 800 | 부제(`문화도시 안성 아카이빙 특별전`), 전시 기간 |
| `KBLJump-Bold.woff2` | KBL 점프체 B | 700 | 감상일기 카드 글, 버튼, 라벨, 강조 |
| `KBLJump-Regular.woff2` | KBL 점프체 R | 400 | 입력 글·안내 문구·작은 글씨 |

- 출처: 한국농구연맹 공식 서체 페이지 <https://www.kbl.or.kr/intro/font> (KBL 공식 배포 TTF를 woff2로 변환)
- 개인·기업 사용자를 포함해 자유롭게 배포할 수 있고 **상업적 이용·웹 임베딩이 가능**합니다. (글꼴 자체를 유료로 판매하는 것만 금지)
- 폰트가 없거나 로드되기 전에는 `Pretendard` → `Noto Sans KR` → `맑은 고딕` 순서의 시스템 폰트로 자연스럽게 대체됩니다.

### 느낌 버튼 글씨 — Pretendard Bold (2026-12-29 추가)

방문자 화면의 느낌 버튼(설렘·감동·여운·평온·위로)은 작은 원(약 59~64px) 안에 두 글자가 들어가서, 굵고 넓은 KBL 점프체로는 글씨가 뭉개져 보인다는 피드백이 있었습니다. 그래서 이 버튼 글씨만 **Pretendard Bold**로 바꿨습니다.

| 파일 | 글꼴 | CSS 굵기 | 쓰임 |
|---|---|---|---|
| `Pretendard-Bold.subset.woff2` | Pretendard Bold | 700 | 방문자 화면 느낌 버튼 이름 (`--font-mood`) |

- 출처: <https://github.com/orioncactus/pretendard> (v1.3.9 배포본의 한국어 상용 음절 포함 subset woff2, 원본 그대로 번들)
- 라이선스: **SIL Open Font License 1.1** (`Pretendard-LICENSE.txt`) — 상업적 이용·웹 임베딩·재배포 가능
- `assets/theme.css`의 `@font-face`(family `Pretendard`, weight 700)와 `--font-mood` 변수에서 불러옵니다. Pretendard가 없으면 `system-ui` → `Apple SD Gothic Neo` → `Noto Sans KR` → `맑은 고딕` 순서의 시스템 고딕체로 대체됩니다.
- 느낌 버튼은 `config.js`의 느낌 색(`entry.moods[].color`)으로 **원 전체를 꽉 채우고**, 같은 색에서 계산한 어두운 톤을 밑면(입체 그림자)으로, 글씨는 대비가 가장 좋은 `#261e50` 또는 흰색을 자동 선택합니다. (5가지 느낌 색 모두 `#261e50` 글씨와 대비 7.2:1 이상 — WCAG AA·AAA 충족)

### 포스터 `.ai`의 글꼴·로고를 받으면

포스터(.ai)에서 다른 글꼴이나 로고를 받으면 아래처럼 바꿔 끼우면 됩니다.

| 넣을 파일 | 바꾸는 것 | 비고 |
|---|---|---|
| `assets/fonts/` 안의 woff2 (같은 이름으로 덮어쓰기) | 해당 굵기의 글꼴 | 포스터 글꼴을 woff2로 변환해 굵기별로 교체 |
| `assets/logo/logo-white.svg` | 모니터·휴대폰 상단의 ‘작은미술관’ 자리 | 어두운 배경용(흰색 로고) |
| `assets/logo/logo-color.svg` | 밝은 배경용 로고 (예비) | |
| `assets/logo/culturecity-logo.png` | 모니터 부제(`문화도시 안성 아카이빙 특별전`) 오른쪽 흰 둥근 칩 안의 문화도시 안성 공식 BI | 안성시 공식 제공 가로형 BI를 투명 배경 PNG(2185×527)로 받은 원본 색 그대로. 흰 칩(#fff) 안에 높이 40px·비율 유지(약 166px 폭)·`object-fit: contain` |

- **로고는 아직 자리표시용**입니다. ‘작은미술관’ 글자를 그대로 그린 SVG이며, 공식 로고 SVG로 덮어쓰면 새로고침 시 자동으로 바뀝니다.
- `.ai` → `.woff2` 변환: Illustrator에서 [파일 → 내보내기 → 글꼴] 또는 폰트 파일(.otf/.ttf)을 꺼낸 뒤, 무료 변환 사이트(CloudConvert, Transfonter 등)에서 woff2로 바꿉니다.
- 폰트 크기·굵기·간격 조정은 `assets/theme.css`의 `:root` 변수와 각 CSS 파일에서 합니다.
- 로고 자동 인식(`assets/brand.js`)은 GitHub Pages 같은 `http(s)` 주소에서만 동작합니다. `file://`로 열 때는 글자로 보입니다. 폰트는 `http(s)`·`file://` 모두에서 `@font-face`로 불러옵니다.

---

## 5. 보안 주의 (꼭 읽어 주세요)

이 앱은 **공개 전시장 방명록**이라 민감한 개인정보를 받지 않습니다. 다만 아래를 알고 운영해 주세요.

- **관리자 PIN은 보조 잠금용**입니다. `admin.html` 소스와 `config.js`를 보면 PIN을 알 수 있으므로 “실수로 누가 열지 않게 막는 잠금” 정도로 보세요. **2027-01-01부터 관리자 화면은 Firebase Authentication의 구글 로그인을 먼저 내밀고**, `config.js`의 `admin.google.allowedEmails`에 적힌 구글 계정만 통과합니다(대표님 `bluejin1967g@gmail.com`, 클라이언트 `225namu@gmail.com`). PIN 문은 닫았습니다(PIN 3560으로는 못 들어옵니다).
  - 콘솔 설정(이미 완료): Authentication → 로그인 방법 → Google 사용 설정, Settings → 승인된 도메인에 `bluejin1967g-ux.github.io` 추가.
  - 계정을 바꾸려면 `config.js`의 `admin.google.allowedEmails`만 고치면 됩니다. 구글 로그인을 빼려면 `admin.google.enabled: false`로.
  - 관리자 화면은 로그인 버튼을 누를 때만 Firebase Auth SDK를 `www.gstatic.com`에서 불러옵니다(인터넷 필요). 오프라인이면 PIN으로 들어가면 됩니다.
  - 이 잠금은 화면 문지기일 뿐 DB 규칙은 그대로 열려 있어, 진짜 보안이 필요하면 인증 기반 규칙 강화가 따로 필요합니다.
- **Firebase `databaseURL` / Supabase `anonKey`는 원래 공개되는 값**입니다. 보안은 규칙(§3-2, §3-3)이 담당합니다. 위 규칙은 글자 수·느낌 값은 막지만, **숨김·삭제 권한은 관리자 페이지에서만 쓰도록 규칙상 열어 둔 상태**입니다. (전시 기간 중에는 관리자 페이지로 상시 백업·관리하고, 누군가 API를 직접 호출해 지우는 상황까지 막아야 한다면 인증 기반 규칙 강화가 필요합니다.)
- **비속어·링크 필터**는 `config.js`의 `bannedWords` 목록에 따른 간단한 차단입니다. 완벽하지 않으므로 관리자 화면에서 **숨기기/삭제**로 보완하세요. 운영 중 문제 표현이 보이면 `bannedWords`에 추가하면 됩니다.
- 방문자 화면은 글을 **텍스트로만** 표시해 HTML/스크립트가 실행되지 않습니다.

---

## 6. 전시 종료 후 (2027-03-28 이후)

1. `admin.html`에 들어가 **CSV 내려받기**를 누릅니다.
   - 파일 이름: `감상일기_YYYYMMDD-HHmm.csv`
   - **UTF-8(BOM)** 형식이라 Windows 엑셀에서 바로 열어도 한글이 깨지지 않습니다.
   - 컬럼: `번호, 작성 일시, 기분, 닉네임, 감상일기, 공개 상태, ID`
   - **숨김 처리한 글도 ‘숨김’ 상태로 함께 저장**됩니다. (시간 순, 오래된 글이 위)
2. 내려받은 CSV를 클라우드/외장 드라이브 등에 **영구 보관**합니다. (이 앱의 CSV는 보관용이며 다시 불러오는 복원 기능은 없습니다.)
3. 온라인에 남기지 않으려면 아래 중 하나를 합니다.
   - 관리자 화면 **전체 삭제** → DB 데이터 삭제
   - GitHub 저장소를 비공개(Private)로 바꾸거나 Settings → Pages에서 게시 중지
   - Firebase/Supabase에서 데이터베이스(테이블)를 삭제하거나 규칙을 `".read": false, ".write": false`로 잠금

---

## 7. 자주 묻는 문제

| 증상 | 해결 |
|---|---|
| 모니터의 QR에 `127.0.0.1/...` 또는 `example.com`이 찍힘 | 아직 로컬/파일 미리보기 상태입니다. GitHub Pages 배포 후 `display.html`을 배포 주소로 열거나 `config.js`의 `wall.publicUrl`을 지정하세요. |
| 휴대폰에서 남긴 글이 모니터에 안 뜸 | ① `config.js`의 `mode`가 맞는지 ② 모니터의 `LIVE` 표시가 빨간색인지(‘연결 오류’면 인터넷/설정 확인) ③ 같은 로컬 시연이라면 두 탭이 같은 주소인지 확인 |
| 모니터에 `Firebase 권한 거부 (Realtime Database 규칙 게시 필요)` 또는 `401 Permission denied` | Firebase 콘솔 → Realtime Database → 규칙 탭에 §3-2 규칙을 붙여넣고 **게시**를 누릅니다. 게시 전에는 읽기·쓰기가 모두 거부됩니다. |
| 카드가 안 흐르고 멈춰 있음 | 화면을 클릭했거나 `Space`가 눌린 상태입니다(일시정지 안내가 아래에 표시). 한 번 더 클릭하거나 `Space` |
| 모니터 화면이 가운데 세로 띠로 작게 보임 | 가로 모니터에서 미리보기 중입니다. 세로 방향 모니터로 바꾸거나 `F` 전체화면을 쓰세요. 세로 비율 그대로 꽉 차게 보입니다. |
| TV를 세워 놓았는데 글씨가 옆으로 누워 보임 | TV를 세운 방향이 페이지의 회전 방향과 반대입니다. `R` 키를 한 번 누르거나, 리모컨으로는 **<https://is.gd/anseongtv2b>** 를 열세요(`?rot=ccw` 전용 짧은 주소). 기본은 **<https://is.gd/anseongtv2>** (`cw`). |
| 흐르는 속도·최근 글 개수 바꾸기 (전시 중에도) | **관리자 화면 → 모니터 설정**에서 바로: 돌림 글 수(1~100 정수 입력 + 저장) · 스크롤 속도(1~10단계 버튼, 1단계 30 · 2단계 44 · 3단계 57 · 4단계 71 · **5단계 84** · 6단계 98 · 7단계 111 · 8단계 125 · 9단계 138 · 10단계 150px/초). 저장 즉시 켜져 있는 모니터에 반영되고, 설정이 없으면 `config.js`의 `wall.maxVisibleRecent`(50) · `wall.scrollSpeedPxPerSec`(84px/초)을 씁니다. `wall.newEntryHighlightMs`는 `config.js` |
| 글자 수·느낌·문구 규칙 바꾸기 | `config.js`의 `entry` (최대 글자 수, 닉네임 길이, 느낌 색, 금칙어) |
| 관리자 PIN 바꾸기 | `config.js`의 `admin.pin` |
| 샘플 글이 마음에 안 듦 | 관리자 화면에서 하나씩 삭제하거나 **전체 삭제** 후 실제 방문객 글로 시작 |
| 전체 삭제를 눌렀는데 지워지지 않음 | 실수 방지를 위한 두 번 확인입니다. ① 확인창에서 확인 ② 다음 입력창에 `삭제`라고 정확히 입력해야 지워지며, 취소하거나 다른 글자를 넣으면 아무것도 지워지지 않습니다 |
| 로컬 데이터를 완전히 초기화 | 관리자 → 전체 삭제, 또는 브라우저 개발자도구 → Application → Local Storage → `anseong-guestbook:v1:entries` 삭제 (모니터 설정은 `anseong-guestbook:v1:settings`) |
| 오늘 남긴 글 수가 실제와 다름 | ‘오늘’은 관리자 화면을 연 기기의 날짜 기준(자정 지나면 초기화)입니다 |

---

## 8. 기술 메모

### 저장 데이터 모양

```js
{ id: 'g...', text: '한 줄 감상', mood: '설렘|감동|여운|평온|위로', nickname: '익명', hidden: false, createdAt: '2027-01-09T03:00:00.000Z' }
```

- 화면에는 **숨김 아닌 글**만 보이고, 최신순으로 정렬해 `wall.maxVisibleRecent`개(기본 50개)까지가 모니터를 돕니다. 숨긴 글과 51번째 이후 글은 삭제되지 않고 보관만 됩니다(관리자 목록·CSV 포함).
- 모니터는 최근 글 목록을 이어 붙여 끊김 없는 고리를 만들고 `requestAnimationFrame`으로 위로 흐르게 합니다. (기본 속도 `config.js`의 `wall.scrollSpeedPxPerSec` = **84px/초** — 2026-12-29에 42→84로 2배 상향, 2026-12-30부터 관리자 설정 1~10단계로 바꿀 수 있음. `dt` 기반이라 30Hz TV에서도 같은 속도) 새 글이 도착하면 맨 위로 되감아 1.5초 동안 멈춰 새 카드를 읽게 한 뒤 다시 흐르고, 12초 동안 새 카드를 강조 표시합니다.

### 모니터 설정 데이터 (`entries/__settings` — 예약 키)

```js
// Firebase RTDB: entries/__settings (방명록 모양을 그대로 씀 — 라이브 규칙의 entries 검증을 통과)
{
  text: '{"maxVisibleRecent":50,"scrollSpeedStep":5}',  // 설정 JSON 문자열(120자 이내)
  nickname: '설정', mood: '평온', hidden: false, createdAt: '2026-12-30T...Z'
}
// 둘 다 선택 — 없으면 config 기본값
```

- 키 이름이 `__`로 시작하는 기록은 방명록이 아닌 **예약 키**로 취급하며, 필터는 `store.js`의 `store.list`(그리고 Firebase 응답 파싱) 한 곳에만 있습니다. 관리자 목록·통계·CSV·모니터 목록·마음 집계·새 글 알림·전체 삭제는 모두 이 필터를 거친 목록을 씁니다. 예약 키는 `store.setHidden`/`store.remove`로 바꿀 수 없게 막혀 있습니다.
- Firebase 모드에서 `store.saveSettings`는 현재 `entries/__settings`를 읽어 바꾸는 값만 얹은 뒤, 방명록 검증을 통과하는 모양(text=설정 JSON, nickname=‘설정’, mood=‘평온’)으로 통째로 `PUT`합니다.

| 키 | 범위 | 의미 |
|---|---|---|
| `maxVisibleRecent` | 1~100 정수 | 모니터에 돌릴 최근 감상일기 수. 바뀌면 모니터가 목록을 다시 잘라 다시 붙이고(rebuild) **스크롤 위치는 유지**, 총 개수·왕관 집계는 전체(숨김 제외) 기준 그대로 |
| `scrollSpeedStep` | 1~10 정수 | 스크롤 속도 단계. 표 `[30, 44, 57, 71, 84, 98, 111, 125, 138, 150]` px/초로 환산(1단계 30 ~ 10단계 150 선형, 5단계 = 84px/초). 바뀌면 재구축 없이 속도 값만 바뀜 |

- 모니터(`display.js`)는 시작 시·실시간 구독(`store.subscribeSettings` — RTDB EventSource + 12초 안전망)으로 이 값을 읽어 적용합니다. 1~100 / 1~10 밖의 값은 무시하고 기본값을 씁니다.
- 관리자 화면은 설정을 RTDB `entries/__settings`(예약 키)에 저장합니다. **로컬(미리보기) 모드**에서는 이 브라우저의 localStorage(`anseong-guestbook:v1:settings`)에만 저장되고 “이 브라우저에서만 바뀐다”는 안내가 화면에 표시됩니다(Supabase 모드는 설정 저장 미지원).
- 빠른 속도는 흐름이 어지럽거나 TV 브라우저가 버벅일 수 있어 기본 5단계(84px/초)를 권합니다.

### 모드별 저장 방식 (`store.js`)

| 모드 | 저장 | 실시간 반영 |
|---|---|---|
| `local` (기본) | 브라우저 `localStorage` 키 `anseong-guestbook:v1:entries` | 같은 브라우저 탭끼리 `BroadcastChannel('anseong-guestbook:v1')` + `storage` 이벤트 + 1.5초 폴링 안전망 |
| `firebase` | Realtime DB `entries/<id>` (REST PUT/PATCH/DELETE) — 모니터 설정은 예약 키 `entries/__settings` | REST 스트리밍(`EventSource`) + 12초 폴링 안전망 |
| `supabase` | Postgres `public.entries` (REST) | `supabase-js` 실시간 구독(가능하면) + 3초 폴링 |

- 공통 API: `GuestbookStore.init()`, `.list({includeHidden})`, `.add({text, mood, nickname})`, `.setHidden(id, hidden)`, `.remove(id)`, `.clearAll()`, `.seedSample({append})`, `.subscribe(cb)`, `.getSettings()`, `.saveSettings(patch)`, `.subscribeSettings(cb)` — `__`로 시작하는 id는 `list`에서 빠지고 `setHidden`/`remove`가 거부됩니다(`isReservedId`)
- 검사: `GuestbookStore.validateEntry({text, mood, nickname})` — 빈 글, 글자 수, 링크/아이디, 금칙어, 느낌 선택
- Supabase 행 컬럼: `id(uuid, 자동), text, mood, nickname, hidden, created_at` ↔ 내부 `createdAt`으로 변환
- QR: `GuestbookQR.render(요소, 주소, { margin, ecc, dark, light })` — `vendor/qrcode-generator.js`(Kazuhiko Arase, MIT) 사용, SVG로 그림, 외부 CDN 없음

### 색·디자인 토큰 (`assets/theme.css`)

| 이름 | 값 | 쓰임 |
|---|---|---|
| `--purple` / `--purple-dark` / `--purple-accent` | `#453887` / `#352975` / `#584aa8` | 포스터 배경 |
| `--sky` / `--sky-hover` | `#7dccf5` / `#8acafa` | 마스킹테이프·버튼 |
| `--lavender` / `--ink` | `#d6cdf5` / `#2a2157` | 보조 글자 / 메모지 글자 |
| 느낌 색 | 설렘 `#ffaacd` · 감동 `#ffd082` · 여운 `#bca5ff` · 평온 `#8cd6ff` · 위로 `#a7e0be` | 방문자 느낌 버튼 채움·카드 테두리·모니터 배지 |
| 느낌 버튼 밑면(어두운 톤) | 느낌 색을 HSL로 밝기 ×0.72, 채도 ×0.65 (예: 설렘 `#ffaacd` → `#db578d`) | 방문자 느낌 버튼 입체 그림자 (`--mood-deep`, index.js가 계산) |
| 모니터 카드 마음 배지 | `display.css`의 `.d-card .mood-pill` — 96px 완전 원형, `--mood` 색 채움, `#261e50` 글씨, Pretendard Bold 40px (카드 왼쪽에 두고, 오른쪽 한 열에 닉네임 위·감상 글 아래) | 모니터 카드만 (폰 완료 화면의 `.mood-pill`은 `theme.css` 그대로) |
| 모니터 카드 배치·높이 | `display.css`의 `.d-card` — 좌우 배치(배지 96px + 26px 간격 + `flex:1` 글 열), 패딩 상하 30px·좌우 40px, 카드 간격·사이클 아래 여백 28px(위쪽 테이프 조각이 앞 카드와 겹치지 않는 값). 카드 높이는 고정하지 않고 내용만큼 자동(짧은 글 1줄 약 176px, 2줄 약 237px, 3줄 약 299px). 글씨 44px·줄간격 1.4, 닉네임 32px 유지 | 모니터 화면(회전판 포함 — `display.html` iframe이라 자동 반영) |
| 방문자(폰) 머리말 | `index.html`의 `.gb-subrow` — 부제 칩 `문화도시 안성 아카이빙 특별전` + 오른쪽 문화도시 안성 BI 로고 칩 `.gb-bi`(흰 알약 칩 패딩 3px 8px·그림자, 로고 높이 26px·비율 2185:527 유지, 폰 폭 390px·360px에서 한 줄에 들어가고 좁으면 로고만 다음 줄 중앙). 2026-12-30 대표님 요청으로 전시 기간 줄(`.gb-period`) 삭제·`index.js`의 `period` 바인딩 제거, 빈 자리는 아래 내용을 끌어올려 채움(부제 줄→갤러리명 3px, 갤러리명→소개글 5px) | 방문자 화면(폰) |
| 모니터 꼬리말 갤러리 이름 | `display.css`의 `.d-venues-names` — Pretendard Bold 700, 33px, `#fff` (아래 주소 `small`은 그대로) | 모니터 화면 |
| 모니터 머리말 | 제목은 폰 화면과 같은 포스터 제목 이미지 `assets/logo/hero-title.png`(원본 804×224) — `h1.d-title` 안 `img.d-title-img`(alt·aria-label ‘어느 날, 공예가 내 삶으로 들어왔다’, 표시 폭 600px·높이 167px로 원본 이하 축소 없이 또렷, 확대 없음). 여기에 맞춰 `.d-topline` 아래 16px·`.d-title` 아래 4px로 줄여 부제 줄·벽 높이(1298px)는 그대로. · 부제 `문화도시 안성 아카이빙 특별전` + 오른쪽 문화도시 안성 BI 로고 칩(`.d-bi`, 흰 알약 칩 패딩 8px 16px·로고 높이 40px·비율 유지, `.d-subrow` 안에서 부제 p와 형제라 `data-bind="subtitle"` 갱신에도 남음) · 구역(`d-sections`). 전시 기간 줄(`.d-period`)은 `display.html`에서 제거(2026-12-30 대표님 요청), `display.js`의 `period` 바인딩도 제거. 부제 줄 아래 여백 14px | 모니터 화면(회전판 포함) |
| 모니터 벽 경계(상단 페이드 + 하단 하드 엣지) | `display.css`의 `.d-wall` — 2026-12-30 대표님 요청으로 **상단만** 부드러운 페이드(`-webkit-mask-image`/`mask-image: linear-gradient(to bottom, transparent 0, #000 30px, #000 100%)`, 벽 폭 기준이라 좌우 여백으로 안 번짐, 카드 글로우도 함께 자연스럽게 녹아듦) + `overflow: hidden`. 하단은 마스크 끝까지 `#000`(불투명)이라 그대로 하드 엣지로 딱 잘리고, 벽 바로 아래 0px에 2px 구분선 `.d-edge`(밝은 반투명 `rgba(255,255,255,.22)`, 벽과 같은 폭, 아래 12px 여백 후 문구). `TOP_INSET` 84px이라 새 카드는 페이드 구역(30px, 2026-12-30 TV에서 64px는 너무 넓다 하여 절반으로 줄임) 밑에서 완전히 보임. 벽 높이 1297.6px(모드 줄 제거·하단 여백 축소로 이전 1255.6px에서 +42.0px) | 모니터 화면(회전판 포함) |
| 모니터 하단 한 줄 문구 | `display.html`의 `.d-tagline` — "여러분의 한 줄이 이 전시의 이야기가 됩니다" · Pretendard Bold 700, 32px, 자간 .06em, 따뜻한 크림색 `#ffe4b8`, 양옆 56px 얇은 선. 벽 구분선 아래·꼬리말 테두리 위에 한 줄 고정 | 모니터 화면(회전판 포함) |
| 모니터 1등 금관 | `display.js`가 보이는(숨김 아닌) 감상일기만 집계 — 1등 마음(최다, 동률이면 모두) 카드의 `.mood-pill` 꼭대기에 금관(`.mood-crown.is-gold`, 36×28.8px, `#fff3b0→#ffd24a→#f2a51f` 금빛 그라데이션·`#7a4a00` 테두리, 배지 위로 52% 걸침, 배지 중앙 정렬)만 얹음. 2등 이하에는 어떤 관도 없음(2026-12-30 대표님 지시로 은관 제거). 인라인 SVG(이모지 의존 없음), `role="img"`·`aria-label`('지금 가장 많은 마음 왕관 (1위)'), 글 0개면 숨김. 새 글·숨김·삭제 시 라이브 갱신 | 모니터 화면(회전판 포함) |
| 모니터 하단 리더 한 줄 | `display.html`의 `#moodLeader`(`.d-leader`, 푸터 왼쪽 묶음 `.d-foot-left`에서 카운트 알약 바로 오른쪽) — "지금 가장 많은 마음" / "· 감동"(동률이면 ` · 설렘`처럼 이어 씀, 1등만) 22px Pretendard Bold, 앞머리 `--lavender`, 마음 이름 `#ffe4b8`. 좁으면 줄바꿈, 갤러리 정보와 겹치지 않음. 1등이 없으면 `hidden` | 모니터 화면(회전판 포함) |
| 모니터 카드 마음 글로우 | `display.css`의 `.d-card` box-shadow — `display.js`가 마음 색을 rgba로 `--mood-glow`(α 0.36)에 넣고 **한 겹** `0 0 18px 1px`로 번지게 함(2026-12-30 TV 스크롤 끊김 대응: 큰 52px 번짐 레이어 제거, 한 겹만 남겨 α 0.24 → 0.36 — 경계 2px 밝기는 이전과 같고 멀어질수록 더 빨리 잦아들어 전체 번짐은 이전보다 작거나 같음). 기존 어두운 그림자(`0 16px 36px`)·inset 하이라이트 유지. `is-new` 반짝임은 box-shadow 애니메이션(`glowCard`) 대신 `::after` 링의 opacity 애니메이션(`ringPulse`) — 합성 친화. 카드·트랙에 `backface-visibility:hidden`, 카드에 filter/mask 없음. `color-mix()` 없이 rgba만 사용 | 모니터 화면(회전판 포함) |
| 모니터 맨 아래 모드 줄 | `display.css`의 `.d-mode` — 평상시 완전히 숨김(`display:none`, 내용 비움). 연결이 끊겼을 때만 `is-offline`으로 '인터넷 연결 끊김' 경고 표시(키 안내 꼬리 없음), 그때만 `.stage.is-offline`이 아래 여백 30px 확보. 헤더 LIVE 점 유지 | 모니터 화면(회전판 포함) |

---

*제작: 2026-12-29 · KBL 점프체 적용 · GitHub Pages 배포 (`bluejin1967g-ux/Anseong-guestbook` → <https://bluejin1967g-ux.github.io/Anseong-guestbook/>)*
