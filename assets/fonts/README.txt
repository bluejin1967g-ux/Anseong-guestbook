[폰트 — KBL 점프체 번들]

한국농구연맹(KBL)이 공식 무료 배포하는 'KBL 점프체' 네 가지 굵기를
woff2로 변환해 이 폴더에 넣어 두었습니다. assets/theme.css 의 @font-face 가
직접 불러오며(외부 CDN 없음), index.html · display.html · admin.html 모두에 적용됩니다.

  KBLJump-EB-Extended.woff2   → font-weight 900 (--font-display)
      포스터 제목, '감상일기' 테이프, 큰 숫자, 로고 옆 제목
  KBLJump-EB-Condensed.woff2  → font-weight 800
      부제('문화도시 안성 아카이빙 특별전'), 전시 기간, 느낌 이름
  KBLJump-Bold.woff2          → font-weight 700
      감상일기 카드 글, 버튼, 라벨, 강조
  KBLJump-Regular.woff2       → font-weight 400 (--font-body)
      입력 글, 안내 문구, 작은 글씨

※ 출처: https://www.kbl.or.kr/intro/font (KBL 공식 배포 TTF를 woff2로 변환)
※ KBL 전용서체의 지식재산권은 KBL에 있습니다. 개인·기업 사용자를 포함한
   모든 사용자에게 자유롭게 배포할 수 있고 상업적 이용·웹 임베딩이 가능합니다.
   (글꼴 자체를 유료로 판매하는 것만 금지, 왜곡·변형은 권장하지 않음)

  Pretendard-Bold.subset.woff2 → font-weight 700 (--font-mood)
      방문자 화면 느낌 버튼(설렘·감동·여운·평온·위로) 글씨 전용.
      작은 원 안에서도 또렷하게 보이는 깔끔한 고딕체.
      출처 https://github.com/orioncactus/pretendard (v1.3.9 원본 subset woff2)
      라이선스는 옆의 Pretendard-LICENSE.txt (SIL Open Font License 1.1).

폰트 파일이 없거나 로드되기 전에는 Pretendard → Noto Sans KR → 맑은 고딕 순서의
시스템 폰트로 자연스럽게 대체됩니다.

포스터(.ai)에서 다른 글꼴을 받으면 이 폴더의 woff2를 같은 이름으로 덮어쓰거나
assets/theme.css 의 @font-face 줄을 고치면 됩니다.
(TTF/OTF → woff2 변환: CloudConvert, Transfonter 등 — 또는 python fontTools)
