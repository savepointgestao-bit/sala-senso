/* Avisos do Senso (15/12/2026): a janela ja vem no app e o texto vem do servidor (API.notices). A equipe liga um aviso para todos,
   so pacientes ou so psicologos; cada pessoa ve uma vez, na proxima vez que abrir o app ou o site. Confere ao entrar e quando
   volta ao app depois de 30 minutos. Um aviso por vez; "Entendi" marca como visto no servidor (vale para o celular e o site). */
(function () {
  'use strict';
  var h = UI.h, EVERY = 30 * 60e3, last = 0, busy = false, open = false;

  function blocked() {
    return document.hidden || (window.AppLock && AppLock.isLocked && AppLock.isLocked()) || document.querySelector('.sheet, .jt-ov');
  }

  function show(list) {
    if (!list.length) return;
    if (blocked()) { setTimeout(function () { show(list); }, 2500); return; }
    var a = list[0], s;
    open = true;
    var okBtn = UI.button('Entendi', { onclick: function () { s.close('ok'); } });
    s = UI.sheet({ title: String(a.title || ''), small: true,
      onClose: function () {
        open = false;
        API.notices.seen(a.id).catch(function (e) { Diag.error('aviso', e); });
        if (list.length > 1) setTimeout(function () { show(list.slice(1)); }, 600);
      },
      content: [
        h('div', { class: 'notice-body' }, String(a.body || '').split(/\n+/).map(function (p) { return h('p', null, p); })),
        h('div', { class: 'dialog-actions' }, okBtn)
      ] });
  }

  function check() {
    if (busy || open || !window.API || !API.notices || Date.now() - last < EVERY) return;
    busy = true; last = Date.now();
    API.notices.pending().then(function (list) {
      busy = false;
      if (Array.isArray(list) && list.length) setTimeout(function () { show(list.slice(0, 5)); }, 1200);
    }).catch(function () { busy = false; last = 0; });
  }

  window.Notices = { check: check, _reset: function () { last = 0; } };
  document.addEventListener('visibilitychange', function () { if (!document.hidden) check(); });
})();
