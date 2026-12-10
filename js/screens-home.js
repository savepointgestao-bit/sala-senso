/* Area logada: moldura (menu lateral no computador, barra embaixo no celular), inicio de cada perfil e a tela Conta. */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};

  function go(hash) { location.hash = hash; }
  function refresh() { window.dispatchEvent(new HashChangeEvent('hashchange')); }   /* redesenha a tela atual */
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  /* ---------------------------------------------------------------- moldura */
  /* Rotulo do tipo de conta. A equipe (admin) aparece como "Administrador" no modo padrao; nos modos de teste, como o tipo escolhido. */
  S.roleLabel = function (ctx) {
    if (ctx.admin) return ctx.mode === 'professional' ? 'Psicólogo(a)' : (ctx.mode === 'patient' ? 'Paciente' : 'Administrador');
    return ctx.me.profile.role === 'professional' ? 'Psicólogo(a)' : 'Paciente';
  };

  /* ---------------------------------------------------------------- plano do psicologo (Free, Pro, Pro AI)
     Etiqueta com o plano; tocar abre a janela dos planos. O que cada plano libera e o upgrade ainda nao foram definidos
     (o Luis define depois): a janela mostra os tres planos, marca o atual e tem o botao de upgrade sem cobranca ligada. */
  S.planTag = function (ctx) {
    var plan = Plans.mine(ctx);
    if (!plan) return null;
    return h('button', { type: 'button', class: 'badge plan-tag plan-' + plan, 'aria-label': 'Plano ' + Plans.label(plan) + '. Ver planos',
      onclick: function () { S.plansSheet(ctx); } }, UI.svg(plan === 'pro_ai' ? 'sparkles' : (plan === 'pro' ? 'star' : 'user'), 14), Plans.label(plan));
  };
  S.plansSheet = function (ctx) {
    var mine = Plans.mine(ctx) || 'free';
    var sh;
    var cards = Plans.LIST.map(function (pl) {
      var cur = pl[0] === mine, higher = Plans.rank(pl[0]) > Plans.rank(mine);
      return h('div', { class: 'card plan-card' + (cur ? ' current' : '') },
        h('div', { class: 'row between' }, h('b', { class: 'plan-name' }, pl[1]), cur ? h('span', { class: 'badge ok' }, 'Seu plano') : null),
        h('ul', { class: 'plain-list plan-features' }, h('li', { class: 'muted' }, 'Recursos deste plano em breve.')),
        higher ? h('button', { type: 'button', class: 'btn sm auto', onclick: function () {
          UI.toast('O upgrade para o ' + pl[1] + ' ainda não está disponível. Em breve.', 'info');
        } }, UI.svg('arrow-up', 16), 'Fazer upgrade para ' + pl[1]) : null);
    });
    sh = UI.sheet({ title: 'Planos do Senso', content: [h('p', { class: 'muted' }, 'Você está no plano ' + Plans.label(mine) + '.')].concat(cards) });
    return sh;
  };

  /* Modo de teste: so a conta de equipe (admin) ve. Alterna entre Administrador, Psicólogo(a) e Paciente. O banco confere de novo
     (admin_set_mode) e, no modo Paciente, troca de verdade o tipo da conta para o portal do paciente funcionar como o de um paciente. */
  var MODES = [['admin', 'Administrador'], ['professional', 'Psicólogo(a)'], ['patient', 'Paciente']];
  function goNow(hash) { if (location.hash === hash) refresh(); else location.hash = hash; }
  S.modeSwitch = function (ctx, compact) {
    if (!ctx.admin) return null;
    var cur = ctx.mode || 'admin';
    var seg = UI.segmented({ label: 'Modo de teste', value: cur, options: compact ? [['admin', 'Admin'], ['professional', 'Psicólogo'], ['patient', 'Paciente']] : MODES, onChange: function (v) {
      if (v === cur) return;
      seg.el.setAttribute('aria-busy', 'true');
      API.admin.setMode(v).then(function () {
        Diag.log('modo:' + v);
        UI.toast('Modo ' + MODES.filter(function (m) { return m[0] === v; })[0][1] + ' ligado.', 'shield-check');
        goNow(v === 'admin' ? '#/equipe' : '#/inicio');
      }).catch(function (e) {
        Diag.error('modo', e);
        seg.set(cur); seg.el.removeAttribute('aria-busy');
        UI.toast(/professional_profile_required/.test(String((e && e.message) || '')) ? 'Esta conta não tem cadastro de psicólogo.' : 'Não deu para trocar o modo agora.');
      });
    } });
    return h('div', { class: 'mode-switch' + (compact ? ' compact' : '') }, seg.el);
  };

  function hello(p, sub, side) {
    return h('div', { class: 'hello' }, h('div', { class: 'grow' }, h('h1', null, UI.greeting(p.full_name)), sub ? h('div', { class: 'sub' }, sub) : null), side || null);
  }

  /* ---------------------------------------------------------------- acompanhamento dos pacientes (psicologo) */
  var MOOD_LABEL = ['Muito mal', 'Mal', 'Mais ou menos', 'Bem', 'Muito bem'];
  function rel(iso) {
    if (iso === UI.today()) return 'hoje';
    var y = new Date(); y.setDate(y.getDate() - 1);
    return iso === UI.ymd(y) ? 'ontem' : UI.fmtDate(iso);
  }
  /* Barras do humor dos ultimos 14 dias (do mais antigo ao mais novo). Sem registro = barra baixinha cinza. */
  function moodBars(checkins) {
    var byDay = {}, days = [], i, d, bars = [], texts = [];
    checkins.forEach(function (c) { if (c.mood != null && !(c.entry_date in byDay)) byDay[c.entry_date] = c.mood; });
    for (i = 13; i >= 0; i--) { d = new Date(); d.setDate(d.getDate() - i); days.push(UI.ymd(d)); }
    days.forEach(function (day) {
      var m = byDay[day];
      bars.push(h('i', { class: 'b' + (m || 0) }));
      texts.push(m ? String(m) : 'sem registro');
    });
    return h('div', { class: 'mood-bars', role: 'img', 'aria-label': 'Humor dos últimos 14 dias, do mais antigo ao mais novo: ' + texts.join(', ') }, bars);
  }
  function verifyBadge(it) { return it.verified === false ? h('span', { class: 'badge warn' }, UI.svg('hourglass', 14), 'Por conferir') : null; }
  function patientCard(it) {
    var href = '#/pacientes/' + it.record_id;
    if (!it.consent) {
      return h('a', { class: 'card pt-link', href: href }, h('div', { class: 'pt-head' }, UI.avatar(it.full_name, { recordId: it.record_id }),
        h('div', { class: 'who' }, h('b', null, it.full_name), verifyBadge(it), h('span', null, 'Retirou a autorização do diário. Você não vê o check-in.'))));
    }
    var f = UI.frameFor(it.level), last = it.checkins[0];
    var vals = [];
    if (last) {
      if (last.mood != null) vals.push(h('span', { class: 'val' }, 'Humor ', h('b', null, last.mood + '/5'), ' ' + MOOD_LABEL[last.mood - 1]));
      if (last.energy != null) vals.push(h('span', { class: 'val' }, 'Energia ', h('b', null, last.energy + '/5')));
      if (last.anxiety != null) vals.push(h('span', { class: 'val' }, 'Ansiedade ', h('b', null, last.anxiety + '/5')));
    }
    return h('a', { class: 'card pt-link', href: href },
      h('div', { class: 'pt-head' }, UI.avatar(it.full_name, { level: it.level, recordId: it.record_id }),
        h('div', { class: 'who' }, h('b', null, it.full_name), verifyBadge(it), h('span', null, 'Nível ' + it.level + ', moldura ' + f.name))),
      last ? h('div', { class: 'pt-vals' }, vals) : h('p', { class: 'pt-note mb0' }, 'Sem check-in nos últimos 30 dias.'),
      last ? moodBars(it.checkins) : null,
      h('div', { class: 'pt-foot' }, h('span', null, last ? 'Último check-in: ' + rel(last.entry_date) : ''),
        h('span', null, it.days_this_week + (it.days_this_week === 1 ? ' dia' : ' dias') + ' de uso na semana')));
  }
  /* list opcional: quem já carregou a lista (início do psicólogo) passa aqui e evita buscar de novo. */
  /* Quem precisa de atenção primeiro: humor mais baixo no último check-in, depois quem não registrou nada, por último quem tirou a
     autorização (não dá para ver). Empate: ordem alfabética. */
  function attention(it) {
    if (!it.consent) return 9;
    var last = it.checkins && it.checkins[0];
    if (!last || last.mood == null) return 6;
    return last.mood;
  }
  /* o.limit: mostra só os N primeiros (por atenção) e um botão para a lista completa (o.moreHref). */
  S.patientsOverview = function (list, o) {
    o = o || {};
    var holder = h('div', { 'aria-live': 'polite' }, h('p', { class: 'muted' }, 'Carregando...'));
    function draw(items) {
      clear(holder);
      if (!items.length) {
        holder.appendChild(h('div', { class: 'card' }, h('p', { class: 'mb0' }, 'Nenhum paciente com conta vinculada ainda. Quando alguém criar a conta pelo seu link, o nível e o check-in aparecem aqui.')));
        return;
      }
      var sorted = items.slice().sort(function (a, b) { return (attention(a) - attention(b)) || String(a.full_name).localeCompare(String(b.full_name), 'pt-BR'); });
      var shown = o.limit ? sorted.slice(0, o.limit) : sorted;
      shown.forEach(function (it) { holder.appendChild(patientCard(it)); });
      if (o.limit && sorted.length > o.limit && o.moreHref) {
        holder.appendChild(h('a', { class: 'btn ghost mb16', href: o.moreHref }, 'Ver todos os pacientes (' + sorted.length + ')'));
      }
      holder.appendChild(h('p', { class: 'pt-note' }, 'Você vê nível, humor, energia e ansiedade. O texto do diário só aparece quando o paciente compartilha.'));
    }
    if (list) { draw(list); return holder; }
    API.pro.overview(30).then(draw).catch(function (e) {
      Diag.error('pacientes', e);
      clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar os pacientes agora. Atualize a página.'));
    });
    return holder;
  };

  /* ---------------------------------------------------------------- aviso: verificacao em duas etapas (recomendada) */
  var TIP = 'psi_tip2fa_ate', TIP_DIAS = 7;
  /* Psicologo (ou equipe) que ainda nao ativou, enquanto a obrigatoriedade esta desligada. "Lembrar em 7 dias" esconde o aviso por 7 dias
     (neste navegador); passados os 7 dias ele volta, e continua voltando ate a pessoa ativar. */
  S.mfaTip = function (ctx) {
    var mine = (ctx.me.profile.role === 'professional' || ctx.admin) && ctx.mfa && !ctx.mfa.enrolled && !(ctx.policy && ctx.policy.mfa_required);
    if (!mine) return null;
    try { var ate = +localStorage.getItem(TIP) || 0; if (ate > Date.now()) return null; } catch (e) { /* sem armazenamento: o aviso aparece sempre */ }
    var box = h('div', { class: 'cta-card tip', role: 'region', 'aria-label': 'Recomendação de segurança' },
      h('span', { class: 'ico-box' }, UI.svg('shield-check', 22)),
      h('div', { class: 'grow' }, h('div', { class: 't' }, 'Proteja sua conta com a verificação em duas etapas'),
        h('div', { class: 's' }, 'É opcional, mas recomendamos: você cuida de dados de saúde. Leva 1 minuto.')),
      h('div', { class: 'tip-actions' },
        h('a', { class: 'btn auto sm', href: '#/ativar-2fa' }, 'Ativar'),
        h('button', { type: 'button', class: 'linkbtn small', onclick: function () {
          try { localStorage.setItem(TIP, String(Date.now() + TIP_DIAS * 86400000)); } catch (e) { /* ignore */ }
          if (box.parentNode) box.parentNode.removeChild(box);
        } }, 'Lembrar em 7 dias')));
    return box;
  };

  /* CRP ainda nao verificado NAO impede o uso da conta; so trava o que depende da conferencia (pacientes no portal e, no app, recibos e documentos). */
  S.crpNotice = function (ver) {
    if (ver === 'pending') return UI.notice('warn', h('span', null, h('b', null, 'Estamos conferindo o seu CRP. '), 'Leva até 1 dia útil e avisamos por e-mail. Pacientes, agenda e recibos liberam quando o CRP for confirmado.'));
    if (ver === 'suspended') return UI.notice('bad', h('span', null, h('b', null, 'Acesso suspenso. '), 'Fale com o ', h('a', { href: '#/suporte' }, 'suporte'), ' para entender o motivo.'));
    return UI.notice('bad', h('span', null, h('b', null, 'Não confirmamos o seu CRP. '), 'O número não confere com o cadastro do conselho. Fale com o ', h('a', { href: '#/suporte' }, 'suporte'), ' para corrigir.'));
  };

  /* ---------------------------------------------------------------- inicio: profissional */
  function proSafe(promise, fallback) { return promise.catch(function (e) { Diag.error('home-psicologo', e); return fallback; }); }

  function proChecklist(ctx, extra) {
    var pro = ctx.me.professional, ver = pro.verification, verified = ver === 'verified';
    var has2fa = !!(ctx.mfa && ctx.mfa.enrolled);
    var steps = [['Conta criada', true], ['CRP verificado', verified, null, ver === 'pending' ? 'Em análise' : 'Pendente'], ['Verificação em duas etapas', has2fa, '#/ativar-2fa'],
      ['Cadastrar ou convidar o primeiro paciente', !!extra.hasPatients, '#/pacientes', 'Comece aqui'], ['Abrir a agenda para pedidos de consulta', !!extra.bookingOn, '#/agenda?aba=ajustes', 'Opcional']];
    var done = steps.filter(function (x) { return x[1]; }).length;
    if (done === steps.length) return null;
    return h('div', { class: 'group' },
      h('div', { class: 'setup-head' }, UI.ring(done, steps.length), h('div', null, h('div', { class: 't' }, 'Primeiros passos'), h('div', { class: 's' }, done + ' de ' + steps.length))),
      steps.map(function (x) {
        if (!x[1] && x[2]) {
          return h('a', { class: 'item', href: x[2] }, h('span', { class: 'ico-box todo' }), h('span', { class: 't' }, x[0]), h('span', { class: 'tag' }, x[3] || 'Recomendado'));
        }
        return h('div', { class: 'item' }, h('span', { class: 'ico-box ' + (x[1] ? 'done' : 'todo') }, x[1] ? UI.svg('check', 20) : null),
          h('span', { class: 't' }, x[0]), x[1] ? null : h('span', { class: 'tag' }, x[3] || 'Em breve'));
      }));
  }

  /* Botão do link de cadastro com um balão explicando (30/11), como o do assistente do paciente: aparece nas 3 primeiras vezes e some sozinho. */
  var TIP_KEY = 'senso-dica-link';
  function shareWithTip() {
    var tip = null, timer = null;
    function hide() { clearTimeout(timer); if (tip && tip.parentNode) tip.parentNode.removeChild(tip); tip = null; }
    var btn = h('button', { type: 'button', class: 'invite-share', 'aria-label': 'Compartilhar link de cadastro', onclick: function () { hide(); try { localStorage.setItem(TIP_KEY, '9'); } catch (e) { /* ignore */ } S.shareInvite(); } },
      UI.svg('share-2', 20), h('span', null, 'Link de cadastro'));
    var wrap = h('div', { class: 'share-wrap' }, btn);
    var seen = 0;
    try { seen = +(localStorage.getItem(TIP_KEY) || 0); } catch (e) { seen = 9; }
    if (!window.__SENSO_NO_TIPS && seen < 3) {
      setTimeout(function () {
        if (!wrap.isConnected || document.querySelector('.jt-ov, .sheet-ov')) return;
        try { localStorage.setItem(TIP_KEY, String(seen + 1)); } catch (e) { /* ignore */ }
        tip = h('div', { class: 'share-tip', role: 'status' },
          h('button', { type: 'button', class: 'share-tip-msg', onclick: function () { hide(); btn.click(); } }, 'Link de cadastro'),
          h('button', { type: 'button', class: 'share-tip-x', 'aria-label': 'Fechar o aviso', onclick: hide }, UI.svg('x', 14)));
        wrap.appendChild(tip);
        timer = setTimeout(hide, 9000);
      }, 1200);
    }
    return wrap;
  }

  S.homeProfessional = function (ctx) {
    var p = ctx.me.profile, pro = ctx.me.professional;
    var ver = pro.verification, verified = ver === 'verified';
    var holder = h('div', null, verified ? UI.loading() : null);

    function actionTiles() {
      var tiles = h('div', { class: 'tiles' },
        h('button', { type: 'button', class: 'tile act', onclick: function () { S.patientSheet(null, function (id) { go('#/pacientes/' + id); }); } }, h('span', { class: 'ico-box' }, UI.svg('user-plus', 22)), h('span', { class: 't' }, 'Novo paciente')),
        h('button', { type: 'button', class: 'tile act', onclick: function () { S.newAppointmentSheet({ onDone: function () { refresh(); } }); } }, h('span', { class: 'ico-box' }, UI.svg('calendar-plus', 22)), h('span', { class: 't' }, 'Marcar consulta')))
      return tiles;
    }

    function draw(D) {
      clear(holder);
      var alerts = h('div', { class: 'home-alerts', 'aria-live': 'polite' });
      var toVerify = D.patients.filter(function (x) { return !x.verified; }).length;
      var asks = D.view.pending.filter(function (a) { return a.status === 'requested'; }).length;
      if (asks) alerts.appendChild(S.pendingStrip('calendar-plus', asks === 1 ? '1 pedido de consulta esperando você' : asks + ' pedidos de consulta esperando você', '#/agenda?aba=pedidos', 'Responder'));
      if (toVerify) alerts.appendChild(S.pendingStrip('hourglass', toVerify === 1 ? '1 cadastro para conferir' : toVerify + ' cadastros para conferir', '#/pacientes?f=verify', 'Conferir'));
      var reqIn = (D.requests || []).filter(function (q) { return q.origin === 'patient'; }).length;
      if (reqIn) alerts.appendChild(S.pendingStrip('user-plus', reqIn === 1 ? '1 pedido de vínculo esperando você' : reqIn + ' pedidos de vínculo esperando você', '#/pacientes', 'Responder'));
      var trIn = ((D.transfers || {}).incoming || []).length;
      if (trIn) alerts.appendChild(S.pendingStrip('arrow-right', trIn === 1 ? '1 paciente encaminhado por um colega' : trIn + ' pacientes encaminhados por colegas', '#/pacientes', 'Ver'));

      var t = UI.dt.today();
      var todays = D.view.appointments.filter(function (a) { return UI.dt.dayOf(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at) === t && a.status !== 'requested'; });
      var later = D.view.appointments.filter(function (a) { return a.status === 'scheduled' && UI.dt.dayOf(a.starts_at) > t; }).slice(0, 3);
      var todayContent = todays.length
        ? h('div', { class: 'group' }, todays.map(function (a) { return S.apptRow(a, refresh); }))
        : h('a', { class: 'card home-empty', href: '#/agenda?d=' + t, 'aria-label': 'Agenda livre hoje. Abrir a agenda do dia' },
          h('span', { class: 'ico-box' }, UI.svg('calendar-check', 20)),
          h('div', { class: 'grow' },
            h('b', null, 'Agenda livre hoje'),
            later.length ? h('p', { class: 'muted mb0' }, 'Próxima: ' + UI.dt.whenLabel(later[0].starts_at) + ', ' + later[0].full_name) : null), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
      var left = h('div', { class: 'home-pro-column primary' },
        h('section', { class: 'home-section' }, h('div', { class: 'group-title row-title' }, h('span', null, 'Hoje'), todays.length ? h('a', { class: 'linkbtn small', href: '#/agenda?d=' + t }, 'Ver o dia') : null), todayContent),
        later.length ? h('section', { class: 'home-section' }, h('div', { class: 'group-title' }, 'Próximas consultas'), h('div', { class: 'group' }, later.map(function (a) {
          return h('a', { class: 'item', href: '#/agenda?d=' + UI.dt.dayOf(a.starts_at) }, h('span', { class: 'ico-box' }, UI.svg('calendar-check', 20)),
            h('span', { class: 'grow' }, h('span', { class: 't' }, a.full_name), h('span', { class: 's' }, UI.dt.whenLabel(a.starts_at))), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
        }))) : null,
        h('section', { class: 'home-section' }, h('div', { class: 'group-title' }, 'Ações frequentes'), actionTiles()));

      var bc = S.birthdayCard ? S.birthdayCard(D.births) : null;
      var ck = proChecklist(ctx, { hasPatients: D.patients.length > 0, bookingOn: D.booking });
      var right = h('div', { class: 'home-pro-column secondary' },
        h('section', { class: 'home-section' }, h('div', { class: 'group-title' }, 'Acompanhamento dos pacientes'), S.patientsOverview(D.overview, { limit: 3, moreHref: '#/pacientes' })),
        bc ? h('section', { class: 'home-section' }, bc) : null,
        ck ? h('section', { class: 'home-section' }, h('div', { class: 'group-title' }, 'Primeiros passos'), ck) : null);
      if (alerts.childNodes.length) holder.appendChild(alerts);
      holder.appendChild(h('div', { class: 'home-pro-grid' }, left, right));
    }

    if (verified) {
      var t0 = UI.dt.today(), empty = { appointments: [], pending: [], blocks: [] };
      Promise.all([proSafe(API.pro.patients(), []), proSafe(API.agenda.view(t0, UI.dt.addDays(t0, 14)), empty), proSafe(API.pro.birthdays(14), []), proSafe(API.pro.overview(30), []),
        proSafe(API.agenda.get(), { settings: {} }), proSafe(API.pro.linkRequests(), []), proSafe(API.pro.transfers(), { incoming: [], outgoing: [] })]).then(function (r) {
        draw({ patients: r[0], view: r[1], births: r[2], overview: r[3], booking: !!(r[4].settings && r[4].settings.booking_enabled), requests: r[5], transfers: r[6] });
      });
    } else {
      holder.appendChild(h('div', { class: 'group-title' }, 'Pacientes'));
      holder.appendChild(h('div', { class: 'group' }, h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('lock', 20)),
        h('span', null, h('span', { class: 't' }, 'Acompanhar pacientes e agenda'), h('span', { class: 's' }, 'Libera quando o seu CRP for confirmado')))));
      var ck = proChecklist(ctx, {});
      if (ck) { holder.appendChild(h('div', { class: 'group-title' }, 'Primeiros passos')); holder.appendChild(ck); }
    }

    return S.shell(ctx, 'inicio', [
      hello(p, [h('span', null, 'CRP ' + pro.crp_region + '/' + pro.crp_number),
        S.planTag(ctx),
        verified ? h('span', { class: 'badge ok' }, UI.svg('badge-check', 14), 'CRP verificado')
          : h('span', { class: 'badge ' + (ver === 'pending' ? 'warn' : 'bad') }, ver === 'pending' ? 'CRP em análise' : (ver === 'suspended' ? 'Acesso suspenso' : 'CRP não confirmado'))],
        shareWithTip()),
      verified ? null : S.crpNotice(ver),
      API.mode === 'demo' && ver === 'pending' ? UI.notice('warn', h('span', null, 'Modo demonstração. ', h('button', { type: 'button', class: 'linkbtn', onclick: function () { API.demoVerify().then(refresh); } }, 'Simular a verificação do CRP'))) : null,
      S.mfaTip(ctx),
      holder
    ]);
  };

  /* ---------------------------------------------------------------- inicio: paciente */
  function safe(promise, fallback) { return promise.catch(function (e) { Diag.error('home-paciente', e); return fallback; }); }

  S.homePatient = function (ctx) {
    var p = ctx.me.profile;
    var holder = h('div', { class: 'home-patient-stack' }), D = null;
    var joinTimer = null;

    function apptStrips() {
      var now = Date.now(), out = [], list = D.appts || [];
      list.filter(function (a) { return a.status === 'reschedule_proposed'; }).forEach(function (a) {
        out.push(S.pendingStrip('calendar-days', a.professional_name + ' sugeriu outro horário: ' + UI.dt.whenLabel(a.proposed_starts_at), '#/consultas', 'Responder'));
      });
      list.filter(function (a) { return a.can_review; }).slice(0, 1).forEach(function () {
        out.push(S.pendingStrip('star', 'Como foi a sua última consulta? Sua opinião é anônima.', '#/consultas', 'Avaliar'));
      });
      var coming = list.filter(function (a) { return a.status === 'scheduled' && Date.parse(a.starts_at) > now; }).sort(function (a, b) { return Date.parse(a.starts_at) - Date.parse(b.starts_at); });
      var next = coming[0];
      /* Faltam menos de 3 dias e o paciente ainda nao confirmou: um botao so, sem texto para escrever. */
      var ask = coming.filter(function (a) { return !a.patient_confirmed_at && Date.parse(a.starts_at) < now + 72 * 3600 * 1000; })[0];
      if (ask) {
        out.push(S.pendingStrip('calendar-check', 'Confirme sua presença: ' + UI.dt.whenLabel(ask.starts_at) + ', com ' + ask.professional_name, '#/consultas', 'Confirmar', function (btn) {
          UI.busy(btn, true);
          API.booking.confirmAttendance(ask.id).then(function () { UI.toast('Presença confirmada. ' + UI.firstName(ask.professional_name) + ' foi avisado(a).', 'circle-check'); return reload(); })
            .catch(function (e) { UI.busy(btn, false); Diag.error('confirmar-presenca', e); UI.toast(UI.errorText(e)); });
        }, S.REC_NOTICE));
      }
      if (next && !(ask && ask.id === next.id)) out.push(S.pendingStrip('calendar-check', 'Próxima consulta: ' + UI.dt.whenLabel(next.starts_at) + ' com ' + next.professional_name + (next.patient_confirmed_at ? ' (presença confirmada)' : ''), '#/consultas', 'Ver'));
      (D.reqs || []).filter(function (q) { return q.origin === 'professional'; }).forEach(function (q) {
        out.unshift(S.pendingStrip('heart-handshake', q.name + ' pediu para acompanhar você', '#/psicologo', 'Ver pedido'));
      });
      (D.reqs || []).filter(function (q) { return q.origin === 'patient'; }).forEach(function (q) {
        out.unshift(S.pendingStrip('hourglass', 'Pedido enviado para ' + q.name + '. Avisamos você quando ' + UI.firstName(q.name) + ' aceitar.', '#/psicologo', 'Ver'));
      });
      D.psy.filter(function (x) { return x.verified === false; }).forEach(function (x) {
        out.unshift(S.pendingStrip('hourglass', 'Aguardando ' + x.full_name + ' conferir o seu cadastro. Depois disso você marca consultas por aqui.', '#/psicologo', 'Ver'));
      });
      /* 08/12: humor antes da sessão e o botão de entrar 10 minutos antes */
      var chk = S.canCheckin ? list.filter(function (a) { return S.canCheckin(a); })[0] : null;
      if (chk) out.unshift(S.pendingStrip('smile', 'Como você está chegando para a consulta de ' + UI.dt.whenLabel(chk.starts_at) + '?', '#/consultas', 'Responder', function () { S.checkinSheet(chk, reload); }));
      var live = S.canJoin ? list.filter(function (a) { return S.canJoin(a); })[0] : null;
      if (live) out.unshift(h('section', { class: 'card join-now', 'aria-label': 'Consulta agora' },
        h('div', { class: 'grow' }, h('b', null, 'Sua consulta com ' + UI.firstName(live.professional_name)), h('span', { class: 'muted' }, ' às ' + UI.dt.hmOf(live.starts_at))), S.joinButton(live)));
      var soon = list.filter(function (a) { return a.status === 'scheduled' && a.mode === 'online' && a.meeting_url && Date.parse(a.starts_at) - 600000 > now && Date.parse(a.starts_at) - 600000 - now < 3 * 3600000; })[0];
      if (soon) { clearTimeout(joinTimer); joinTimer = setTimeout(function () { if (document.body.contains(holder)) reload(); }, Date.parse(soon.starts_at) - 600000 - now + 1000); }
      var waiting = list.filter(function (a) { return a.status === 'requested'; });
      if (waiting.length) out.push(S.pendingStrip('hourglass', waiting.length === 1 ? 'Pedido de consulta aguardando resposta de ' + waiting[0].professional_name : waiting.length + ' pedidos de consulta aguardando resposta', '#/consultas', 'Ver'));
      return out;
    }

    function quick() {
      var tiles = [];
      D.psy.forEach(function (x) {
        var link = x.whatsapp ? UI.waLink(x.whatsapp, 'Olá, ' + UI.firstName(x.full_name) + '. Aqui é ' + UI.firstName(p.full_name) + '.') : null;
        if (link) tiles.push(h('a', { class: 'tile act', href: link, target: '_blank', rel: 'noopener' }, h('span', { class: 'ico-box' }, UI.svg('message-circle', 22)), h('span', { class: 't' }, 'Falar com ' + UI.firstName(x.full_name))));
      });
      if (D.psy.some(function (x) { return x.booking_enabled && x.verified !== false; })) tiles.push(h('a', { class: 'tile act', href: '#/consultas' }, h('span', { class: 'ico-box' }, UI.svg('calendar-plus', 22)), h('span', { class: 't' }, 'Marcar uma consulta')));
      /* "Preciso de ajuda" já fica sempre a vista na moldura: não repete aqui */
      return tiles.length ? h('div', { class: 'tiles' }, tiles) : null;
    }
    /* O Lab saiu da barra de baixo e mora aqui, logo depois do humor (30/11: no site ele ficava escondido no fim da página) */
    function labRow() {
      return h('a', { class: 'cta-card lab-cta', href: '#/lab' }, h('span', { class: 'ico-box' }, UI.svg('flask-conical', 22)),
        h('div', { class: 'grow' }, h('div', { class: 't' }, 'Lab'), h('div', { class: 's' }, 'Games, relaxar, emoções e hábitos. Só seu.')),
        h('span', { class: 'btn auto sm' }, 'Abrir'));
    }

    function draw() {
      clear(holder);
      var wel = S.welcomeCard(ctx); if (wel) holder.appendChild(wel);
      var pend = S.pendingInvite(); if (pend) holder.appendChild(pend);
      apptStrips().forEach(function (n) { holder.appendChild(n); });
      if (!D.pros.length && !D.psy.length && !(D.reqs || []).length) {
        holder.appendChild(h('div', { class: 'cta-card' }, h('span', { class: 'ico-box' }, UI.svg('heart-handshake', 22)),
          h('div', { class: 'grow' }, h('div', { class: 't' }, 'Seu psicólogo(a) vincula você'), h('div', { class: 's' }, 'Pelo celular da sua conta ou pelo link que ele(a) mandou.')),
          h('a', { class: 'btn auto sm', href: '#/psicologo' }, 'Ver como')));
      }
      /* primeiro o que se faz todo dia (registrar como está), depois o nível */
      if (D.consent) {
        holder.appendChild(S.moodCard({ entries: D.entries, pros: D.pros, shares: D.shares, onSaved: reload }));
      } else {
        holder.appendChild(h('div', { class: 'cta-card' }, h('span', { class: 'ico-box' }, UI.svg('notebook-pen', 22)),
          h('div', { class: 'grow' }, h('div', { class: 't' }, 'Seu diário'), h('div', { class: 's' }, 'Registre como você está.')),
          h('a', { class: 'btn auto sm', href: '#/diario' }, 'Começar')));
      }
      holder.appendChild(labRow());
      holder.appendChild(S.levelCard(D.prog));
      var q = quick();
      if (q) { holder.appendChild(h('div', { class: 'group-title' }, 'Atalhos')); holder.appendChild(q); }
    }
    function reload() {
      return load().then(draw).catch(function (e) { Diag.error('home-paciente', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar agora. Atualize a página.')); });
    }
    function load() {
      return Promise.all([API.progress(), API.hasConsent('diary'), safe(API.sharing.mine(), []), safe(API.booking.psychologists(), []), safe(API.booking.mine(), []), safe(API.linkRequests.mine(), [])]).then(function (r) {
        D = { prog: r[0], consent: r[1], pros: r[2], psy: r[3], appts: r[4], reqs: r[5], entries: [], shares: [] };
        if (!D.consent) return null;
        return Promise.all([API.diary.list(), safe(API.sharing.entryShares(), [])]).then(function (x) { D.entries = x[0]; D.shares = x[1]; });
      });
    }
    reload();
    return S.shell(ctx, 'inicio', [hello(p, 'Suas consultas, seu diário e seu acompanhamento em um só lugar.'), holder]);
  };

  /* ---------------------------------------------------------------- conta */
  /* No app Android o arquivo vai para Downloads/Senso (a WebView nao baixa por link). Devolve o caminho amigavel, ou null no navegador. */
  function download(name, text) {
    if (window.Native && Native.saveFile) return Native.saveFile(name, 'application/json', text);
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = h('a', { href: url, download: name });
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    setTimeout(function () { URL.revokeObjectURL(url); }, 2000);
    return null;
  }
  function row(label, value) { return value ? h('div', { class: 'item' }, h('span', { class: 't' }, label), h('span', { class: 'v' }, value)) : null; }
  /* sem descrição embaixo (08/12); "alert" vira uma bolinha de pendência ao lado do nome */
  function linkRow(icon, title, href, alert) {
    return h('a', { class: 'item', href: href, 'aria-label': alert ? title + ', ' + alert : null }, h('span', { class: 'ico-box' }, UI.svg(icon, 20)),
      h('span', { class: 'grow t' }, title), alert ? h('span', { class: 'pend-dot', title: alert, 'aria-hidden': 'true' }) : null, h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
  }

  /* Janela "Confirme que e voce". Quem entra com senha digita a senha (e o codigo do autenticador, se tiver). Quem entra so com Google
     ou Microsoft entra de novo pelo provedor (a pagina sai e volta). Devolve Promise<boolean>. */
  S.confirmIdentity = function (o) {
    return API.account().catch(function () { return { hasPassword: true, providers: [] }; }).then(function (a) {
      return !a.hasPassword && a.providers.length ? confirmWithProvider(o, a.providers[0]) : confirmWithPassword(o);
    });
  };

  function confirmWithProvider(o, provider) {
    var name = provider === 'azure' ? 'Microsoft' : 'Google';
    return new Promise(function (resolve) {
      var prev = document.activeElement, done = false, ov;
      function finish(v) {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ignore */ } }
        resolve(v);
      }
      function onKey(ev) { if (ev.key === 'Escape') finish(false); }
      var general = h('div', { 'aria-live': 'polite' });
      var label = 'Confirmar com ' + name;
      var ok = UI.button(label, { variant: o.danger ? 'danger' : null });
      var cancel = UI.button('Cancelar', { variant: 'ghost', onclick: function () { finish(false); } });
      ok.addEventListener('click', function () {
        general.textContent = '';
        UI.busy(ok, true);
        API.oauth(provider, { back: o.back || 'conta', keep: API.keepsSession() }).then(function () { finish(true); }).catch(function (e) {
          UI.busy(ok, false); ok.textContent = label;
          Diag.error('reauth-oauth', e);
          general.appendChild(UI.notice('bad', 'Não foi possível abrir o ' + name + ' agora. Tente de novo.'));
        });
      });
      ov = h('div', { class: 'overlay' }, h('div', { class: 'dialog form', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cid-t' },
        h('h2', { id: 'cid-t' }, o.title || 'Confirme que é você'),
        h('p', null, 'Por segurança, entre de novo com o ' + name + '. Quando voltar, é só repetir o que estava fazendo.'),
        general, h('div', { class: 'dialog-actions' }, ok, cancel)));
      document.body.appendChild(ov);
      document.addEventListener('keydown', onKey);
      ok.focus();
    });
  }

  function confirmWithPassword(o) {
    return new Promise(function (resolve) {
      var prev = document.activeElement, done = false, ov;
      function finish(v) {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ignore */ } }
        resolve(v);
      }
      function onKey(ev) { if (ev.key === 'Escape') finish(false); }
      var pw = UI.field({ label: 'Senha', type: 'password', autocomplete: 'current-password', toggle: true, required: true });
      var code = o.needsCode ? UI.field({ label: 'Código do autenticador', inputmode: 'numeric', maxlength: 7, autocomplete: 'one-time-code', placeholder: '000000' }) : null;
      var general = h('div', { 'aria-live': 'polite' });
      var ok = UI.button(o.confirmLabel || 'Confirmar', { type: 'submit', variant: o.danger ? 'danger' : null });
      var cancel = UI.button('Cancelar', { variant: 'ghost', onclick: function () { finish(false); } });
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault(); general.textContent = '';
        var c = code ? code.value().replace(/\s/g, '') : '';
        if (!pw.value()) { pw.setError('Digite sua senha.'); pw.input.focus(); return; }
        if (code && !/^\d{6}$/.test(c)) { code.setError('Digite os 6 números do app.'); code.input.focus(); return; }
        UI.busy(ok, true);
        API.reauth(pw.value(), code ? c : null).then(function () { finish(true); }).catch(function (e) {
          UI.busy(ok, false);
          var cd = String((e && e.code) || ''), m = String((e && e.message) || '');
          if (cd === 'invalid_credentials' || /invalid login/i.test(m)) { pw.setError('Senha incorreta.'); pw.input.focus(); }
          else if (code && (cd === 'invalid_code' || /totp|mfa|code/i.test(cd + m))) { code.setError('Código incorreto. Use o número que aparece agora no app.'); code.input.focus(); }
          else if (cd === '429' || /rate.?limit|too many/i.test(cd + m)) general.appendChild(UI.notice('bad', 'Muitas tentativas. Espere alguns minutos.'));
          else { Diag.error('reauth', e); general.appendChild(UI.notice('bad', 'Não foi possível confirmar agora. Tente de novo.')); }
        });
      } },
        h('h2', { id: 'cid-t' }, o.title || 'Confirme que é você'),
        h('p', null, o.text || 'Por segurança, digite sua senha.'),
        pw.el, code ? code.el : null, general,
        h('div', { class: 'dialog-actions' }, ok, cancel));
      ov = h('div', { class: 'overlay' }, h('div', { class: 'dialog form', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'cid-t' }, form));
      document.body.appendChild(ov);
      document.addEventListener('keydown', onKey);
      pw.input.focus();
    });
  }

  function sensitiveError(e) {
    var m = String((e && e.message) || '') + ' ' + String((e && e.code) || '');
    if (/rate_limited/.test(m)) return 'Você já fez isso muitas vezes hoje. Tente amanhã.';
    if (/recent_login_required/.test(m)) return 'Confirme sua identidade de novo e tente outra vez.';
    if (/mfa_required/.test(m)) return 'Termine a verificação em duas etapas e tente de novo.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Sem conexão. Verifique a internet e tente de novo.';
    return null;
  }


  function editorSheet(ctx) {
    var cur = ctx.mode || 'admin';
    var s = UI.sheet({ title: 'Editar textos e menus', small: true, content: [
      h('p', { class: 'muted' }, 'Escolha qual parte do Senso quer editar. As mudanças ficam numa lista neste aparelho; ninguém mais vê.'),
      h('div', { class: 'group' }, [['patient', 'Paciente', 'user'], ['professional', 'Psicólogo(a)', 'stethoscope'], ['admin', 'Administrador', 'shield-check']].map(function (o) {
        return h('button', { type: 'button', class: 'item', onclick: function () {
          var go = function () { Editor.start(o[0]); s.close(); var to = o[0] === 'admin' ? '#/equipe' : '#/inicio'; if (location.hash === to) refresh(); else location.hash = to; };
          if (o[0] === cur) return go();
          API.admin.setMode(o[0]).then(go).catch(function (e) {
            UI.toast(/professional_profile_required/.test(String((e && e.message) || '')) ? 'Esta conta não tem cadastro de psicólogo.' : 'Não deu para trocar agora.');
          });
        } }, h('span', { class: 'ico-box' }, UI.svg(o[2], 20)), h('span', { class: 'grow t' }, o[1]), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)));
      }))
    ] });
  }
  S.account = function (ctx, section) {
    var me = ctx.me, p = me.profile, pro = me.professional, isPro = p.role === 'professional';

    /* perfil */
    var levelHolder = h('div');
    if (!isPro) {
      API.progress().then(function (pr) { levelHolder.appendChild(S.levelCard(pr, { total: true })); }).catch(function () { /* sem nivel, sem problema */ });
    }
    /* foto de perfil: tocar no avatar troca a foto (30/11) */
    var photoBtn = h('button', { type: 'button', class: 'avatar-edit', 'aria-label': 'Trocar a foto de perfil', onclick: function () { if (window.Photos) Photos.quickPick({ id: p.id, name: p.full_name }); } },
      UI.avatar(p.full_name, { size: 'lg', userId: p.id, level: !isPro && ctx.progress ? ctx.progress.level : null }));
    var head = h('div', { class: 'hello' }, photoBtn,
      h('div', { class: 'grow' }, h('div', { class: 'name-big' }, p.full_name), h('div', { class: 'sub' }, p.email),
        isPro && S.planTag(ctx) ? h('div', { class: 'mt8' }, S.planTag(ctx)) : null));

    var dados = S.profileGroup(ctx);

    /* atalhos: telas que moravam no menu e agora ficam aqui dentro (Meu psicologo(a), Avaliacoes e WhatsApp, link e avisos tambem) */
    var adminMode = !!ctx.admin && (ctx.mode || 'admin') === 'admin';
    var atalhos = [];
    if (!isPro) {
      var pendBadge = h('span', { class: 'badge warn tag hide' });
      var psyRow = linkRow('heart-handshake', 'Meu psicólogo(a)', '#/psicologo');
      psyRow.insertBefore(pendBadge, psyRow.querySelector('.chev'));
      API.linkRequests.mine().then(function (list) {
        var n = (list || []).filter(function (x) { return x.origin === 'professional'; }).length;
        if (n) { pendBadge.textContent = n === 1 ? '1 pedido' : n + ' pedidos'; pendBadge.classList.remove('hide'); }
      }).catch(function () { /* sem aviso, sem problema */ });
      atalhos.push(psyRow);
    } else if (!adminMode) {
      atalhos.push(linkRow('message-circle', 'WhatsApp, link e avisos', '#/atendimento'));
      atalhos.push(linkRow('star', 'Avaliações', '#/avaliacoes'));
    }
    atalhos.push(linkRow('life-buoy', 'Suporte', '#/suporte'));
    var atalhosGroup = h('div', { class: 'group' }, atalhos);

    /* seguranca */
    var othersT = h('span', { class: 't' }, 'Sair dos outros aparelhos');
    var othersBtn = h('button', { type: 'button', class: 'item', onclick: function () {
      othersBtn.disabled = true;
      API.signOutOthers().then(function () { UI.toast('Outros aparelhos desconectados.', 'circle-check'); Diag.log('conta:saiu-outros'); })
        .catch(function (e) { Diag.error('sign-out-others', e); UI.toast('Não deu para desconectar agora.'); })
        .then(function () { othersBtn.disabled = false; });
    } }, h('span', { class: 'ico-box' }, UI.svg('monitor-smartphone', 20)), othersT);
    var auth = ctx.auth || { hasPassword: true, providers: [] };
    var via = auth.providers.map(function (x) { return x === 'azure' ? 'Microsoft' : 'Google'; }).join(' e ');
    var canMfa = isPro || ctx.admin;
    var enrolled = !!(ctx.mfa && ctx.mfa.enrolled);
    var mustMfa = !!(ctx.policy && ctx.policy.mfa_required);
    var mfaRow;
    if (!canMfa) {
      mfaRow = null; /* paciente nao usa 2FA: nao mostra linha "em breve" */
    } else if (enrolled) {
      mfaRow = h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('shield-check', 20)),
        h('span', { class: 't' }, 'Verificação em duas etapas'), h('span', { class: 'badge ok tag' }, 'Ativa'));
      /* uma linha só: "Ativa" e, quando não é obrigatória, o botão pequeno para desativar ali mesmo */
    } else {
      mfaRow = linkRow('shield-check', 'Verificação em duas etapas', '#/ativar-2fa', 'Recomendada');
    }
    var mfaOff = null;
    if (canMfa && enrolled && !mustMfa) {
      mfaOff = h('button', { type: 'button', class: 'btn ghost auto sm', 'aria-label': 'Desativar verificação em duas etapas', onclick: function () {
        mfaOff.disabled = true;
        S.confirmIdentity({ title: 'Desativar verificação em duas etapas', text: 'Por segurança, confirme sua senha e o código do app.', confirmLabel: 'Desativar', danger: true, needsCode: true, back: 'conta' }).then(function (ok) {
          if (!ok) { mfaOff.disabled = false; return; }
          return API.mfa.unenroll(ctx.mfa.factorId).then(function () { Diag.log('mfa:desativado'); UI.toast('Verificação em duas etapas desativada.', 'shield-check'); refresh(); });
        }).catch(function (e) { mfaOff.disabled = false; Diag.error('mfa-off', e); UI.toast(sensitiveError(e) || 'Não deu para desativar agora.'); });
      } }, 'Desativar');
      mfaRow.appendChild(mfaOff);
    }
    var seguranca = h('div', { class: 'group' },
      auth.hasPassword ? linkRow('key-round', 'Alterar senha', '#/redefinir-senha?interna=1')
        : h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('key-round', 20)), h('span', null, h('span', { class: 't' }, 'Você entra com ' + (via || 'sua conta Google ou Microsoft')), h('span', { class: 's' }, 'Sem senha no Senso. A senha é a do ' + (via || 'provedor')))),
      othersBtn,
      mfaRow);

    /* so no app do celular: bloqueio por PIN e lembretes de consulta */
    var device = S.deviceGroup ? S.deviceGroup(ctx) : null;

    /* preferencias (refeita em 01/12): tema e cor como cartões com prévia; nome embaixo de cada cor */
    function pickTile(o) {
      return h('button', { type: 'button', role: 'radio', class: 'pick-tile ' + (o.cls || ''), 'data-k': o.k, 'aria-label': o.label, onclick: o.onclick },
        o.art, h('span', { class: 'pick-name' }, o.name), h('span', { class: 'pick-check', 'aria-hidden': 'true' }, UI.svg('check', 14)));
    }
    function check(group, cur) { Array.prototype.forEach.call(group.children, function (b) { b.setAttribute('aria-checked', b.getAttribute('data-k') === cur ? 'true' : 'false'); }); }
    var themeGrid = h('div', { class: 'pick-grid three', role: 'radiogroup', 'aria-label': 'Tema' });
    [['auto', 'Auto'], ['light', 'Claro'], ['dark', 'Escuro']].forEach(function (x) {
      themeGrid.appendChild(pickTile({ k: x[0], label: x[1], cls: 'theme-tile', name: x[1],
        art: h('span', { class: 'theme-art t-' + x[0], 'aria-hidden': 'true' }, h('i', { class: 'bar' }), h('i', { class: 'l1' }), h('i', { class: 'l2' }), h('i', { class: 'dot' })),
        onclick: function () { if (window.Theme) Theme.set(x[0]); check(themeGrid, x[0]); } }));
    });
    check(themeGrid, (window.Theme && Theme.get()) || 'auto');
    var aparencia = h('div', { class: 'pref-card' }, h('div', { class: 'pref-h' }, UI.svg('sun-moon', 18), 'Tema'), themeGrid);
    var corCard = null;
    if (window.Accent) {
      var SECOND = { verde: '#3fa37f', petroleo: '#3f9bb5', ametista: '#8f74d6', coral: '#e57f69', grafite: '#6c7f8d' };
      var accGrid = h('div', { class: 'pick-grid five', role: 'radiogroup', 'aria-label': 'Cor do app' });
      Accent.list.forEach(function (x) {
        var art = h('span', { class: 'acc-art', 'aria-hidden': 'true' });
        art.style.background = 'linear-gradient(135deg, ' + Accent.color(x[0]) + ' 0%, ' + Accent.color(x[0]) + ' 50%, ' + SECOND[x[0]] + ' 100%)';
        var parts = x[1].split(' ');
        accGrid.appendChild(pickTile({ k: x[0], label: x[1], cls: 'acc-tile', art: art,
          name: [h('b', null, parts[0]), h('span', null, parts.slice(1).join(' '))],
          onclick: function () { Accent.set(x[0]); check(accGrid, x[0]); } }));
      });
      check(accGrid, Accent.get());
      corCard = h('div', { class: 'pref-card' }, h('div', { class: 'pref-h' }, UI.svg('palette', 18), 'Cor do app'), accGrid);
    }
    var leitura = null;
    if (window.A11y) {
      var fontT = UI.toggle({ value: A11y.bigFont(), label: 'Letras maiores', onChange: function (v) { A11y.setBigFont(v); } });
      var rows = [h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('a-large-small', 20)), h('span', { class: 'grow t' }, 'Letras maiores'), fontT.el)];
      if (A11y.canSpeak()) {
        var readT = UI.toggle({ value: A11y.reader(), label: 'Ouvir a tela', onChange: function (v) { A11y.setReader(v); setTimeout(function () { window.dispatchEvent(new HashChangeEvent('hashchange')); if (v) UI.toast('Toque no alto-falante, no topo, para ouvir.', 'volume-2'); }, 250); } });
        rows.push(h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('volume-2', 20)), h('span', { class: 'grow t' }, 'Ouvir a tela'), readT.el));
      }
      leitura = h('div', { class: 'group' }, rows);
    }
    var joyGroup = null;
    if (isPro && !adminMode && window.Joystick && Joystick.available()) {
      var joyT = UI.toggle({ value: Joystick.enabled(), label: 'Bolinha de atalhos', onChange: function (v) { Joystick.setEnabled(v); UI.toast(v ? 'Bolinha ligada.' : 'Bolinha desligada.', 'circle-check'); } });
      joyGroup = h('div', { class: 'group' }, h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('sliders-horizontal', 20)), h('span', { class: 'grow t' }, 'Bolinha de atalhos'), joyT.el));
    }

    /* privacidade */
    var diag = UI.toggle({ value: false, label: 'Enviar informações técnicas ao suporte', onChange: function (v) {
      return API.setConsent('diagnostics', v).then(function () { UI.toast(v ? 'Autorização salva.' : 'Autorização retirada.', 'circle-check'); }).catch(function (e) { UI.toast('Não deu para salvar. Tente de novo.'); throw e; });
    } });
    diag.el.disabled = true;
    API.hasConsent('diagnostics').then(function (g) { diag.set(g); diag.el.disabled = false; }).catch(function () { /* fica desligado */ });

    /* so paciente: a gravacao da consulta liga sozinha quando ele confirma uma consulta; aqui ele desliga (e liga de novo) quando quiser */
    var rec = null;
    if (!isPro) {
      rec = UI.toggle({ value: false, label: 'Gravação da consulta para transcrição', onChange: function (v) {
        return API.setConsent('session_recording', v).then(function () { UI.toast(v ? 'Gravação liberada.' : 'Gravação desligada. Seu(sua) psicólogo(a) não grava mais.', 'circle-check'); }).catch(function (e) { UI.toast('Não deu para salvar. Tente de novo.'); throw e; });
      } });
      rec.el.disabled = true;
      API.hasConsent('session_recording').then(function (g) { rec.set(g); rec.el.disabled = false; }).catch(function () { /* fica desligado */ });
    }

    var exportT = h('span', { class: 't' }, 'Baixar meus dados');
    function needIdentity(o) {
      o.needsCode = canMfa && enrolled; o.back = 'conta';
      return API.authFresh(10).then(function (fresh) { return fresh ? true : S.confirmIdentity(o); });
    }
    var exportBtn = h('button', { type: 'button', class: 'item', onclick: function () {
      exportBtn.disabled = true;
      needIdentity({ title: 'Baixar meus dados', text: 'Por segurança, confirme sua senha.', confirmLabel: 'Baixar' }).then(function (ok) {
        if (!ok) { exportBtn.disabled = false; return; }
        exportT.textContent = 'Gerando...';
        return API.exportMyData().then(function (d) {
          var where = download('psigestao-meus-dados.json', JSON.stringify(d, null, 2));
          exportBtn.disabled = false; exportT.textContent = 'Baixar meus dados'; UI.toast(where ? 'Arquivo salvo em ' + where + '.' : 'Arquivo baixado.', 'download'); Diag.log('conta:exportou');
        });
      }).catch(function (e) { exportBtn.disabled = false; exportT.textContent = 'Baixar meus dados'; Diag.error('export', e); UI.toast(sensitiveError(e) || 'Não deu para gerar agora.'); });
    } }, h('span', { class: 'ico-box' }, UI.svg('download', 20)), exportT);

    var privacidade = h('div', { class: 'group' },
      rec ? h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('mic', 20)),
        h('span', null, h('span', { class: 't' }, 'Gravação da consulta'), h('span', { class: 's' }, 'Seu(sua) psicólogo(a) grava o áudio só para transcrever e montar o relatório. O áudio é apagado depois.')), rec.el) : null,
      h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('life-buoy', 20)),
        h('span', { class: 't' }, 'Informações técnicas ao suporte'), diag.el),
      exportBtn,
      linkRow('file-text', 'Política de Privacidade', '#/legal/privacidade'),
      linkRow('file-text', 'Termos de Uso', '#/legal/' + (isPro ? 'termos-profissional' : 'termos-paciente')));

    /* apagar conta */
    var typed = UI.field({ label: 'Digite APAGAR para confirmar', autocapitalize: 'characters' });
    var delBtn = UI.button('Apagar para sempre', { variant: 'danger', onclick: function () {
      if (typed.value().trim().toUpperCase() !== 'APAGAR') { typed.setError('Digite APAGAR para confirmar.'); typed.input.focus(); return; }
      UI.busy(delBtn, true);
      needIdentity({ title: 'Apagar conta', text: 'Última confirmação. Digite sua senha para apagar para sempre.', confirmLabel: 'Apagar', danger: true }).then(function (ok) {
        if (!ok) { UI.busy(delBtn, false); return; }
        return API.deleteMyAccount().then(function () { Diag.clear(); UI.toast('Conta apagada.'); go('#/entrar'); });
      }).catch(function (e) { UI.busy(delBtn, false); Diag.error('delete-account', e); typed.setError(sensitiveError(e) || 'Não foi possível apagar agora. Fale com o suporte.'); });
    } });
    var panel = h('div', { class: 'panel hide' },
      UI.notice('bad', h('span', null, h('b', null, 'Não tem volta. '), isPro ? 'Sua conta, seus vínculos e seus dados serão apagados.' : 'Sua conta, seus vínculos, seu diário e seu XP serão apagados.')),
      typed.el, delBtn);
    var openDel = h('button', { type: 'button', class: 'item danger', 'aria-expanded': 'false', onclick: function () {
      var open = panel.classList.toggle('hide') === false;
      openDel.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) typed.input.focus();
    } }, h('span', { class: 'ico-box' }, UI.svg('trash-2', 20)), h('span', { class: 't' }, 'Apagar conta'));
    var apagar = h('div', { class: 'group' }, openDel, panel);

    var sair = UI.button('Sair da conta', { variant: 'ghost', icon: 'log-out', onclick: function () { API.signOut().then(function () { go('#/entrar'); }); } });

    /* Conta em submenus (pedido do Luis em 26/11): na tela principal so o essencial; cada assunto abre a propria tela (#/conta/<secao>). */
    var modo = ctx.admin ? h('div', { class: 'mode-card' }, h('div', { class: 'group-title' }, 'Modo de teste (só a sua conta vê)'),
      h('p', { class: 'small muted mb8' }, 'Veja o portal como Administrador, Psicólogo(a) ou Paciente. No modo Paciente a conta vira de paciente de verdade, e o app do celular avisa até você voltar para Psicólogo(a) ou Administrador.'),
      S.modeSwitch(ctx, false)) : null;
    var SECOES = {
      dados: ['Meus dados', function () { return [dados]; }],
      atendimento: ['Atendimento', function () { return [h('div', { class: 'group' }, atalhos.filter(function (n) { return n.getAttribute('href') !== '#/suporte'; }))]; }],
      seguranca: ['Segurança', function () { return [seguranca]; }],
      preferencias: ['Preferências', function () { return [aparencia, corCard].concat(leitura ? [h('div', { class: 'group-title' }, 'Leitura'), leitura] : []).concat(joyGroup ? [h('div', { class: 'group-title' }, 'Atalhos'), joyGroup] : []).concat(device ? [h('div', { class: 'group-title' }, 'Neste celular'), device] : []); }],
      privacidade: ['Privacidade e dados', function () { return [privacidade, h('div', { class: 'group-title' }, 'Zona de risco'), apagar]; }],
      conquistas: ['Conquistas', function () { return [levelHolder, S.achievements(ctx)]; }],
      teste: ['Modo de teste', function () { return [modo]; }]
    };
    var sec = SECOES[section] && (section !== 'teste' || ctx.admin) && (section !== 'conquistas' || !isPro || !adminMode) && (section !== 'atendimento' || (isPro && !adminMode)) ? section : null;
    if (sec) {
      return S.shell(ctx, 'conta', [UI.backLink('#/conta', 'Conta'), h('h1', { class: 'mb16' }, SECOES[sec][0])].concat(SECOES[sec][1]()));
    }
    var rows = [linkRow('user', 'Meus dados', '#/conta/dados')];
    if (isPro && !adminMode) {
      rows.push(linkRow('heart-pulse', 'Saúde', '#/saude'));
      rows.push(linkRow('message-circle', 'Atendimento', '#/conta/atendimento'));
      rows.push(linkRow('trophy', 'Conquistas', '#/conta/conquistas'));
    } else if (!isPro) {
      rows.push(atalhos[0]);
      rows.push(linkRow('trophy', 'Conquistas', '#/conta/conquistas'));
    }
    rows.push(linkRow('shield-check', 'Segurança', '#/conta/seguranca', canMfa && !enrolled ? 'verificação em duas etapas desligada' : null));
    rows.push(linkRow('palette', 'Preferências', '#/conta/preferencias'));
    rows.push(linkRow('lock', 'Privacidade e dados', '#/conta/privacidade'));
    rows.push(linkRow('life-buoy', 'Suporte', '#/suporte'));
    if (ctx.admin) rows.push(linkRow('flask-conical', 'Modo de teste', '#/conta/teste'));
    /* Editar textos e menus (10/12): só a conta dona da equipe. Escolhe a visão e liga o modo de edição (editor.js). */
    var edSlot = h('div');
    if (ctx.admin && window.Editor && API.admin && API.admin.team) API.admin.team().then(function (t) {
      if (!t || t.me !== 'owner') return;
      edSlot.appendChild(h('div', { class: 'group mt8' }, h('button', { type: 'button', class: 'item', onclick: function () { editorSheet(ctx); } },
        h('span', { class: 'ico-box' }, UI.svg('pencil', 20)), h('span', { class: 'grow t' }, 'Editar textos e menus'), h('span', { class: 'chev' }, UI.svg('chevron-right', 18)))));
    }).catch(function () { /* sem equipe, sem botão */ });
    var upd = null;
    if (window.Update) {
      upd = h('button', { type: 'button', class: 'linkbtn small muted upd-check', onclick: function () {
        upd.disabled = true;
        Update.check().then(function (r) {
          upd.disabled = false;
          if (r === false) UI.toast('Você já tem a versão mais nova.', 'circle-check');
          else if (r === null) UI.toast('Sem conexão. Tente de novo mais tarde.', 'triangle-alert');
        });
      } }, 'Versão ' + Update.version() + ' · Procurar atualização');
    }
    return S.shell(ctx, 'conta', [h('h1', { class: 'mb16' }, 'Conta'), head, h('div', { class: 'group' }, rows), edSlot, h('div', { class: 'row-actions' }, sair), upd]);
  };
})();
