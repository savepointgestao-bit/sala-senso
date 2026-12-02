/* Registros tecnicos do portal. Ficam so na aba do navegador (sessionStorage), sem nomes, textos de formulario,
   senhas ou e-mails. NADA e enviado sozinho: o envio so acontece quando a pessoa aperta "Enviar informacoes ao suporte",
   depois de ver a previa e autorizar. */
(function () {
  'use strict';
  var KEY = 'psi_diag';
  var MAX_EVENTS = 100, MAX_ERRORS = 20;
  var state = { events: [], errors: [] };

  function load() { try { var s = JSON.parse(sessionStorage.getItem(KEY) || 'null'); if (s && Array.isArray(s.events) && Array.isArray(s.errors)) state = s; } catch (e) { /* ignore */ } }
  function save() { try { sessionStorage.setItem(KEY, JSON.stringify(state)); } catch (e) { /* ignore */ } }
  load();

  /* Mascara e-mails, numeros longos e textos entre aspas longos. */
  function redact(s) {
    s = String(s == null ? '' : s).slice(0, 300);
    s = s.replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '[email]');
    s = s.replace(/\d{4,}/g, '[num]');
    s = s.replace(/"[^"]{8,}"/g, '"..."').replace(/'[^']{8,}'/g, "'...'");
    return s;
  }
  function now() { return new Date().toISOString(); }

  function log(name) {
    state.events.push({ t: now(), e: redact(name).slice(0, 80) });
    if (state.events.length > MAX_EVENTS) state.events.shift();
    save();
  }
  function error(where, err) {
    var msg = err && err.message ? err.message : String(err);
    var stack = err && err.stack ? String(err.stack).split('\n').slice(0, 4).map(function (l) { return redact(l.replace(/https?:\/\/[^\s)]+\//g, '')); }).join(' | ') : '';
    state.errors.push({ t: now(), where: String(where).slice(0, 40), msg: redact(msg), stack: stack });
    if (state.errors.length > MAX_ERRORS) state.errors.shift();
    save();
  }
  function clear() { state = { events: [], errors: [] }; save(); }

  window.addEventListener('error', function (ev) { error('window', ev.error || ev.message); });
  window.addEventListener('unhandledrejection', function (ev) { error('promise', ev.reason); });

  /* Relatorio que o usuario pode enviar. So as chaves permitidas pelo banco: app, os, device, locale, state, events, errors. */
  /* No app do celular, fabricante, modelo e versao do Android vem da casca (Android.deviceInfo). */
  function nativeInfo() {
    try { var A = window.Android; if (A && typeof A.deviceInfo === 'function') return JSON.parse(A.deviceInfo() || '{}') || {}; } catch (e) { /* ignore */ }
    return null;
  }
  function report(extraState) {
    var dev = { screen: screen.width + 'x' + screen.height, viewport: window.innerWidth + 'x' + window.innerHeight, touch: 'ontouchstart' in window };
    var n = nativeInfo();
    if (n) {
      dev.manufacturer = String(n.manufacturer || '').slice(0, 40); dev.model = String(n.model || '').slice(0, 60);
      dev.android = String(n.android || '').slice(0, 20); dev.sdk = Number(n.sdk) || null; dev.app_version = String(n.version || '').slice(0, 20);
    }
    return {
      app: { name: n ? 'app-android' : 'portal', version: (window.PSI_CONFIG && window.PSI_CONFIG.docVersion) || '', mode: window.API ? window.API.mode : '' },
      os: redact(navigator.userAgent).slice(0, 160),
      device: dev,
      locale: navigator.language || '',
      state: extraState || {},
      events: state.events.slice(-50),
      errors: state.errors.slice(-10)
    };
  }

  /* O mesmo relatorio em frases que qualquer pessoa entende (30/11: antes a previa mostrava o codigo). [rotulo, valor] */
  function browserName(ua) {
    var m = /(Edg|OPR|SamsungBrowser|Firefox|Chrome|Version)\/(\d+)/.exec(ua || '');
    if (!m) return 'Navegador desconhecido';
    var names = { Edg: 'Edge', OPR: 'Opera', SamsungBrowser: 'Navegador Samsung', Firefox: 'Firefox', Chrome: 'Chrome', Version: 'Safari' };
    return names[m[1]] + ' ' + m[2];
  }
  function systemName(ua) {
    var m;
    if ((m = /Android (\d+(\.\d+)?)/.exec(ua))) return 'Android ' + m[1];
    if ((m = /(iPhone|iPad).*OS (\d+)_/.exec(ua))) return 'iOS ' + m[2];
    if (/Windows NT 10/.test(ua)) return 'Windows 10 ou 11';
    if (/Mac OS X/.test(ua)) return 'macOS';
    if (/Linux/.test(ua)) return 'Linux';
    return 'Sistema desconhecido';
  }
  function summary(r) {
    var d = r.device || {}, rows = [];
    rows.push(['Onde', r.app.name === 'app-android' ? 'App Senso para Android' + (d.app_version ? ', versão ' + d.app_version : '') : 'Site do Senso']);
    if (d.model) rows.push(['Aparelho', [d.manufacturer, d.model].filter(Boolean).join(' ')]);
    rows.push(['Sistema', d.android ? 'Android ' + d.android : systemName(navigator.userAgent)]);
    if (r.app.name !== 'app-android') rows.push(['Navegador', browserName(navigator.userAgent)]);
    rows.push(['Tamanho da tela', d.viewport + ' pontos' + (d.touch ? ', tela de toque' : '')]);
    rows.push(['Idioma', r.locale || 'não informado']);
    if (r.state && r.state.tela) rows.push(['Tela em que você estava', r.state.tela.replace(/^#\/?/, '') || 'início']);
    rows.push(['Últimos passos', r.events.length ? r.events.length + ' (nomes das telas e botões, sem o que você digitou)' : 'nenhum']);
    rows.push(['Erros recentes', r.errors.length ? r.errors.length + ' (mensagem técnica do erro)' : 'nenhum']);
    return rows;
  }

  window.Diag = { log: log, error: error, clear: clear, report: report, summary: summary, redact: redact };
})();
