/* Psicólogo: agenda (pedidos para aprovar, semana, fechar dias e horas, horários de atendimento), marcar consulta direto,
   avaliações anônimas e a tela "WhatsApp, link e avisos" (dentro da Conta: WhatsApp, lembrete automático, avisos, link de cadastro). */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};
  var T = UI.dt;

  function go(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function iso(day, hm) { return new Date(T.at(day, hm)).toISOString(); }
  var MODE = { in_person: 'Presencial', online: 'Online' };
  var STATUS = { requested: ['warn', 'Pedido'], reschedule_proposed: ['warn', 'Aguardando o paciente'], scheduled: ['ok', 'Confirmada'], done: ['ok', 'Realizada'], no_show: ['', 'Faltou'] };

  /* "150,00" -> 15000. Vazio = null. Inválido = NaN. */
  function parseMoney(str) {
    var s = String(str || '').replace(/[^\d,.]/g, '');
    if (!s) return null;
    if (s.indexOf(',') >= 0) s = s.replace(/\./g, '').replace(',', '.');
    else if ((s.match(/\./g) || []).length > 1 || /\.\d{3}$/.test(s)) s = s.replace(/\./g, '');
    var v = Number(s);
    return isFinite(v) && v >= 0 && v <= 10000 ? Math.round(v * 100) : NaN;
  }
  function moneyText(cents) { return cents == null ? '' : (cents / 100).toFixed(2).replace('.', ','); }
  function pageLock(ctx, active, title, sub) {
    var pro = ctx.me.professional || {};
    return S.shell(ctx, active, [UI.pageHead(title), S.crpNotice(pro.verification), UI.empty('lock', 'Libera quando o seu CRP for confirmado')]);
  }
  function isVerifiedPro(ctx) { return !!(ctx.me.professional && ctx.me.professional.verification === 'verified'); }

  /* ---------------------------------------------------------------- marcar ou editar uma consulta
     o.record = { id, name } (paciente já escolhido), o.appt = consulta existente (editar), o.day e o.time = dia e horário iniciais, o.onDone().
     Marcando: dá para repetir (toda semana, a cada 15 dias, todo mês). Editando uma consulta de série: só esta ou esta e as próximas. */
  /* Paciente da consulta (25/12): nada vem escolhido, busca por nome e atalho para cadastrar na hora. */
  function patientPicker(list) {
    var chosen = null;
    function norm(x) { return String(x || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
    var q = UI.field({ label: 'Paciente', type: 'search', maxlength: 120, placeholder: 'Buscar pelo nome' });
    q.input.setAttribute('autocomplete', 'off');
    var listEl = h('div', { class: 'pp-list', role: 'listbox', 'aria-label': 'Pacientes' });
    var nameEl = h('b', null), chosenEl = h('div', { class: 'pp-chosen hide' }, UI.svg('user', 18), nameEl,
      h('button', { type: 'button', class: 'linkbtn', onclick: function () { choose(null); q.input.focus(); } }, 'Trocar'));
    function choose(p) {
      chosen = p; q.clearError();
      nameEl.textContent = p ? p.full_name : '';
      chosenEl.classList.toggle('hide', !p);
      q.input.classList.toggle('hide', !!p); listEl.classList.toggle('hide', !!p);
      if (!p) render();
    }
    function render() {
      clear(listEl);
      var t = norm(q.input.value.trim());
      var m = list.filter(function (p) { return !t || norm(p.full_name).indexOf(t) >= 0; });
      m.slice(0, 40).forEach(function (p) {
        listEl.appendChild(h('button', { type: 'button', class: 'pp-item', role: 'option', 'aria-selected': 'false', onclick: function () { choose(p); } },
          h('span', { class: 'grow' }, p.full_name), p.verified ? null : h('span', { class: 'pp-tag' }, 'por conferir')));
      });
      if (!m.length) listEl.appendChild(h('p', { class: 'small muted pp-none' }, 'Nenhum paciente com esse nome.'));
      listEl.appendChild(h('button', { type: 'button', class: 'pp-item pp-new', onclick: function () {
        S.patientSheet(null, function (id) {
          API.pro.patients().then(function (all) {
            list = all;
            var p = all.filter(function (x) { return x.record_id === id; })[0];
            if (p) choose(p); else render();
          });
        }, { name: q.input.value.trim() });
      } }, UI.svg('user-plus', 18), h('span', { class: 'grow' }, 'Cadastrar paciente novo')));
    }
    q.input.addEventListener('input', render);
    q.el.insertBefore(chosenEl, q.input.parentNode === q.el ? q.input : q.input.parentNode);
    q.el.appendChild(listEl);
    render();
    return { el: q.el, input: q.input, value: function () { return chosen ? chosen.record_id : ''; }, setError: q.setError, clearError: q.clearError };
  }

  S.newAppointmentSheet = function (o) {
    o = o || {};
    var appt = o.appt || null, rec = o.record || null;
    var area = h('div', null, UI.loading());
    var sh = UI.sheet({ title: appt ? 'Remarcar ou editar' : 'Marcar consulta', content: area, page: true, onClose: o.onClose });   /* exemplo de tela cheia (30/11) */
    Promise.all([API.agenda.get(), appt || rec ? Promise.resolve(null) : API.pro.patients(), !appt && rec ? API.pro.ficha(rec.id).catch(function () { return null; }) : Promise.resolve(null)]).then(function (r) {
      var set = r[0].settings, patients = r[1], fic = r[2];
      /* Valor, duração e modalidade da ficha do paciente valem no lugar dos padrões da agenda. */
      var fMode = fic && fic.modality === 'online' && set.accepts_online ? 'online' : (fic && fic.modality === 'in_person' && set.accepts_in_person ? 'in_person' : null);
      clear(area);
      if (!appt && !rec && !patients.length) {
        area.appendChild(UI.empty('users', 'Cadastre um paciente primeiro', null, h('button', { type: 'button', class: 'btn auto', onclick: function () { sh.close('go'); S.patientSheet(null, function (id) { go('#/pacientes/' + id); }); } }, 'Novo paciente')));
        return;
      }
      var who = null;
      if (!appt && !rec) {
        who = patientPicker(patients);
      }
      var day = UI.field({ label: 'Dia', type: 'date', required: true, value: appt ? T.dayOf(appt.starts_at) : (o.day || T.today()) });
      var now = new Date(), nextH = Math.min(20, Math.max(8, +T.hmOf(Date.now()).slice(0, 2) + 1));
      var time = UI.field({ label: 'Horário', type: 'time', required: true, value: appt ? T.hmOf(appt.starts_at) : (o.time || (nextH < 10 ? '0' : '') + nextH + ':00') });
      var dur = UI.field({ label: 'Duração (minutos)', type: 'number', inputmode: 'numeric', required: true, value: String(appt ? appt.duration_minutes : o.duration || (fic && fic.session_minutes) || set.session_minutes) });
      dur.input.min = '15'; dur.input.max = '240'; dur.input.step = '5';
      var mode = appt ? appt.mode : (fMode || (set.accepts_in_person ? 'in_person' : 'online'));
      var seg = UI.segmented({ label: 'Tipo de atendimento', value: mode, options: [['in_person', 'Presencial'], ['online', 'Online']], onChange: function (v) { mode = v; link.el.classList.toggle('hide', v !== 'online'); } });
      var price = UI.field({ label: 'Valor (R$)', optional: true, inputmode: 'decimal', maxlength: 12, value: moneyText(appt ? appt.price_cents : (fic && fic.session_price_cents != null ? fic.session_price_cents : set.price_cents)) });
      var link = UI.field({ label: 'Link da videochamada', optional: true, type: 'url', maxlength: 300, value: appt && appt.meeting_url ? appt.meeting_url : '', placeholder: 'https://' });
      link.el.classList.toggle('hide', mode !== 'online');
      /* Repetir (só ao marcar) e alcance da mudança (só ao editar uma consulta de série). */
      var rep = null, count = null, scope = 'one', scopeBox = null;
      if (!appt) {
        rep = UI.field({ label: 'Repetir', type: 'select', options: [['none', 'Não repete'], ['weekly', 'Toda semana'], ['biweekly', 'A cada 15 dias'], ['monthly', 'Todo mês']], value: 'none' });
        count = UI.field({ label: 'Quantas consultas ao todo', type: 'number', inputmode: 'numeric', value: '8' });
        count.input.min = '2'; count.input.max = '60'; count.input.step = '1';
        count.el.classList.add('hide');
        count.input.addEventListener('input', function () { count.clearError(); });
        rep.input.addEventListener('change', function () { count.el.classList.toggle('hide', rep.value() === 'none'); });
      } else if (appt.status === 'scheduled' && appt.series_id && appt.series_after > 0) {
        var scopeSeg = UI.segmented({ label: 'Aplicar a', value: 'one', options: [['one', 'Só esta'], ['following', 'Esta e as próximas (' + (appt.series_after + 1) + ')']], onChange: function (v) { scope = v; } });
        scopeBox = h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Aplicar a'), scopeSeg.el, null);
      }
      var general = h('div', { 'aria-live': 'polite' });
      var btn = UI.button(appt ? 'Salvar' : (rep ? 'Marcar consulta' : 'Salvar'), { type: 'submit' });
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault(); general.textContent = '';
        var bads = [];
        function bad(f, m) { f.setError(m); bads.push(f.input); }
        if (who && !who.value()) bad(who, 'Escolha o paciente.');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(day.value())) bad(day, 'Escolha o dia.');
        if (!/^\d{2}:\d{2}$/.test(time.value())) bad(time, 'Escolha o horário.');
        var d = Number(dur.value());
        if (!(d >= 15 && d <= 240)) bad(dur, 'Use de 15 a 240 minutos.');
        var cents = parseMoney(price.value());
        if (cents !== null && isNaN(cents)) bad(price, 'Confira o valor.');
        var url = link.value().trim();
        if (mode === 'online' && url && !/^https?:\/\//i.test(url)) bad(link, 'O link deve começar com https://');
        var every = rep ? rep.value() : 'none', n = count ? Number(count.value()) : 0;
        if (every !== 'none' && !(n >= 2 && n <= 60 && n % 1 === 0)) bad(count, 'Use de 2 a 60 consultas.');
        if (bads.length) { S.focusFirst(bads); return; }
        var data = { startsAt: iso(day.value(), time.value()), duration: d, mode: mode, priceCents: cents, meetingUrl: mode === 'online' ? url : '' };
        UI.busy(btn, true);
        /* consulta nova: passou do limite de atendimentos, mostra a sugestao de pausa e pede confirmacao */
        (appt ? Promise.resolve(true) : (S.workloadGuard ? S.workloadGuard(day.value(), every !== 'none') : Promise.resolve(true))).then(function (go) {
        if (!go) { UI.busy(btn, false); return; }
        var p;
        if (appt) p = scope === 'following' ? API.agenda.updateFollowing(appt.id, data) : API.agenda.update(appt.id, data);
        else if (every !== 'none') p = API.agenda.createSeries(Object.assign({ recordId: rec ? rec.id : who.value(), every: every, count: n }, data));
        else p = API.agenda.create(Object.assign({ recordId: rec ? rec.id : who.value() }, data));
        p.then(function (r) {
          var skipped = r && r.skipped && r.skipped.length ? r.skipped : null;
          var done = appt ? (scope === 'following' && r && r.updated > 1 ? r.updated + ' consultas atualizadas.' : 'Consulta atualizada.')
            : (every !== 'none' && r && r.created > 1 ? r.created + ' consultas marcadas.' : 'Consulta marcada.');
          if (o.onDone) o.onDone();
          if (!skipped) { sh.close('done'); UI.toast(done, 'circle-check'); return; }
          /* Alguns horários já estavam ocupados: mostra quais ficaram de fora. */
          clear(area);
          area.appendChild(h('div', null, UI.notice('ok', done),
            UI.notice('warn', (skipped.length === 1 ? '1 horário já estava ocupado e ficou de fora: ' : skipped.length + ' horários já estavam ocupados e ficaram de fora: ') + skipped.map(function (x) { return T.whenLabel(x); }).join('; ') + '.'),
            h('div', { class: 'dialog-actions' }, UI.button('Entendi', { onclick: function () { sh.close('done'); } }))));
        }).catch(function (e) {
          UI.busy(btn, false); Diag.error('marcar-consulta', e);
          var all = every !== 'none' && /slot_taken/.test(String((e && e.message) || ''));
          general.appendChild(UI.notice('bad', all ? 'Todos esses horários já estão ocupados. Escolha outro dia ou horário.' : UI.errorText(e, 'Não foi possível salvar agora. Tente de novo.')));
        });
        });
      } },
        rec ? h('p', { class: 'lead' }, 'Paciente: ', h('b', null, rec.name)) : (appt ? h('p', { class: 'lead' }, 'Paciente: ', h('b', null, appt.full_name)) : who.el),
        scopeBox, h('div', { class: 'grid2' }, day.el, time.el), rep ? rep.el : null, count ? count.el : null, dur.el,
        h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Tipo de atendimento'), seg.el), link.el, price.el, general, btn);
      area.appendChild(form);
    }).catch(function (e) { Diag.error('marcar-consulta-carregar', e); clear(area); area.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível abrir agora.'))); });
    return sh;
  };

  /* ---------------------------------------------------------------- horários livres
     Mostra, dia a dia, os horários vagos dentro do atendimento (menos consultas e dias fechados). Tocar num horário abre "Marcar consulta" já preenchida. */
  S.freeSlotsSheet = function (o) {
    o = o || {};
    var span = 14, info = h('p', { class: 'muted small' }), list = h('div', { 'aria-live': 'polite' }, UI.loading());
    var seg = UI.segmented({ label: 'Período', value: '14', options: [['7', '7 dias'], ['14', '14 dias'], ['30', '30 dias']], onChange: function (v) { span = +v; load(); } });
    var sh = UI.sheet({ title: 'Horários livres', content: h('div', null, seg.el, info, list), focus: null });
    function load() {
      clear(list); list.appendChild(UI.loading());
      API.agenda.freeSlots(T.today(), span).then(function (r) {
        clear(list);
        if (!r.has_hours) {
          info.textContent = '';
          list.appendChild(UI.empty('clock', 'Defina seus horários de atendimento', null,
            h('a', { class: 'btn auto', href: '#/agenda?aba=ajustes', onclick: function () { sh.close('go'); } }, 'Abrir horários')));
          return;
        }
        info.textContent = 'Consultas de ' + r.duration + ' minutos.';
        if (!r.days.length) { list.appendChild(UI.empty('calendar-x', 'Sem horário livre nesse período', null)); return; }
        r.days.forEach(function (d) {
          list.appendChild(h('div', { class: 'group-title' }, T.dayLabel(d.day)));
          list.appendChild(h('div', { class: 'slot-grid', role: 'group', 'aria-label': 'Horários de ' + T.dayLabel(d.day) }, d.slots.map(function (hm) {
            return h('button', { type: 'button', class: 'slot-btn', onclick: function () { sh.close('go'); S.newAppointmentSheet({ day: d.day, time: hm, record: o.record || null, onDone: o.onDone }); } }, hm);
          })));
        });
      }).catch(function (e) { Diag.error('horarios-livres', e); clear(list); list.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível carregar os horários agora.'))); });
    }
    load();
    return sh;
  };

  /* ---------------------------------------------------------------- responder a um pedido */
  function reasonSheet(o) {
    var reason = UI.field({ label: o.label || 'Recado para o paciente', type: 'textarea', optional: true, rows: 3, maxlength: 300, placeholder: o.placeholder || '' });
    var extra = o.extra ? o.extra() : null;
    var general = h('div', { 'aria-live': 'polite' });
    var btn = UI.button(o.ok, { type: 'submit', variant: o.danger ? 'danger' : null });
    var sh;
    var form = h('form', { novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); general.textContent = '';
      var pre = o.validate ? o.validate() : null;
      if (pre) { general.appendChild(UI.notice('warn', pre)); return; }
      UI.busy(btn, true);
      o.run(reason.value().trim()).then(function () { sh.close('done'); UI.toast(o.done, 'circle-check'); o.reload(); })
        .catch(function (e) { UI.busy(btn, false); Diag.error(o.tag, e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível agora. Tente de novo.'))); });
    } }, o.text ? h('p', { class: 'muted' }, o.text) : null, extra && extra.node, reason.el, general, btn);
    sh = UI.sheet({ title: o.title, content: form });
    return sh;
  }
  function proposeSheet(a, reload) {
    var day = UI.field({ label: 'Novo dia', type: 'date', required: true, value: T.dayOf(a.starts_at), min: T.today() });
    var time = UI.field({ label: 'Novo horário', type: 'time', required: true, value: T.hmOf(a.starts_at) });
    return reasonSheet({ title: 'Sugerir outro horário', text: a.full_name + ' pediu ' + T.whenLabel(a.starts_at) + '. Escolha o horário que fica bom para você.', ok: 'Enviar sugestão',
      extra: function () { return { node: h('div', { class: 'grid2' }, day.el, time.el) }; },
      validate: function () { return /^\d{4}-\d{2}-\d{2}$/.test(day.value()) && /^\d{2}:\d{2}$/.test(time.value()) ? (T.at(day.value(), time.value()) < Date.now() ? 'Escolha um horário que ainda não passou.' : null) : 'Escolha o dia e o horário.'; },
      run: function (reason) { return API.agenda.respond(a.id, 'propose', iso(day.value(), time.value()), reason); }, done: 'Sugestão enviada. Avisamos o(a) paciente.', reload: reload, tag: 'sugerir-horario' });
  }
  function declineSheet(a, reload) {
    return reasonSheet({ title: 'Recusar o pedido', text: a.full_name + ' pediu ' + T.whenLabel(a.starts_at) + '. O(a) paciente é avisado(a). Se preferir outro horário, use “Sugerir outro horário”.', ok: 'Recusar pedido', danger: true, run: function (reason) { return API.agenda.respond(a.id, 'decline', null, reason); }, done: 'Pedido recusado.', reload: reload, tag: 'recusar-pedido' });
  }
  function approve(a, btn, reload) {
    UI.busy(btn, true);
    var day = T.dayOf(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at);
    (S.workloadGuard ? S.workloadGuard(day) : Promise.resolve(true)).then(function (go) {
      if (!go) { UI.busy(btn, false); return; }
      return API.agenda.respond(a.id, 'approve').then(function () { UI.toast('Consulta confirmada. Avisamos o(a) paciente.', 'circle-check'); reload(); });
    }).catch(function (e) { UI.busy(btn, false); Diag.error('aprovar-pedido', e); UI.toast(UI.errorText(e, 'Não foi possível confirmar agora.')); });
  }

  /* ---------------------------------------------------------------- ações de uma consulta */
  function paySheet(a, reload) {
    var method = UI.field({ label: 'Forma de pagamento', type: 'select', options: window.Clinic.PAY_METHODS, value: 'pix' });
    var sh = UI.sheet({ title: 'Registrar pagamento', content: [h('p', { class: 'muted' }, 'Consulta de ' + T.whenLabel(a.starts_at) + ' · ' + UI.money(a.price_cents)), method.el,
      h('div', { class: 'dialog-actions' }, UI.button('Marcar como pago', { onclick: function (ev) {
        UI.busy(ev.currentTarget, true);
        API.agenda.markPaid(a.id, true, method.value()).then(function () { sh.close('done'); UI.toast('Pagamento registrado.', 'circle-check'); reload(); })
          .catch(function (e) { UI.busy(ev.currentTarget, false); Diag.error('marcar-pago', e); UI.toast(UI.errorText(e)); });
      } }))] });
  }
  /* Falta: pergunta se vai cobrar (entra em "A receber" como uma sessão) ou não. */
  function noShowSheet(a, reload) {
    var s;
    function mark(charge, btn) {
      UI.busy(btn, true);
      API.agenda.setStatus(a.id, 'no_show').then(function () { return charge ? null : API.agenda.setCharge(a.id, false); })
        .then(function () { s.close('done'); UI.toast(charge ? 'Falta registrada e cobrada.' : 'Falta registrada, sem cobrança.', 'circle-check'); reload(); })
        .catch(function (e) { UI.busy(btn, false); Diag.error('registrar-falta', e); UI.toast(UI.errorText(e)); });
    }
    s = UI.sheet({ title: 'Cobrar a falta?', content: [h('p', { class: 'muted' }, a.full_name + ' não compareceu em ' + T.whenLabel(a.starts_at) + '. Se você cobrar, a falta entra em “A receber” como uma sessão. Dá para mudar depois.'),
      h('div', { class: 'btn-row' }, UI.button('Cobrar a falta', { onclick: function (ev) { mark(true, ev.currentTarget); } }), UI.button('Não cobrar', { variant: 'ghost', onclick: function (ev) { mark(false, ev.currentTarget); } }))] });
  }
  /* "Iniciar consulta": so no app do celular e perto do horario. Liga o microfone (presencial) ou o microfone com a chamada no viva-voz (online).
     O banco diz se pode gravar (o paciente autoriza ao confirmar a consulta e desliga em Conta); sem autorizacao a consulta segue normal, sem gravar. */
  function recordRow(a, rows, closeSheet) {
    var sub = h('span', { class: 's' }, 'Verificando...');
    var btn = h('button', { type: 'button', class: 'item', disabled: true }, h('span', { class: 'ico-box' }, UI.svg('mic', 20)), h('span', null, h('span', { class: 't' }, 'Iniciar consulta'), sub));
    rows.push(btn);
    var live = Recorder.state();
    function go(fn) { btn.onclick = function () { fn(); }; btn.disabled = false; }
    API.recording.status(a.id).then(function (st) {
      if (live.active && live.appt !== a.id && !st.active_id) {
        sub.textContent = 'Já existe uma gravação em andamento. Encerre pela barra para iniciar esta.';
        return;
      }
      if (st.active_id || (live.active && live.appt === a.id)) {
        sub.textContent = 'Gravando agora';
        btn.querySelector('.t').textContent = 'Encerrar gravação';
        go(function () {
          closeSheet();
          UI.confirmBox({ title: 'Encerrar a gravação?', text: 'A consulta continua; só o áudio para.', ok: 'Encerrar gravação', cancel: 'Continuar gravando' }).then(function (yes) {
            if (!yes) return;
            Recorder.stop().then(function () { UI.toast('Gravação encerrada. O áudio será usado só para a transcrição.', 'circle-check'); })
              .catch(function () { UI.toast('Gravação encerrada neste aparelho. O aviso ao servidor vai ser refeito.'); });
          });
        });
        return;
      }
      if (!st.allowed) {
        sub.textContent = st.reason === 'no_consent' ? 'Sem gravação: o(a) paciente não autorizou ou desligou em Conta.' : Recorder.errorText(new Error('recording_not_allowed:' + st.reason));
        return;
      }
      sub.textContent = '';
      go(function () {
        closeSheet();
        Recorder.askFirst().then(function (yes) {
          if (!yes) return;
          return Recorder.start(a).then(function () { UI.toast('Gravando. O(a) paciente foi avisado(a).', 'mic'); })
            .catch(function (e) { Diag.error('iniciar-gravacao', e); UI.toast(Recorder.errorText(e)); });
        });
      });
    }).catch(function (e) { Diag.error('status-gravacao', e); sub.textContent = 'Não deu para verificar a gravação agora.'; });
  }

  function apptSheet(a, reload) {
    var future = Date.parse(a.starts_at) > Date.now();
    var sh, rows = [];
    function row(icon, title, sub, fn, cls) {
      rows.push(h('button', { type: 'button', class: 'item' + (cls ? ' ' + cls : ''), onclick: function () { fn(); } }, h('span', { class: 'ico-box' }, UI.svg(icon, 20)),
        h('span', null, h('span', { class: 't' }, title), sub ? h('span', { class: 's' }, sub) : null)));
    }
    function setStatus(status, ok) {
      API.agenda.setStatus(a.id, status).then(function () { sh.close('done'); UI.toast(ok, 'circle-check'); reload(); }).catch(function (e) { Diag.error('status-consulta', e); UI.toast(UI.errorText(e)); });
    }
    if (a.status === 'requested') {
      row('circle-check', 'Aprovar', a.replaces_id ? 'Confirma o novo horário e libera o de ' + T.whenLabel(a.replaces_starts_at) : 'Confirma o horário pedido', function () { sh.close('go'); approve(a, h('button'), reload); });
      row('calendar-days', 'Sugerir outro horário', 'O(a) paciente escolhe se aceita', function () { sh.close('go'); proposeSheet(a, reload); });
      row('ban', 'Recusar', 'Avisa o(a) paciente', function () { sh.close('go'); declineSheet(a, reload); }, 'danger');
    }
    if (a.status === 'scheduled' && window.Recorder && Recorder.inWindow(a)) recordRow(a, rows, function () { sh.close('go'); });
    if (a.status === 'scheduled') {
      if (!future) {
        row('circle-check', 'Marcar como realizada', 'A consulta aconteceu', function () { setStatus('done', 'Marcada como realizada.'); });
        row('user-x', 'Marcar falta', 'O(a) paciente não compareceu', function () { sh.close('go'); noShowSheet(a, reload); });
      }
      row('pencil', 'Remarcar ou editar', a.series_after > 0 ? 'Só esta, ou esta e as próximas' : 'Mudar dia, horário, tipo ou valor', function () { sh.close('go'); S.newAppointmentSheet({ appt: a, onDone: reload }); });
      if (a.mode === 'online' && a.meeting_url) rows.push(h('a', { class: 'item', href: a.meeting_url, target: '_blank', rel: 'noopener' }, h('span', { class: 'ico-box' }, UI.svg('video', 20)), h('span', null, h('span', { class: 't' }, 'Abrir a videochamada'), null)));
      if (future) row('calendar-x', a.series_after > 0 ? 'Cancelar só esta' : 'Cancelar consulta', 'Avisa o(a) paciente', function () {
        sh.close('go');
        reasonSheet({ title: 'Cancelar a consulta', text: a.full_name + ', ' + T.whenLabel(a.starts_at) + '. O(a) paciente é avisado(a).', ok: 'Cancelar consulta', danger: true,
          run: function (reason) { return API.agenda.setStatus(a.id, 'canceled_by_professional', reason); }, done: 'Consulta cancelada.', reload: reload, tag: 'cancelar-consulta' });
      }, 'danger');
      if (future && a.series_after > 0) row('calendar-x', 'Cancelar esta e as próximas', (a.series_after + 1) + ' consultas, avisa o(a) paciente', function () {
        sh.close('go');
        reasonSheet({ title: 'Cancelar esta e as próximas', text: a.full_name + ', a partir de ' + T.whenLabel(a.starts_at) + ': ' + (a.series_after + 1) + ' consultas. O(a) paciente é avisado(a).', ok: 'Cancelar ' + (a.series_after + 1) + ' consultas', danger: true, run: function (reason) { return API.agenda.cancelFollowing(a.id, reason); }, done: 'Consultas canceladas.', reload: reload, tag: 'cancelar-proximas' });
      }, 'danger');
    }
    if (a.status === 'done' || a.status === 'no_show') {
      row('refresh-cw', 'Voltar para “confirmada”', 'Desfaz o registro de ' + (a.status === 'done' ? 'realizada' : 'falta'), function () { setStatus('scheduled', 'Consulta voltou para confirmada.'); });
      row('pencil', 'Editar', 'Dia, horário, tipo ou valor', function () { sh.close('go'); S.newAppointmentSheet({ appt: a, onDone: reload }); });
    }
    if (a.status === 'no_show') {
      if (a.charge !== false) row('ban', 'Não cobrar a falta', 'Sai de “A receber”', function () {
        API.agenda.setCharge(a.id, false).then(function () { sh.close('done'); UI.toast('A falta não será cobrada.', 'circle-check'); reload(); }).catch(function (e) { Diag.error('nao-cobrar-falta', e); UI.toast(UI.errorText(e)); });
      });
      else row('wallet', 'Cobrar a falta', 'Entra em “A receber”', function () {
        API.agenda.setCharge(a.id, true).then(function () { sh.close('done'); UI.toast('A falta será cobrada.', 'circle-check'); reload(); }).catch(function (e) { Diag.error('cobrar-falta', e); UI.toast(UI.errorText(e)); });
      });
    }
    if (['scheduled', 'done'].indexOf(a.status) >= 0 || (a.status === 'no_show' && a.charge !== false)) {
      if (a.payment_status === 'paid') row('banknote', 'Pagamento recebido', 'Toque para desfazer', function () {
        API.agenda.markPaid(a.id, false).then(function () { sh.close('done'); UI.toast('Pagamento desmarcado.', 'circle-check'); reload(); }).catch(function (e) { Diag.error('desfazer-pago', e); UI.toast(UI.errorText(e)); });
      });
      else if (a.price_cents != null) row('banknote', 'Registrar pagamento', UI.money(a.price_cents), function () { sh.close('go'); paySheet(a, reload); });
      else row('banknote', 'Registrar pagamento', 'Informe o valor recebido', function () { sh.close('go'); S.paymentSheet({ record: { id: a.record_id, name: a.full_name }, preset: { appointment_id: a.id }, onDone: reload }); });
    }
    rows.push(h('a', { class: 'item', href: '#/pacientes/' + a.record_id, onclick: function () { sh.close('go'); } }, h('span', { class: 'ico-box' }, UI.svg('user', 20)), h('span', null, h('span', { class: 't' }, 'Abrir a ficha de ' + UI.firstName(a.full_name)))));
    var st = STATUS[a.status] || ['', a.status];
    var metas = h('div', { class: 'metas mb16' }, h('span', { class: 'meta' }, UI.svg(a.mode === 'online' ? 'video' : 'map-pin', 14), MODE[a.mode] || a.mode), h('span', { class: 'meta' }, UI.svg('clock', 14), a.duration_minutes + ' min'),
      a.price_cents != null ? h('span', { class: 'meta' }, UI.svg('banknote', 14), UI.money(a.price_cents) + (a.payment_status === 'paid' ? ' (pago)' : '')) : null,
      a.series_id ? h('span', { class: 'meta' }, UI.svg('refresh-cw', 14), a.series_after > 0 ? 'Repete, mais ' + a.series_after : 'Última da série') : null);
    sh = UI.sheet({ title: a.full_name, page: true, content: [h('p', { class: 'lead mb0' }, T.whenLabel(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at), ' ', h('span', { class: 'badge ' + st[0] }, st[1]), a.status === 'scheduled' && a.patient_confirmed_at ? h('span', { class: 'badge ok' }, UI.svg('circle-check', 14), 'Confirmou presença') : null), metas,
      a.patient_note ? UI.notice('info', 'Recado do paciente: ' + a.patient_note) : null,
      a.checkin_mood ? h('div', { class: 'checkin-box' }, h('span', { class: 'mood-face m' + a.checkin_mood, 'aria-hidden': 'true' }, UI.svg(['frown', 'annoyed', 'meh', 'smile', 'laugh'][a.checkin_mood - 1], 22)),
        h('div', { class: 'grow' }, h('b', null, 'Chegando: ' + ['muito mal', 'mal', 'mais ou menos', 'bem', 'muito bem'][a.checkin_mood - 1]), a.checkin_note ? h('p', { class: 'mb0' }, a.checkin_note) : null)) : null,
      a.payment_claimed_at && a.payment_status !== 'paid' ? UI.notice('info', UI.firstName(a.full_name) + ' avisou que pagou' + (a.has_proof ? ' e mandou o comprovante (Financeiro, A receber).' : '.')) : null,
      h('div', { class: 'group' }, rows)], focus: null });
    return sh;
  }
  S.apptSheet = apptSheet;

  function apptRow(a, reload) {
    var st = STATUS[a.status] || ['', a.status];
    var start = a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at;
    var parts = [MODE[a.mode] || a.mode, a.duration_minutes + ' min'];
    if (a.price_cents != null) parts.push(UI.money(a.price_cents) + (a.payment_status === 'paid' ? ' (pago)' : ''));
    if (a.series_id) parts.push('Repete');
    var sure = a.status === 'scheduled' && a.patient_confirmed_at;
    return h('button', { type: 'button', class: 'appt-row ' + a.status, onclick: function () { apptSheet(a, reload); }, 'aria-label': a.full_name + ', ' + T.hmOf(start) + ', ' + st[1] + (a.status === 'scheduled' && a.patient_confirmed_at ? ', confirmou presença' : '') },
      h('span', { class: 'when' }, T.hmOf(start)),
      h('span', { class: 'grow' }, h('span', { class: 't' }, a.full_name), h('span', { class: 's' }, parts.join(' · ')),
        sure ? h('span', { class: 's sure' }, UI.svg('circle-check', 14), 'Confirmou presença') : null),
      h('span', { class: 'badge ' + st[0] }, st[1]));
  }
  S.apptRow = apptRow;

  /* ---------------------------------------------------------------- aba Pedidos */
  function requestsPanel(state) {
    var box = h('div', null, UI.loading());
    function reload() { state.reload(); }
    var from = T.today();
    API.agenda.view(from, T.addDays(from, 60)).then(function (v) {
      clear(box);
      var asks = v.pending.filter(function (a) { return a.status === 'requested'; }), waiting = v.pending.filter(function (a) { return a.status === 'reschedule_proposed'; });
      state.setCount(asks.length);
      if (!asks.length && !waiting.length) {
        box.appendChild(UI.empty('inbox', 'Nenhum pedido agora', null));
        return;
      }
      asks.forEach(function (a) {
        var ap = UI.button('Aprovar', { auto: true, icon: 'circle-check', onclick: function (ev) { approve(a, ev.currentTarget, reload); } });
        box.appendChild(h('article', { class: 'card appt requested' },
          h('div', { class: 'appt-head' }, h('div', { class: 'grow' }, h('div', { class: 'appt-when' }, T.whenLabel(a.starts_at)), h('a', { class: 'small', href: '#/pacientes/' + a.record_id }, a.full_name)), h('span', { class: 'badge warn' }, a.replaces_id ? 'Troca de horário' : 'Novo pedido')),
          a.replaces_id ? h('p', { class: 'small mb0 swap-note' }, UI.svg('refresh-cw', 14), ' Troca da consulta de ', h('b', null, T.whenLabel(a.replaces_starts_at)), '. Se você aprovar, esse horário é liberado.') : null,
          h('div', { class: 'metas' }, h('span', { class: 'meta' }, UI.svg(a.mode === 'online' ? 'video' : 'map-pin', 14), MODE[a.mode] || a.mode), h('span', { class: 'meta' }, UI.svg('clock', 14), a.duration_minutes + ' min'),
            a.price_cents != null ? h('span', { class: 'meta' }, UI.svg('banknote', 14), UI.money(a.price_cents)) : null),
          a.patient_note ? h('p', { class: 'small mb0' }, h('b', null, 'Recado: '), a.patient_note) : null,
          h('div', { class: 'btn-row mt16' }, ap,
            h('button', { type: 'button', class: 'btn ghost auto', onclick: function () { proposeSheet(a, reload); } }, UI.svg('calendar-days', 18), 'Sugerir outro horário'),
            h('button', { type: 'button', class: 'btn ghost auto danger-link', onclick: function () { declineSheet(a, reload); } }, 'Recusar'))));
      });
      if (waiting.length) {
        box.appendChild(h('div', { class: 'group-title' }, 'Esperando a resposta do paciente'));
        waiting.forEach(function (a) {
          box.appendChild(h('article', { class: 'card appt reschedule_proposed' },
            h('div', { class: 'appt-head' }, h('div', { class: 'grow' }, h('div', { class: 'appt-when' }, T.whenLabel(a.proposed_starts_at)), h('a', { class: 'small', href: '#/pacientes/' + a.record_id }, a.full_name)), h('span', { class: 'badge warn' }, 'Sugestão enviada')),
            h('p', { class: 'small muted mb0' }, 'O pedido era para ' + T.whenLabel(a.starts_at) + (a.replaces_id ? ', troca da consulta de ' + T.whenLabel(a.replaces_starts_at) : '') + '. Avisamos você quando ' + UI.firstName(a.full_name) + ' responder.')));
        });
      }
    }).catch(function (e) { Diag.error('pedidos', e); clear(box); box.appendChild(UI.notice('bad', 'Não foi possível carregar os pedidos agora.')); });
    return box;
  }

  /* ---------------------------------------------------------------- aba Agenda (semana) */
  function weekStartOf(day) { return T.addDays(day, -T.dow(day)); }
  function blockLabel(b, day) {
    var d0 = T.at(day, '00:00'), d1 = T.at(T.addDays(day, 1), '00:00'), s = Date.parse(b.starts_at), e = Date.parse(b.ends_at);
    if (s <= d0 && e >= d1) return 'Dia fechado';
    return 'Fechado ' + (s > d0 ? 'a partir das ' + T.hmOf(s) : 'até ' + T.hmOf(e)) + (s > d0 && e < d1 ? ' até ' + T.hmOf(e) : '');
  }
  /* Agenda no estilo do Google Agenda (pedido do Luis em 30/11): coluna de horas com as consultas como blocos.
     Dia ou Semana; deslizar o dedo para o lado troca o dia (ou a semana); tocar num horário vazio marca uma consulta ali.
     Sem botão "Hoje": o título abre o calendário para pular para qualquer dia. */
  var VIEW_KEY = 'senso-agenda-visao', ZOOM_KEY = 'senso-agenda-zoom-';
  /* altura de 1 hora em px: no dia cabe nome, horário e situação (14/12); a pinça (ou Ctrl + roda) aumenta ou diminui */
  var HOUR_BASE = { dia: 96, semana: 64 }, ZMIN = 0.6, ZMAX = 3;
  function minOf(ms, day) { return Math.round((ms - T.at(day, '00:00')) / 60000); }
  function hm(min) { var h2 = Math.floor(min / 60), m = min % 60; return (h2 < 10 ? '0' : '') + h2 + ':' + (m < 10 ? '0' : '') + m; }
  function startOfAppt(a) { return Date.parse(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at); }
  /* Divide as consultas que se sobrepõem em faixas lado a lado. */
  function lanes(items) {
    var out = [], group = [], groupEnd = -1;
    function flush() {
      var ends = [];
      group.forEach(function (it) {
        var k = 0; while (ends[k] != null && ends[k] > it.s) k++;
        ends[k] = it.e; it.lane = k;
      });
      group.forEach(function (it) { it.lanes = ends.length; out.push(it); });
      group = []; groupEnd = -1;
    }
    items.sort(function (x, y) { return x.s - y.s || y.e - x.e; }).forEach(function (it) {
      if (group.length && it.s >= groupEnd) flush();
      group.push(it); groupEnd = Math.max(groupEnd, it.e);
    });
    if (group.length) flush();
    return out;
  }

  /* cor fixa por paciente (08/12): a mesma pessoa tem sempre a mesma cor */
  var PCOLORS = ['#1f7a5c', '#2d6cdf', '#8a4fd1', '#c2410c', '#0e7490', '#b8336a', '#4d7c0f', '#a16207', '#5b5bd6', '#be123c'];
  function pcolor(id) { var n = 0; String(id || '').split('').forEach(function (c) { n = (n * 31 + c.charCodeAt(0)) >>> 0; }); return PCOLORS[n % PCOLORS.length]; }
  function tint(el, a) { el.style.setProperty('--pc', pcolor(a.record_id || a.patient_id || a.full_name)); return el; }
  function sty(el, css) { Object.keys(css).forEach(function (k) { el.style[k] = css[k]; }); return el; }   /* CSP: sem atributo style */
  function weekPanel(state, startDay) {
    /* mês por padrão, como o Google Agenda (30/11); vindo de um dia (?d=), abre o dia */
    var view = state.view === 'semana' || state.view === 'dia' || state.view === 'mes' || state.view === 'lista' ? state.view : (startDay ? 'dia' : 'mes');
    var cur = startDay || T.today();
    var box = h('div', { class: 'gcal' }), body = h('div', { class: 'gcal-body', 'aria-live': 'polite' }, UI.loading());
    var hours = null;
    function reload() { draw(); state.reloadCount(); }

    var titleTxt = h('span');
    var picker = h('input', { type: 'date', class: 'gcal-picker', 'aria-label': 'Escolher o dia', tabindex: '-1' });
    picker.addEventListener('change', function () { if (/^\d{4}-\d{2}-\d{2}$/.test(picker.value)) { cur = picker.value; draw(); } });
    var title = h('button', { type: 'button', class: 'gcal-title', 'aria-label': 'Escolher outro dia' , onclick: function () {
      picker.value = cur;
      try { if (picker.showPicker) { picker.showPicker(); return; } } catch (e) { /* cai no foco */ }
      picker.focus(); picker.click();
    } }, titleTxt, UI.svg('chevron-down', 16), picker);
    function addMonths(d, n) { var y = +d.slice(0, 4), m = +d.slice(5, 7) - 1 + n; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12; return y + '-' + (m < 9 ? '0' : '') + (m + 1) + '-01'; }
    function step(n) { cur = view === 'mes' ? addMonths(cur, n) : T.addDays(cur, n * (view === 'semana' ? 7 : 1)); draw(); }
    var prev = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Anterior', onclick: function () { step(-1); } }, UI.svg('chevron-left', 20));
    var next = h('button', { type: 'button', class: 'cal-nav', 'aria-label': 'Próximo', onclick: function () { step(1); } }, UI.svg('chevron-right', 20));
    var seg = UI.segmented({ label: 'Visão da agenda', value: view, options: [['dia', 'Dia'], ['semana', 'Semana'], ['mes', 'Mês'], ['lista', 'Lista']], cls: 'gcal-seg', onChange: function (v) {
      view = v; draw();
    } });
    box.appendChild(h('div', { class: 'gcal-bar' }, prev, title, next, seg.el));
    box.appendChild(body);

    /* deslizar para o lado */
    var sw = null;
    body.addEventListener('touchstart', function (e) { if (e.touches.length !== 1 || dragging) { sw = null; return; } var t = e.touches[0]; sw = { x: t.clientX, y: t.clientY, at: Date.now() }; }, { passive: true });
    body.addEventListener('touchend', function (e) {
      if (!sw || dragging || pinch || view === 'lista' || (view === 'semana' && zoom > 1.05)) { sw = null; return; } var t = e.changedTouches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y, fast = Date.now() - sw.at < 700; sw = null;
      if (fast && Math.abs(dx) > 70 && Math.abs(dx) > Math.abs(dy) * 1.5) step(dx < 0 ? 1 : -1);
    }, { passive: true });

    /* zoom (14/12): pinça no celular, Ctrl + roda no computador. Só muda a escala, sem buscar de novo. */
    var zoom = 1, pinch = null, dragging = false;
    function loadZoom() { var z = 1; try { z = parseFloat(localStorage.getItem(ZOOM_KEY + view)) || 1; } catch (e) { /* ignore */ } zoom = Math.min(ZMAX, Math.max(ZMIN, z)); }
    function hp() { return (HOUR_BASE[view] || 64) * zoom; }
    function applyZoom() {
      box.style.setProperty('--hp', hp() + 'px');
      box.style.setProperty('--zw', view === 'semana' ? String(Math.max(1, zoom)) : '1');
    }
    function setZoom(z, sc, fx, fy) {
      z = Math.min(ZMAX, Math.max(ZMIN, z));
      if (Math.abs(z - zoom) < 0.001) return;
      var k = z / zoom;
      var nx = sc ? (sc.scrollLeft + fx) * (view === 'semana' ? Math.max(1, z) / Math.max(1, zoom) : 1) - fx : 0, ny = sc ? (sc.scrollTop + fy) * k - fy : 0;
      zoom = z; applyZoom();
      if (sc) { sc.scrollTop = Math.max(0, ny); sc.scrollLeft = Math.max(0, nx); }
      try { localStorage.setItem(ZOOM_KEY + view, String(zoom)); } catch (e) { /* ignore */ }
    }
    function wireZoom(sc) {
      function dist(t) { return Math.hypot(t[0].clientX - t[1].clientX, t[0].clientY - t[1].clientY); }
      sc.addEventListener('touchstart', function (e) {
        if (e.touches.length === 2) { pinch = { d: dist(e.touches), z: zoom }; sw = null; }
      }, { passive: true });
      sc.addEventListener('touchmove', function (e) {
        if (dragging) { e.preventDefault(); return; }
        if (!pinch || e.touches.length !== 2) return;
        e.preventDefault();
        var r = sc.getBoundingClientRect();
        var fx = (e.touches[0].clientX + e.touches[1].clientX) / 2 - r.left, fy = (e.touches[0].clientY + e.touches[1].clientY) / 2 - r.top;
        setZoom(pinch.z * dist(e.touches) / pinch.d, sc, fx, fy);
      }, { passive: false });
      sc.addEventListener('touchend', function (e) { if (e.touches.length < 2) pinch = null; }, { passive: true });
      sc.addEventListener('wheel', function (e) {
        if (!e.ctrlKey) return;
        e.preventDefault();
        var r = sc.getBoundingClientRect();
        setZoom(zoom * (e.deltaY < 0 ? 1.12 : 1 / 1.12), sc, e.clientX - r.left, e.clientY - r.top);
      }, { passive: false });
    }

    function range(days, items) {
      var lo = 24 * 60, hi = 0;
      (hours || []).forEach(function (x) {
        if (!days.some(function (d) { return T.dow(d) === x.weekday; })) return;
        var a = +x.starts.slice(0, 2) * 60 + +x.starts.slice(3, 5), b = +x.ends.slice(0, 2) * 60 + +x.ends.slice(3, 5);
        lo = Math.min(lo, a); hi = Math.max(hi, b);
      });
      items.forEach(function (it) { lo = Math.min(lo, it.s); hi = Math.max(hi, it.e); });
      if (hi <= lo) { lo = 8 * 60; hi = 20 * 60; }
      lo = Math.max(0, Math.floor(lo / 60) * 60 - 60); hi = Math.min(24 * 60, Math.ceil(hi / 60) * 60 + 60);
      return [lo, hi];
    }

    /* trecho escolhido arrastando: marcar consulta nele ou fechar o horário (14/12) */
    function rangeSheet(day, a, b, mark) {
      var txt = T.dayLabel(day) + ', das ' + hm(a) + ' às ' + hm(b);
      var s2;
      function bye() { if (mark) { mark.classList.add('bye'); setTimeout(function () { mark.remove(); }, 180); } }
      var mk = UI.button('Marcar consulta', { icon: 'calendar-plus', onclick: function () {
        s2.close('go');
        S.newAppointmentSheet({ day: day, time: hm(a), duration: Math.min(240, b - a), onDone: reload, onClose: bye });
      } });
      var endIso = b >= 24 * 60 ? iso(T.addDays(day, 1), '00:00') : iso(day, hm(b));
      var past = Date.parse(endIso) <= Date.now();
      var cl = UI.button('Fechar esse horário', { variant: 'ghost', icon: 'calendar-x', disabled: past, onclick: function () {
        if (past) return;
        UI.busy(cl, true);
        /* começo que já passou: fecha de agora em diante */
        var startIso = iso(day, hm(a)); if (Date.parse(startIso) < Date.now()) startIso = new Date().toISOString();
        API.agenda.blockAdd(startIso, endIso, '').then(function (r) {
          s2.close('done'); bye();
          UI.toast(r && r.conflicts ? 'Horário fechado. Atenção: ' + r.conflicts + (r.conflicts === 1 ? ' consulta já marcada' : ' consultas já marcadas') + ' nesse trecho.' : 'Horário fechado. Os pacientes não veem esse trecho.', 'circle-check');
          reload();
        }).catch(function (er) { UI.busy(cl, false); Diag.error('fechar-arrastando', er); UI.toast(UI.errorText(er, 'Não foi possível fechar agora.')); });
      } });
      s2 = UI.sheet({ title: 'O que fazer nesse horário?', small: true, onClose: function (r) { if (r !== 'go') bye(); },
        content: [h('p', { class: 'lead' }, txt), past ? h('p', { class: 'small muted' }, 'Esse horário já passou, então não dá para fechar.') : null, h('div', { class: 'dialog-actions' }, mk, cl)] });
    }

    /* fechar dias inteiros: férias, recesso, feriado (15/12). Vem do mês: botão ou segurar e arrastar pelos dias. */
    function closeDaysSheet(d0, d1, marks) {
      if (d1 < d0) { var tmp = d0; d0 = d1; d1 = tmp; }
      if (d0 < T.today()) d0 = T.today();
      if (d1 < d0) d1 = d0;
      var from = UI.field({ label: 'Do dia', type: 'date', required: true, min: T.today(), value: d0 });
      var to = UI.field({ label: 'Até o dia', type: 'date', required: true, min: T.today(), value: d1 });
      var why = 'Férias', other = UI.field({ label: 'Qual o motivo?', optional: true, maxlength: 120 });
      other.el.classList.add('hide');
      var chips = UI.segmented({ label: 'Motivo', value: why, options: [['Férias', 'Férias'], ['Recesso', 'Recesso'], ['Feriado', 'Feriado'], ['outro', 'Outro']],
        onChange: function (v) { why = v; other.el.classList.toggle('hide', v !== 'outro'); if (v === 'outro') other.input.focus(); } });
      var s3;
      function bye() { (marks || []).forEach(function (m) { m.classList.remove('sel'); }); }
      var go = UI.button('Fechar esses dias', { icon: 'calendar-x', onclick: function () {
        from.clearError(); to.clearError();
        var a0 = from.value(), a1 = to.value() || a0, bads = [];
        if (!/^\d{4}-\d{2}-\d{2}$/.test(a0) || a0 < T.today()) { from.setError('Escolha um dia de hoje em diante.'); bads.push(from.input); }
        else if (a1 < a0) { to.setError('O último dia vem depois do primeiro.'); bads.push(to.input); }
        else if (T.addDays(a0, 119) < a1) { to.setError('Feche até 120 dias de cada vez.'); bads.push(to.input); }
        if (bads.length) { bads[0].focus(); return; }
        var startIso = a0 === T.today() ? new Date().toISOString() : iso(a0, '00:00');
        UI.busy(go, true);
        API.agenda.blockAdd(startIso, iso(T.addDays(a1, 1), '00:00'), why === 'outro' ? other.value().trim() : why).then(function (r) {
          s3.close('done');
          var n = Math.round((Date.parse(iso(a1, '12:00')) - Date.parse(iso(a0, '12:00'))) / 864e5) + 1;
          UI.toast((n === 1 ? 'Dia fechado.' : n + ' dias fechados.') + (r && r.conflicts ? ' Atenção: ' + r.conflicts + (r.conflicts === 1 ? ' consulta já marcada' : ' consultas já marcadas') + ' nesses dias.' : ' Os pacientes não veem esses dias.'), 'circle-check');
          reload();
        }).catch(function (er) { UI.busy(go, false); Diag.error('fechar-dias', er); UI.toast(UI.errorText(er, 'Não foi possível fechar agora.')); });
      } });
      s3 = UI.sheet({ title: 'Fechar dias', small: true, onClose: bye,
        content: [null, h('div', { class: 'grid2' }, from.el, to.el), chips.el, other.el,
          h('div', { class: 'dialog-actions' }, go)] });
    }

    /* Lista (26/12, pedido do Luis): tudo o que tem na agenda, dia a dia, numa rolagem sem fim, como a Programação do Google Agenda.
       Consultas, pedidos, dias e horários fechados, aniversários dos pacientes e consultas a receber. */
    var listIO = null;
    function listView() {
      if (listIO) { listIO.disconnect(); listIO = null; }
      prev.classList.add('hide'); next.classList.add('hide');
      titleTxt.textContent = T.monthName(T.today().slice(0, 7)).replace(/^./, function (c) { return c.toUpperCase(); });
      clear(body);
      var CH = 28, lo = weekStartOf(T.today()), hi = T.addDays(lo, -1), bdays = null, busy = false, scrolled = false, auto = 0;
      var topS = h('div', { class: 'glist-sent' }), botS = h('div', { class: 'glist-sent' }, UI.loading());
      var wrap = h('div', { class: 'glist' }, topS, botS);
      body.appendChild(wrap);
      function cap(x) { return x.replace(/^./, function (c) { return c.toUpperCase(); }); }
      function dm(d) { return +d.slice(8, 10) + ' de ' + T.MON3[+d.slice(5, 7) - 1]; }
      function bdP() {
        if (bdays) return Promise.resolve(bdays);
        return API.pro.birthdays(366).then(function (r) { bdays = r || []; return bdays; }).catch(function () { bdays = []; return bdays; });
      }
      function chip(cls, color, main, sub, onclick) {
        var el = h(onclick ? 'button' : 'div', onclick ? { type: 'button', class: 'glist-ev ' + cls, onclick: onclick } : { class: 'glist-ev ' + cls },
          h('span', { class: 'n' }, main), sub ? h('span', { class: 'm' }, sub) : null);
        if (color) el.style.setProperty('--pc', color);
        return el;
      }
      function chunk(a, b, v, bd) {
        var appts = (v.appointments || []).filter(function (x) { return x.status !== 'reschedule_proposed' && x.status !== 'requested'; })
          .concat((v.pending || []).filter(function (x) { return x.status === 'reschedule_proposed' || x.status === 'requested'; }));
        var frag = document.createDocumentFragment();
        for (var d = a; d <= b; d = T.addDays(d, 1)) {
          if (+d.slice(8, 10) === 1) frag.appendChild(h('div', { class: 'glist-month' }, cap(T.monthName(d.slice(0, 7)))));
          if (T.dow(d) === 0) { var e6 = T.addDays(d, 6); frag.appendChild(h('div', { class: 'glist-week' }, dm(d) + ' a ' + dm(e6))); }
          var evs = [];
          (v.blocks || []).filter(function (x) { return Date.parse(x.starts_at) < T.at(T.addDays(d, 1), '00:00') && Date.parse(x.ends_at) > T.at(d, '00:00'); }).forEach(function (x) {
            evs.push([-1, chip('closed', null, blockLabel(x, d) + (x.reason ? ', ' + x.reason : ''), null, null)]);
          });
          bd.forEach(function (p) {
            if (!p.birth_date || p.birth_date.slice(5) !== d.slice(5)) return;
            var age = +d.slice(0, 4) - +p.birth_date.slice(0, 4);
            evs.push([0, chip('bday', null, 'Aniversário de ' + p.full_name, age > 0 ? age + ' anos' : null, function () { location.hash = '#/pacientes/' + p.record_id; })]);
          });
          appts.filter(function (x) { return T.dayOf(startOfAppt(x)) === d; }).forEach(function (x) {
            var t0 = startOfAppt(x), st = STATUS[x.status] || ['', x.status];
            var sub = [T.hmOf(t0) + ' a ' + T.hmOf(t0 + (Number(x.duration_minutes) || 50) * 60000), MODE[x.mode] || x.mode, st[1]]
              .concat(x.payment_status === 'pending' && x.status === 'done' ? ['A receber'] : []).join(' · ');
            evs.push([t0, chip('appt ev-' + x.status, pcolor(x.record_id || x.patient_id || x.full_name), x.full_name, sub, function () { apptSheet(x, function () { reload(); }); })]);
          });
          var isT = d === T.today();
          if (!evs.length && !isT) continue;
          evs.sort(function (p, q) { return p[0] - q[0]; });
          frag.appendChild(h('div', { class: 'glist-day' + (isT ? ' today' : ''), 'data-day': d },
            h('div', { class: 'glist-date' }, h('span', { class: 'wd' }, T.WEEK3[T.dow(d)].toLowerCase()), h('span', { class: 'dn' }, String(+d.slice(8, 10)))),
            h('div', { class: 'glist-evs' }, evs.length ? evs.map(function (e) { return e[1]; }) : h('p', { class: 'glist-none' }, 'Nada marcado hoje.'))));
        }
        return frag;
      }
      function load(dir) {
        if (busy) return; busy = true;
        var a = dir < 0 ? T.addDays(lo, -CH) : T.addDays(hi, 1), b = dir < 0 ? T.addDays(lo, -1) : T.addDays(hi, CH);
        Promise.all([API.agenda.view(a, b), bdP()]).then(function (r) {
          if (!wrap.isConnected) return;
          var frag = chunk(a, b, r[0], r[1]);
          if (dir < 0) {
            var h0 = document.documentElement.scrollHeight;
            wrap.insertBefore(frag, topS.nextSibling);
            window.scrollBy(0, document.documentElement.scrollHeight - h0);
            lo = a;
          } else {
            wrap.insertBefore(frag, botS); hi = b;
          }
          busy = false;
          /* pouca coisa marcada: a lista ainda nao encheu a tela, entao continua buscando (ate uns 6 meses de uma vez) */
          if (dir > 0 && ++auto < 6 && botS.getBoundingClientRect().top < window.innerHeight + 600) load(1);
        }).catch(function (e) { busy = false; Diag.error('agenda-lista', e); clear(botS); botS.appendChild(UI.button('Tentar de novo', { variant: 'ghost', onclick: function () { clear(botS); botS.appendChild(UI.loading()); load(1); } })); });
      }
      window.addEventListener('scroll', function onS() {
        if (!wrap.isConnected) { window.removeEventListener('scroll', onS); return; }
        scrolled = true;
        if (!busy && botS.getBoundingClientRect().top < window.innerHeight + 600) { auto = 0; load(1); }
      }, { passive: true });
      if ('IntersectionObserver' in window) {
        listIO = new IntersectionObserver(function (ents) {
          ents.forEach(function (en) {
            if (!en.isIntersecting || !wrap.isConnected) return;
            if (en.target === botS) load(1);
            else if (scrolled) load(-1);
          });
        }, { rootMargin: '600px 0px' });
        listIO.observe(botS); listIO.observe(topS);
      } else load(1);
      wrap.appendChild(h('div', { class: 'row center mt8' }, UI.button('Ver mais', { variant: 'ghost', auto: true, onclick: function () { load(1); } })));
    }

    function draw() {
      if (view === 'lista') { listView(); return; }
      if (listIO) { listIO.disconnect(); listIO = null; }
      prev.classList.remove('hide'); next.classList.remove('hide');
      var mStart = cur.slice(0, 8) + '01';
      var days = view === 'mes' ? (function () { var w = weekStartOf(mStart), r = []; for (var i = 0; i < 42; i++) r.push(T.addDays(w, i)); return r; })()
        : view === 'semana' ? (function () { var w = weekStartOf(cur), r = []; for (var i = 0; i < 7; i++) r.push(T.addDays(w, i)); return r; })() : [cur];
      var first = days[0], last = days[days.length - 1];
      function dm(d) { return +d.slice(8, 10) + ' ' + T.MON3[+d.slice(5, 7) - 1]; }
      titleTxt.textContent = view === 'mes' ? T.monthName(cur.slice(0, 7)).replace(/^./, function (c) { return c.toUpperCase(); }) : view === 'semana' ? dm(first) + ' a ' + dm(last) : (cur === T.today() ? 'Hoje, ' + dm(cur) : T.WEEK3[T.dow(cur)] + ', ' + dm(cur));
      prev.setAttribute('aria-label', view === 'mes' ? 'Ver o mês anterior' : view === 'semana' ? 'Ver a semana anterior' : 'Ver o dia anterior');
      next.setAttribute('aria-label', view === 'mes' ? 'Ver o próximo mês' : view === 'semana' ? 'Ver a próxima semana' : 'Ver o próximo dia');
      clear(body); body.appendChild(UI.loading());
      Promise.all([API.agenda.view(first, last), hours ? Promise.resolve(null) : API.agenda.get().catch(function () { return null; })]).then(function (r) {
        var v = r[0];
        if (r[1]) hours = (r[1].hours || (r[1].settings && r[1].settings.hours) || []);
        var appts = v.appointments.filter(function (a) { return a.status !== 'reschedule_proposed' && a.status !== 'requested'; })
          .concat((v.pending || []).filter(function (a) { return a.status === 'reschedule_proposed' || a.status === 'requested'; }));
        var perDay = days.map(function (d) {
          var its = appts.filter(function (a) { return T.dayOf(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at) === d; })
            .map(function (a) { var s0 = minOf(startOfAppt(a), d); return { a: a, s: s0, e: s0 + (Number(a.duration_minutes) || 50) }; });
          var bl = (v.blocks || []).filter(function (b) { return Date.parse(b.starts_at) < T.at(T.addDays(d, 1), '00:00') && Date.parse(b.ends_at) > T.at(d, '00:00'); })
            .map(function (b) { return { b: b, s: Math.max(0, minOf(Date.parse(b.starts_at), d)), e: Math.min(24 * 60, minOf(Date.parse(b.ends_at), d)) }; });
          return { day: d, items: lanes(its), blocks: bl };
        });
        var all = []; perDay.forEach(function (p) { all = all.concat(p.items, p.blocks.filter(function (x) { return x.e - x.s < 24 * 60; })); });
        var rg = range(days, all), lo = rg[0], hi = rg[1];
        /* posições em "horas desde o topo" x --hp: a pinça muda só a variável */
        var vy = function (min) { return 'calc(var(--hp) * ' + ((min - lo) / 60).toFixed(4) + ')'; };
        var vh = function (a, b) { return 'max(22px, calc(var(--hp) * ' + ((b - a) / 60).toFixed(4) + ' - 2px))'; };
        loadZoom(); applyZoom();
        clear(body);

        if (view === 'mes') {
          var mon = cur.slice(0, 7);
          function openDay(d, cell) {
            if (cell) cell.classList.add('picked');
            setTimeout(function () { cur = d; view = 'dia'; seg.set('dia'); draw(); }, cell ? 160 : 0);
          }
          body.appendChild(h('div', { class: 'row gmon-tools' }, null,
            UI.button('Fechar dias', { variant: 'ghost', auto: true, icon: 'calendar-x', onclick: function () { closeDaysSheet(T.today(), T.today()); } })));
          body.appendChild(h('div', { class: 'gmon-heads', 'aria-hidden': 'true' }, [0, 1, 2, 3, 4, 5, 6].map(function (i) { return h('span', null, T.WEEK3[i]); })));
          var grid = h('div', { class: 'gmon', role: 'grid', 'aria-label': titleTxt.textContent });
          perDay.forEach(function (p) {
            var out = p.day.slice(0, 7) !== mon, isT = p.day === T.today();
            var its = p.items.slice().sort(function (x, y) { return x.s - y.s; });
            var closedAll = p.blocks.some(function (x) { return x.e - x.s >= 24 * 60; });
            var cell = h('button', { type: 'button', class: 'gmon-day' + (out ? ' out' : '') + (isT ? ' today' : '') + (closedAll ? ' closed' : ''), role: 'gridcell',
              'aria-label': T.dayLabel(p.day) + (its.length ? ', ' + its.length + (its.length === 1 ? ' consulta' : ' consultas') : '') + (closedAll ? ', fechado' : ''),
              'data-day': p.day,
              onclick: function (ev) { if (grid.dataset.skipClick) return; openDay(p.day, ev.currentTarget); } },
              h('span', { class: 'dn' }, String(+p.day.slice(8, 10))),
              its.slice(0, 3).map(function (it) {
                return tint(h('span', { class: 'gmon-ev ev-' + it.a.status }, UI.firstName(it.a.full_name)), it.a);
              }),
              its.length > 3 ? h('span', { class: 'gmon-more' }, '+' + (its.length - 3)) : null);
            grid.appendChild(cell);
          });
          /* segurar (no celular) ou apertar e arrastar (computador) pelos dias: fecha o trecho (15/12) */
          var msel = null;
          function cellAt(x, y) { var el = document.elementFromPoint(x, y); return el && el.closest ? el.closest('.gmon-day[data-day]') : null; }
          function paintM() {
            var a = msel.a < msel.b ? msel.a : msel.b, b = msel.a < msel.b ? msel.b : msel.a;
            msel.marks = [];
            Array.prototype.forEach.call(grid.querySelectorAll('.gmon-day[data-day]'), function (c) {
              var on = c.dataset.day >= a && c.dataset.day <= b; c.classList.toggle('sel', on); if (on) msel.marks.push(c);
            });
          }
          grid.addEventListener('pointerdown', function (e) {
            var c = e.target.closest && e.target.closest('.gmon-day[data-day]');
            if (!c || (e.pointerType === 'mouse' && e.button !== 0)) return;
            var mouse = e.pointerType === 'mouse';
            msel = { a: c.dataset.day, b: c.dataset.day, on: false, id: e.pointerId, x0: e.clientX, y0: e.clientY, timer: null, marks: [] };
            msel.start = function () {
              if (!msel) return;
              msel.on = true; dragging = true; paintM();
              try { grid.setPointerCapture(msel.id); } catch (er) { /* ignore */ }
              if (!mouse && navigator.vibrate) { try { navigator.vibrate(15); } catch (er) { /* ignore */ } }
            };
            if (!mouse) msel.timer = setTimeout(msel.start, 350);
          });
          grid.addEventListener('pointermove', function (e) {
            if (!msel || e.pointerId !== msel.id) return;
            if (!msel.on) {
              if (Math.abs(e.clientX - msel.x0) + Math.abs(e.clientY - msel.y0) > 10) {
                if (e.pointerType === 'mouse') msel.start(); else { clearTimeout(msel.timer); msel = null; return; }
              } else return;
            }
            var c = cellAt(e.clientX, e.clientY);
            if (c && c.dataset.day !== msel.b) { msel.b = c.dataset.day; paintM(); }
          });
          function endM(e, cancel) {
            if (!msel || (e && e.pointerId !== msel.id)) return;
            clearTimeout(msel.timer);
            var was = msel; msel = null;
            setTimeout(function () { dragging = false; }, 0);
            if (!was.on) return;
            grid.dataset.skipClick = '1'; setTimeout(function () { delete grid.dataset.skipClick; }, 400);
            if (cancel) { was.marks.forEach(function (m) { m.classList.remove('sel'); }); return; }
            closeDaysSheet(was.a, was.b, was.marks);
          }
          grid.addEventListener('pointerup', function (e) { endM(e); });
          grid.addEventListener('pointercancel', function (e) { endM(e, true); });
          grid.addEventListener('contextmenu', function (e) { if (msel || dragging) e.preventDefault(); });
          grid.addEventListener('touchmove', function (e) { if (dragging) e.preventDefault(); }, { passive: false });
          body.appendChild(grid);
          return;
        }

        var heads = null;
        if (view === 'semana') {
          heads = h('div', { class: 'gcal-heads' }, h('span', { class: 'gcal-gut' }), days.map(function (d) {
            var isT = d === T.today();
            return h('button', { type: 'button', class: 'gcal-dayhead' + (isT ? ' today' : ''), 'aria-label': 'Abrir ' + T.dayLabel(d), onclick: function () { cur = d; view = 'dia'; seg.set('dia'); try { localStorage.setItem(VIEW_KEY, 'dia'); } catch (e) { /* ignore */ } draw(); } },
              h('span', { class: 'wd' }, T.WEEK3[T.dow(d)]), h('span', { class: 'dn' }, String(+d.slice(8, 10))));
          }));
        }
        var gutter = h('div', { class: 'gcal-gut' });
        for (var m = lo; m < hi; m += 60) gutter.appendChild(sty(h('span', { class: 'gcal-hour' }, hm(m)), { top: vy(m) }));
        var cols = perDay.map(function (p) {
          var col = h('div', { class: 'gcal-col' + (p.day === T.today() ? ' today' : ''), role: 'group', 'aria-label': T.dayLabel(p.day) + (p.items.length ? ', ' + p.items.length + (p.items.length === 1 ? ' consulta' : ' consultas') : ', sem consultas') });
          /* horário de atendimento em destaque */
          (hours || []).filter(function (x) { return x.weekday === T.dow(p.day); }).forEach(function (x) {
            var a = +x.starts.slice(0, 2) * 60 + +x.starts.slice(3, 5), b = +x.ends.slice(0, 2) * 60 + +x.ends.slice(3, 5);
            col.appendChild(sty(h('div', { class: 'gcal-work' }), { top: vy(a), height: 'calc(var(--hp) * ' + ((b - a) / 60).toFixed(4) + ')' }));
          });
          for (var mm = lo; mm < hi; mm += 60) col.appendChild(sty(h('div', { class: 'gcal-line' }), { top: vy(mm) }));
          p.blocks.forEach(function (x) {
            var s0 = Math.max(lo, x.s), e0 = Math.min(hi, x.e);
            if (e0 <= s0) return;
            col.appendChild(sty(h('div', { class: 'gcal-closed' }, view === 'dia' ? h('span', null, blockLabel(x.b, p.day) + (x.b.reason ? ', ' + x.b.reason : '')) : null), { top: vy(s0), height: 'calc(var(--hp) * ' + ((e0 - s0) / 60).toFixed(4) + ')' }));
          });
          p.items.forEach(function (it) {
            var a = it.a, st = STATUS[a.status] || ['', a.status], w = 100 / it.lanes;
            var ev = h('button', { type: 'button', class: 'gcal-ev ev-' + a.status + (a.status === 'scheduled' && a.patient_confirmed_at ? ' sure' : ''),
              'aria-label': a.full_name + ', ' + hm(it.s) + ' a ' + hm(it.e) + ', ' + st[1] + (a.series_id ? ', repete' : '') + (a.status === 'scheduled' && a.patient_confirmed_at ? ', confirmou presença' : ''), onclick: function (e) { e.stopPropagation(); apptSheet(a, reload); } },
              h('span', { class: 'n' }, view === 'semana' ? UI.firstName(a.full_name) : a.full_name),
              view === 'dia' ? h('span', { class: 'm' }, [hm(it.s) + ' a ' + hm(it.e), MODE[a.mode] || a.mode, st[1]].concat(a.status === 'scheduled' && a.patient_confirmed_at ? ['Confirmou presença'] : [],
                a.price_cents != null && a.payment_status === 'paid' ? [UI.money(a.price_cents) + ' (pago)'] : [], a.series_id ? ['Repete'] : []).join(' · ')) : null);
            tint(ev, a);
            sty(ev, { top: vy(it.s), height: vh(it.s, it.e), left: 'calc(' + (it.lane * w) + '% + 2px)', width: 'calc(' + w + '% - 4px)' });
            col.appendChild(ev);
          });
          if (p.day === T.today()) {
            var nowMin = minOf(Date.now(), p.day);
            if (nowMin >= lo && nowMin <= hi) col.appendChild(sty(h('div', { class: 'gcal-now', 'aria-hidden': 'true' }), { top: vy(nowMin) }));
          }
          /* tocar: marca ali. Apertar e arrastar (no celular, segurar um instante e arrastar): escolhe vários horários (14/12) */
          var empty = function (t) { return t === col || t.classList.contains('gcal-work') || t.classList.contains('gcal-line'); };
          var minAt = function (clientY) { var y = clientY - col.getBoundingClientRect().top; return Math.max(0, Math.min(24 * 60 - 30, lo + Math.floor(y / hp() * 2) * 30)); };
          var sel = null;
          function paintSel() {
            var a = Math.min(sel.a, sel.b), b = Math.max(sel.a, sel.b) + 30;
            sel.el.style.top = vy(a); sel.el.style.height = vh(a, b);
            sel.el.firstChild.textContent = hm(a) + ' a ' + hm(b);
          }
          col.addEventListener('pointerdown', function (e) {
            if (!empty(e.target) || (e.pointerType === 'mouse' && e.button !== 0) || pinch) return;
            var m0 = minAt(e.clientY), y0 = e.clientY, mouse = e.pointerType === 'mouse';
            sel = { a: m0, b: m0, on: false, y0: y0, id: e.pointerId, el: null, timer: null };
            function start() {
              if (!sel) return;
              sel.on = true; dragging = true; col.classList.add('selecting');
              Array.prototype.forEach.call(body.querySelectorAll('.gcal-pick'), function (x) { x.remove(); });
              sel.el = h('div', { class: 'gcal-pick range', 'aria-hidden': 'true' }, h('span'));
              col.appendChild(sel.el); paintSel();
              try { col.setPointerCapture(sel.id); } catch (er) { /* ignore */ }
              if (!mouse && navigator.vibrate) { try { navigator.vibrate(15); } catch (er) { /* ignore */ } }
            }
            if (!mouse) sel.timer = setTimeout(start, 350);
            sel.start = start;
          });
          col.addEventListener('pointermove', function (e) {
            if (!sel || e.pointerId !== sel.id) return;
            if (!sel.on) {
              if (Math.abs(e.clientY - sel.y0) > 8) { if (e.pointerType === 'mouse') sel.start(); else { clearTimeout(sel.timer); sel = null; return; } }
              else return;
            }
            var m = minAt(e.clientY); if (m !== sel.b) { sel.b = m; paintSel(); }
          });
          function endSel(e, cancel) {
            if (!sel || (e && e.pointerId !== sel.id)) return;
            clearTimeout(sel.timer);
            var was = sel; sel = null; col.classList.remove('selecting');
            setTimeout(function () { dragging = false; }, 0);
            if (!was.on) return;
            col.dataset.skipClick = '1'; setTimeout(function () { delete col.dataset.skipClick; }, 400);
            if (cancel) { if (was.el) was.el.remove(); return; }
            var a = Math.min(was.a, was.b), b = Math.max(was.a, was.b) + 30;
            rangeSheet(p.day, a, b, was.el);
          }
          col.addEventListener('pointerup', function (e) { endSel(e); });
          col.addEventListener('pointercancel', function (e) { endSel(e, true); });
          col.addEventListener('contextmenu', function (e) { if (sel || dragging) e.preventDefault(); });
          col.addEventListener('click', function (e) {
            if (col.dataset.skipClick) return;
            if (!empty(e.target)) return;
            var min = minAt(e.clientY);
            /* seleção do horário, como no Google Agenda: o bloco aparece, fica marcado e some ao fechar */
            Array.prototype.forEach.call(body.querySelectorAll('.gcal-pick'), function (x) { x.remove(); });
            var pick = sty(h('div', { class: 'gcal-pick', 'aria-hidden': 'true' }, h('span', null, hm(min))), { top: vy(min), height: vh(min, min + 50) });
            col.appendChild(pick);
            setTimeout(function () {
              S.newAppointmentSheet({ day: p.day, time: hm(min), onDone: reload, onClose: function () { pick.classList.add('bye'); setTimeout(function () { pick.remove(); }, 180); } });
            }, 220);
          });
          return col;
        });
        var grid = sty(h('div', { class: 'gcal-grid gcal-' + view }, gutter, h('div', { class: 'gcal-cols' }, cols)), { height: 'calc(var(--hp) * ' + ((hi - lo) / 60) + ')' });
        var scroller = h('div', { class: 'gcal-scroll' + (view === 'semana' ? ' wk' : '') }, h('div', { class: 'gcal-inner' }, heads, grid));
        body.appendChild(scroller);
        wireZoom(scroller);
        var count = perDay.reduce(function (n, p) { return n + p.items.length; }, 0);
        if (!count) body.appendChild(h('p', { class: 'muted small center mt8' }, view === 'semana' ? 'Nenhuma consulta nesta semana.' : 'Nenhuma consulta neste dia.'));
        /* rola até perto de agora (hoje) ou da primeira consulta */
        var target = days.indexOf(T.today()) >= 0 ? minOf(Date.now(), T.today()) - 60 : (all.length ? Math.min.apply(null, all.map(function (x) { return x.s; })) - 30 : lo);
        setTimeout(function () { scroller.scrollTop = Math.max(0, (Math.max(lo, target) - lo) / 60 * hp()); }, 0);
      }).catch(function (e) { Diag.error('agenda-calendario', e); clear(body); body.appendChild(UI.notice('bad', 'Não foi possível carregar a agenda agora.')); });
    }
    draw();
    return box;
  }

  /* ---------------------------------------------------------------- aba Fechar horários */
  function rangeText(b) {
    var s = Date.parse(b.starts_at), e = Date.parse(b.ends_at), d0 = T.dayOf(s), d1 = T.dayOf(e - 1);
    var full = T.hmOf(s) === '00:00' && T.hmOf(e) === '00:00';
    if (full) return d0 === d1 ? T.dayLabel(d0) + ', dia inteiro' : T.dayLabel(d0) + ' até ' + T.dayLabel(d1);
    if (d0 === d1) return T.dayLabel(d0) + ', das ' + T.hmOf(s) + ' às ' + T.hmOf(e);
    return T.dayLabel(d0) + ' ' + T.hmOf(s) + ' até ' + T.dayLabel(d1) + ' ' + T.hmOf(e);
  }
  function blocksPanel(state) {
    var box = h('div'), listBox = h('div', { 'aria-live': 'polite' }, UI.loading());
    var kind = 'day';
    var from = UI.field({ label: 'Dia', type: 'date', required: true, min: T.today(), value: T.today() });
    var to = UI.field({ label: 'Até o dia', type: 'date', optional: true, min: T.today() });
    var t0 = UI.field({ label: 'Das', type: 'time', value: '12:00' }), t1 = UI.field({ label: 'Até às', type: 'time', value: '14:00' });
    var times = h('div', { class: 'grid2 hide' }, t0.el, t1.el);
    var seg = UI.segmented({ label: 'O que fechar', value: kind, options: [['day', 'Dia inteiro'], ['hours', 'Alguns horários']], onChange: function (v) { kind = v; times.classList.toggle('hide', v !== 'hours'); } });
    var reason = UI.field({ label: 'Motivo', optional: true, maxlength: 120 });
    var general = h('div', { 'aria-live': 'polite' });
    var btn = UI.button('Fechar', { type: 'submit' });
    var form = h('form', { class: 'card', novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); general.textContent = '';
      var bads = [];
      function bad(f, m) { f.setError(m); bads.push(f.input); }
      var d0 = from.value(), d1 = to.value() || d0;
      if (!/^\d{4}-\d{2}-\d{2}$/.test(d0)) bad(from, 'Escolha o dia.');
      else if (d1 < d0) bad(to, 'O último dia vem depois do primeiro.');
      var s, e;
      if (!bads.length) {
        if (kind === 'day') { s = iso(d0, '00:00'); e = iso(T.addDays(d1, 1), '00:00'); }
        else {
          if (!t0.value() || !t1.value() || t1.value() <= t0.value()) bad(t1, 'O horário final vem depois do inicial.');
          s = iso(d0, t0.value()); e = iso(d1, t1.value());
        }
      }
      if (!bads.length && Date.parse(e) < Date.now()) bad(from, 'Esse período já passou.');
      if (bads.length) { S.focusFirst(bads); return; }
      UI.busy(btn, true);
      API.agenda.blockAdd(s, e, reason.value().trim()).then(function (r) {
        UI.busy(btn, false); reason.input.value = ''; to.input.value = '';
        UI.toast('Período fechado. Os pacientes não veem esses horários.', 'circle-check');
        if (r && r.conflicts) general.appendChild(UI.notice('warn', r.conflicts === 1 ? 'Atenção: 1 consulta já marcada cai nesse período. Ela não foi cancelada. Remarque ou cancele na aba Agenda.' : 'Atenção: ' + r.conflicts + ' consultas já marcadas caem nesse período. Elas não foram canceladas. Remarque ou cancele na aba Agenda.'));
        loadList();
      }).catch(function (er) { UI.busy(btn, false); Diag.error('fechar-horarios', er); general.appendChild(UI.notice('bad', UI.errorText(er, 'Não foi possível fechar agora.'))); });
    } }, h('h2', null, 'Fechar um período'),
      h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'O que fechar'), seg.el), h('div', { class: 'grid2' }, from.el, to.el), times, reason.el, general, btn);
    function loadList() {
      API.agenda.get().then(function (g) {
        clear(listBox);
        if (!g.blocks.length) { listBox.appendChild(h('p', { class: 'muted small' }, 'Nada fechado por enquanto.')); return; }
        listBox.appendChild(h('div', { class: 'group-title' }, 'Fechados agora'));
        listBox.appendChild(h('div', { class: 'group' }, g.blocks.map(function (b) {
          return h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg('ban', 20)), h('span', { class: 'grow' }, h('span', { class: 't' }, rangeText(b)), b.reason ? h('span', { class: 's' }, b.reason) : null),
            h('button', { type: 'button', class: 'btn ghost sm auto', onclick: function (ev) {
              UI.busy(ev.currentTarget, true);
              API.agenda.blockRemove(b.id).then(function () { UI.toast('Período reaberto.', 'circle-check'); loadList(); }).catch(function (er) { UI.busy(ev.currentTarget, false); UI.toast(UI.errorText(er)); });
            } }, 'Reabrir'));
        })));
      }).catch(function (e) { Diag.error('fechamentos', e); clear(listBox); listBox.appendChild(UI.notice('bad', 'Não foi possível carregar os períodos fechados.')); });
    }
    box.appendChild(form); box.appendChild(listBox);
    loadList();
    return box;
  }

  /* ---------------------------------------------------------------- aba Horários de atendimento */
  var WEEK_ORDER = [1, 2, 3, 4, 5, 6, 0];
  var WEEK_NAME = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
  function settingsPanel(state) {
    var box = h('div', null, UI.loading());
    API.agenda.get().then(function (g) {
      clear(box);
      var s = g.settings;
      var hours = {};
      WEEK_ORDER.forEach(function (d) { hours[d] = []; });
      g.hours.forEach(function (x) { hours[x.weekday].push({ starts: x.starts, ends: x.ends }); });

      var enabled = UI.toggle({ value: s.booking_enabled, label: 'Pacientes podem pedir consulta pelo app', onChange: function () { later(); } });
      var inP = UI.checkbox({ label: 'Presencial', sw: true }), onl = UI.checkbox({ label: 'Online', sw: true });
      inP.input.checked = !!s.accepts_in_person; onl.input.checked = !!s.accepts_online;
      function choice(label, key, opts, value, hint) { return UI.field({ label: label, type: 'select', hint: hint, options: opts.map(function (o) { return [String(o[0]), o[1]]; }), value: String(value) }); }
      var sess = choice('Duração', 'session_minutes', [[30, '30 minutos'], [40, '40 minutos'], [45, '45 minutos'], [50, '50 minutos'], [60, '1 hora'], [75, '1h15'], [90, '1h30']], s.session_minutes);
      if (!sess.input.querySelector('option[value="' + s.session_minutes + '"]')) { sess.input.appendChild(h('option', { value: String(s.session_minutes) }, s.session_minutes + ' minutos')); sess.input.value = String(s.session_minutes); }
      var buf = choice('Pausa depois de cada consulta', 'buffer_minutes', [[0, 'Sem pausa'], [5, '5 minutos'], [10, '10 minutos'], [15, '15 minutos'], [20, '20 minutos'], [30, '30 minutos']], s.buffer_minutes);
      var step = choice('Horários a cada', 'step_minutes', [[15, '15 minutos'], [20, '20 minutos'], [30, '30 minutos'], [45, '45 minutos'], [60, '1 hora'], [90, '1h30'], [120, '2 horas']], s.step_minutes);
      /* 30/12: sem a opção "em cima da hora"; o mínimo passa a ser 2 horas */
      var minNotice = Math.max(2, Number(s.min_notice_hours) || 0);
      var notice = choice('Pedir com antecedência de', 'min_notice_hours', [[2, '2 horas'], [6, '6 horas'], [12, '12 horas'], [24, '1 dia'], [48, '2 dias'], [72, '3 dias']], minNotice);
      var ahead = choice('Agenda aberta para os próximos', 'max_days_ahead', [[14, '14 dias'], [30, '30 dias'], [60, '60 dias'], [90, '90 dias'], [120, '120 dias']], s.max_days_ahead);
      [[notice, minNotice], [ahead, s.max_days_ahead]].forEach(function (p) {
        if (!p[0].input.querySelector('option[value="' + p[1] + '"]')) { p[0].input.appendChild(h('option', { value: String(p[1]) }, String(p[1]))); p[0].input.value = String(p[1]); }
      });
      var price = UI.field({ label: 'Valor (R$)', optional: true, inputmode: 'decimal', maxlength: 12, value: moneyText(s.price_cents) });
      var office = UI.field({ label: 'Endereço do consultório', type: 'textarea', optional: true, rows: 3, maxlength: 300, value: s.office_note || '' });

      var hoursBox = h('div', { class: 'hours-edit' });
      function drawHours() {
        clear(hoursBox);
        WEEK_ORDER.forEach(function (d) {
          var list = hours[d];
          var rows = list.map(function (r, i) {
            var a = h('input', { type: 'time', value: r.starts, 'aria-label': WEEK_NAME[d] + ', começa às' });
            var b = h('input', { type: 'time', value: r.ends, 'aria-label': WEEK_NAME[d] + ', termina às' });
            /* o seletor de hora do Android nem sempre dispara "change": escuta os dois (08/12) */
            ['input', 'change', 'blur'].forEach(function (evn) { a.addEventListener(evn, function () { r.starts = a.value; }); b.addEventListener(evn, function () { r.ends = b.value; }); });
            return h('div', { class: 'hours-row' }, a, h('span', { class: 'muted' }, 'até'), b,
              h('button', { type: 'button', class: 'icon-btn hours-del', 'aria-label': 'Remover horário de ' + WEEK_NAME[d], onclick: function () { list.splice(i, 1); drawHours(); later(); } }, UI.svg('x', 18)));
          });
          hoursBox.appendChild(h('div', { class: 'hours-day' }, h('div', { class: 'hours-name' }, h('b', null, WEEK_NAME[d])),
            h('div', { class: 'grow' }, rows.length ? rows : h('span', { class: 'muted small' }, 'Não atende'),
              h('button', { type: 'button', class: 'linkbtn small', onclick: function () { list.push(list.length ? { starts: '14:00', ends: '18:00' } : { starts: '09:00', ends: '12:00' }); drawHours(); later(); } }, '+ Adicionar'))));
        });
      }
      drawHours();
      var preset = h('button', { type: 'button', class: 'btn ghost sm auto', onclick: function () {
        [1, 2, 3, 4, 5].forEach(function (d) { hours[d] = [{ starts: '09:00', ends: '12:00' }, { starts: '14:00', ends: '18:00' }]; }); drawHours(); later();
      } }, 'Segunda a sexta, 9h às 12h e 14h às 18h');

      /* prévia do que o paciente vê (30/12): mostra em vez de explicar */
      var preview = h('div', { class: 'slot-preview', 'aria-live': 'polite' });
      function toMin(x) { return +x.slice(0, 2) * 60 + +x.slice(3, 5); }
      function drawPreview() {
        clear(preview);
        var d = WEEK_ORDER.filter(function (k) { return hours[k].some(function (r) { return r.starts && r.ends && r.ends > r.starts; }); })[0];
        if (d == null) return;
        var len = +sess.value() || 50, every = +step.value() || 60, out = [];
        hours[d].forEach(function (r) {
          if (!r.starts || !r.ends || r.ends <= r.starts) return;
          for (var m = toMin(r.starts); m + len <= toMin(r.ends) && out.length < 12; m += every) out.push(hm(m));
        });
        preview.appendChild(h('div', { class: 'lbl' }, 'O paciente vê na ' + WEEK_NAME[d].toLowerCase() + (d === 0 || d === 6 ? '' : '-feira') + ':'));
        preview.appendChild(out.length ? h('div', { class: 'slot-chips' }, out.map(function (t) { return h('span', { class: 'slot-chip' }, t); })) : h('p', { class: 'muted small mb0' }, 'Nenhum horário.'));
      }

      var general = h('div', { 'aria-live': 'polite' });
      var save = UI.button('Salvar', { type: 'submit' });
      save.classList.add('mt16', 'hide');   /* salva sozinho; o botão fica só para o Enter */
      /* salva sozinho a cada mudança (08/12): nada se perde por esquecer o botão */
      var timer = null, saving = false, again = false;
      function later() { clearTimeout(timer); timer = setTimeout(doSave, 900); drawPreview(); }
      function doSave() {
        if (saving) { again = true; return; }
        general.textContent = '';
        if (!inP.checked() && !onl.checked()) { general.appendChild(UI.notice('warn', 'Marque pelo menos um tipo de atendimento.')); return; }
        var cents = parseMoney(price.value());
        if (cents !== null && isNaN(cents)) { price.setError('Confira o valor.'); price.input.focus(); return; }
        var list = [];
        for (var i = 0; i < WEEK_ORDER.length; i++) {
          var d = WEEK_ORDER[i];
          for (var j = 0; j < hours[d].length; j++) {
            var r = hours[d][j];
            if (!r.starts || !r.ends || r.ends <= r.starts) { general.appendChild(UI.notice('warn', WEEK_NAME[d] + ': o horário final vem depois do inicial.')); return; }
            list.push({ weekday: d, starts: r.starts, ends: r.ends });
          }
        }
        if (enabled.get() && !list.length) { general.appendChild(UI.notice('warn', 'Para receber pedidos, coloque pelo menos um horário de atendimento.')); return; }
        saving = true; UI.busy(save, true);
        API.agenda.save({ booking_enabled: enabled.get(), session_minutes: +sess.value(), buffer_minutes: +buf.value(), step_minutes: +step.value(), min_notice_hours: +notice.value(),
          max_days_ahead: +ahead.value(), price_cents: cents, accepts_in_person: inP.checked(), accepts_online: onl.checked(), office_note: office.value().trim(), hours: list })
          .then(function () { saving = false; UI.busy(save, false); UI.toast('Salvo.', 'circle-check'); if (again) { again = false; doSave(); } })
          .catch(function (e) { saving = false; again = false; UI.busy(save, false); Diag.error('salvar-agenda', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível salvar agora.'))); });
      }
      var form = h('form', { novalidate: true, onsubmit: function (ev) { ev.preventDefault(); clearTimeout(timer); doSave(); } },
        h('section', { class: 'card' }, h('div', { class: 'item flat' }, h('span', { class: 'grow' }, h('span', { class: 't' }, 'Pacientes podem pedir consulta pelo app')), enabled.el),
          h('div', { class: 'mt16' }, inP.el, onl.el)),
        h('section', { class: 'card' }, h('h2', null, 'Dias e horários'), hoursBox, h('div', { class: 'mt16' }, preset)),
        h('section', { class: 'card' }, h('h2', null, 'Consulta'), h('div', { class: 'grid2' }, sess.el, buf.el), price.el),
        h('section', { class: 'card' }, h('h2', null, 'Pedidos'), step.el, notice.el, ahead.el, preview),
        h('section', { class: 'card' }, h('h2', null, 'Local'), office.el),
        general, save);
      form.addEventListener('change', later);
      drawPreview();
      form.addEventListener('input', function (e) { if (e.target.type === 'time') later(); });
      box.appendChild(form);
    }).catch(function (e) { Diag.error('ajustes-agenda', e); clear(box); box.appendChild(UI.notice('bad', 'Não foi possível carregar os ajustes agora.')); });
    return box;
  }

  /* ---------------------------------------------------------------- tela Agenda */
  S.agenda = function (ctx, q) {
    if (!isVerifiedPro(ctx)) return pageLock(ctx, 'agenda', 'Agenda', 'Pedidos, consultas e horários');
    var newBtn = h('button', { type: 'button', class: 'btn auto sm', onclick: function () { S.newAppointmentSheet({ day: q && /^\d{4}-\d{2}-\d{2}$/.test(q.d || '') ? q.d : null, onDone: function () { state.reload(); } }); } }, UI.svg('calendar-plus', 18), 'Marcar consulta');
    var freeBtn = h('button', { type: 'button', class: 'btn ghost auto sm', onclick: function () { S.freeSlotsSheet({ onDone: function () { state.reload(); } }); } }, UI.svg('clock', 18), 'Horários livres');
    var holder = h('div');
    /* no celular os dois botões ficam lado a lado abaixo do título (classe stack), em vez de espremer o título */
    var head = UI.pageHead('Agenda', null, h('div', { class: 'row-gap' }, freeBtn, newBtn));
    head.classList.add('stack');
    var node = S.shell(ctx, 'agenda', [head, holder]);
    var tabNames = ['pedidos', 'semana', 'fechar', 'ajustes'];
    var firstTab = tabNames.indexOf(q && q.aba) >= 0 ? q.aba : (q && q.d ? 'semana' : null);
    var count = 0, tabsApi = null;
    var state = {
      view: q && (q.v === 'semana' || q.v === 'dia') ? q.v : (q && q.d ? 'dia' : null),
      reload: function () { build(); },
      reloadCount: function () { /* a contagem é refeita ao abrir a aba Pedidos */ },
      setCount: function (n) { count = n; var b = holder.querySelector('[data-tab="pedidos"]'); if (b) b.textContent = 'Pedidos' + (n ? ' (' + n + ')' : ''); }
    };
    var cur = null;
    /* Abre onde faz sentido: com pedido esperando, em Pedidos; sem pedido, na semana. Quem chega com ?aba= ou ?d= vai direto. */
    function build() {
      if (firstTab || cur) { draw(firstTab || cur); return; }
      clear(holder); holder.appendChild(UI.loading());
      var from = T.today();
      API.agenda.view(from, T.addDays(from, 60)).then(function (v) {
        count = v.pending.filter(function (a) { return a.status === 'requested'; }).length;
        draw(count ? 'pedidos' : 'semana');
      }).catch(function (e) { Diag.error('agenda-inicio', e); draw('semana'); });
    }
    function draw(start) {
      clear(holder);
      tabsApi = UI.tabs({ label: 'Seções da agenda', value: start, tabs: [['pedidos', 'Pedidos'], ['semana', 'Agenda'], ['fechar', 'Fechar'], ['ajustes', 'Horários']], onChange: function (k) { cur = k; },
        render: function (k) {
          if (k === 'pedidos') return requestsPanel(state);
          if (k === 'semana') return weekPanel(state, q && /^\d{4}-\d{2}-\d{2}$/.test(q.d || '') ? q.d : null);
          if (k === 'fechar') return blocksPanel(state);
          return settingsPanel(state);
        } });
      cur = start; firstTab = null;
      holder.appendChild(tabsApi.el);
      Array.prototype.forEach.call(holder.querySelectorAll('.seg button'), function (b, i) { b.setAttribute('data-tab', tabNames[i]); });
      state.setCount(count);
    }
    build();
    return node;
  };

  /* ---------------------------------------------------------------- avaliações (anônimas) */
  S.proReviews = function (ctx) {
    if (!isVerifiedPro(ctx)) return pageLock(ctx, 'avaliacoes', 'Avaliações', 'O que os pacientes acharam das consultas');
    var holder = h('div', null, UI.loading());
    var node = S.shell(ctx, 'avaliacoes', [UI.backLink('#/conta/atendimento', 'Atendimento'), UI.pageHead('Avaliações'), holder]);
    API.pro.reviews().then(function (r) {
      clear(holder);
      if (r.hidden) {
        holder.appendChild(UI.empty('star', 'Ainda é cedo para mostrar', 'Para proteger o anonimato, a média e os comentários só aparecem a partir de ' + r.needed + ' avaliações. Você tem ' + r.count + '.'));
        return;
      }
      var st = UI.stars({ readonly: true, value: Math.round(r.avg), label: 'Média', size: 22 });
      holder.appendChild(h('div', { class: 'stat-row' }, h('div', { class: 'stat' }, h('b', null, Charts.fmt1(r.avg) + ' / 5'), h('span', null, 'média geral')), h('div', { class: 'stat' }, h('b', null, String(r.count)), h('span', null, r.count === 1 ? 'avaliação' : 'avaliações'))));
      holder.appendChild(h('div', { class: 'card' }, h('div', { class: 'row-gap' }, st.el, h('b', null, Charts.fmt1(r.avg))), h('h2', { class: 'mt16' }, 'Como ficaram as notas'),
        Charts.bars([5, 4, 3, 2, 1].map(function (s) { return { label: s + (s === 1 ? ' estrela' : ' estrelas'), value: (r.distribution || {})[s] || 0 }; }), { max: Math.max(1, r.count), int: true, label: 'Quantidade de avaliações por nota' })));
      var good = S.reviewTagBars ? S.reviewTagBars(r.tags, 'good') : null, bad = S.reviewTagBars ? S.reviewTagBars(r.tags, 'bad') : null;
      if (good) holder.appendChild(h('div', { class: 'card' }, h('h2', null, 'Seus pontos fortes'), null, good));
      if (bad) holder.appendChild(h('div', { class: 'card' }, h('h2', null, 'O que pode melhorar'), null, bad));
      var ab = !good && !bad && S.aspectBars ? S.aspectBars(r.aspects) : null;
      if (ab) holder.appendChild(h('div', { class: 'card' }, h('h2', null, 'Por aspecto'), ab));
      if (r.by_month && r.by_month.length) {
        holder.appendChild(h('div', { class: 'card' }, h('h2', null, 'Média por mês'),
          Charts.bars(r.by_month.map(function (m) { return { label: T.MON3[+m.month.slice(5, 7) - 1] + '/' + m.month.slice(2, 4), value: m.avg, sub: '(' + m.n + ')' }; }), { mood: true, label: 'Média de estrelas por mês' })));
      }
      var liked = (r.comments || []).filter(function (c) { return c.liked; }), sug = (r.comments || []).filter(function (c) { return c.suggestion; });
      function commentList(title, items, key) {
        if (!items.length) return null;
        return h('section', null, h('div', { class: 'group-title' }, title), items.map(function (c) {
          return h('article', { class: 'card review' }, UI.stars({ readonly: true, value: c.stars, label: 'Nota', size: 16 }).el, h('p', { class: 'mb0' }, c[key]));
        }));
      }
      var a = commentList('O que acharam', liked, 'liked'), b = commentList('Sugestões', sug, 'suggestion');
      if (a) holder.appendChild(a);
      if (b) holder.appendChild(b);
      if (!a && !b) holder.appendChild(h('p', { class: 'muted center' }, 'Ninguém deixou comentário ainda, só notas.'));
    }).catch(function (e) { Diag.error('avaliacoes', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar as avaliações agora.')); });
    return node;
  };

  /* ---------------------------------------------------------------- Atendimento: WhatsApp, avisos e link de cadastro */
  var PREF_LABEL = { requests: ['calendar-plus', 'Pedidos de consulta', ''], replies: ['calendar-check', 'Respostas dos pacientes', ''],
    cancellations: ['calendar-x', 'Cancelamentos', ''], birthdays: ['cake', 'Aniversários', ''], new_patients: ['user-plus', 'Pedidos de vínculo e encaminhamentos', ''] };

  function whatsappCard() {
    var holder = h('section', { class: 'card' }, UI.loading());
    API.pro.contact().then(function (c) {
      clear(holder);
      var phone = UI.phoneField({ label: 'WhatsApp que seus pacientes vão usar', value: c.whatsapp_phone || c.suggested_phone || '' });
      var on = UI.toggle({ value: c.whatsapp_enabled, label: 'Mostrar o botão “Falar com meu psicólogo(a)” para meus pacientes' });
      var general = h('div', { 'aria-live': 'polite' });
      var btn = UI.button('Salvar', { type: 'submit' });
      var test = h('a', { class: 'btn ghost auto', href: '#', target: '_blank', rel: 'noopener', onclick: function (ev) {
        var l = UI.waLink(phone.value(), 'Teste do Senso.');
        if (!l) { ev.preventDefault(); phone.setError('Digite o número com DDD.'); phone.input.focus(); return; }
        ev.currentTarget.href = l;
      } }, UI.svg('external-link', 18), 'Testar o número');
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault(); general.textContent = '';
        if (on.get() && !UI.phoneOk(phone.value())) { phone.setError('Digite o número com DDD para ligar o botão.'); phone.input.focus(); return; }
        if (phone.value().trim() && !UI.phoneOk(phone.value())) { phone.setError('Confira o número, com DDD.'); phone.input.focus(); return; }
        UI.busy(btn, true);
        API.pro.saveContact(on.get(), phone.value().trim()).then(function () { UI.busy(btn, false); UI.toast('WhatsApp salvo.', 'circle-check'); })
          .catch(function (e) { UI.busy(btn, false); Diag.error('whatsapp', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível salvar agora.'))); });
      } }, h('div', { class: 'item flat' }, h('span', { class: 't' }, 'Botão de WhatsApp para pacientes'), on.el),
        phone.el, general, h('div', { class: 'btn-row' }, btn, test));
      holder.appendChild(h('div', { class: 'row' }, h('span', { class: 'ico-box' }, UI.svg('message-circle', 22)), h('div', { class: 'grow' }, h('h2', { class: 'mb0' }, 'WhatsApp'))));
      holder.appendChild(form);
    }).catch(function (e) { Diag.error('contato', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar o WhatsApp agora.')); });
    return holder;
  }

  /* Lembrete automatico de consulta pelo WhatsApp (API oficial): chave do psicologo. Quem recebe e so o paciente que aceitou na conta dele. */
  function waRemindersCard(ctx) {
    var pro = ctx.me && ctx.me.professional;
    if (!(pro && pro.verification === 'verified')) return null;
    var holder = h('section', { class: 'card', 'data-wa-reminders': '' }, UI.loading());
    API.pro.waReminders().then(function (st) {
      clear(holder);
      var status = h('p', { class: 'small muted', 'aria-live': 'polite' });
      function say(on) { status.textContent = on ? 'Ligado. Vale para as próximas consultas marcadas.' : 'Desligado. Nenhum lembrete automático sai.'; }
      /* ligar pede a confirmação de que os pacientes autorizaram (exigência da Meta, 14/12) */
      var t = UI.toggle({ value: !!(st && st.on), label: 'Mandar lembrete automático de consulta', onChange: function (v) {
        return (v ? consentAsk() : Promise.resolve(true)).then(function (yes) {
          if (!yes) throw new Error('cancel');
          return API.pro.setWaReminders(v, true).then(function () { say(v); UI.toast(v ? 'Lembrete automático ligado.' : 'Lembrete automático desligado.', 'circle-check'); })
            .catch(function (e) { Diag.error('wa-lembretes', e); UI.toast(UI.errorText(e, 'Não foi possível salvar agora.')); throw e; });
        });
      } });
      function consentAsk() {
        return UI.confirmBox({ title: 'Seus pacientes autorizaram?', ok: 'Sim, autorizaram', cancel: 'Voltar',
          text: 'O WhatsApp exige que o paciente tenha autorizado receber mensagens. Confirme que seus pacientes concordaram em receber o lembrete da consulta neste número. Quem não quiser responde SAIR, ou você desliga na ficha do paciente.' });
      }
      say(!!(st && st.on));
      holder.appendChild(h('div', { class: 'row' }, h('span', { class: 'ico-box' }, UI.svg('bell-ring', 22)), h('div', { class: 'grow' }, h('h2', { class: 'mb0' }, 'Lembrete e atendimento pelo WhatsApp'))));
      holder.appendChild(h('div', { class: 'item flat' }, h('span', null, h('span', { class: 't' }, 'Lembrete de consulta pelo WhatsApp'), null), t.el));
      holder.appendChild(status);
      /* antecedência (30/11) e personalizada em minutos, horas ou dias (14/12) */
      var HRS = [['120', '2 horas antes'], ['360', '6 horas antes'], ['720', '12 horas antes'], ['1440', '1 dia antes'], ['2880', '2 dias antes'], ['custom', 'Personalizado']];
      var curMin = (st && st.minutes_before) || ((st && st.hours_before) || 24) * 60;
      var isPreset = HRS.some(function (x) { return x[0] === String(curMin); });
      var lead = UI.field({ label: 'Quando o lembrete sai', type: 'select', options: HRS, value: isPreset ? String(curMin) : 'custom' });
      var unitOf = function (m) { return m % 1440 === 0 ? 1440 : m % 60 === 0 ? 60 : 1; };
      var u0 = unitOf(curMin);
      var num = UI.field({ label: 'Quanto tempo antes', type: 'number', inputmode: 'numeric', value: String(curMin / u0) });
      num.input.min = '1'; num.input.step = '1';
      var unit = UI.field({ label: 'Unidade', type: 'select', options: [['1', 'minutos'], ['60', 'horas'], ['1440', 'dias']], value: String(u0) });
      var saveC = UI.button('Salvar', { variant: 'ghost', auto: true, onclick: function () {
        num.clearError();
        var m = Math.round(Number(num.value()) * Number(unit.value()));
        if (!(m >= 15 && m <= 10080)) { num.setError('Use de 15 minutos a 7 dias.'); num.input.focus(); return; }
        UI.busy(saveC, true);
        API.pro.setWaMinutes(m).then(function () { UI.busy(saveC, false); UI.toast('Lembrete vai sair ' + leadText(m) + ' antes.', 'circle-check'); })
          .catch(function (e) { UI.busy(saveC, false); Diag.error('wa-antecedencia', e); UI.toast(UI.errorText(e, 'Não foi possível salvar agora.')); });
      } });
      var customBox = h('div', { class: isPreset ? 'hide' : '' }, h('div', { class: 'grid2' }, num.el, unit.el),
        null, saveC);
      function leadText(m) { var u = unitOf(m), n = m / u; return n + ' ' + (u === 1440 ? (n === 1 ? 'dia' : 'dias') : u === 60 ? (n === 1 ? 'hora' : 'horas') : 'minutos'); }
      lead.input.addEventListener('change', function () {
        var v = lead.input.value;
        customBox.classList.toggle('hide', v !== 'custom');
        if (v === 'custom') { num.input.focus(); return; }
        API.pro.setWaMinutes(+v).then(function () { UI.toast('Lembrete vai sair ' + HRS.filter(function (x) { return x[0] === v; })[0][1].toLowerCase() + '.', 'circle-check'); })
          .catch(function (e) { Diag.error('wa-antecedencia', e); UI.toast(UI.errorText(e, 'Não foi possível salvar agora.')); });
      });
      holder.appendChild(lead.el);
      holder.appendChild(customBox);
      holder.appendChild(h('ul', { class: 'consent-list small' },
        h('li', null, 'Vai para o celular que o paciente cadastrou em Meus dados. Paciente menor de idade: para o responsável.'),
        h('li', null, 'O texto só diz o dia e a hora. Não leva seu nome nem o motivo.'),
        h('li', null, 'O paciente responde 1 para confirmar ou 2 para pedir para remarcar, e você vê no sininho.'),
        h('li', null, 'Pelo número do Senso, ele também pede consulta, pede troca de horário e cancela. Pedidos e trocas esperam a sua aprovação em Pedidos.')));
    }).catch(function (e) { Diag.error('wa-lembretes', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar o lembrete automático agora.')); });
    return holder;
  }

  function prefsCard() {
    var holder = h('section', { class: 'card' }, UI.loading());
    API.notify.prefs().then(function (p) {
      clear(holder);
      var off = (p.off || []).slice();
      holder.appendChild(h('div', { class: 'row' }, h('span', { class: 'ico-box' }, UI.svg('bell', 22)), h('div', { class: 'grow' }, h('h2', { class: 'mb0' }, 'Avisos no sininho'))));
      var rows = (p.groups || []).map(function (g) {
        var meta = PREF_LABEL[g.key] || ['bell', g.key, ''];
        var tg = UI.toggle({ value: g.on, label: meta[1], onChange: function (v) {
          var next = off.filter(function (k) { return k !== g.key; });
          if (!v) next.push(g.key);
          return API.notify.setPrefs(next).then(function () { off = next; UI.toast(v ? 'Vai receber esse aviso.' : 'Não vai receber esse aviso.', 'circle-check'); }).catch(function (e) { UI.toast(UI.errorText(e)); throw e; });
        } });
        return h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg(meta[0], 20)), h('span', { class: 'grow' }, h('span', { class: 't' }, meta[1]), h('span', { class: 's' }, meta[2])), tg.el);
      });
      holder.appendChild(h('div', { class: 'group mt16' }, rows));
    }).catch(function (e) { Diag.error('avisos-prefs', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar as opções de aviso agora.')); });
    return holder;
  }

  /* Pix (08/12): opcional. O paciente vê o "copia e cola" e o QR com o valor da consulta. */
  var PIX_TYPES = [['cpf', 'CPF'], ['cnpj', 'CNPJ'], ['phone', 'Celular'], ['email', 'E-mail'], ['random', 'Chave aleatória']];
  function pixCard() {
    var holder = h('section', { class: 'card', 'data-pix': '' }, UI.loading());
    API.agenda.pixGet().then(function (cur) {
      clear(holder);
      var type = UI.field({ label: 'Tipo de chave', type: 'select', value: cur ? Pix.keyType(cur.key) : 'cpf', options: PIX_TYPES });
      var key = UI.field({ label: 'Chave Pix', value: cur ? cur.key.replace(/^\+55/, '') : '', maxlength: 80, autocomplete: 'off' });
      var name = UI.field({ label: 'Nome de quem recebe', value: cur ? cur.name : '', maxlength: 25 });
      var city = UI.field({ label: 'Cidade', value: cur ? cur.city : '', maxlength: 15 });
      var general = h('div', { 'aria-live': 'polite' });
      var save = UI.button('Salvar Pix', { type: 'submit', auto: true });
      var del = cur ? h('button', { type: 'button', class: 'linkbtn small danger-link', onclick: function () {
        API.agenda.pixSet('').then(function () { UI.toast('Pix removido.', 'circle-check'); holder.replaceWith(pixCard()); }).catch(function (e) { UI.toast(UI.errorText(e)); });
      } }, 'Remover Pix') : null;
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault(); general.textContent = ''; key.setError(''); name.setError(''); city.setError('');
        var k = Pix.normalizeKey(type.value(), key.value());
        if (!k) { key.setError('Chave inválida para o tipo escolhido.'); return; }
        if (!name.value().trim()) { name.setError('Digite o nome.'); return; }
        if (!city.value().trim()) { city.setError('Digite a cidade.'); return; }
        UI.busy(save, true);
        API.agenda.pixSet(k, Pix.ascii(name.value(), 25), Pix.ascii(city.value(), 15)).then(function () { UI.busy(save, false); UI.toast('Pix salvo.', 'circle-check'); })
          .catch(function (e) { UI.busy(save, false); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível salvar agora.'))); });
      } }, h('h2', null, 'Pix'), type.el, key.el, name.el, city.el, general, h('div', { class: 'btn-row' }, save, del));
      holder.appendChild(form);
    }).catch(function (e) { Diag.error('pix', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar o Pix agora.')); });
    return holder;
  }

  S.service = function (ctx) {
    return S.shell(ctx, 'atendimento', [UI.backLink('#/conta/atendimento', 'Atendimento'), UI.pageHead('WhatsApp, link e avisos'),
      whatsappCard(), waRemindersCard(ctx), pixCard(), S.inviteCard(), prefsCard(),
      h('a', { class: 'cta-card strip', href: '#/agenda?aba=ajustes' }, h('span', { class: 'ico-box' }, UI.svg('calendar-days', 22)), h('div', { class: 'grow' }, h('div', { class: 't' }, 'Horários e valor da consulta')), h('span', { class: 'btn auto sm' }, 'Abrir'))]);
  };
})();
