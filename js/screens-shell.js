/* Moldura da area logada: menu lateral (computador), barra de baixo com "Mais" (celular), sininho de avisos nos dois perfis
   e, para o paciente, o botao "Preciso de ajuda" sempre a vista. */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};

  function go(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }

  /* ---------------------------------------------------------------- menus */
  /* Suporte, Meu psicólogo(a), Avaliações e "WhatsApp, link e avisos" moraram no menu; agora ficam dentro da Conta (os endereços
     continuam os mesmos). O Lab do paciente saiu da barra e mora no Início. */
  var UNDER_ACCOUNT = { suporte: 1, psicologo: 1, avaliacoes: 1, atendimento: 1 };
  S.menuFor = function (ctx) {
    var p = ctx.me.profile, pro = p.role === 'professional';
    var adminMode = !!ctx.admin && (ctx.mode || 'admin') === 'admin';
    if (adminMode) return { main: [['equipe', '#/equipe', 'shield-check', 'Equipe'], ['conta', '#/conta', 'user', 'Conta']], more: [] };
    if (pro) {
      return { main: [['inicio', '#/inicio', 'house', 'Início'], ['pacientes', '#/pacientes', 'users', 'Pacientes'], ['agenda', '#/agenda', 'calendar-days', 'Agenda'],
        ['financeiro', '#/financeiro', 'wallet', 'Financeiro'], ['conta', '#/conta', 'user', 'Conta']],
        /* Saude fica dentro de Conta desde 26/11 (pedido do Luis) */
        more: [],
        /* titulos do menu lateral (so no computador): [titulo, chaves dos itens embaixo dele, na ordem] */
        sections: [['Rotina', ['inicio', 'pacientes', 'agenda']], ['Gestão', ['financeiro', 'conta']]] };
    }
    /* Lab no menu do paciente (25/12, pedido do Luis): depois de Consultas, antes de Conta */
    return { main: [['inicio', '#/inicio', 'house', 'Início'], ['diario', '#/diario', 'notebook-pen', 'Diário'], ['consultas', '#/consultas', 'calendar-days', 'Consultas'],
      ['lab', '#/lab', 'flask-conical', 'Lab'], ['conta', '#/conta', 'user', 'Conta']], more: [], sections: [['Seu espaço', ['inicio', 'diario', 'consultas', 'lab']], ['Mais opções', ['conta']]] };
  };

  /* ---------------------------------------------------------------- sininho */
  var bells = [], pollTimer = null;
  function timeAgo(iso) {
    var s = Math.max(0, (Date.now() - Date.parse(iso)) / 1000);
    if (s < 60) return 'agora';
    if (s < 3600) return 'há ' + Math.floor(s / 60) + ' min';
    if (s < 86400) return 'há ' + Math.floor(s / 3600) + ' h';
    var d = UI.dt.dayOf(iso);
    return UI.dt.dayLabel(d, false);
  }
  var KIND_ICON = { appointment_requested: 'calendar-plus', appointment_approved: 'calendar-check', appointment_accepted: 'calendar-check', appointment_confirmed: 'circle-check', appointment_declined: 'calendar-x', appointment_refused: 'calendar-x',
    appointment_proposed: 'calendar-days', appointment_scheduled: 'calendar-check', appointment_moved: 'calendar-days', appointment_canceled: 'calendar-x', birthday: 'cake', patient_linked: 'user-plus', record_verified: 'circle-check',
    link_request: 'user-plus', link_invite: 'heart-handshake', link_accepted: 'circle-check', link_declined: 'user-x', transfer_received: 'arrow-right', transfer_accepted: 'circle-check', transfer_declined: 'user-x' };

  function setCounts(n) { bells.forEach(function (b) { b.set(n); }); }
  function refreshCount() {
    if (!bells.length || document.visibilityState === 'hidden') return;
    API.notify.list(1).then(function (r) { setCounts(r.unread || 0); }).catch(function () { /* sem sininho, sem problema */ });
  }
  function openBell(ctx) {
    var list = h('div', { class: 'notes', 'aria-live': 'polite' }, UI.loading());
    var sh;
    function draw(r) {
      UI.clear(list);
      if (!r.items.length) { list.appendChild(h('p', { class: 'muted center' }, 'Nenhum aviso por enquanto.')); return; }
      r.items.forEach(function (n) {
        var inner = [h('span', { class: 'ico-box' + (n.read ? '' : ' hot') }, UI.svg(KIND_ICON[n.kind] || 'bell', 20)),
          h('span', { class: 'grow' }, h('span', { class: 't' }, n.title), n.body ? h('span', { class: 's' }, n.body) : null, h('span', { class: 'when' }, timeAgo(n.created_at))),
          n.read ? null : h('i', { class: 'unread', 'aria-label': 'Não lido' })];
        var open = function () {
          API.notify.markRead([n.id]).catch(function () { /* ignore */ }).then(function () { refreshCount(); });
          sh.close('go');
          if (n.link) go(n.link);
        };
        list.appendChild(h('button', { type: 'button', class: 'bell-item' + (n.read ? '' : ' unread-row'), onclick: open }, inner));
      });
    }
    var all = UI.button('Marcar todas como lidas', { variant: 'ghost', onclick: function () {
      API.notify.markRead(null).then(function () { setCounts(0); return API.notify.list(30); }).then(draw);
    } });
    var isPro = ctx.me.profile.role === 'professional';
    sh = UI.sheet({ title: 'Avisos', content: [list, h('div', { class: 'bell-foot' }, all,
      isPro ? h('a', { class: 'btn ghost', href: '#/atendimento', onclick: function () { sh.close('go'); } }, UI.svg('sliders-horizontal', 18), 'Escolher o que receber') : null)] });
    API.notify.list(30).then(function (r) { setCounts(r.unread || 0); draw(r); }).catch(function (e) {
      Diag.error('avisos', e); UI.clear(list); list.appendChild(UI.notice('bad', 'Não foi possível carregar os avisos agora.'));
    });
  }
  function bellButton(ctx) {
    var n = h('span', { class: 'bell-n hide', 'aria-hidden': 'true' });
    var b = h('button', { type: 'button', class: 'bell', 'aria-label': 'Avisos', onclick: function () { openBell(ctx); } }, UI.svg('bell', 22), n);
    bells.push({ set: function (c) {
      n.textContent = c > 9 ? '9+' : String(c);
      n.classList.toggle('hide', !c);
      b.setAttribute('aria-label', c ? 'Avisos, ' + c + (c === 1 ? ' não lido' : ' não lidos') : 'Avisos');
    } });
    return b;
  }

  /* ---------------------------------------------------------------- moldura */
  S.shell = function (ctx, active, content) {
    var p = ctx.me.profile, pro = p.role === 'professional';
    var adminMode = !!ctx.admin && (ctx.mode || 'admin') === 'admin';
    var menu = S.menuFor(ctx), all = menu.main.concat(menu.more);
    if (UNDER_ACCOUNT[active]) active = 'conta';
    else if (active === 'lab' && !menu.main.some(function (it) { return it[0] === 'lab'; })) active = 'inicio';
    var activeMore = menu.more.some(function (it) { return it[0] === active; });
    bells = [];
    if (pollTimer) { clearInterval(pollTimer); pollTimer = null; }
    var withBell = !adminMode;
    /* So dentro do app do celular: avisa o bloqueio (nome na tela do PIN) e os lembretes (reprogramar os avisos). */
    if (window.AppLock) AppLock.touch(ctx);
    if (window.AppReminders) AppReminders.touch(ctx);
    var lockBtn = window.AppLock && AppLock.enabled() && S.lockButton ? S.lockButton() : null;

    function link(it) { return h('a', { href: it[1], 'aria-current': active === it[0] ? 'page' : null }, UI.svg(it[2], 22), h('span', null, it[3])); }
    /* Menu lateral com titulos por grupo (menu.sections); sem titulos, a lista corrida de antes. */
    function sideNav() {
      if (!menu.sections) return all.map(link);
      var out = [], used = {};
      function byKey(k) { for (var i = 0; i < all.length; i++) if (all[i][0] === k) return all[i]; return null; }
      menu.sections.forEach(function (sec, k) {
        out.push(h('div', { class: 'nav-label' + (k ? ' secondary' : ''), role: 'heading', 'aria-level': '2' }, sec[0]));
        sec[1].forEach(function (key) { var it = byKey(key); if (it) { out.push(link(it)); used[key] = 1; } });
      });
      all.forEach(function (it) { if (!used[it[0]]) out.push(link(it)); });
      return out;
    }
    function me(size) { return UI.avatar(p.full_name, { size: size, userId: p.id, level: !pro && ctx.progress ? ctx.progress.level : null }); }
    function helpBtn(cls) {
      return h('a', { class: 'help-btn ' + cls, href: '#/ajuda', 'aria-current': active === 'ajuda' ? 'page' : null, 'aria-label': 'Preciso de ajuda' }, UI.svg('life-buoy', 20), h('span', { class: 'lbl' }, 'Preciso de ajuda'));
    }
    var withHelp = !pro && !adminMode;
    /* "Ouvir a tela" (Preferências): lê o conteúdo da tela com a voz do aparelho. Toque de novo para parar. */
    function readBtn(cls) {
      if (!window.A11y || !A11y.reader()) return null;
      var b = h('button', { type: 'button', class: 'icon-btn read-btn ' + cls, 'aria-label': 'Ouvir a tela', 'aria-pressed': 'false', onclick: function () {
        if (A11y.speaking()) { A11y.stop(); b.setAttribute('aria-pressed', 'false'); return; }
        var main = document.getElementById('conteudo');
        if (A11y.speak(main ? main.innerText : '', function () { b.setAttribute('aria-pressed', 'false'); })) b.setAttribute('aria-pressed', 'true');
      } }, UI.svg('volume-2', 20));
      return b;
    }
    if (pro && !adminMode && window.Recorder) Recorder.attach(ctx);   /* so no APK: barra "Gravando" e avisos pendentes da gravacao */
    if (withHelp && window.Assistant) Assistant.attach(ctx);   /* botao redondo do assistente em todas as telas do paciente */
    var proBot = pro && !adminMode && window.ProAssistant;   /* assistente do psicologo (16/12): botao no topo, sem IA */
    if (proBot) ProAssistant.attach(ctx);

    var moreBtn = menu.more.length ? h('button', { type: 'button', class: 'more-btn', 'aria-current': activeMore ? 'page' : null, 'aria-haspopup': 'dialog', onclick: function () {
      var rows = menu.more.map(function (it) {
        return h('a', { class: 'item', href: it[1], onclick: function () { sh.close('go'); } }, h('span', { class: 'ico-box' }, UI.svg(it[2], 20)), h('span', { class: 't' }, it[3]), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
      });
      var sh = UI.sheet({ title: 'Mais', content: h('div', { class: 'group' }, rows) });
    } }, UI.svg('ellipsis', 22), h('span', null, 'Mais')) : null;

    var node = h('div', { class: 'app', 'data-assist': withHelp ? '1' : null, 'data-joy': pro && !adminMode ? '1' : null, 'data-role': adminMode ? null : (pro ? 'pro' : 'patient') },   /* joystick do psicologo (so no APK: joystick.js) */
      h('a', { class: 'skip-link', href: '#conteudo' }, 'Pular para o conteúdo'),
      h('aside', { class: 'side' },
        h('div', { class: 'side-top' }, UI.brand('#/inicio'), readBtn('side-read'), proBot ? ProAssistant.button('side-bot') : null, withBell ? bellButton(ctx) : null),
        h('nav', { 'aria-label': 'Menu principal' }, sideNav()),
        withHelp ? helpBtn('side-help') : null,
        S.modeSwitch(ctx, true),
        h('div', { class: 'me' }, me(),
          h('div', { class: 'who' }, h('b', null, p.full_name), pro && !adminMode && S.planTag && Plans.mine(ctx) ? h('div', { class: 'plan-line' }, S.planTag(ctx)) : null))),
      h('div', null,
        h('header', { class: 'mhead' }, UI.brand('#/inicio'),
          h('div', { class: 'mhead-right' },
            withHelp ? helpBtn('mhead-help') : null,
            readBtn('mhead-read'),
            proBot ? ProAssistant.button('mhead-bot') : null,
            lockBtn,
            withBell ? bellButton(ctx) : null,
            h('a', { class: 'mhead-me', href: '#/conta', 'aria-label': 'Minha conta' }, me()))),
        h('main', { class: 'main', id: 'conteudo', tabindex: '-1' }, content)),
      h('nav', { class: 'bottom', 'aria-label': 'Menu' }, menu.main.map(link), moreBtn));
    if (withBell) {
      refreshCount();
      pollTimer = setInterval(refreshCount, 60000);
    }
    return node;
  };

  /* Cartao de aviso fixo no topo do inicio quando ha novidade importante (ex.: pedidos de consulta aguardando). */
  /* Aviso de gravacao, mostrado junto de tudo que o paciente toca para confirmar uma consulta (o aceite entra sozinho, sem caixinha). */
  S.REC_NOTICE = 'Ao confirmar, você autoriza que seu(sua) psicólogo(a) grave a consulta só para transcrever e montar o relatório. O áudio é apagado depois. Você pode desligar em Conta.';
  S.recordNote = function () { return h('p', { class: 'small muted mb0 rec-note' }, UI.svg('mic', 14), ' ', S.REC_NOTICE); };

  S.pendingStrip = function (icon, text, href, actionLabel, onAction, note) {
    if (onAction) {
      /* Com onAction o botao faz a acao ali mesmo (um toque), sem abrir outra tela. */
      var btn = h('button', { type: 'button', class: 'btn auto sm', 'data-label': actionLabel || 'Ver', onclick: function () { onAction(btn); } }, actionLabel || 'Ver');
      return h('div', { class: 'cta-card strip' + (note ? ' with-note' : '') }, h('span', { class: 'ico-box' }, UI.svg(icon, 22)), h('div', { class: 'grow' }, h('div', { class: 't' }, text), note ? h('div', { class: 's rec-note' }, note) : null), btn);
    }
    return h('a', { class: 'cta-card strip', href: href }, h('span', { class: 'ico-box' }, UI.svg(icon, 22)), h('div', { class: 'grow' }, h('div', { class: 't' }, text)),
      h('span', { class: 'btn auto sm' }, actionLabel || 'Ver'));
  };
})();
