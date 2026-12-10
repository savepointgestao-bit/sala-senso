/* Senso: modo de edição de textos e menus (10/12/2026, pedido do Luis). Só a conta dona da equipe liga (botão na Conta).
   Escolhe a visão (Paciente, Psicólogo ou Administrador, pelo modo de teste), e a barra de baixo alterna:
   - Navegar: o portal funciona normal.
   - Textos: tocar num texto deixa editar ali mesmo. A troca vale na tela na hora (e nas próximas telas, enquanto o modo estiver ligado).
   - Mover: arrastar um item para outro lugar da tela, inclusive para outro menu; ou tocar para selecionar e usar Subir, Descer,
     Excluir e + (novo item logo depois do selecionado).
   Tudo vira uma lista (antes -> depois, tela, visão) que fica no aparelho até "Limpar". "Copiar" manda a lista para colar no chat,
   e o código é ajustado depois. Nada vai para o servidor e nenhum outro usuário vê as mudanças. Nunca usa innerHTML. */
(function () {
  'use strict';
  var KEY = 'senso-editor', LIST = 'senso-editor-mudancas';
  var VIEW = { patient: 'Paciente', professional: 'Psicólogo(a)', admin: 'Administrador' };
  var h = function () { return UI.h.apply(null, arguments); };
  var INSIDE = window.top !== window;   /* dentro da moldura de celular/computador */
  var bar = null, tool = 'navegar', sel = null, obs = null, applying = false;

  function rd(k, d) { try { var v = JSON.parse(localStorage.getItem(k)); return v == null ? d : v; } catch (e) { return d; } }
  function wr(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch (e) { /* ignore */ } }
  function state() { return rd(KEY, null); }
  function list() { var l = rd(LIST, []); return Array.isArray(l) ? l : []; }
  function screen() { return (location.hash || '#/inicio').split('?')[0]; }
  function norm(t) { return String(t || '').replace(/\s+/g, ' ').trim(); }

  function add(ch) {
    var l = list();
    if (ch.tipo === 'texto') {
      /* editar de novo o mesmo texto: junta numa linha só (antes original -> depois mais novo) */
      var prev = l.filter(function (x) { return x.tipo === 'texto' && x.modo === ch.modo && x.depois === ch.antes; })[0];
      if (prev) { prev.depois = ch.depois; if (prev.depois === prev.antes) l.splice(l.indexOf(prev), 1); }
      else l.push(ch);
    } else l.push(ch);
    wr(LIST, l);
    count();
  }

  /* ---------------------------------------------------------------- textos */
  function ownText(el) {
    var t = '';
    for (var n = el.firstChild; n; n = n.nextSibling) if (n.nodeType === 3) t += n.nodeValue;
    return norm(t);
  }
  function textTarget(node) {
    for (var el = node; el && el !== document.body; el = el.parentElement) {
      if (el.closest && el.closest('.ed-bar, .sheet, .overlay, input, textarea, select, svg')) return null;
      if (ownText(el)) return el;
    }
    return null;
  }
  function editText(el) {
    if (el.getAttribute('contenteditable') === 'true') return;
    var before = norm(el.textContent);
    el.setAttribute('contenteditable', 'true');
    el.classList.add('ed-editing');
    el.focus();
    try { var r = document.createRange(); r.selectNodeContents(el); var s = getSelection(); s.removeAllRanges(); s.addRange(r); } catch (e) { /* ignore */ }
    function done(save) {
      el.removeEventListener('blur', onBlur); el.removeEventListener('keydown', onKey);
      el.removeAttribute('contenteditable'); el.classList.remove('ed-editing');
      var after = norm(el.textContent);
      if (!save) { el.textContent = before; return; }
      if (after && after !== before) { add({ tipo: 'texto', modo: state().modo, tela: screen(), antes: before, depois: after }); el.classList.add('ed-changed'); }
      else if (!after) el.textContent = before;
    }
    function onBlur() { done(true); }
    function onKey(ev) {
      if (ev.key === 'Enter' && !ev.shiftKey) { ev.preventDefault(); el.blur(); }
      else if (ev.key === 'Escape') { ev.preventDefault(); el.removeEventListener('blur', onBlur); done(false); }
    }
    el.addEventListener('blur', onBlur); el.addEventListener('keydown', onKey);
  }

  /* mostra as trocas já feitas nas telas que vão sendo desenhadas (só neste aparelho, só com o modo ligado) */
  function applyAll() {
    var st = state(); if (!st || applying) return;
    var map = {};
    list().forEach(function (c) { if (c.tipo === 'texto' && c.modo === st.modo) map[c.antes] = c.depois; });
    if (!Object.keys(map).length) return;
    applying = true;
    var w = document.createTreeWalker(document.querySelector('.app') || document.body, NodeFilter.SHOW_TEXT, null);
    var n, todo = [];
    while ((n = w.nextNode())) { var k = norm(n.nodeValue); if (k && map[k] != null && !(n.parentElement && n.parentElement.closest('.ed-bar, [contenteditable="true"]'))) todo.push([n, map[k]]); }
    todo.forEach(function (x) { x[0].nodeValue = x[1]; if (x[0].parentElement) x[0].parentElement.classList.add('ed-changed'); });
    applying = false;
  }

  /* ---------------------------------------------------------------- mover, arrastar, excluir e criar */
  var MOVABLE = '.item, .snav a, .bnav a, .side-nav a, .menu a, nav a, .tabs button, .seg button, .chip, .pref-card, .joy-item, .ed-new';
  var BOX = '.group, nav, nav.bottom, .snav, .bnav, .side-nav, .menu, .tabs, .seg, .chips, .pref-grid, .joy-group';
  function pick(el) {
    if (sel) sel.classList.remove('ed-picked');
    sel = el; if (sel) sel.classList.add('ed-picked');
    if (bar && bar.querySelector && bar.querySelector('.ed-acts')) bar.querySelector('.ed-acts').hidden = !sel || tool !== 'mover';
  }
  function label(el) { return norm(el.textContent).slice(0, 60) || el.getAttribute('aria-label') || 'item'; }
  function boxOf(el) { return el && el.parentElement && el.parentElement.closest(BOX) || (el && el.parentElement); }
  function boxName(box) {
    if (!box) return '?';
    var t = box.getAttribute('aria-label');
    if (t) return t;
    var prev = box.previousElementSibling;
    if (prev && /group-title|^H[1-4]$/.test(prev.className + ' ' + prev.tagName)) return norm(prev.textContent);
    if (box.closest('.bottom, .bnav')) return 'Menu de baixo';
    if (box.closest('.side, .side-nav, .snav')) return 'Menu lateral';
    var h1 = document.querySelector('.app h1');
    return 'lista' + (h1 ? ' de ' + norm(h1.textContent) : '');
  }
  function items(box) { return Array.prototype.filter.call(box.querySelectorAll(MOVABLE), function (c) { return c.offsetParent !== null; }); }
  function recordMove(el, fromBox) {
    var to = boxOf(el);
    add({ tipo: 'mover', modo: state().modo, tela: screen(), item: label(el), de: boxName(fromBox), para: boxName(to), ordem: items(to).map(label) });
  }
  function move(dir) {
    if (!sel || !sel.parentElement) return;
    var from = boxOf(sel);
    var sib = dir < 0 ? sel.previousElementSibling : sel.nextElementSibling;
    while (sib && sib.matches && !sib.matches(MOVABLE)) sib = dir < 0 ? sib.previousElementSibling : sib.nextElementSibling;
    if (!sib) { UI.toast(dir < 0 ? 'Já é o primeiro.' : 'Já é o último.'); return; }
    if (dir < 0) sel.parentElement.insertBefore(sel, sib); else sel.parentElement.insertBefore(sib, sel);
    recordMove(sel, from);
  }
  function remove() {
    if (!sel) return;
    add({ tipo: 'excluir', modo: state().modo, tela: screen(), item: label(sel), de: boxName(boxOf(sel)) });
    sel.classList.add('ed-removed'); sel.hidden = true; pick(null);
  }
  function create() {
    if (!sel) { UI.toast('Toque primeiro no item que vai ficar antes do novo.'); return; }
    var ref = sel;
    var input = h('input', { type: 'text', class: 'input', maxlength: '60', 'aria-label': 'Nome do item novo', placeholder: 'Ex.: Relatórios' });
    var s = UI.sheet({ title: 'Novo item', small: true, content: [
      h('p', { class: 'muted' }, 'Vai ficar logo depois de "' + label(ref) + '", em ' + boxName(boxOf(ref)) + '.'), input,
      h('div', { class: 'dialog-actions' }, UI.button('Criar', { onclick: function () {
        var name = norm(input.value);
        if (!name) { input.focus(); return; }
        var el = ref.cloneNode(true);
        el.classList.remove('ed-picked'); el.classList.add('ed-new'); el.removeAttribute('href'); el.removeAttribute('id');
        var w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT, null), n, first = true;
        while ((n = w.nextNode())) { if (!norm(n.nodeValue)) continue; n.nodeValue = first ? name : ''; first = false; }
        ref.parentElement.insertBefore(el, ref.nextSibling);
        add({ tipo: 'criar', modo: state().modo, tela: screen(), item: name, em: boxName(boxOf(el)), depoisDe: label(ref) });
        s.close(); pick(el);
      } }), UI.button('Cancelar', { variant: 'ghost', onclick: function () { s.close(); } }))
    ] });
  }

  /* arrastar com o dedo ou o mouse: solta antes ou depois de outro item, em qualquer menu ou lista da tela */
  var drag = null;
  function onDown(ev) {
    if (!state() || tool !== 'mover' || ev.button > 0) return;
    if (ev.target.closest && ev.target.closest(SKIP_UI)) return;
    var it = ev.target.closest && ev.target.closest(MOVABLE);
    if (!it) return;
    drag = { el: it, x: ev.clientX, y: ev.clientY, on: false, from: boxOf(it), ghost: null, mark: null, touch: ev.pointerType === 'touch' };
    /* no dedo: segurar um instante para arrastar; arrastar direto continua rolando a tela */
    if (!drag.touch) ev.preventDefault();   /* mouse: sem selecionar texto */
    if (drag.touch) { var d0 = drag; d0.timer = setTimeout(function () { if (drag === d0) { startDrag(d0.x, d0.y); if (navigator.vibrate) navigator.vibrate(15); } }, 350); }
  }
  function startDrag(x, y) {
    drag.on = true;
    var r = drag.el.getBoundingClientRect();
    drag.ghost = drag.el.cloneNode(true); drag.ghost.className += ' ed-ghost';
    drag.ghost.style.width = r.width + 'px'; drag.ghost.style.height = r.height + 'px';
    drag.dx = drag.x - r.left; drag.dy = drag.y - r.top;
    drag.ghost.style.transform = 'translate(' + (x - drag.dx) + 'px,' + (y - drag.dy) + 'px)';
    document.body.appendChild(drag.ghost);
    drag.el.classList.add('ed-dragging');
    pick(drag.el);
  }
  function target(x, y) {
    var under = document.elementFromPoint(x, y);
    if (!under || (drag.ghost && drag.ghost.contains(under))) return null;
    var it = under.closest && under.closest(MOVABLE);
    if (it && it !== drag.el && !drag.el.contains(it)) {
      var r = it.getBoundingClientRect(), horiz = r.width < r.height * 2.2 && getComputedStyle(it.parentElement).display.indexOf('flex') >= 0 && getComputedStyle(it.parentElement).flexDirection.indexOf('row') === 0;
      var after = horiz ? x > r.left + r.width / 2 : y > r.top + r.height / 2;
      return { ref: it, after: after };
    }
    var box = under.closest && under.closest(BOX);
    return box ? { box: box } : null;
  }
  function onMove(ev) {
    if (!drag) return;
    if (!drag.on) {
      if (Math.abs(ev.clientX - drag.x) + Math.abs(ev.clientY - drag.y) < 8) return;
      if (drag.touch) { clearTimeout(drag.timer); drag = null; return; }   /* rolou antes de segurar: é rolagem */
      startDrag(ev.clientX, ev.clientY);
    }
    ev.preventDefault();
    drag.ghost.style.transform = 'translate(' + (ev.clientX - drag.dx) + 'px,' + (ev.clientY - drag.dy) + 'px)';
    if (drag.mark) drag.mark.classList.remove('ed-drop-before', 'ed-drop-after', 'ed-drop-in');
    var t = target(ev.clientX, ev.clientY);
    drag.t = t;
    if (t && t.ref) { drag.mark = t.ref; t.ref.classList.add(t.after ? 'ed-drop-after' : 'ed-drop-before'); }
    else if (t && t.box) { drag.mark = t.box; t.box.classList.add('ed-drop-in'); }
  }
  function onUp(ev) {
    if (!drag) return;
    var d = drag; drag = null;
    clearTimeout(d.timer);
    if (!d.on) return;
    ev.preventDefault();
    d.ghost.remove(); d.el.classList.remove('ed-dragging');
    if (d.mark) d.mark.classList.remove('ed-drop-before', 'ed-drop-after', 'ed-drop-in');
    var t = d.t;
    if (!t) return;
    if (t.ref) t.ref.parentElement.insertBefore(d.el, t.after ? t.ref.nextSibling : t.ref);
    else {
      var list0 = items(t.box), last = list0[list0.length - 1];
      if (last && last !== d.el) last.parentElement.insertBefore(d.el, last.nextSibling); else t.box.appendChild(d.el);
    }
    recordMove(d.el, d.from);
    swallow = true; setTimeout(function () { swallow = false; }, 50);
  }
  var swallow = false;

  /* ---------------------------------------------------------------- cliques */
  var SKIP_UI = '.ed-bar, .sheet, .overlay, .toast, .ed-stage';
  function onClick(ev) {
    if (!state() || tool === 'navegar') return;
    if (ev.target.closest && ev.target.closest(SKIP_UI)) return;
    if (tool === 'textos') {
      var t = textTarget(ev.target);
      if (!t) return;
      ev.preventDefault(); ev.stopPropagation();
      editText(t);
    } else if (tool === 'mover') {
      var m = ev.target.closest && ev.target.closest(MOVABLE);
      ev.preventDefault(); ev.stopPropagation();
      if (swallow) return;
      if (m) pick(m); else UI.toast('Toque num item ou arraste para outro lugar.');
    }
  }

  /* ---------------------------------------------------------------- lista */
  function asText() {
    var l = list();
    if (!l.length) return '';
    var out = ['Mudanças no Senso (' + l.length + ')', ''];
    l.forEach(function (c, i) {
      var head = (i + 1) + '. [' + (VIEW[c.modo] || c.modo) + '] ' + c.tela;
      if (c.tipo === 'texto') out.push(head, '   Antes: ' + c.antes, '   Depois: ' + c.depois, '');
      else if (c.tipo === 'mover') out.push(head, '   Mover "' + c.item + '"' + (c.de && c.de !== c.para ? ' de "' + c.de + '" para "' + c.para + '"' : ' em "' + c.para + '"') + '. Ordem nova: ' + c.ordem.join(' | '), '');
      else if (c.tipo === 'excluir') out.push(head, '   Excluir "' + c.item + '" de "' + c.de + '"', '');
      else if (c.tipo === 'criar') out.push(head, '   Criar "' + c.item + '" em "' + c.em + '", depois de "' + c.depoisDe + '"', '');
    });
    return out.join('\n');
  }
  function copy() {
    var t = asText();
    if (!t) { UI.toast('Nenhuma mudança ainda.'); return; }
    var done = function () { UI.toast('Lista copiada. Cole no chat.', 'circle-check'); };
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(t).then(done, function () { save(t); });
    else save(t);
  }
  function save(t) {
    var name = 'senso-mudancas-' + new Date().toISOString().slice(0, 10) + '.txt';
    if (window.Native && Native.saveFile) { try { UI.toast('Salvo em ' + Native.saveFile(name, 'text/plain', t) + '.', 'circle-check'); return; } catch (e) { /* segue */ } }
    var a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([t], { type: 'text/plain' })); a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
  }
  function showList() {
    var l = list();
    var s = UI.sheet({ title: 'Mudanças (' + l.length + ')', content: [
      l.length ? h('pre', { class: 'ed-list' }, asText()) : h('p', { class: 'muted' }, 'Nenhuma mudança ainda.'),
      h('div', { class: 'dialog-actions' },
        UI.button('Copiar', { icon: 'copy', onclick: copy }),
        l.length ? UI.button('Limpar tudo', { variant: 'ghost', onclick: function () {
          UI.confirmBox({ title: 'Limpar a lista?', text: 'As ' + l.length + ' mudanças somem deste aparelho.', ok: 'Limpar', danger: true }).then(function (y) { if (y) { wr(LIST, []); count(); s.close(); refresh(); } });
        } }) : null)
    ] });
  }

  /* ---------------------------------------------------------------- barra */
  var cnt;
  function count() { if (cnt) cnt.textContent = list().length + (list().length === 1 ? ' mudança' : ' mudanças'); }
  function setTool(t) {
    tool = t;
    var st0 = state(); if (st0 && !INSIDE) { st0.ferramenta = t; wr(KEY, st0); }
    if (frame) { try { var w = frame.querySelector('iframe').contentWindow; if (w.Editor) w.Editor.tool(t); } catch (e) { /* ignore */ } }
    if (sel && t !== 'mover') { sel.classList.remove('ed-picked'); sel = null; }
    document.documentElement.setAttribute('data-editor', t);
    if (bar && bar.querySelectorAll) Array.prototype.forEach.call(bar.querySelectorAll('[data-tool]'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-tool') === t ? 'true' : 'false'); });
    if (bar && bar.querySelector && bar.querySelector('.ed-acts')) {
      bar.querySelector('.ed-acts').hidden = t !== 'mover' || !sel;
      bar.querySelector('.ed-hint').textContent = t === 'textos' ? 'Toque num texto para mudar. Enter salva, Esc desfaz.' : (t === 'mover' ? 'Arraste um item (no celular, segure e arraste) ou toque para selecionar.' : 'O Senso funciona normal: role e navegue.');
    }
  }
  function toolBtn(t, label) { return h('button', { type: 'button', class: 'ed-tool', 'data-tool': t, 'aria-pressed': 'false', onclick: function () { setTool(t); } }, label); }
  function mountBar() {
    var st = state();
    if (!st || bar) return;
    if (INSIDE) { document.documentElement.classList.add('ed-inside'); setTool(st.ferramenta || 'textos'); bar = document.createElement('i'); return; }   /* na moldura: a barra de fora comanda */
    cnt = h('button', { type: 'button', class: 'ed-count', onclick: showList });
    bar = h('div', { class: 'ed-bar', role: 'toolbar', 'aria-label': 'Modo de edição' },
      h('div', { class: 'ed-row' }, h('b', null, 'Editando: ' + (VIEW[st.modo] || st.modo)), cnt,
        h('button', { type: 'button', class: 'ed-exit', onclick: stop }, 'Sair')),
      h('div', { class: 'ed-row' },
        h('span', { class: 'ed-seg' }, toolBtn('navegar', 'Navegar'), toolBtn('textos', 'Textos'), toolBtn('mover', 'Mover')),
        h('span', { class: 'ed-seg ed-devs' },
          h('button', { type: 'button', class: 'ed-dev', 'data-dev': 'celular', 'aria-pressed': 'false', 'aria-label': 'Ver como celular', onclick: function () { device('celular'); } }, UI.svg('smartphone', 16)),
          h('button', { type: 'button', class: 'ed-dev', 'data-dev': 'computador', 'aria-pressed': 'false', 'aria-label': 'Ver como computador', onclick: function () { device('computador'); } }, UI.svg('monitor', 16)))),
      h('div', { class: 'ed-row ed-acts', hidden: true },
        h('button', { type: 'button', 'aria-label': 'Subir', onclick: function () { move(-1); } }, UI.svg('arrow-up', 16)),
        h('button', { type: 'button', 'aria-label': 'Descer', onclick: function () { move(1); } }, UI.svg('arrow-down', 16)),
        h('button', { type: 'button', 'aria-label': 'Novo item depois do selecionado', onclick: create }, UI.svg('plus', 16), 'Novo'),
        h('button', { type: 'button', class: 'ed-del', onclick: remove }, UI.svg('trash-2', 16), 'Excluir')),
      h('div', { class: 'ed-row ed-hint' }));
    document.body.appendChild(bar);
    count(); setTool(tool);
    var fit = function () { if (bar && bar.offsetHeight) document.documentElement.style.setProperty('--ed-h', bar.offsetHeight + 'px'); };
    fit(); window.addEventListener('resize', fit); new MutationObserver(fit).observe(bar, { childList: true, subtree: true, characterData: true, attributes: true });
    if (!INSIDE && st.tela) setTimeout(function () { device(st.tela); }, 50);
  }
  /* ---------------------------------------------------------------- celular x computador
     Abre o próprio Senso numa moldura do tamanho escolhido (o modo de edição continua lá dentro, com a mesma lista).
     No computador a moldura de celular fica no tamanho real; no celular a de computador encolhe para caber. */
  var frame = null;
  var SIZES = { celular: [390, 844], computador: [1366, 820] };
  function device(kind) {
    if (frame) { frame.remove(); frame = null; document.documentElement.classList.remove('ed-framed'); }
    var st = state(); st.tela = kind; wr(KEY, st);
    if (bar) Array.prototype.forEach.call(bar.querySelectorAll('[data-dev]'), function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-dev') === kind ? 'true' : 'false'); });
    var native = kind === 'celular' ? window.innerWidth <= 700 : window.innerWidth > 1000;
    if (native) return;
    var sz = SIZES[kind];
    var room = window.innerWidth - 24, roomH = window.innerHeight - (bar ? bar.offsetHeight : 0) - 24;
    var k = Math.min(1, room / sz[0], roomH / sz[1]);
    var ifr = h('iframe', { class: 'ed-iframe', title: 'Senso em ' + kind, src: location.pathname + location.search + location.hash });
    ifr.style.width = sz[0] + 'px'; ifr.style.height = sz[1] + 'px'; ifr.style.transform = 'scale(' + k + ')';
    var box = h('div', { class: 'ed-device ' + kind }, ifr);
    box.style.width = Math.round(sz[0] * k) + 'px'; box.style.height = Math.round(sz[1] * k) + 'px';
    frame = h('div', { class: 'ed-stage' }, box);
    document.body.appendChild(frame);
    document.documentElement.classList.add('ed-framed');
  }

  function refresh() {
    if (!state()) return;
    if (!bar || (!INSIDE && !bar.isConnected)) { bar = null; mountBar(); }
    applyAll();
  }

  function start(modo) {
    wr(KEY, { modo: modo });
    tool = 'textos';
    refresh();
    setTool('textos');
  }
  function stop() {
    try { localStorage.removeItem(KEY); } catch (e) { /* ignore */ }
    if (bar) bar.remove(); bar = null;
    if (sel) sel.classList.remove('ed-picked'); sel = null;
    document.documentElement.removeAttribute('data-editor');
    UI.toast(list().length ? 'Modo de edição desligado. A lista continua salva.' : 'Modo de edição desligado.');
    location.reload();
  }

  document.addEventListener('click', onClick, true);
  document.addEventListener('pointerdown', onDown, true);
  document.addEventListener('pointermove', onMove, { capture: true, passive: false });
  document.addEventListener('pointerup', onUp, true);
  document.addEventListener('dragstart', function (ev) { if (state() && tool === 'mover') ev.preventDefault(); }, true);   /* link e imagem não viram arrasto do navegador */
  document.addEventListener('touchmove', function (ev) { if (drag && drag.on) ev.preventDefault(); }, { passive: false });
  document.addEventListener('pointercancel', function () { if (drag && drag.ghost) { drag.ghost.remove(); drag.el.classList.remove('ed-dragging'); } drag = null; }, true);
  obs = new MutationObserver(function () { if (state() && !applying) { clearTimeout(obs.t); obs.t = setTimeout(refresh, 60); } });
  obs.observe(document.body, { childList: true, subtree: true });
  window.addEventListener('load', refresh);
  window.addEventListener('storage', function (e) { if (e.key === LIST) count(); });
  window.Editor = { tool: function (t) { setTool(t); }, start: start, stop: stop, active: function () { return !!state(); }, list: list, text: asText, modo: function () { var s = state(); return s && s.modo; } };
})();
