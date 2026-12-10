/* Atalhos do psicologo (a "bolinha"), so no APK. Pedido do Luis em 26/11/2026.
   - Na tela fica so um icone discreto acima da barra de baixo. Tocar nele mostra a bolinha; tocar na bolinha esconde de novo.
     Ela tambem some sozinha depois de usar ou de 6 s parada.
   - Arrastar a bolinha para um lado e soltar abre o atalho daquele lado (4 direcoes, escolhidas nos ajustes).
   - Segurar parada ate o anel encher (1 s por padrao) abre "Mais atalhos": os que nao estao nas direcoes.
   - Enquanto segura, aparecem o ? (como usar) e a engrenagem (ajustes) nos cantos; so ativam arrastando a bolinha ate eles.
   - Tutorial curto na primeira vez que a pessoa toca no icone.
   Ajustes e "ja viu o tutorial" ficam no aparelho. Nunca usa innerHTML. */
(function () {
  'use strict';
  var h = UI.h;
  var DIRS = ['up', 'right', 'down', 'left'];
  var DIR_LABEL = { up: 'Para cima', right: 'Para a direita', down: 'Para baixo', left: 'Para a esquerda' };
  var ACTIONS = {
    consulta: ['Marcar consulta', 'calendar-plus'],
    anotacao: ['Nova anotação', 'square-pen'],
    agenda: ['Agenda', 'calendar-days', '#/agenda'],
    pacientes: ['Pacientes', 'users', '#/pacientes'],
    pedidos: ['Pedidos', 'inbox', '#/agenda?aba=pedidos'],
    financeiro: ['Financeiro', 'wallet', '#/financeiro'],
    saude: ['Saúde', 'heart-pulse', '#/saude'],
    transcricao: ['Transcrições', 'file-text', '#/transcricao']
  };
  var CFG_KEY = 'senso-joy-ajustes', TUT_KEY = 'senso-joy-tutorial-visto', ON_KEY = 'senso-joy-ligada';   /* ON_KEY: '1' ligada, '0' desligada, vazio = ainda nao escolheu */
  var DEAD = 28, IDLE = 6000;
  var J = { root: null, cfg: null };

  function canRecord() { return !!(window.Recorder && Recorder.noteSheet); }
  function actionKeys() { return Object.keys(ACTIONS).filter(function (k) { return k !== 'anotacao' || canRecord(); }); }
  function defaults() { return { up: 'consulta', right: 'pacientes', down: canRecord() ? 'anotacao' : 'pedidos', left: 'agenda', ms: 1000 }; }
  function store(k, v) { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch (e) { /* sem armazenamento */ } }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function loadCfg() {
    var d = defaults(), c = Object.assign({}, d), keys = actionKeys();
    try { var s = JSON.parse(read(CFG_KEY) || 'null'); if (s) c = Object.assign(c, s); } catch (e) { /* padrao */ }
    DIRS.forEach(function (k) { if (keys.indexOf(c[k]) < 0) c[k] = d[k]; });
    if ([1000, 2000, 3000].indexOf(c.ms) < 0) c.ms = 1000;
    return c;
  }
  function buzz(p) { try { if (navigator.vibrate) navigator.vibrate(p || 12); } catch (e) { /* sem vibracao */ } }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  function run(key) {
    var a = ACTIONS[key];
    if (!a) return;
    if (key === 'anotacao') { if (canRecord()) Recorder.noteSheet(); return; }
    if (key === 'consulta' && window.Screens && Screens.newAppointmentSheet) {
      Screens.newAppointmentSheet({ onDone: function () { if (/^#\/(agenda|inicio)/.test(location.hash)) window.dispatchEvent(new HashChangeEvent('hashchange')); } });
      return;
    }
    if (location.hash === a[2]) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = a[2];
  }

  /* ---------------------------------------------------------------- mais atalhos, ajustes e tutorial */
  function moreSheet() {
    var used = DIRS.map(function (d) { return J.cfg[d]; });
    var sh, rows = actionKeys().filter(function (k) { return used.indexOf(k) < 0; }).map(function (k) {
      return h('button', { type: 'button', class: 'item', onclick: function () { sh.close('go'); run(k); } },
        h('span', { class: 'ico-box' }, UI.svg(ACTIONS[k][1], 20)), h('span', { class: 't' }, ACTIONS[k][0]));
    });
    sh = UI.sheet({ title: 'Mais atalhos', content: h('div', { class: 'group' }, rows) });
  }

  function settings() {
    var c = Object.assign({}, J.cfg), sels = {}, keys = actionKeys(), d = defaults();
    var rows = DIRS.map(function (dir) {
      var sel = h('select', { id: 'joy-' + dir }, keys.map(function (k) { return h('option', { value: k }, ACTIONS[k][0]); }));
      sel.value = c[dir]; sel.dataset.prev = c[dir]; sels[dir] = sel;
      sel.addEventListener('change', function () {   /* a mesma opcao em duas direcoes: as duas trocam de lugar */
        DIRS.forEach(function (o) { if (o !== dir && sels[o].value === sel.value) { sels[o].value = sel.dataset.prev; sels[o].dataset.prev = sel.dataset.prev; } });
        sel.dataset.prev = sel.value;
      });
      return h('label', { class: 'field joy-field', for: 'joy-' + dir }, h('span', null, DIR_LABEL[dir]), sel);
    });
    var radios = [[1000, '1 s'], [2000, '2 s'], [3000, '3 s']].map(function (r) {
      var inp = h('input', { type: 'radio', name: 'joy-ms', value: String(r[0]) }); inp.checked = c.ms === r[0];
      return h('label', { class: 'joy-seg' }, inp, h('span', null, r[1]));
    });
    var sh;
    var save = UI.button('Salvar', { onclick: function () {
      DIRS.forEach(function (dir) { c[dir] = sels[dir].value; });
      var r = radios.map(function (l) { return l.querySelector('input'); }).filter(function (i) { return i.checked; })[0];
      c.ms = r ? Number(r.value) : 1000;
      J.cfg = c; store(CFG_KEY, JSON.stringify(c)); paint(); sh.close('saved'); UI.toast('Atalhos salvos.', 'circle-check');
    } });
    var reset = UI.button('Voltar ao padrão', { variant: 'ghost', onclick: function () {
      DIRS.forEach(function (dir) { sels[dir].value = d[dir]; sels[dir].dataset.prev = d[dir]; });
      radios.forEach(function (l) { var i = l.querySelector('input'); i.checked = Number(i.value) === d.ms; });
    } });
    sh = UI.sheet({ title: 'Ajustes dos atalhos', content: [
      h('div', { class: 'joy-form' }, rows),
      h('div', { class: 'group-title' }, 'Segurar para abrir "Mais atalhos"'),
      h('div', { class: 'joy-segs', role: 'radiogroup', 'aria-label': 'Tempo para segurar' }, radios),
      h('div', { class: 'dialog-actions' }, save, reset)], focus: sels.up });
  }

  var STEPS = [
    ['jt-st-1', 'Arraste e solte', 'Arraste a bolinha para um lado e solte para abrir o atalho.'],
    ['jt-st-3', 'Segure para mais', 'Segure a bolinha parada até o anel encher para ver os outros atalhos.'],
    ['jt-st-4', 'Ajuda e ajustes', 'Segurando, arraste até o ? para rever esta ajuda ou até a engrenagem para trocar os atalhos.']
  ];
  /* first = primeira vez (abre sozinho): no fim, a pessoa escolhe manter ou não a bolinha (30/11). */
  function tutorial(onDone, first) {
    var prev = document.activeElement, step = 0, closed = false;
    var labs = DIRS.map(function (d) { return h('span', { class: 'jt-lab jt-' + d }, ACTIONS[J.cfg[d]][0]); });
    var stage = h('div', { class: 'jt-stage', 'aria-hidden': 'true' }, labs,
      ringSvg('jt-ring', 70, 30, 5), h('span', { class: 'jt-ball' }), h('span', { class: 'jt-finger' }),
      h('div', { class: 'jt-sheet' }, h('i'), h('i'), h('i')),
      h('span', { class: 'jt-corner jt-help' }, '?'), h('span', { class: 'jt-corner jt-gear' }, UI.svg('settings', 16)));
    var dots = h('div', { class: 'jt-dots' }, STEPS.map(function () { return h('span'); }));
    var title = h('h2', { id: 'jt-title' }), text = h('p', { id: 'jt-text' });
    var body = h('div', { class: 'jt-body' }, title, text);
    var next = UI.button('Próximo', { onclick: function () { go(step + 1, 'next'); } });
    var skip = UI.button('Pular', { variant: 'ghost', onclick: function () { close(); } });
    var actions = h('div', { class: 'jt-actions' }, skip, next);
    /* liga/desliga em todas as etapas, na própria janela (01/12) */
    var on = read(ON_KEY) !== '0';
    var onSw = UI.toggle({ value: on, label: 'Bolinha de atalhos', onChange: function (v) { on = v; store(ON_KEY, v ? '1' : '0'); } });
    var swRow = h('div', { class: 'jt-switch' }, h('span', { class: 't' }, 'Bolinha de atalhos'), onSw.el);
    var note = h('p', { class: 'jt-note' }, 'Também em Conta, Preferências.');
    var card = h('div', { class: 'jt-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'jt-title', 'aria-describedby': 'jt-text' },
      stage, dots, body, swRow, note, actions);
    var ov = h('div', { class: 'jt-ov' }, card);
    function go(i, way) {
      if (i >= STEPS.length) { close(); return; }
      if (i < 0) return;
      step = i; stage.className = 'jt-stage ' + STEPS[i][0];
      body.className = 'jt-body'; void body.offsetWidth; if (way) body.className = 'jt-body jt-go-' + way;
      title.textContent = STEPS[i][1]; text.textContent = STEPS[i][2];
      Array.prototype.forEach.call(dots.children, function (d, k) { d.className = k === i ? 'on' : ''; });
      next.textContent = i === STEPS.length - 1 ? 'Entendi' : 'Próximo';
    }
    function close() {
      if (closed) return; closed = true;
      store(TUT_KEY, '1');
      store(ON_KEY, on ? '1' : '0');
      document.removeEventListener('keydown', onKey, true);
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      document.body.classList.remove('has-sheet');
      try { (prev && prev.focus ? prev : J.ball).focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      if (!on) { sync(null, false); UI.toast('Bolinha desligada.', 'circle-check'); if (onDone) return; }
      if (onDone) onDone();
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight') go(step + 1, 'next');
      else if (e.key === 'ArrowLeft') go(step - 1, 'prev');
    }
    var sw = null;   /* deslizar o cartao para o lado: esquerda avanca, direita volta */
    card.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) return; sw = { x: e.clientX, y: e.clientY }; });
    card.addEventListener('pointerup', function (e) {
      if (!sw) return; var dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
      if (dx < 0) go(step + 1, 'next'); else go(step - 1, 'prev');
    });
    card.addEventListener('pointercancel', function () { sw = null; });
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    document.body.classList.add('has-sheet');
    document.addEventListener('keydown', onKey, true);
    go(0);
    try { next.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  function ringSvg(cls, size, r, w) {
    var NS = 'http://www.w3.org/2000/svg', s = document.createElementNS(NS, 'svg');
    s.setAttribute('class', cls); s.setAttribute('viewBox', '0 0 ' + size + ' ' + size); s.setAttribute('aria-hidden', 'true');
    ['track', 'fill'].forEach(function (k) {
      var c = document.createElementNS(NS, 'circle');
      c.setAttribute('class', k); c.setAttribute('cx', size / 2); c.setAttribute('cy', size / 2); c.setAttribute('r', r); c.setAttribute('stroke-width', w);
      if (k === 'fill') { var len = (2 * Math.PI * r).toFixed(1); c.setAttribute('stroke-dasharray', len); c.setAttribute('stroke-dashoffset', len); }
      s.appendChild(c);
    });
    return s;
  }

  /* ---------------------------------------------------------------- o icone e a bolinha */
  function build() {
    var opts = {};
    DIRS.forEach(function (d) { opts[d] = h('span', { class: 'joy-opt', 'data-dir': d, 'aria-hidden': 'true' }); });
    var hold = ringSvg('joy-hold', 92, 40, 6);
    var ball = h('button', { type: 'button', class: 'joy-ball', 'aria-label': 'Atalhos. Arraste para um lado, ou use as setas do teclado. Toque para esconder.' }, UI.svg('plus', 26));
    var launcher = h('button', { type: 'button', class: 'joy-launch', 'aria-label': 'Mostrar atalhos' }, h('span', { class: 'joy-dot' }));
    var help = h('div', { class: 'joy-corner joy-help', 'aria-hidden': 'true' }, '?');
    var gear = h('div', { class: 'joy-corner joy-gear', 'aria-hidden': 'true' }, UI.svg('settings', 22));
    var pad = h('div', { class: 'joy-pad' }, h('div', { class: 'joy-glow' }), DIRS.map(function (d) { return opts[d]; }), hold, ball);
    var root = h('div', { class: 'joy', role: 'region', 'aria-label': 'Atalhos' }, launcher, pad, help, gear);
    J.root = root; J.pad = pad; J.ball = ball; J.opts = opts;

    var start = null, dir = null, moved = false, raf = 0, longDone = false, corner = false, idle = 0;
    var fill = hold.querySelector('.fill'), CIRC = Number(fill.getAttribute('stroke-dasharray'));
    function setHot(d) { if (d === dir) return; dir = d; DIRS.forEach(function (k) { opts[k].classList.toggle('hot', k === d); }); if (d) buzz(); }
    function setCorner(c) { if (c === corner) return; corner = c; help.classList.toggle('hot', c === 'help'); gear.classList.toggle('hot', c === 'gear'); if (c) buzz(); }
    function cornerAt(x, y) {
      var m = 14, hit = function (el) { var r = el.getBoundingClientRect(); return r.width && x > r.left - m && x < r.right + m && y > r.top - m && y < r.bottom + m; };
      return hit(help) ? 'help' : (hit(gear) ? 'gear' : false);
    }
    function holdReset() { cancelAnimationFrame(raf); raf = 0; hold.classList.remove('on'); fill.setAttribute('stroke-dashoffset', CIRC); }
    function release() { start = null; ball.style.transform = ''; root.classList.remove('pressing'); pad.classList.remove('on'); setHot(null); setCorner(false); }
    function arm() { clearTimeout(idle); idle = setTimeout(function () { if (!start) hide(); }, IDLE); }
    function show() {
      root.classList.add('shown');
      try { ball.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      arm();
    }
    function hide() { clearTimeout(idle); holdReset(); release(); root.classList.remove('shown'); }
    J.hide = hide;
    function tick() {
      if (!start) return;
      var wait = Math.round(J.cfg.ms * 0.3), t = performance.now() - start.t;
      if (t >= wait) {
        hold.classList.add('on');
        var p = Math.min(1, (t - wait) / (J.cfg.ms - wait));
        fill.setAttribute('stroke-dashoffset', CIRC * (1 - p));
        if (p >= 1) { longDone = true; holdReset(); hide(); buzz([20, 40, 20]); moreSheet(); return; }
      }
      raf = requestAnimationFrame(tick);
    }

    launcher.addEventListener('click', function () {
      if (read(TUT_KEY) !== '1') { tutorial(show); return; }   /* primeira vez: a ajuda antes */
      show();
    });
    ball.addEventListener('pointerdown', function (e) {
      clearTimeout(idle);
      start = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = false; longDone = false; corner = false;
      try { ball.setPointerCapture(e.pointerId); } catch (err) { /* ok */ }
      root.classList.add('pressing'); pad.classList.add('on');
      raf = requestAnimationFrame(tick); e.preventDefault();
    });
    ball.addEventListener('pointermove', function (e) {
      if (!start) return;
      var dx = e.clientX - start.x, dy = e.clientY - start.y, dist = Math.hypot(dx, dy), k = Math.min(dist, 44) / (dist || 1);
      ball.style.transform = 'translate(' + dx * k + 'px,' + dy * k + 'px)';
      if (dist < DEAD) { setHot(null); setCorner(false); return; }
      if (!moved) holdReset();
      moved = true;
      var c = cornerAt(e.clientX, e.clientY);
      if (c) { setHot(null); setCorner(c); return; }
      setCorner(false);
      setHot(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
    });
    ball.addEventListener('pointerup', function () {
      if (!start) return;
      var held = performance.now() - start.t, d = dir, c = corner;
      holdReset(); release();
      if (longDone) return;
      if (c === 'help') { hide(); tutorial(); return; }
      if (c === 'gear') { hide(); settings(); return; }
      if (d) { hide(); run(J.cfg[d]); return; }
      if (!moved && held < 250) { hide(); try { launcher.focus({ preventScroll: true }); } catch (e) { /* ignore */ } return; }   /* toque: esconde */
      arm();
    });
    ball.addEventListener('pointercancel', function () { holdReset(); release(); arm(); });
    ball.addEventListener('contextmenu', function (e) { e.preventDefault(); });
    ball.addEventListener('keydown', function (e) {   /* teclado e leitor de tela: setas abrem direto, Esc esconde, M abre mais atalhos */
      var map = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
      if (map[e.key]) { e.preventDefault(); hide(); run(J.cfg[map[e.key]]); }
      else if (e.key === 'Escape') { hide(); launcher.focus(); }
      else if (e.key === 'm') { e.preventDefault(); hide(); moreSheet(); }
    });
    ball.addEventListener('click', function (e) { if (e.detail === 0) { hide(); launcher.focus(); } });
    document.addEventListener('pointerdown', function (e) { if (J.root && root.classList.contains('shown') && !root.contains(e.target)) hide(); });
    window.addEventListener('hashchange', function () { if (J.root) hide(); });
    return root;
  }

  function paint() {
    if (!J.opts) return;
    DIRS.forEach(function (d) {
      var a = ACTIONS[J.cfg[d]], b = J.opts[d];
      clear(b); b.appendChild(UI.svg(a[1], 20)); b.appendChild(h('span', null, a[0]));
    });
  }

  /* Liga ou desliga: so psicologo, fora do modo equipe, e so no app (window.Android). Nos testes, window.__SENSO_JOY liga no navegador. */
  var lastWanted = false;
  function sync(ctx, wanted) {
    if (wanted !== undefined && ctx !== 'pref') lastWanted = !!wanted;
    var on = !!wanted && (!!window.Android || !!window.__SENSO_JOY) && read(ON_KEY) !== '0';
    if (!on) {
      if (J.root && J.root.parentNode) J.root.parentNode.removeChild(J.root);
      J.root = null; J.opts = null; document.body.classList.remove('has-joy');
      return;
    }
    if (!J.root) { J.cfg = loadCfg(); document.body.appendChild(build()); paint(); }
    else J.hide();
    document.body.classList.add('has-joy');
    /* primeira vez no app: o tutorial abre sozinho, com a escolha no fim */
    if (read(ON_KEY) == null && !window.__SENSO_NO_TIPS && !firstShown) {
      setTimeout(function () {
        if (firstShown || !J.root || read(ON_KEY) != null || document.querySelector('.jt-ov, .sheet-ov')) return;   /* outra janela aberta: tenta na proxima tela */
        firstShown = true; tutorial(null, true);
      }, 1200);
    }
  }
  var firstShown = false;
  function available() { return !!window.Android || !!window.__SENSO_JOY; }
  function setEnabled(v) { store(ON_KEY, v ? '1' : '0'); if (v) store(TUT_KEY, '1'); sync('pref', v ? lastWanted : false); }

  window.Joystick = { sync: sync, tutorial: function () { tutorial(); }, settings: function () { settings(); }, available: available, enabled: function () { return read(ON_KEY) !== '0'; }, setEnabled: setEnabled,
    _keys: { cfg: CFG_KEY, tut: TUT_KEY, on: ON_KEY } };
})();
