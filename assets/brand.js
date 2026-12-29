/*!
 * 브랜드 자산 자동 인식 (assets/brand.js)
 *
 * - 폰트(KBL 점프체)는 assets/theme.css 의 @font-face 로 바로 불러옵니다. (별도 스크립트 불필요)
 * - assets/logo/logo-white.svg → 어두운 배경용 로고 ([data-brand-mark="light"])
 * - assets/logo/logo-color.svg → 밝은 배경용 로고 ([data-brand-mark="dark"])
 *
 * 로고 파일이 있으면 글자 대신 자동으로 그림을 넣고, 없으면 글자를 그대로 둡니다.
 */
(function () {
  'use strict';

  // file:// 로 바로 열었을 때는 건너뜁니다. (로컬 서버나 GitHub Pages에서만 자동 인식)
  if (location.protocol !== 'http:' && location.protocol !== 'https:') return;
  if (!window.fetch) return;

  var logoFiles = {
    light: 'assets/logo/logo-white.svg',
    dark: 'assets/logo/logo-color.svg'
  };

  Array.prototype.forEach.call(document.querySelectorAll('[data-brand-mark]'), function (node) {
    var variant = node.getAttribute('data-brand-mark') === 'dark' ? 'dark' : 'light';
    var src = logoFiles[variant];
    window.fetch(src, { method: 'HEAD', cache: 'no-store' }).then(function (res) {
      if (!res.ok) return;
      var alt = (node.textContent || '').trim() || '로고';
      var img = document.createElement('img');
      img.src = src;
      img.alt = alt;
      img.className = 'brand-logo';
      node.textContent = '';
      node.appendChild(img);
    }).catch(function () { /* 로고가 없으면 글자 유지 */ });
  });
})();
