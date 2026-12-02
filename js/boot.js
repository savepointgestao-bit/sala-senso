/* Tela de abertura do APK (pedido do Luis em 01/12/2026). Roda no <head>: no app (window.Android), marca o <html> para
   a abertura aparecer; app.js chama Boot.done() quando a primeira tela monta. No site não aparece. */
(function () {
  'use strict';
  var t0 = Date.now(), MIN = 900, gone = false;
  var apk = !!window.Android;
  try { var k = localStorage.getItem('senso-cor'); if (k) document.documentElement.setAttribute('data-accent', k); } catch (e) { /* ignore */ }
  if (apk) document.documentElement.classList.add('is-apk', 'booting');
  function done() {
    if (gone) return; gone = true;
    var wait = Math.max(0, MIN - (Date.now() - t0));
    setTimeout(function () {
      var r = document.documentElement; r.classList.add('boot-out');
      setTimeout(function () { r.classList.remove('booting', 'boot-out'); var b = document.getElementById('boot'); if (b && b.parentNode) b.parentNode.removeChild(b); }, 380);
    }, wait);
  }
  setTimeout(done, 8000);   /* nunca fica presa */
  window.Boot = { done: done };
})();
