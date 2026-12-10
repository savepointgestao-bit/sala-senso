/* Senso: aviso de versão nova do APK (10/12/2026). Só roda no app (window.Native). Lê a versão no servidor (API.appVersion, app_settings 'app_version'; o APK só fala com o servidor)
   { "versao": "2.8.6", "url": "https://sensogestao.com.br/app/Senso.apk", "novidades": ["..."] } e, se for mais nova que a instalada,
   mostra a janela com "Atualizar" (abre o download no navegador; o Android pede para instalar) e "Depois" (lembra de novo em 3 dias).
   Opcional: nunca trava o app. Confere ao abrir e quando volta ao app, no máximo a cada 12 horas. */
(function () {
  'use strict';
  if (!window.Native || !Native.version) return;
  var SRC = 'https://sensogestao.com.br/app/versao.json';
  var SKIP = 'senso-upd-pular', LAST = 'senso-upd-visto', EVERY = 12 * 3600e3, LATER = 3 * 864e5;
  var h = UI.h, open = false;

  function rd(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function wr(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* ignore */ } }
  function parts(v) { return String(v || '').split('.').map(function (n) { return parseInt(n, 10) || 0; }); }
  function newer(a, b) {
    var x = parts(a), y = parts(b);
    for (var i = 0; i < Math.max(x.length, y.length); i++) { if ((x[i] || 0) !== (y[i] || 0)) return (x[i] || 0) > (y[i] || 0); }
    return false;
  }
  function safeUrl(u) { return /^https:\/\/sensogestao\.com\.br\/[^\s]*\.apk$/.test(String(u || '')) ? u : null; }

  function show(v, cur) {
    if (open) return;
    if (window.AppLock && AppLock.isLocked && AppLock.isLocked()) { setTimeout(function () { show(v, cur); }, 3000); return; }
    var url = safeUrl(v.url);
    if (!url) return;
    open = true;
    var notes = Array.isArray(v.novidades) ? v.novidades.slice(0, 6).filter(function (t) { return typeof t === 'string' && t; }) : [];
    var s;
    var go = h('a', { class: 'btn', href: url, target: '_blank', rel: 'noopener', onclick: function () { setTimeout(function () { s.close('go'); }, 300); } }, UI.svg('download', 18), 'Atualizar');
    var later = UI.button('Depois', { variant: 'ghost', onclick: function () { wr(SKIP, v.versao + '|' + Date.now()); s.close('later'); } });
    s = UI.sheet({ title: 'Nova versão do Senso', small: true, onClose: function () { open = false; },
      content: [
        h('p', { class: 'muted' }, 'A versão ' + v.versao + ' está disponível. Você tem a ' + cur + '.'),
        notes.length ? h('ul', { class: 'upd-notes' }, notes.map(function (t) { return h('li', null, t); })) : null,
        h('p', { class: 'small muted' }, 'O download abre no navegador. Depois é só tocar em Instalar. Seus dados continuam no app.'),
        h('div', { class: 'dialog-actions' }, go, later)
      ] });
  }

  function check(force) {
    var last = +rd(LAST) || 0;
    if (!force && Date.now() - last < EVERY) return Promise.resolve(null);
    var cur = Native.version();
    if (!cur) return Promise.resolve(null);
    wr(LAST, String(Date.now()));
    /* do servidor do Senso (o APK bloqueia o resto da rede); o arquivo do site fica de reserva para o navegador */
    var get = window.API && API.appVersion ? API.appVersion() : fetch(SRC + '?t=' + Date.now(), { cache: 'no-store' }).then(function (r) { return r.ok ? r.json() : null; });
    return get.then(function (v) {
      if (!v || typeof v.versao !== 'string' || !newer(v.versao, cur)) return false;
      var sk = String(rd(SKIP) || '').split('|');
      if (!force && sk[0] === v.versao && Date.now() - (+sk[1] || 0) < LATER) return false;
      show(v, cur);
      return true;
    }).catch(function () { return null; /* sem rede ou site fora: tenta de novo depois */ });
  }

  window.Update = { check: function () { return check(true); }, version: function () { return Native.version(); }, newer: newer };
  setTimeout(function () { check(false); }, 4000);
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(false); });
})();
