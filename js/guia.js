/* Guia de primeira vez (pedido do Luis em 26/11/2026): na primeira vez que a pessoa abre uma tela importante, aparece uma janela curta
   explicando a tela (fundo quase todo escuro, passa deslizando ou pelo botao). Nas telas mais usadas (Pacientes, Agenda, Financeiro)
   fica um ? no topo para ver de novo. O resto das duvidas vai para o Suporte.
   "Ja vi" fica no aparelho, por papel. Nos testes, window.__SENSO_NO_TIPS segura a abertura automatica. Nunca usa innerHTML. */
(function () {
  'use strict';
  var h = UI.h;
  var PREFIX = 'senso-guia-';

  /* [icone, titulo, texto] por tela. Textos curtos, so o que a tela faz. */
  var PAGES = {
    pro: {
      inicio: { steps: [['house', 'Seu dia aqui', 'As consultas de hoje, os pedidos esperando e o que pede sua atenção aparecem no Início.']] },
      pacientes: { help: true, steps: [
        ['user-plus', 'Cadastre seus pacientes', 'Toque em "Novo paciente" ou mande o seu link de cadastro para a pessoa criar a própria conta.'],
        ['circle-check', 'Confira quem chegou', 'Quem se cadastra pelo seu link aparece aqui para você conferir os dados.']] },
      ficha: { steps: [['file-text', 'A ficha do paciente', 'Dados, consultas, evoluções e documentos ficam reunidos aqui.']] },
      agenda: { help: true, steps: [
        ['calendar-days', 'Sua semana', 'Veja as consultas e toque num horário livre para marcar.'],
        ['inbox', 'Pedidos', 'Os pedidos dos pacientes chegam em Pedidos para você aprovar, recusar ou sugerir outro horário.'],
        ['clock', 'Horários', 'Em Horários você define quando atende e o valor da consulta.']] },
      financeiro: { help: true, steps: [
        ['wallet', 'Recebido e a receber', 'Acompanhe o que já entrou e o que falta receber das sessões.'],
        ['receipt', 'Recibos e despesas', 'Emita recibos e anote as despesas do consultório.']] },
      saude: { steps: [['heart-pulse', 'Sua saúde no Senso', 'Uma nota de 0 a 100 que junta o consultório e a sua carga de trabalho, com o que pede atenção.']] }
    },
    patient: {
      inicio: { steps: [['house', 'Bem-vindo(a) ao Senso', 'Aqui ficam sua próxima consulta e os atalhos para o diário e o seu psicólogo(a).']] },
      diario: { steps: [['notebook-pen', 'Seu diário', 'Anote como foi o seu dia e o seu humor, quando quiser.']] },
      consultas: { steps: [['calendar-days', 'Suas consultas', 'Peça horários, confirme presença e acompanhe suas consultas aqui.']] }
    }
  };
  function keyOf(path) {
    if (/^pacientes\/[A-Za-z0-9-]+$/.test(path)) return 'ficha';
    var k = path.split('/')[0];
    return k;
  }
  function read(k) { try { return localStorage.getItem(k); } catch (e) { return null; } }
  function store(k) { try { localStorage.setItem(k, '1'); } catch (e) { /* sem armazenamento */ } }

  var openNow = null;
  function show(role, key, steps) {
    if (openNow) return;
    var prev = document.activeElement, step = 0, closed = false;
    var dots = h('div', { class: 'jt-dots' }, steps.length > 1 ? steps.map(function () { return h('span'); }) : null);
    var ico = h('span', { class: 'gd-ico' }), title = h('h2', { id: 'gd-title' }), text = h('p', { id: 'gd-text' });
    var body = h('div', { class: 'jt-body' }, ico, title, text);
    var next = UI.button('Entendi', { onclick: function () { go(step + 1, 'next'); } });
    var card = h('div', { class: 'jt-card gd-card', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'gd-title', 'aria-describedby': 'gd-text' },
      body, dots, h('div', { class: 'jt-actions' }, next));
    var ov = h('div', { class: 'jt-ov' }, card);
    openNow = ov;
    function go(i, way) {
      if (i >= steps.length) { close(); return; }
      if (i < 0) return;
      step = i;
      body.className = 'jt-body'; void body.offsetWidth; if (way) body.className = 'jt-body jt-go-' + way;
      while (ico.firstChild) ico.removeChild(ico.firstChild);
      ico.appendChild(UI.svg(steps[i][0], 28));
      title.textContent = steps[i][1]; text.textContent = steps[i][2];
      Array.prototype.forEach.call(dots.children, function (d, k) { d.className = k === i ? 'on' : ''; });
      next.textContent = i === steps.length - 1 ? 'Entendi' : 'Próximo';
    }
    function close(skipSeen) {
      if (closed) return; closed = true; openNow = null;
      if (skipSeen !== true) store(PREFIX + role + '-' + key);
      document.removeEventListener('keydown', onKey, true);
      window.removeEventListener('hashchange', onNav);
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      document.body.classList.remove('has-sheet');
      try { if (prev && prev.focus) prev.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    }
    function onKey(e) {
      if (e.key === 'Escape') { e.stopPropagation(); close(); }
      else if (e.key === 'ArrowRight') go(step + 1, 'next');
      else if (e.key === 'ArrowLeft') go(step - 1, 'prev');
    }
    var sw = null;
    card.addEventListener('pointerdown', function (e) { if (e.target.closest('button')) return; sw = { x: e.clientX, y: e.clientY }; });
    card.addEventListener('pointerup', function (e) {
      if (!sw) return; var dx = e.clientX - sw.x, dy = e.clientY - sw.y; sw = null;
      if (Math.abs(dx) < 50 || Math.abs(dx) < Math.abs(dy)) return;
      if (dx < 0) go(step + 1, 'next'); else go(step - 1, 'prev');
    });
    function onNav() { close(true); }   /* trocou de tela antes de ler: fecha e mostra de novo na proxima vez */
    window.addEventListener('hashchange', onNav);
    ov.addEventListener('mousedown', function (e) { if (e.target === ov) close(); });
    document.body.appendChild(ov);
    document.body.classList.add('has-sheet');
    document.addEventListener('keydown', onKey, true);
    go(0);
    try { next.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
  }

  /* Chamado depois de montar cada tela (app.js). */
  function route() {
    var app = document.querySelector('#app .app[data-role]');
    if (!app) return;
    var role = app.getAttribute('data-role'), path = (location.hash || '').replace(/^#\//, '').split('?')[0];
    var key = keyOf(path), page = (PAGES[role] || {})[key];
    if (!page) return;
    var head = app.querySelector('.mhead-right');
    if (page.help && head && !head.querySelector('.gd-q')) {
      head.insertBefore(h('button', { type: 'button', class: 'gd-q', 'aria-label': 'Como funciona esta tela', onclick: function () { show(role, key, page.steps); } }, UI.svg('circle-help', 20)), head.firstChild);
    }
    if (window.__SENSO_NO_TIPS || read(PREFIX + role + '-' + key) === '1') return;
    setTimeout(function () {
      if (document.querySelector('.overlay, .jt-ov') || keyOf((location.hash || '').replace(/^#\//, '').split('?')[0]) !== key) return;
      show(role, key, page.steps);
    }, 500);
  }

  window.Guia = { route: route, show: function (role, key) { var p = (PAGES[role] || {})[key]; if (p) show(role, key, p.steps); }, _prefix: PREFIX };
})();
