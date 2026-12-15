/* Bloqueio do app (so dentro do APK; no navegador este arquivo nao faz nada).
   O PIN trava a TELA deste celular: a conta continua entrada no servidor, mas o conteudo so aparece depois do PIN, da digital
   ou do rosto. Nao substitui a senha da conta.
   Guarda: PIN e codigo de recuperacao em hash (PBKDF2), cifrados no cofre do Android (Keystore) pela ponte secureSet/secureGet.
   Bloqueia: ao abrir o app, ao sair dele (conforme a opcao escolhida) e depois de um tempo sem tocar na tela.
   Esqueceu o PIN: bloqueio do celular, codigo de recuperacao ou sair da conta (os dados ficam no servidor, nada se perde). */
(function () {
  'use strict';
  var A = window.Android;
  if (!A) return;
  var h = UI.h, S = window.Screens = window.Screens || {};

  var KEY = 'lock', LSKEY = 'psi_applock';
  var ITER = 150000;                          /* voltas do PBKDF2 */
  var STEPS = [30, 60, 300, 900, 3600];       /* espera, em segundos, a cada 5 erros seguidos */
  var HOLD_MS = 90000;                        /* janela em que sair do app (seletor de arquivo, imprimir, digital) nao bloqueia */
  var HOLD_MAX = 300;                         /* mas se ficou fora mais que isto (segundos), tranca mesmo assim */
  var IDLE_MIN = 300;                         /* parado dentro do app: bloqueia depois de 5 min ou do tempo escolhido, o que for maior */
  var ALPHA = 'ABCDEFGHJKMNPQRSTVWXYZ23456789';   /* sem I, L, O, U, 0 e 1 (confundem ao ler) */

  /* Icone de digital (Lucide, ISC): nao veio no pacote de icones do portal. */
  if (window.ICON_NODES && !window.ICON_NODES.fingerprint) {
    window.ICON_NODES.fingerprint = [['path', { d: 'M12 10a2 2 0 0 0-2 2c0 1.02-.1 2.51-.26 4' }], ['path', { d: 'M14 13.12c0 2.38 0 6.38-1 8.88' }],
      ['path', { d: 'M17.29 21.02c.12-.6.43-2.3.5-3.02' }], ['path', { d: 'M2 12a10 10 0 0 1 18-6' }], ['path', { d: 'M2 16h.01' }],
      ['path', { d: 'M21.8 16c.2-2 .131-5.354 0-6' }], ['path', { d: 'M5 19.5C5.5 18 6 15 6 12a6 6 0 0 1 .34-2' }],
      ['path', { d: 'M8.65 22c.21-.66.45-1.32.57-2' }], ['path', { d: 'M9 6.8a6 6 0 0 1 9 5.2v2' }]];
  }

  function call(name) {
    try { var f = A[name]; return typeof f === 'function' ? f.apply(A, Array.prototype.slice.call(arguments, 1)) : undefined; } catch (e) { return undefined; }
  }
  function refresh() { window.dispatchEvent(new HashChangeEvent('hashchange')); }

  /* ---------------------------------------------------------------- guarda */
  var cfg = null;      /* { v, salt, hash, len, rec:{salt,hash,at}|null, bio, away, lock:{n,until}|null, rf:{n,until}|null, nm } */

  function readCfg() {
    var raw = '';
    try { raw = typeof A.secureGet === 'function' ? String(A.secureGet(KEY) || '') : (localStorage.getItem(LSKEY) || ''); } catch (e) { raw = ''; }
    if (!raw) return null;
    try { var o = JSON.parse(raw); return o && o.v === 1 && o.hash && o.salt ? o : null; } catch (e2) { return null; }
  }
  function save() {
    if (!cfg) return false;
    var json = JSON.stringify(cfg);
    try {
      if (typeof A.secureSet === 'function') return !!A.secureSet(KEY, json);
      localStorage.setItem(LSKEY, json); return true;
    } catch (e) { return false; }
  }
  function drop() {
    cfg = null;
    try { if (typeof A.secureDel === 'function') A.secureDel(KEY); else localStorage.removeItem(LSKEY); } catch (e) { /* ignore */ }
  }
  cfg = readCfg();
  /* 15/12 (pedido do Luis): sem pedir digital de novo por 4 horas desde o último uso. Vira o padrão uma vez; dá para mudar em Segurança. */
  var GRACE = 14400, SEEN_KEY = 'senso-lock-uso';
  if (cfg && !cfg.g4) { cfg.away = GRACE; cfg.g4 = 1; save(); }
  function markSeen() { try { localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) { /* ignore */ } }
  function seenAgo() { var t = 0; try { t = +localStorage.getItem(SEEN_KEY) || 0; } catch (e) { /* ignore */ } return t ? (Date.now() - t) / 1000 : Infinity; }

  /* ---------------------------------------------------------------- hash (PBKDF2 com SHA-256) */
  function rnd(n) { var b = new Uint8Array(n); crypto.getRandomValues(b); return b; }
  function toHex(b) { var s = ''; for (var i = 0; i < b.length; i++) s += (b[i] < 16 ? '0' : '') + b[i].toString(16); return s; }
  function fromHex(s) { var b = new Uint8Array(s.length / 2); for (var i = 0; i < b.length; i++) b[i] = parseInt(s.substr(i * 2, 2), 16); return b; }
  function hashSecret(secret, saltHex) {
    var sub = window.crypto && crypto.subtle;
    if (!sub) return Promise.reject(new Error('sem-crypto'));
    return sub.importKey('raw', new TextEncoder().encode(secret), 'PBKDF2', false, ['deriveBits']).then(function (k) {
      return sub.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: fromHex(saltHex), iterations: ITER }, k, 256);
    }).then(function (bits) { return toHex(new Uint8Array(bits)); });
  }
  function same(a, b) {
    if (typeof a !== 'string' || typeof b !== 'string' || a.length !== b.length) return false;
    var d = 0; for (var i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
    return d === 0;
  }

  /* Espera progressiva guardada no cofre: fechar e abrir o app nao zera. A cada 5 erros seguidos: 30 s, 1 min, 5 min, 15 min, 1 h. */
  function waitLeft(field) { var f = cfg && cfg[field]; return f && f.until > Date.now() ? f.until - Date.now() : 0; }
  function noteWrong(field) {
    var f = cfg[field] || { n: 0, until: 0 };
    f.n++;
    if (f.n % 5 === 0) f.until = Date.now() + STEPS[Math.min(f.n / 5 - 1, STEPS.length - 1)] * 1000;
    cfg[field] = f; save();
  }
  function noteRight(field) { if (cfg && cfg[field]) { cfg[field] = null; save(); } }
  function waitText(ms) { var sec = Math.max(1, Math.ceil(ms / 1000)); return sec < 90 ? sec + ' s' : Math.ceil(sec / 60) + ' min'; }

  /* 'ok', 'bad' ou 'wait' (esperando o fim do bloqueio por erros) */
  function checkSecret(field, secret, salt, hash) {
    if (waitLeft(field)) return Promise.resolve('wait');
    return hashSecret(secret, salt).then(function (hx) {
      if (same(hx, hash)) { noteRight(field); return 'ok'; }
      noteWrong(field);
      return waitLeft(field) ? 'wait' : 'bad';
    });
  }
  function checkPin(pin) { return cfg ? checkSecret('lock', pin, cfg.salt, cfg.hash) : Promise.resolve('ok'); }

  function weakPin(pin) {
    if (/^(\d)\1+$/.test(pin)) return true;
    var up = true, down = true;
    for (var i = 1; i < pin.length; i++) {
      if (+pin[i] !== +pin[i - 1] + 1) up = false;
      if (+pin[i] !== +pin[i - 1] - 1) down = false;
    }
    return up || down;
  }

  /* ---------------------------------------------------------------- codigo de recuperacao (XXXX-XXXX-XXXX) */
  function genCode() {
    var out = '', n = ALPHA.length, lim = 256 - (256 % n);
    while (out.length < 12) {
      var b = rnd(24);
      for (var i = 0; i < b.length && out.length < 12; i++) { if (b[i] >= lim) continue; out += ALPHA.charAt(b[i] % n); }
    }
    return out.slice(0, 4) + '-' + out.slice(4, 8) + '-' + out.slice(8, 12);
  }
  function normCode(s) { return String(s || '').toUpperCase().replace(/[^A-Z0-9]/g, ''); }
  /* Cria um codigo novo, guarda so o hash e devolve o texto para mostrar uma unica vez. */
  function newRecovery() {
    var code = genCode(), salt = toHex(rnd(16));
    return hashSecret(normCode(code), salt).then(function (hx) {
      cfg.rec = { salt: salt, hash: hx, at: new Date().toISOString() }; cfg.rf = null;
      if (!save()) throw new Error('save');
      return code;
    });
  }
  function checkRecovery(input) {
    var c = normCode(input);
    if (!cfg || !cfg.rec) return Promise.resolve('bad');
    if (waitLeft('rf')) return Promise.resolve('wait');
    if (c.length !== 12) return Promise.resolve('bad');      /* formato errado nao conta como tentativa */
    return checkSecret('rf', c, cfg.rec.salt, cfg.rec.hash);
  }

  /* ---------------------------------------------------------------- estado do bloqueio */
  var who = { nm: '' };
  var locked = false, view = 'pad', ov = null, box = null, bioTried = false, holdUntil = 0, leftAt = 0, heldPause = false, lastTouch = Date.now(), prevFocus = null;
  var pads = [];      /* teclados numericos na tela (so o ultimo responde ao teclado fisico) */

  function bioStatus() { return String(call('biometricAvailable') || 'none'); }
  function deviceOk() { return !!call('deviceAuthAvailable'); }

  /* Sair do app de proposito (seletor de arquivo, imprimir, compartilhar, digital) nao deve bloquear na volta. */
  function hold(ms) { holdUntil = Date.now() + (ms || HOLD_MS); }

  var bioCb = null, bioWatch = null;
  window.__bio = function (r) {
    var cb = bioCb; bioCb = null; clearTimeout(bioWatch); holdUntil = 0;
    if (cb) cb(r);
  };
  function nativeAuth(fn, args, cb, ms) {
    if (bioCb) { cb('cancel'); return; }
    bioCb = cb; hold(ms || 120000);
    clearTimeout(bioWatch); bioWatch = setTimeout(function () { if (bioCb) window.__bio('error'); }, ms || 120000);
    if (call.apply(null, [fn].concat(args)) === undefined && typeof A[fn] !== 'function') window.__bio('error');
  }
  function bioAuth(title, sub, cb) { nativeAuth('biometricAuth', [title, sub, 'Usar PIN'], cb, 90000); }
  function devAuth(title, sub, cb) { nativeAuth('deviceAuth', [title, sub], cb, 120000); }

  /* ---------------------------------------------------------------- teclado numerico */
  function pinPad(o) {
    var entered = '', len = o.len || 4, busy = false, off = false, choices = o.choices || null;
    var sub = h('div', { class: 'pin-sub', role: 'status', 'aria-live': 'polite' });
    var dots = h('div', { class: 'pin-dots', 'aria-hidden': 'true' });
    var lenBox = h('div', { class: 'pin-len' });
    var keys = h('div', { class: 'pin-keys' });
    var api;
    function setSub(msg, bad) { sub.textContent = msg || ''; sub.classList.toggle('bad', !!bad); }
    function drawDots() { UI.clear(dots); for (var i = 0; i < len; i++) dots.appendChild(h('i', { class: i < entered.length ? 'on' : '' })); }
    function drawLen() {
      UI.clear(lenBox);
      if (choices && choices.length > 1) {
        lenBox.appendChild(UI.segmented({ label: 'Tamanho do PIN', value: len, options: choices.map(function (n) { return [n, n + ' dígitos']; }), onChange: function (v) { len = v; entered = ''; drawDots(); } }).el);
      }
    }
    function press(d) {
      if (busy || off || entered.length >= len) return;
      entered += d; drawDots();
      if (entered.length < len) return;
      busy = true;
      var pin = entered;
      Promise.resolve().then(function () { return o.onDone(pin, api); }).catch(function () { /* o chamador trata */ }).then(function () {
        busy = false;
        if (entered.length >= len) { entered = ''; drawDots(); }
      });
    }
    function back() { if (busy || off) return; entered = entered.slice(0, -1); drawDots(); }
    ['1', '2', '3', '4', '5', '6', '7', '8', '9'].forEach(function (d) { keys.appendChild(h('button', { type: 'button', class: 'pin-key', 'aria-label': d, onclick: function () { press(d); } }, d)); });
    keys.appendChild(h('span', { class: 'pin-key spacer', 'aria-hidden': 'true' }));
    keys.appendChild(h('button', { type: 'button', class: 'pin-key', 'aria-label': '0', onclick: function () { press('0'); } }, '0'));
    keys.appendChild(h('button', { type: 'button', class: 'pin-key ghost', 'aria-label': 'Apagar o último número', onclick: back }, '⌫'));
    var el = h('div', { class: 'pinpad' }, sub, lenBox, dots, keys);
    setSub(o.sub || ''); drawDots(); drawLen();
    api = {
      el: el,
      len: function () { return len; },
      setSub: setSub,
      setChoices: function (list) { choices = list; drawLen(); },
      reset: function (msg, bad) { entered = ''; if (msg !== undefined) setSub(msg, bad); drawDots(); },
      shake: function () { dots.classList.remove('shake'); void dots.offsetWidth; dots.classList.add('shake'); },
      disable: function (on) { off = !!on; el.classList.toggle('off', !!on); },
      press: function (d) { if (d === 'back') back(); else press(d); },
      destroy: function () { pads = pads.filter(function (p) { return p !== api; }); }
    };
    pads.push(api);
    return api;
  }
  document.addEventListener('keydown', function (ev) {
    if (ev.ctrlKey || ev.metaKey || ev.altKey) return;
    var live = pads.filter(function (p) { return p.el.isConnected; });
    var p = live[live.length - 1];
    if (!p) return;
    if (/^\d$/.test(ev.key)) { p.press(ev.key); ev.preventDefault(); } else if (ev.key === 'Backspace') { p.press('back'); ev.preventDefault(); }
  });

  /* ---------------------------------------------------------------- senha e padrão (08/12): além do PIN */
  var KIND = { pin: ['PIN', 'o PIN', 'Digite seu PIN', 'PIN incorreto. Tente de novo.'],
               password: ['Senha', 'a senha', 'Digite sua senha', 'Senha incorreta. Tente de novo.'],
               pattern: ['Padrão', 'o padrão', 'Desenhe seu padrão', 'Padrão incorreto. Tente de novo.'] };
  function kindOf() { return (cfg && cfg.kind) || 'pin'; }
  function forgotLabel() { return 'Esqueci ' + (kindOf() === 'pin' ? 'meu PIN' : kindOf() === 'password' ? 'minha senha' : 'meu padrão'); }
  function passPad(o) {
    var busy = false, off = false;
    var sub = h('div', { class: 'pin-sub', role: 'status', 'aria-live': 'polite' });
    var inp = h('input', { type: 'password', class: 'al-pass', autocomplete: o.create ? 'new-password' : 'current-password', 'aria-label': 'Senha', maxlength: '64' });
    var go = UI.button(o.create ? 'Continuar' : 'Desbloquear', { type: 'submit' });
    var el = h('form', { class: 'al-passform', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      if (busy || off || !inp.value) return;
      busy = true;
      Promise.resolve().then(function () { return o.onDone(inp.value, api); }).catch(function () { /* o chamador trata */ }).then(function () { busy = false; });
    } }, sub, inp, go);
    var api = {
      el: el, len: function () { return 0; },
      setChoices: function () {},
      reset: function (msg, bad) { inp.value = ''; if (msg !== undefined) { sub.textContent = msg || ''; sub.classList.toggle('bad', !!bad); } setTimeout(function () { try { inp.focus(); } catch (e) { /* ignore */ } }, 30); },
      shake: function () { el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); },
      disable: function (on) { off = !!on; inp.disabled = !!on; go.disabled = !!on; },
      press: function () {}, destroy: function () {}
    };
    api.reset(o.sub || '');
    return api;
  }
  function patternPad(o) {
    var off = false, seq = [], drawing = false;
    var sub = h('div', { class: 'pin-sub', role: 'status', 'aria-live': 'polite' });
    var NS = 'http://www.w3.org/2000/svg';
    var svg = document.createElementNS(NS, 'svg'); svg.setAttribute('class', 'pat-lines'); svg.setAttribute('viewBox', '0 0 300 300'); svg.setAttribute('aria-hidden', 'true');
    var line = document.createElementNS(NS, 'polyline'); svg.appendChild(line);
    var grid = h('div', { class: 'pat-grid', role: 'group', 'aria-label': 'Desenhe o padrão ligando os pontos' }, svg);
    var dots = [];
    for (var i = 0; i < 9; i++) dots.push(grid.appendChild(h('span', { class: 'pat-dot', 'data-i': String(i + 1) }, h('i'))));
    function center(i) { return [50 + (i % 3) * 100, 50 + Math.floor(i / 3) * 100]; }
    function paint(extra) {
      var pts = seq.map(function (n) { return center(n - 1).join(','); });
      if (extra) pts.push(extra);
      line.setAttribute('points', pts.join(' '));
      dots.forEach(function (d, i) { d.classList.toggle('on', seq.indexOf(i + 1) >= 0); });
    }
    function hit(ev) {
      var r = grid.getBoundingClientRect(), x = (ev.clientX - r.left) / r.width * 300, y = (ev.clientY - r.top) / r.height * 300;
      for (var i = 0; i < 9; i++) { var c = center(i); if (Math.hypot(c[0] - x, c[1] - y) < 34) return { i: i + 1, xy: x + ',' + y }; }
      return { i: 0, xy: x + ',' + y };
    }
    function add(n) {
      if (!n || seq.indexOf(n) >= 0) return;
      var last = seq[seq.length - 1];
      if (last && passes(last, n)) { var mid = (last + n) / 2; if (seq.indexOf(mid) < 0) seq.push(mid); }   /* pulou um ponto no meio: entra também */
      seq.push(n);
      try { if (navigator.vibrate) navigator.vibrate(8); } catch (e) { /* ignore */ }
    }
    function passes(a, b) { var ra = Math.floor((a - 1) / 3), ca = (a - 1) % 3, rb = Math.floor((b - 1) / 3), cb = (b - 1) % 3; return (ra + rb) % 2 === 0 && (ca + cb) % 2 === 0; }
    grid.addEventListener('pointerdown', function (ev) {
      if (off) return; ev.preventDefault(); drawing = true; seq = []; grid.classList.remove('bad');
      try { grid.setPointerCapture(ev.pointerId); } catch (e) { /* ignore */ }
      var hh = hit(ev); add(hh.i); paint(hh.xy);
    });
    grid.addEventListener('pointermove', function (ev) { if (!drawing) return; var hh = hit(ev); add(hh.i); paint(hh.xy); });
    function end() {
      if (!drawing) return; drawing = false; paint();
      if (!seq.length) return;
      var v = seq.join('');
      Promise.resolve().then(function () { return o.onDone(v, api); }).catch(function () { /* o chamador trata */ });
    }
    grid.addEventListener('pointerup', end); grid.addEventListener('pointercancel', end);
    var el = h('div', { class: 'pat-pad' }, sub, grid);
    var api = {
      el: el, len: function () { return 0; }, setChoices: function () {},
      reset: function (msg, bad) { seq = []; paint(); if (msg !== undefined) { sub.textContent = msg || ''; sub.classList.toggle('bad', !!bad); } },
      shake: function () { grid.classList.add('bad'); el.classList.remove('shake'); void el.offsetWidth; el.classList.add('shake'); setTimeout(function () { grid.classList.remove('bad'); }, 600); },
      disable: function (on) { off = !!on; el.classList.toggle('off', !!on); },
      press: function () {}, destroy: function () {},
      draw: function (v) { seq = String(v).split('').map(Number); end(); drawing = false; }
    };
    api.reset(o.sub || '');
    return api;
  }
  /* o = { kind, len, choices, sub, create, onDone } */
  function secretPad(o) {
    var k = o.kind || 'pin';
    if (k === 'password') return passPad(o);
    if (k === 'pattern') return patternPad(o);
    return pinPad(o);
  }

  /* Pad que pede o PIN atual numa janela. Resolve true se acertou, false se cancelou. */
  function askPin(title, sub) {
    return new Promise(function (resolve) {
      var done = false, sh, pad;
      function fin(v) { if (done) return; done = true; resolve(v); }
      var K = KIND[kindOf()];
      pad = secretPad({ kind: kindOf(), len: cfg.len, sub: sub || K[2], onDone: function (pin) {
        return checkPin(pin).then(function (r) {
          if (r === 'ok') { fin(true); sh.close('ok'); return; }
          pad.shake();
          pad.reset(r === 'wait' ? 'Muitas tentativas. Aguarde ' + waitText(waitLeft('lock')) + '.' : K[3], true);
        });
      } });
      sh = UI.sheet({ title: title || 'Confirme que é você', content: [pad.el], onClose: function () { pad.destroy(); fin(false); } });
    });
  }

  /* Escolher o bloqueio novo (08/12): PIN de 4 a 8 dígitos, senha ou padrão; digita e repete. onSave(segredo, tipo) devolve uma Promise. */
  function newPinPad(onSave) {
    var kind = kindOf(), step = 'new', first = '', pad = null;
    var holder = h('div', { class: 'al-newpad' });
    var seg = UI.segmented({ label: 'Tipo de bloqueio', value: kind, options: [['pin', 'PIN'], ['password', 'Senha'], ['pattern', 'Padrão']], onChange: function (v) { kind = v; build(); } });
    var chooser = h('div', { class: 'al-kind' }, seg.el);
    var HINT = { pin: 'Escolha um PIN', password: 'Crie uma senha com 6 ou mais caracteres', pattern: 'Ligue pelo menos 4 pontos' };
    function build() {
      step = 'new'; first = ''; chooser.classList.remove('hide');
      if (pad) pad.destroy();
      UI.clear(holder);
      pad = secretPad({ kind: kind, create: true, len: kind === 'pin' ? ((cfg && cfg.kind === 'pin' && cfg.len) || 4) : 0, choices: kind === 'pin' ? [4, 6, 8] : null, sub: HINT[kind], onDone: done });
      holder.appendChild(pad.el);
      api.pad = pad;
    }
    function bad(msg) { pad.shake(); step = 'new'; first = ''; chooser.classList.remove('hide'); if (kind === 'pin') pad.setChoices([4, 6, 8]); pad.reset(msg, true); }
    function done(v) {
      if (step === 'new') {
        if (kind === 'pin' && weakPin(v)) { bad('Esse PIN é fácil de adivinhar. Escolha outro.'); return; }
        if (kind === 'password' && v.length < 6) { bad('Use 6 ou mais caracteres.'); return; }
        if (kind === 'pattern' && v.length < 4) { bad('Ligue pelo menos 4 pontos.'); return; }
        first = v; step = 'confirm'; chooser.classList.add('hide'); if (kind === 'pin') pad.setChoices(null);
        pad.reset(kind === 'pin' ? 'Repita o PIN' : kind === 'password' ? 'Repita a senha' : 'Desenhe de novo para confirmar'); return;
      }
      if (v !== first) { bad(kind === 'pin' ? 'Os PINs não conferem. Escolha de novo.' : kind === 'password' ? 'As senhas não conferem. Crie de novo.' : 'Os desenhos não conferem. Desenhe de novo.'); return; }
      return onSave(v, pad, kind);
    }
    var api = {
      el: h('div', null, chooser, holder), pad: null,
      shake: function () { pad.shake(); }, reset: function (m, b) { build(); pad.reset(m, b); },
      destroy: function () { if (pad) pad.destroy(); }, setChoices: function () {}, disable: function (on) { pad.disable(on); }
    };
    build();
    return api;
  }

  /* Grava um PIN novo. Mantem digital, tempo e (se pedido) o codigo de recuperacao. */
  function applyPin(pin, keepRec, kind) {
    var salt = toHex(rnd(16));
    return hashSecret(pin, salt).then(function (hx) {
      var old = cfg || {};
      cfg = { v: 1, g4: 1, kind: kind || 'pin', salt: salt, hash: hx, len: pin.length, rec: keepRec ? (old.rec || null) : null, bio: !!old.bio, away: old.away != null && old.g4 ? old.away : GRACE, lock: null, rf: null, nm: who.nm || old.nm || '' };
      if (!save()) { cfg = old.hash ? old : null; throw new Error('save'); }
    });
  }

  /* ---------------------------------------------------------------- codigo de recuperacao: janela */
  function showRecoveryCode(code, onDone) {
    var sh, finished = false;
    function finish() { if (finished) return; finished = true; if (onDone) onDone(); }
    var msg = 'Código de recuperação do Senso. Guarde em local seguro, fora deste celular: ' + code;
    sh = UI.sheet({ title: 'Código de recuperação', noClose: true, onClose: finish, content: [
      h('p', { class: 'muted' }, 'Se esquecer o PIN, este código deixa você criar um novo sem perder nada.'),
      h('div', { class: 'reccode', 'aria-label': 'Código de recuperação' }, code),
      h('div', { class: 'al-actions' },
        UI.button('Copiar', { variant: 'ghost', icon: 'copy', onclick: function () {
          hold(); UI.copyText(code).then(function () { UI.toast('Código copiado.', 'circle-check'); }, function () { UI.toast('Não deu para copiar. Anote o código.'); });
        } }),
        UI.button('Compartilhar', { variant: 'ghost', icon: 'share-2', onclick: function () { hold(); call('shareText', msg); } })),
      UI.notice('warn', h('span', null, h('b', null, 'Guarde agora. '), 'Este código não aparece de novo. Anote em papel ou salve num gerenciador de senhas. Quem tiver o código redefine o PIN, então não deixe junto do celular.')),
      UI.button('Já guardei o código', { onclick: function () { sh.close('done'); } })
    ] });
  }
  function offerRecovery(after) {
    newRecovery().then(function (code) { showRecoveryCode(code, after); }).catch(function () { UI.toast('Não deu para gerar o código agora.'); if (after) after(); });
  }

  /* ---------------------------------------------------------------- tela de bloqueio */
  function setInert(on) {
    Array.prototype.forEach.call(document.body.children, function (n) {
      if (n === ov) return;
      if (on) { if (!n.hasAttribute('inert')) { n.setAttribute('inert', ''); n.setAttribute('aria-hidden', 'true'); n.setAttribute('data-al', '1'); } }
      else if (n.getAttribute('data-al')) { n.removeAttribute('inert'); n.removeAttribute('aria-hidden'); n.removeAttribute('data-al'); }
    });
  }
  function lock(why) {
    if (!cfg || locked) return;
    locked = true; view = 'pad'; bioTried = false;
    try { prevFocus = document.activeElement; if (prevFocus && prevFocus.blur) prevFocus.blur(); } catch (e) { prevFocus = null; }
    box = h('div', { class: 'al-in' });
    ov = h('div', { class: 'applock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Senso bloqueado' }, box);
    document.body.appendChild(ov);
    setInert(true);
    document.body.classList.add('is-locked');
    drawPad();
    if (why !== 'quiet') maybeBio();
  }
  function unlock() {
    if (!locked) return;
    locked = false; view = 'pad';
    pads.forEach(function (p) { p.destroy(); });
    if (ov && ov.parentNode) ov.parentNode.removeChild(ov);
    ov = null; box = null;
    setInert(false);
    document.body.classList.remove('is-locked');
    lastTouch = Date.now(); leftAt = 0; markSeen();
    try { if (prevFocus && prevFocus.focus && prevFocus.isConnected) prevFocus.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    prevFocus = null;
  }
  function maybeBio() {
    if (!cfg || !cfg.bio || bioStatus() !== 'ok') return;
    setTimeout(function () { if (locked && view === 'pad' && !bioTried) tryBio(); }, 450);
  }
  function tryBio() {
    if (!locked || !cfg || !cfg.bio || bioStatus() !== 'ok') return;
    bioTried = true;
    bioAuth('Desbloquear Senso', 'Use sua digital ou rosto', function (r) {
      if (!locked) return;
      if (r === 'ok') { noteRight('lock'); unlock(); }
      else if (r === 'lockout') UI.toast('Digital bloqueada por tentativas. Use o PIN.');
    });
  }
  function drawPad() {
    if (!locked) return;
    view = 'pad';
    pads.forEach(function (p) { p.destroy(); });
    UI.clear(box);
    var K = KIND[kindOf()];
    var pad = secretPad({ kind: kindOf(), len: cfg.len, sub: K[2], onDone: function (pin) {
      return checkPin(pin).then(function (r) {
        if (!locked) return;
        if (r === 'ok') { unlock(); return; }
        pad.shake();
        if (r === 'wait') countdown(pad); else pad.reset(K[3], true);
      });
    } });
    box.appendChild(h('div', { class: 'al-logo' }, UI.logo(44)));
    box.appendChild(h('h1', { class: 'al-hello' }, cfg.nm ? 'Olá, ' + cfg.nm : 'Senso'));
    box.appendChild(pad.el);
    if (cfg.bio && bioStatus() === 'ok') box.appendChild(h('button', { type: 'button', class: 'al-link bio', onclick: function () { tryBio(); } }, UI.svg('fingerprint', 20), 'Usar digital ou rosto'));
    box.appendChild(h('button', { type: 'button', class: 'al-link', onclick: drawForgot }, forgotLabel()));
    if (waitLeft('lock')) countdown(pad);
  }
  function countdown(pad) {
    var left = waitLeft('lock');
    if (!locked || view !== 'pad' || !pad.el.isConnected) return;
    if (!left) { pad.disable(false); pad.reset(KIND[kindOf()][2]); return; }
    pad.disable(true); pad.reset('Muitas tentativas. Aguarde ' + waitText(left) + '.', true);
    setTimeout(function () { countdown(pad); }, left > 90000 ? left - 89000 : Math.max(500, Math.min(1000, left + 50)));
  }

  function row(icon, title, sub, fn, danger) {
    return h('button', { type: 'button', class: 'item' + (danger ? ' danger' : ''), onclick: fn }, h('span', { class: 'ico-box' }, UI.svg(icon, 20)),
      h('span', { class: 'grow' }, h('span', { class: 't' }, title), sub ? h('span', { class: 's' }, sub) : null), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
  }
  function subHead(title, text) {
    return [h('div', { class: 'al-logo' }, UI.logo(40)), h('h1', { class: 'al-title' }, title), text ? h('p', { class: 'muted al-text' }, text) : null];
  }
  function backLink() { return h('button', { type: 'button', class: 'al-link', onclick: function () { if (cfg) drawPad(); else drawSetup(); } }, 'Voltar'); }

  /* Bloqueio obrigatório (08/12): sem bloqueio criado, o app pede um antes de mostrar qualquer coisa. */
  function setup() {
    if (cfg || locked || window.__SENSO_NO_LOCKSETUP) return;
    locked = true; view = 'setup';
    try { prevFocus = document.activeElement; if (prevFocus && prevFocus.blur) prevFocus.blur(); } catch (e) { prevFocus = null; }
    box = h('div', { class: 'al-in' });
    ov = h('div', { class: 'applock', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Proteja o Senso' }, box);
    document.body.appendChild(ov);
    setInert(true);
    document.body.classList.add('is-locked');
    drawSetup();
  }
  function offerBio() {
    if (!cfg || bioStatus() !== 'ok' || cfg.bio) return;
    UI.confirmBox({ title: 'Usar digital ou rosto?', text: '', ok: 'Usar', cancel: 'Agora não' }).then(function (yes) {
      if (!yes) return;
      bioAuth('Ativar digital ou rosto', 'Confirme para usar no desbloqueio', function (r) { if (r === 'ok') { cfg.bio = true; save(); UI.toast('Digital ou rosto ativado.', 'circle-check'); } });
    });
  }
  function drawSetup() {
    if (!locked || cfg) return;
    view = 'setup'; pads.forEach(function (p) { p.destroy(); });
    UI.clear(box);
    box.appendChild(h('div', { class: 'al-logo' }, UI.logo(44)));
    box.appendChild(h('h1', { class: 'al-title' }, 'Proteja o Senso'));
    var pad = newPinPad(function (v, p2, kind) {
      return applyPin(v, false, kind).then(function () {
        unlock();
        setTimeout(function () { offerRecovery(offerBio); }, 300);
      }).catch(function () { pad.shake(); pad.reset('Não deu para guardar neste celular. Tente de novo.', true); });
    });
    box.appendChild(pad.el);
    box.appendChild(h('button', { type: 'button', class: 'al-link', onclick: drawLeave }, 'Sair da conta'));
  }

  function drawForgot() {
    if (!locked) return;
    view = 'forgot'; pads.forEach(function (p) { p.destroy(); });
    UI.clear(box);
    subHead(forgotLabel(), 'Seus dados continuam na sua conta. Escolha como confirmar que é você.').forEach(function (n) { if (n) box.appendChild(n); });
    var items = [];
    items.push(row('mail', 'Receber código por e-mail', null, drawMail));
    items.push(h('div', { class: 'item off', 'aria-disabled': 'true' }, h('span', { class: 'ico-box' }, UI.svg('message-circle', 20)), h('span', { class: 'grow t' }, 'Receber código por WhatsApp'), h('span', { class: 'badge tag' }, 'Em breve')));
    if (deviceOk()) {
      items.push(row('smartphone', 'Usar o bloqueio do celular', null, function () {
        devAuth('Redefinir o bloqueio do Senso', 'Confirme que é você', function (r) {
          if (!locked) return;
          if (r === 'ok') drawNew(false);
          else if (r === 'lockout') UI.toast('Muitas tentativas. Espere um pouco e tente de novo.');
          else if (r !== 'cancel') UI.toast('Não deu para confirmar com o bloqueio do celular.');
        });
      }));
    }
    if (cfg.rec) items.push(row('key-round', 'Usar meu código de recuperação', null, drawRec));
    items.push(row('log-out', 'Sair da conta', null, drawLeave, true));
    box.appendChild(h('div', { class: 'group al-list' }, items));
    box.appendChild(backLink());
  }

  /* Recuperação por e-mail (08/12): código de 6 dígitos no e-mail da conta. */
  function drawMail() {
    if (!locked) return;
    view = 'mail'; UI.clear(box);
    subHead('Código por e-mail', null).forEach(function (n) { if (n) box.appendChild(n); });
    var msg = h('p', { class: 'muted al-text', 'aria-live': 'polite' }, 'Enviando...');
    var f = UI.field({ label: 'Código do e-mail', inputmode: 'numeric', maxlength: 8, autocomplete: 'one-time-code' });
    var go = UI.button('Continuar', { type: 'submit' });
    var form = h('form', { class: 'al-form hide', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); f.setError('');
      if (waitLeft('rf')) { f.setError('Muitas tentativas. Aguarde ' + waitText(waitLeft('rf')) + '.'); return; }
      UI.busy(go, true);
      API.lockMailVerify(f.value()).then(function () { UI.busy(go, false); noteRight('rf'); drawNew(false); })
        .catch(function () { UI.busy(go, false); noteWrong('rf'); f.setError(waitLeft('rf') ? 'Muitas tentativas. Aguarde ' + waitText(waitLeft('rf')) + '.' : 'Código incorreto ou vencido.'); });
    } }, f.el, go);
    box.appendChild(msg); box.appendChild(form); box.appendChild(backLink());
    API.lockMailSend().then(function (email) {
      msg.textContent = 'Enviamos um código para ' + String(email).replace(/^(.).*(@.*)$/, '$1***$2') + '.';
      form.classList.remove('hide'); try { f.input.focus(); } catch (e) { /* ignore */ }
    }).catch(function () { msg.textContent = 'Não deu para enviar o e-mail agora. Tente de novo daqui a pouco.'; });
  }

  function drawRec() {
    if (!locked) return;
    view = 'rec'; UI.clear(box);
    subHead('Código de recuperação', 'Digite o código de 12 letras e números, com ou sem os traços.').forEach(function (n) { if (n) box.appendChild(n); });
    var f = UI.field({ label: 'Código', autocapitalize: 'characters', maxlength: 14, placeholder: 'XXXX-XXXX-XXXX' });
    var go = UI.button('Continuar', { type: 'submit' });
    var msg = h('div', { 'aria-live': 'polite' });
    box.appendChild(h('form', { class: 'al-form', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); UI.clear(msg); f.setError('');
      if (waitLeft('rf')) { f.setError('Muitas tentativas. Aguarde ' + waitText(waitLeft('rf')) + '.'); return; }
      UI.busy(go, true);
      checkRecovery(f.value()).then(function (r) {
        UI.busy(go, false);
        if (r === 'ok') { drawNew(true); return; }
        f.setError(r === 'wait' ? 'Muitas tentativas. Aguarde ' + waitText(waitLeft('rf')) + '.' : 'Código incorreto. Confira as letras e os números.');
        f.input.focus();
      }).catch(function () { UI.busy(go, false); f.setError('Não deu para conferir agora.'); });
    } }, f.el, msg, go));
    box.appendChild(backLink());
    try { f.input.focus(); } catch (e) { /* ignore */ }
  }

  function drawNew(usedCode) {
    if (!locked) return;
    view = 'new'; pads.forEach(function (p) { p.destroy(); });
    UI.clear(box);
    subHead('Novo bloqueio', null).forEach(function (n) { if (n) box.appendChild(n); });
    var pad = newPinPad(function (pin, p2, kind) {
      return applyPin(pin, !usedCode, kind).then(function () {
        var again = usedCode || !cfg.rec;
        unlock();
        UI.toast('Bloqueio atualizado.', 'circle-check');
        if (again) setTimeout(function () { offerRecovery(null); }, 350);
      }).catch(function () { pad.shake(); pad.reset('Não deu para guardar neste celular. Tente de novo.', true); });
    });
    box.appendChild(pad.el);
    box.appendChild(backLink());
  }

  function drawLeave() {
    if (!locked) return;
    view = 'leave'; UI.clear(box);
    subHead('Sair da conta?', 'O PIN deste celular é removido e você volta para a tela de entrada. Seus dados continuam na sua conta; é só entrar de novo com e-mail e senha.').forEach(function (n) { if (n) box.appendChild(n); });
    var ok = UI.button('Sair da conta', { variant: 'danger', icon: 'log-out', onclick: function () {
      UI.busy(ok, true);
      API.signOut().then(function () { wipe(); location.hash = '#/entrar'; }).catch(function () { UI.busy(ok, false); UI.toast('Não deu para sair agora. Tente de novo.'); });
    } });
    box.appendChild(h('div', { class: 'al-form' }, ok));
    box.appendChild(backLink());
  }

  /* Tira o PIN deste celular (saiu da conta). */
  function wipe() {
    drop();
    if (locked) unlock();
  }

  /* ---------------------------------------------------------------- ciclo de vida e inatividade */
  function onPause() {
    if (!cfg || locked) return;
    leftAt = Date.now(); markSeen();
    heldPause = Date.now() < holdUntil;
    if (!heldPause && (cfg.away || 0) === 0) lock('quiet');      /* ao sair: ja volta travado, sem piscar o conteudo */
  }
  function onResume() {
    if (!cfg) return;
    if (locked) { bioTried = false; maybeBio(); return; }
    var away = leftAt ? (Date.now() - leftAt) / 1000 : 0;
    var skip = heldPause && away < HOLD_MAX;      /* saiu de proposito (arquivo, imprimir...) e voltou logo: nao tranca */
    leftAt = 0; heldPause = false; holdUntil = 0;
    if (!skip && away >= (cfg.away || 0) && away > 0) { lock('resume'); return; }
    lastTouch = Date.now();
  }
  var seenSaved = 0;
  ['pointerdown', 'keydown', 'touchstart', 'scroll', 'wheel'].forEach(function (n) {
    document.addEventListener(n, function () {
      lastTouch = Date.now();
      if (!locked && lastTouch - seenSaved > 30000) { seenSaved = lastTouch; markSeen(); }   /* último uso, para não pedir de novo ao reabrir */
    }, { capture: true, passive: true });
  });
  setInterval(function () {
    if (!cfg || locked || Date.now() < holdUntil) return;
    if (Date.now() - lastTouch > Math.max(cfg.away || 0, IDLE_MIN) * 1000) lock('idle');
  }, 10000);
  /* Escolher arquivo tambem tira o app de cena. */
  document.addEventListener('click', function (ev) { var t = ev.target; if (t && t.tagName === 'INPUT' && t.type === 'file') hold(); }, true);

  /* Saiu da conta (por botao, inatividade ou sessao revogada): o PIN deste celular sai junto. */
  API.onAuth(function (ev) { if (ev === 'SIGNED_OUT') wipe(); });

  /* ---------------------------------------------------------------- tela Segurança do app (em Conta) */
  S.appSecurity = function (ctx) {
    var sh;
    function say(ok, text) { UI.toast(text, ok ? 'circle-check' : null); }
    function reload() { draw(); }
    function startNew(change) {
      var pad, sh2;
      pad = newPinPad(function (pin, p2, kind) {
        return applyPin(pin, true, kind).then(function () {
          sh2.close('ok'); say(true, change ? 'Bloqueio alterado.' : 'Bloqueio criado.');
          if (!cfg.rec) offerRecovery(reload); else reload();
        }).catch(function () { pad.shake(); pad.reset('Não deu para guardar neste celular. Tente de novo.', true); });
      });
      sh2 = UI.sheet({ title: change ? 'Alterar bloqueio' : 'Criar bloqueio', content: [pad.el], onClose: function () { pad.destroy(); } });
    }
    function draw() {
      UI.clear(sh.body);
      var has = !!cfg, kids = [];
      if (has) kids.push(h('div', { class: 'group' }, h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('lock', 20)), h('span', { class: 'grow t' }, 'Tipo de bloqueio'), h('b', null, KIND[kindOf()][0] + (kindOf() === 'pin' ? ' de ' + cfg.len + ' dígitos' : '')))));
      var acts = [UI.button(has ? 'Alterar bloqueio' : 'Criar bloqueio', { icon: 'lock', onclick: function () {
        if (!has) { startNew(false); return; }
        askPin('Confirme que é você').then(function (ok) { if (ok) startNew(true); });
      } })];
      if (has) {
        acts.push(UI.button('Bloquear agora', { variant: 'ghost', onclick: function () { sh.close('lock'); setTimeout(function () { lock(); }, 50); } }));
      }
      kids.push(h('div', { class: 'al-actions' }, acts));

      if (has) {
        var rec = cfg.rec;
        kids.push(h('div', { class: 'group-title' }, 'Se esquecer'));
        kids.push(h('div', { class: 'group' },
          h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('key-round', 20)),
            h('span', { class: 'grow' }, h('span', { class: 't' }, 'Código de recuperação'),
              h('span', { class: 's' }, rec ? 'Gerado em ' + UI.fmtDate(String(rec.at).slice(0, 10)) + '. Gerar outro invalida o anterior.' : 'Gere um código e guarde fora do celular.')),
            h('span', { class: 'badge ' + (rec ? 'ok' : 'warn') + ' tag' }, rec ? 'Gerado' : 'Falta gerar')),
          h('button', { type: 'button', class: 'item', onclick: function () {
            askPin(rec ? 'Gerar novo código' : 'Gerar código').then(function (ok) { if (ok) offerRecovery(reload); });
          } }, h('span', { class: 'ico-box' }, UI.svg('rotate-ccw', 20)), h('span', { class: 't' }, rec ? 'Gerar novo código' : 'Gerar código'))));

        var bs = bioStatus();
        if (bs === 'ok') {
          kids.push(h('div', { class: 'group-title' }, 'Digital ou rosto'));
          var bio = UI.toggle({ value: !!cfg.bio, label: 'Desbloquear com digital ou rosto', onChange: function (v) {
            return new Promise(function (res, rej) {
              if (!v) { cfg.bio = false; save(); say(true, 'Digital desativada.'); res(); return; }
              bioAuth('Ativar digital ou rosto', 'Confirme para usar no desbloqueio', function (r) {
                if (r === 'ok') { cfg.bio = true; save(); say(true, 'Desbloqueio por digital ativado.'); res(); }
                else { if (r !== 'cancel') UI.toast('Não deu para confirmar a digital.'); rej(new Error('bio')); }
              });
            });
          } });
          kids.push(h('div', { class: 'group' }, h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('fingerprint', 20)), h('span', { class: 't' }, 'Desbloquear com digital ou rosto'), bio.el)));
        } else if (bs === 'unenrolled') {
          kids.push(h('p', { class: 'small muted' }, 'Para usar digital ou rosto, cadastre uma nas configurações de segurança do Android.'));
        }

        kids.push(h('div', { class: 'group-title' }, 'Bloquear automaticamente'));
        var seg = UI.segmented({ label: 'Bloquear automaticamente', value: cfg.away || 0, options: [[0, 'Ao sair'], [300, '5 min'], [900, '15 min'], [3600, '1 h'], [14400, '4 h']], onChange: function (v) { cfg.away = v; save(); } });
        kids.push(seg.el);
      }

      if (!(window.PSI_CONFIG && window.PSI_CONFIG.printsLiberados)) {
      var cap = UI.toggle({ value: call('secureOn') !== false, label: 'Bloquear capturas de tela', onChange: function (v) { call('setSecure', !!v); say(true, v ? 'Capturas de tela bloqueadas.' : 'Capturas de tela liberadas.'); } });
      kids.push(h('div', { class: 'group-title' }, 'Privacidade da tela'));
      kids.push(h('div', { class: 'group' }, h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('shield-check', 20)),
        h('span', { class: 'grow' }, h('span', { class: 't' }, 'Bloquear capturas de tela'), h('span', { class: 's' }, 'Também esconde o conteúdo na lista de apps recentes')), cap.el)));
      }
      /* o bloqueio é obrigatório desde 08/12: não há mais "Remover" */
      kids.forEach(function (k) { if (k) sh.body.appendChild(k); });
    }
    sh = UI.sheet({ title: 'Bloqueio do app', content: [], onClose: function () { refresh(); } });
    draw();
    return sh;
  };

  /* Grupo "Neste celular" da tela Conta. Fora do app devolve null. */
  S.deviceGroup = function (ctx) {
    var rows = [h('button', { type: 'button', class: 'item', onclick: function () { S.appSecurity(ctx); } }, h('span', { class: 'ico-box' }, UI.svg('lock', 20)),
      h('span', { class: 't' }, 'Bloqueio do app'), h('span', { class: 'badge tag ' + (cfg ? 'ok' : '') }, cfg ? 'Ativo' : 'Desligado'), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)))];
    if (S.remindersRow) rows.push(S.remindersRow(ctx));
    return h('div', { class: 'group', id: 'neste-celular' }, rows);
  };

  /* Botao "Bloquear agora" do cabecalho. */
  S.lockButton = function () {
    if (!cfg) return null;
    return h('button', { type: 'button', class: 'bell lock-btn', 'aria-label': 'Bloquear o app agora', onclick: function () { lock(); } }, UI.svg('lock', 22));
  };

  window.AppLock = {
    enabled: function () { return !!cfg; },
    isLocked: function () { return locked; },
    lock: function () { lock(); },
    /* Funcoes puras, abertas so para os testes. */
    test: { genCode: genCode, weakPin: weakPin, normCode: normCode },
    hold: hold,
    onPause: onPause,
    onResume: onResume,
    /* Voltar do Android: dentro das telas de "esqueci o PIN" volta para o teclado; no teclado, sai do app. */
    back: function () { if (!locked) return false; if (!cfg) { if (view !== 'setup') drawSetup(); return true; } if (view !== 'pad') { drawPad(); return true; } return false; },
    /* A tela logada avisa o nome da pessoa (para "Ola, Nome" na tela de bloqueio). */
    touch: function (ctx) {
      var nm = UI.firstName(ctx && ctx.me && ctx.me.profile ? ctx.me.profile.full_name : '');
      who.nm = nm;
      if (cfg && nm && cfg.nm !== nm) { cfg.nm = nm; save(); }
      if (!cfg && ctx && ctx.me) setup();
    }
  };

  /* Abriu o app com PIN: trava antes de qualquer tela aparecer. Fica travado mesmo sem rede ou com a sessao em renovacao:
     o PIN so sai quando a pessoa sai da conta (evento SIGNED_OUT) ou usa "Esqueci meu PIN". */
  /* TEMPORARIO (config printsLiberados): libera print de tela ao abrir o app. */
  var PRINTS_LIBERADOS = !!(window.PSI_CONFIG && window.PSI_CONFIG.printsLiberados);
  if (PRINTS_LIBERADOS) call('setSecure', false);

  /* abrir de novo dentro do prazo (4 h por padrão) desde o último uso: não pede digital (15/12) */
  if (cfg) { if ((cfg.away || 0) > 0 && seenAgo() < cfg.away) { lastTouch = Date.now(); markSeen(); } else lock('start'); }
})();
