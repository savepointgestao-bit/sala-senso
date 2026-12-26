/* Assistente do psicologo (16/12/2026): perguntas prontas sobre a agenda, os pacientes e o financeiro, SEM IA e sem custo.
   Botoes e palavras-chave; as respostas vem direto do banco (as mesmas chamadas das telas). Abre pelo botao no topo das telas do psicologo.
   Usa o visual da conversa do paciente (assistente.css). A conversa fica so na memoria e some ao fechar a conta. */
(function () {
  'use strict';
  var h = UI.h, dt = UI.dt;
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function norm(s) { return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim(); }
  var PLACEHOLDER = 'Pergunte, por exemplo: quem faltou?';
  var ACTIVE = ['scheduled', 'done', 'no_show', 'requested', 'reschedule_proposed'];
  var LABEL = { scheduled: 'marcada', done: 'realizada', no_show: 'faltou', requested: 'pedido', reschedule_proposed: 'aguardando o paciente' };

  /* palavras-chave de cada pergunta (sem acento, minusculas), na ordem em que sao testadas */
  var INTENTS = [
    ['marcar', /^(marca|marcar|agenda|agendar)\b|nova consulta/],
    ['faltas', /falt|nao veio|nao vieram|no.?show/],
    ['devendo', /deve|devendo|atras|pagar|pagamento|cobra|receber/],
    ['pedidos', /pedido|solicita|esperando/],
    ['sumidos', /sumid|sem consulta|parad|nao volt|ha mais de|faz tempo/],
    ['hoje', /\bhoje\b/],
    ['amanha', /amanha/],
    ['semana', /semana|proximos/],
    ['mes', /quanto|recebi|faturei|ganhei|\bmes\b|financeiro|resumo/],
    ['ficha', /ficha|abrir|abre|prontuario|paciente/]
  ];

  function createChat(ctx, host) {
    var first = UI.firstName(ctx.me.profile.full_name);
    var chain = Promise.resolve();
    var patients = null;

    var log = h('div', { class: 'chat-log', role: 'log', 'aria-live': 'polite', 'aria-label': 'Conversa com o assistente' });
    var opts = h('div', { class: 'chat-opts', role: 'group', 'aria-label': 'Perguntas prontas' });
    var scrollBox = h('div', { class: 'chat-scroll' }, log, opts);
    var input = h('input', { type: 'text', class: 'chat-input', maxlength: 120, autocomplete: 'off', 'aria-label': 'Escreva sua pergunta', placeholder: PLACEHOLDER });
    var pickName = null;   /* esperando o nome de um paciente (marcar ou abrir ficha) */
    var form = h('form', { class: 'chat-form', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      var v = input.value.trim();
      if (!v) return;
      input.value = '';
      clear(opts);
      later(function () { bubble('me', v); });
      var p = pickName; pickName = null; input.placeholder = PLACEHOLDER;
      later(function () { return p ? p(v) : route(v); });
    } }, input, h('button', { type: 'submit', class: 'chat-send', 'aria-label': 'Enviar' }, UI.svg('send', 20)));
    /* falar a pergunta (voz do aparelho, sem custo): o texto ouvido vai direto como pergunta */
    var mic = UI.micButton ? UI.micButton({ label: 'Falar a pergunta', text: '', onText: function (t) { input.value = t; if (form.requestSubmit) form.requestSubmit(); else form.dispatchEvent(new Event('submit', { cancelable: true })); } }) : null;
    if (mic) { mic.classList.add('chat-mic'); form.insertBefore(mic, form.lastChild); }
    var head = h('header', { class: 'chat-head' }, h('span', { class: 'chat-av' }, BotAvatar.svg(38, 'ok')),
      h('div', { class: 'grow' }, h('h2', { class: 'chat-title', id: 'pchat-title' }, 'Assistente'), null),
      h('button', { type: 'button', class: 'chat-ibtn', 'aria-label': 'Fechar o assistente', onclick: function () { host.close(); } }, UI.svg('x', 22)));
    var panel = h('section', { class: 'chat pro-chat', role: 'dialog', 'aria-modal': 'false', 'aria-labelledby': 'pchat-title', tabindex: '-1' }, head, scrollBox, form);
    panel.hidden = true;

    function later(fn) { chain = chain.then(fn).catch(function (e) { Diag.error('assistente-pro', e); bubble('bot', h('p', null, UI.errorText ? UI.errorText(e) : 'Não consegui buscar agora. Tente de novo.')); menu(); }); return chain; }
    function scroll() { scrollBox.scrollTop = scrollBox.scrollHeight; }
    function bubble(kind, content) {
      var b = h('div', { class: 'bubble ' + kind }, content);
      log.appendChild(h('div', { class: 'brow ' + kind }, kind === 'bot' ? h('span', { class: 'bav' }, BotAvatar.svg(30, 'ok')) : null, b));
      scroll();
      return b;
    }
    function say(content) { return bubble('bot', typeof content === 'string' ? h('p', null, content) : content); }
    function list(title, rows, empty) {
      if (!rows.length) return say(empty);
      return say(h('div', null, h('p', null, title), h('ul', { class: 'pchat-list' }, rows.map(function (r) {
        return h('li', null, r.href ? h('a', { href: r.href, onclick: function () { host.close(true); } }, r.main) : h('b', null, r.main), r.sub ? h('span', { class: 'pchat-sub' }, r.sub) : null);
      }))));
    }
    function chips(items) {
      clear(opts);
      items.forEach(function (it) {
        opts.appendChild(h('button', { type: 'button', class: 'chip ' + (it.kind || ''), onclick: function () {
          clear(opts);
          later(function () { bubble('me', it.label); });
          later(it.run);
        } }, it.icon ? UI.svg(it.icon, 18) : null, it.label));
      });
      scroll();
    }
    function menu() {
      chips([
        { label: 'Agenda de hoje', icon: 'calendar-days', run: function () { return agenda(0, 0, 'hoje'); } },
        { label: 'Agenda de amanhã', icon: 'calendar-days', run: function () { return agenda(1, 1, 'amanhã'); } },
        { label: 'Próximos 7 dias', icon: 'calendar-days', run: function () { return agenda(0, 6, 'nos próximos 7 dias'); } },
        { label: 'Quem faltou este mês?', icon: 'user-x', run: faltas },
        { label: 'Quem está devendo?', icon: 'wallet', run: devendo },
        { label: 'Sem consulta há 30 dias', icon: 'clock', run: sumidos },
        { label: 'Pedidos esperando', icon: 'inbox', run: pedidos },
        { label: 'Resumo do mês', icon: 'chart-column', run: mes },
        { label: 'Marcar consulta', icon: 'calendar-plus', run: function () { return askName('marcar'); } },
        { label: 'Abrir ficha', icon: 'file-text', run: function () { return askName('ficha'); } }
      ]);
    }

    /* ------------------------------------------------ respostas */
    function apptRows(arr, withDay) {
      return arr.map(function (a) {
        var st = a.status === 'scheduled' && a.patient_confirmed_at ? 'confirmou presença' : (LABEL[a.status] || a.status);
        return { main: (withDay ? dt.dayLabel(dt.dayOf(a.starts_at)) + ', ' : '') + dt.hmOf(a.starts_at) + ' ' + a.full_name, sub: (a.mode === 'online' ? 'online' : 'presencial') + ', ' + st, href: '#/pacientes/' + a.record_id };
      });
    }
    function agenda(from, to, txt) {
      var t = dt.today();
      return API.agenda.view(dt.addDays(t, from), dt.addDays(t, to)).then(function (r) {
        var arr = (r.appointments || []).filter(function (a) { return ACTIVE.indexOf(a.status) >= 0; });
        list(arr.length === 1 ? '1 consulta ' + txt + ':' : arr.length + ' consultas ' + txt + ':', apptRows(arr, from !== to), 'Nenhuma consulta ' + txt + '.');
        menu();
      });
    }
    function faltas() {
      var t = dt.today();
      return API.agenda.view(t.slice(0, 8) + '01', t).then(function (r) {
        var arr = (r.appointments || []).filter(function (a) { return a.status === 'no_show'; });
        list(arr.length === 1 ? '1 falta neste mês:' : arr.length + ' faltas neste mês:', apptRows(arr, true), 'Ninguém faltou neste mês.');
        menu();
      });
    }
    function devendo() {
      return API.pro.finance.pending().then(function (arr) {
        var total = arr.reduce(function (n, x) { return n + (x.cents || 0); }, 0);
        list(arr.length ? 'A receber: ' + UI.money(total) + '.' : '', arr.map(function (x) {
          return { main: x.name, sub: UI.money(x.cents) + ', ' + x.count + (x.count === 1 ? ' sessão' : ' sessões') + ' desde ' + UI.fmtDate(x.since), href: '#/financeiro?aba=receber' };
        }), 'Ninguém está devendo.');
        menu();
      });
    }
    function sumidos() {
      var t = dt.today();
      return Promise.all([API.pro.patients(), API.agenda.view(dt.addDays(t, -30), t)]).then(function (r) {
        patients = r[0];
        var seen = {};
        (r[1].appointments || []).forEach(function (a) { if (a.status === 'done' || a.status === 'no_show' || a.status === 'scheduled') seen[a.record_id] = 1; });
        var arr = r[0].filter(function (p) { return p.status === 'active' && !p.next_appointment && !seen[p.record_id]; });
        list(arr.length === 1 ? '1 paciente ativo sem consulta nos últimos 30 dias e nada marcado:' : arr.length + ' pacientes ativos sem consulta nos últimos 30 dias e nada marcado:',
          arr.map(function (p) { return { main: p.full_name, sub: p.sessions_done ? p.sessions_done + (p.sessions_done === 1 ? ' sessão feita' : ' sessões feitas') : 'nenhuma sessão ainda', href: '#/pacientes/' + p.record_id }; }),
          'Todos os pacientes ativos tiveram consulta nos últimos 30 dias ou têm uma marcada.');
        menu();
      });
    }
    function pedidos() {
      var t = dt.today();
      return API.agenda.view(t, dt.addDays(t, 6)).then(function (r) {
        var arr = r.pending || [];
        list(arr.length === 1 ? '1 pedido esperando:' : arr.length + ' pedidos esperando:', arr.map(function (a) {
          var at = a.proposed_starts_at || a.starts_at;
          return { main: a.full_name, sub: dt.whenLabel(at) + ', ' + (LABEL[a.status] || a.status), href: '#/agenda?aba=pedidos' };
        }), 'Nenhum pedido esperando resposta.');
        menu();
      });
    }
    function mes() {
      return API.pro.finance.summary().then(function (s) {
        say(h('div', null, h('p', null, 'Em ' + dt.monthName(s.month) + ':'), h('ul', { class: 'pchat-list' },
          h('li', null, h('b', null, 'Recebido: ' + UI.money(s.received_cents)), h('span', { class: 'pchat-sub' }, s.payments_count + (s.payments_count === 1 ? ' pagamento' : ' pagamentos'))),
          h('li', null, h('b', null, 'Despesas: ' + UI.money(s.expenses_cents))),
          h('li', null, h('b', null, 'Resultado: ' + UI.money(s.result_cents))),
          h('li', null, h('b', null, 'Sessões realizadas: ' + s.sessions_done)),
          s.pending_count ? h('li', null, h('b', null, 'A receber: ' + UI.money(s.pending_cents)), h('span', { class: 'pchat-sub' }, s.pending_count + (s.pending_count === 1 ? ' sessão' : ' sessões'))) : null),
          h('p', null, h('a', { href: '#/financeiro', onclick: function () { host.close(true); } }, 'Abrir o financeiro'))));
        menu();
      });
    }

    /* marcar consulta e abrir ficha: procura o paciente pelo nome */
    function findPatients(q) {
      var STOP = /^(marcar|marca|agendar|agenda|abrir|abre|ficha|prontuario|consulta|uma|nova|paciente|da|do|de|para|pra|com|o|a)(\s+|$)/;
      var n = norm(q);
      while (STOP.test(n)) n = n.replace(STOP, '');
      return (patients ? Promise.resolve(patients) : API.pro.patients().then(function (p) { patients = p; return p; })).then(function (all) {
        var act = all.filter(function (p) { return p.status !== 'archived' && p.status !== 'transferred'; });
        if (!n) return { list: act, q: n };
        return { list: act.filter(function (p) { return norm(p.full_name + ' ' + (p.social_name || '')).indexOf(n) >= 0; }), q: n };
      });
    }
    function act(kind, p) {
      if (kind === 'ficha') { host.close(true); location.hash = '#/pacientes/' + p.record_id; return; }
      host.close(true);
      window.Screens.newAppointmentSheet({ record: { id: p.record_id, name: p.full_name } });
    }
    function askName(kind, given) {
      function handle(txt) {
        return findPatients(txt).then(function (r) {
          if (r.list.length === 1 && r.q) { say((kind === 'ficha' ? 'Abrindo a ficha de ' : 'Marcando consulta para ') + r.list[0].full_name + '.'); act(kind, r.list[0]); return; }
          if (!r.list.length) { say('Não achei ninguém com esse nome. Escreva de novo.'); wait(); return; }
          say(r.q ? 'Achei ' + r.list.length + ' pessoas. Qual delas?' : 'Qual paciente? Toque no nome ou escreva.');
          chips(r.list.slice(0, 12).map(function (p) { return { label: p.full_name, run: function () { act(kind, p); } }; }).concat([{ label: 'Voltar', icon: 'arrow-left', kind: 'ghost', run: menu }]));
          wait();
        });
      }
      function wait() { pickName = handle; input.placeholder = 'Nome do paciente'; try { input.focus(); } catch (e) { /* ignore */ } }
      return handle(given || '');
    }

    function route(text) {
      var n = norm(text);
      var hit = null;
      for (var i = 0; i < INTENTS.length && !hit; i++) if (INTENTS[i][1].test(n)) hit = INTENTS[i][0];
      if (hit === 'hoje') return agenda(0, 0, 'hoje');
      if (hit === 'amanha') return agenda(1, 1, 'amanhã');
      if (hit === 'semana') return agenda(0, 6, 'nos próximos 7 dias');
      if (hit === 'faltas') return faltas();
      if (hit === 'devendo') return devendo();
      if (hit === 'sumidos') return sumidos();
      if (hit === 'pedidos') return pedidos();
      if (hit === 'mes') return mes();
      if (hit === 'marcar') return askName('marcar', text);
      if (hit === 'ficha') return askName('ficha', text);
      say('Não entendi. Toque numa das perguntas abaixo.');
      menu();
    }

    say('Olá, ' + first + '! O que você quer saber?');
    menu();
    /* ao reabrir sem perguntas na tela (ex.: depois de abrir uma ficha), mostra o menu de novo */
    function ensureMenu() { if (!opts.firstChild) { pickName = null; input.placeholder = PLACEHOLDER; menu(); } }
    return { el: panel, scroll: scroll, input: input, ensureMenu: ensureMenu };
  }

  var W = { chat: null, ctx: null, opened: false, uid: null };
  function onKey(ev) {
    if (ev.key !== 'Escape' || !W.opened || document.querySelector('.sheet-ov, .applock')) return;
    ev.preventDefault(); P.close();
  }
  var P = window.ProAssistant = {
    attach: function (ctx) {
      var uid = ctx && ctx.me && ctx.me.profile ? ctx.me.profile.id || ctx.me.profile.full_name : null;
      if (W.uid && uid !== W.uid) P.reset();
      W.ctx = ctx; W.uid = uid;
    },
    /* botao do topo (celular e menu lateral) */
    button: function (cls) {
      return h('button', { type: 'button', class: 'icon-btn pro-bot-btn ' + (cls || ''), 'aria-label': 'Assistente', 'aria-haspopup': 'dialog', onclick: function () { P.open(); } }, BotAvatar.svg(26, 'ok'));
    },
    isOpen: function () { return W.opened; },
    open: function () {
      if (!W.ctx) return;
      if (!W.chat) { W.chat = createChat(W.ctx, P); document.body.appendChild(W.chat.el); }
      if (W.opened) return;
      W.opened = true;
      W.chat.el.hidden = false;
      W.chat.ensureMenu();
      document.documentElement.classList.add('chat-open');
      document.addEventListener('keydown', onKey);
      W.chat.scroll();
      try { W.chat.el.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    },
    close: function () {
      if (!W.opened) return;
      W.opened = false;
      if (W.chat) W.chat.el.hidden = true;
      document.documentElement.classList.remove('chat-open');
      document.removeEventListener('keydown', onKey);
    },
    reset: function () {
      P.close();
      if (W.chat && W.chat.el.parentNode) W.chat.el.parentNode.removeChild(W.chat.el);
      W.chat = null; W.ctx = null; W.uid = null;
    }
  };
  window.addEventListener('hashchange', function () { P.close(); });
})();
