/*!
 * 작은미술관 감상일기 — QR 코드 그리기 (qr.js)
 *
 * vendor/qrcode-generator.js (Kazuhiko Arase, MIT) 를 사용해 외부 CDN 없이
 * 브라우저에서 바로 QR 코드를 SVG 로 그립니다.
 *
 * 사용법: GuestbookQR.render(요소, 'https://...', { margin: 2, ecc: 'M', dark: '#261e50', light: '#ffffff' })
 */
(function (global) {
  'use strict';

  function escapeAttr(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/"/g, '&quot;')
      .replace(/</g, '&lt;').replace(/>/g, '&gt;');
  }

  function render(target, text, opts) {
    if (!target) throw new Error('QR를 그릴 요소가 없습니다.');
    if (typeof global.qrcode !== 'function') throw new Error('qrcode-generator.js를 먼저 불러와 주세요.');
    opts = opts || {};
    var value = String(text == null ? '' : text);
    if (!value) throw new Error('QR에 담을 주소가 비어 있습니다.');

    var margin = opts.margin != null ? opts.margin : 2;
    var ecc = opts.ecc || 'M';
    var dark = opts.dark || '#261e50';
    var light = opts.light || '#ffffff';
    var label = opts.label || 'QR 코드';

    // typeNumber 0 = 내용 길이에 맞춰 버전 자동 선택 (1~40)
    var qr = global.qrcode(0, ecc);
    qr.addData(value);
    qr.make();

    var count = qr.getModuleCount();
    var d = '';
    for (var r = 0; r < count; r++) {
      for (var c = 0; c < count; c++) {
        if (qr.isDark(r, c)) d += 'M' + (c + margin) + ' ' + (r + margin) + 'h1v1h-1z';
      }
    }
    var size = count + margin * 2;
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ' + size + ' ' + size + '" ' +
      'role="img" aria-label="' + escapeAttr(label) + '" shape-rendering="crispEdges" focusable="false">' +
      '<rect width="' + size + '" height="' + size + '" fill="' + escapeAttr(light) + '"/>' +
      '<path d="' + d + '" fill="' + escapeAttr(dark) + '"/>' +
      '</svg>';
    target.innerHTML = svg;
    return { modules: count, size: size, text: value };
  }

  global.GuestbookQR = { render: render };
})(window);
