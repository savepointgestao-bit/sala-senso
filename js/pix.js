/* Senso: Pix "copia e cola" e QR (08/12/2026). Gera o BR Code estático do Banco Central (padrão EMV) com a chave do psicólogo e o valor
   da consulta, direto no aparelho, sem banco intermediário. O pagamento não é conferido sozinho: o paciente avisa "Já paguei" e o
   psicólogo confirma. QR pelo qrcode-generator (MIT, Kazuhiko Arase), em js/vendor-qrcode.js. */
(function () {
  'use strict';

  function ascii(t, max) {
    return String(t || '').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^A-Za-z0-9 .\-]/g, '').replace(/\s+/g, ' ').trim().slice(0, max);
  }
  function f(id, v) { v = String(v); return id + (v.length < 10 ? '0' : '') + v.length + v; }
  function crc16(s) {
    var c = 0xFFFF;
    for (var i = 0; i < s.length; i++) {
      c ^= s.charCodeAt(i) << 8;
      for (var j = 0; j < 8; j++) c = (c & 0x8000) ? ((c << 1) ^ 0x1021) & 0xFFFF : (c << 1) & 0xFFFF;
    }
    return ('000' + c.toString(16).toUpperCase()).slice(-4);
  }

  /* Deixa a chave no formato que o Pix espera. type: cpf | cnpj | phone | email | random. Devolve null se não parece válida. */
  function normalizeKey(type, key) {
    var k = String(key || '').trim();
    if (type === 'cpf') { k = k.replace(/\D/g, ''); return k.length === 11 ? k : null; }
    if (type === 'cnpj') { k = k.replace(/\D/g, ''); return k.length === 14 ? k : null; }
    if (type === 'phone') { k = k.replace(/\D/g, ''); if (k.length === 10 || k.length === 11) k = '55' + k; return /^55\d{10,11}$/.test(k) ? '+' + k : null; }
    if (type === 'email') { k = k.toLowerCase(); return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(k) && k.length <= 77 ? k : null; }
    if (type === 'random') { k = k.toLowerCase(); return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(k) ? k : null; }
    return null;
  }
  function keyType(k) {
    k = String(k || '');
    if (/^\+55\d{10,11}$/.test(k)) return 'phone';
    if (/@/.test(k)) return 'email';
    if (/^\d{11}$/.test(k)) return 'cpf';
    if (/^\d{14}$/.test(k)) return 'cnpj';
    return 'random';
  }

  /* o = { key, name, city, amountCents, txid } */
  function payload(o) {
    var mai = f('00', 'br.gov.bcb.pix') + f('01', o.key);
    var txid = ascii(o.txid || '', 25).replace(/[^A-Za-z0-9]/g, '') || '***';
    var s = f('00', '01') + f('26', mai) + f('52', '0000') + f('53', '986') +
      (o.amountCents ? f('54', (o.amountCents / 100).toFixed(2)) : '') +
      f('58', 'BR') + f('59', ascii(o.name, 25) || 'Senso') + f('60', ascii(o.city, 15) || 'Brasil') + f('62', f('05', txid)) + '6304';
    return s + crc16(s);
  }

  /* QR em SVG, desenhado com DOM (sem innerHTML). */
  function qrSvg(text, px) {
    if (typeof window.qrcode !== 'function') return null;
    var q = window.qrcode(0, 'M'); q.addData(text); q.make();
    var n = q.getModuleCount(), m = 2, NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('viewBox', '0 0 ' + (n + m * 2) + ' ' + (n + m * 2));
    svg.setAttribute('width', px || 220); svg.setAttribute('height', px || 220);
    svg.setAttribute('class', 'pix-qr'); svg.setAttribute('role', 'img'); svg.setAttribute('aria-label', 'QR code do Pix');
    var bg = document.createElementNS(NS, 'rect'); bg.setAttribute('width', '100%'); bg.setAttribute('height', '100%'); bg.setAttribute('fill', '#fff'); svg.appendChild(bg);
    var d = '';
    for (var r = 0; r < n; r++) for (var c = 0; c < n; c++) if (q.isDark(r, c)) d += 'M' + (c + m) + ' ' + (r + m) + 'h1v1h-1z';
    var path = document.createElementNS(NS, 'path'); path.setAttribute('d', d); path.setAttribute('fill', '#000'); svg.appendChild(path);
    return svg;
  }

  window.Pix = { payload: payload, qrSvg: qrSvg, normalizeKey: normalizeKey, keyType: keyType, crc16: crc16, ascii: ascii };
})();
