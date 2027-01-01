/* Paciente: "Meu psicólogo(a)" e consultas (pedir, acompanhar, avaliar). O Lab fica em screens-lab.js. */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};

  function go(hash) { if (location.hash === hash) window.dispatchEvent(new HashChangeEvent('hashchange')); else location.hash = hash; }
  function refresh() { window.dispatchEvent(new HashChangeEvent('hashchange')); }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }
  function crp(x) { return x.crp_region && x.crp_number ? 'CRP ' + x.crp_region + '/' + x.crp_number : ''; }
  var MODE = { in_person: 'Presencial', online: 'Online' };

  /* ---------------------------------------------------------------- Meu psicólogo(a)
     Só o psicólogo(a) vincula: ele(a) pede pelo celular do seu cadastro, ou você pede pelo link de cadastro e ele(a) aceita.
     Aqui o paciente aceita ou recusa o que o psicólogo(a) pediu, vê o que mandou pelo link e escolhe como o diário é compartilhado. */
  var SHARE_MODES = [['ask', 'Perguntar'], ['always', 'Sempre'], ['never', 'Nunca']];
  var SHARE_TEXT = {
    ask: 'Depois de cada registro novo, perguntamos se você quer compartilhar o texto.',
    always: 'Os textos dos registros novos são compartilhados sem perguntar.',
    never: 'Seus textos ficam só com você e não perguntamos mais. Você ainda pode compartilhar um registro de cada vez, editando ele.'
  };

  S.myPsychologist = function (ctx) {
    var holder = h('div', null, UI.loading());
    var node = S.shell(ctx, 'psicologo', [UI.pageHead('Meu psicólogo(a)'), holder]);

    function proCard(x, contact) {
      var modeNote = h('span');   /* sem texto explicando cada opção (25/12) */
      var cur = x.mode || 'ask';
      var seg = UI.segmented({ label: 'Compartilhar o diário com ' + x.name, value: cur, options: SHARE_MODES, onChange: function (v) {
        var prev = cur;
        API.sharing.setMode(x.professional_id, v).then(function () {
          cur = v;
          UI.toast(v === 'always' ? 'Os próximos textos serão compartilhados.' : (v === 'never' ? 'Seus textos ficam só com você.' : 'Vamos perguntar depois de cada registro.'), 'circle-check');
        }).catch(function (e) { seg.set(prev); UI.toast(UI.errorText(e)); });
      } });
      var wa = contact && contact.whatsapp ? UI.waLink(contact.whatsapp, 'Olá, ' + UI.firstName(x.name) + '. Aqui é ' + UI.firstName(ctx.me.profile.full_name) + '.') : null;
      var waiting = contact && contact.verified === false;
      var open = contact && contact.booking_enabled && !waiting;
      return h('section', { class: 'card pro-card', 'aria-label': x.name },
        h('div', { class: 'invite-who' }, UI.avatar(x.name, { size: 'lg', userId: x.professional_id }),
          h('div', { class: 'grow' }, h('b', null, x.name), h('div', { class: 'muted small' }, crp(x)), h('div', { class: 'mt8' }, x.verified ? h('span', { class: 'badge ok' }, UI.svg('badge-check', 14), 'CRP verificado') : h('span', { class: 'badge warn' }, 'CRP em análise')))),
        h('div', { class: 'btn-row mt16' },
          wa ? h('a', { class: 'btn', href: wa, target: '_blank', rel: 'noopener' }, UI.svg('message-circle', 18), 'Falar pelo WhatsApp') : null,
          open ? h('a', { class: 'btn ' + (wa ? 'ghost' : ''), href: '#/consultas' }, UI.svg('calendar-plus', 18), 'Marcar consulta') : null),
        waiting ? h('div', { class: 'mt16' }, UI.notice('warn', h('span', null, h('b', null, 'Aguardando a conferência do cadastro. '), x.name + ' vai conferir os seus dados. Assim que confirmar, você pode marcar consultas por aqui e avisamos você.'))) : null,
        !wa ? h('p', { class: 'small muted mt16 mb0' }, 'Seu psicólogo(a) ainda não colocou o WhatsApp aqui.') : null,
        h('div', { class: 'group-title' }, 'Seu diário com ele(a)'),
        h('div', { class: 'item flat share-mode' }, h('span', { class: 'ico-box' }, UI.svg('share-2', 20)),
          h('span', { class: 'grow' }, h('span', { class: 't' }, 'Compartilhar os textos novos'), h('span', { class: 's' }, x.shared_entries ? x.shared_entries + (x.shared_entries === 1 ? ' registro compartilhado' : ' registros compartilhados') : 'Nenhum registro compartilhado ainda'))),
        seg.el, modeNote);   /* o paciente não desvincula mais sozinho (08/12); o psicólogo ainda pode */
    }

    /* Pedido que o psicólogo(a) mandou: aceitar vincula; recusar encerra. */
    function inviteCard(q) {
      var general = h('div', { 'aria-live': 'polite' });
      var yes = UI.button('Aceitar', { onclick: function () { answer(true, yes); } });
      var no = UI.button('Recusar', { variant: 'ghost', onclick: function () { answer(false, no); } });
      function answer(accept, btn) {
        UI.clear(general); UI.busy(btn, true);
        API.linkRequests.answer(q.id, accept).then(function () {
          UI.toast(accept ? 'Pronto! Você está vinculado(a) a ' + q.name + '.' : 'Pedido recusado.', accept ? 'circle-check' : 'info');
          refresh();
        }).catch(function (e) { UI.busy(btn, false); Diag.error('responder-pedido', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível responder agora. Tente de novo.'))); });
      }
      return h('section', { class: 'card pro-card', 'aria-label': 'Pedido de ' + q.name },
        h('div', { class: 'invite-who' }, UI.avatar(q.name, { size: 'lg' }),
          h('div', { class: 'grow' }, h('b', null, q.name), h('div', { class: 'muted small' }, crp(q)), h('div', { class: 'mt8' }, q.verified ? h('span', { class: 'badge ok' }, UI.svg('badge-check', 14), 'CRP verificado') : h('span', { class: 'badge warn' }, 'CRP em análise')))),
        h('p', { class: 'lead mt16' }, q.name + ' pediu para acompanhar você no Senso.'),
        h('ul', { class: 'plain-list what-list' },
          h('li', null, UI.svg('user', 18), 'Ele(a) passa a ver seu nome, celular, e-mail e data de nascimento.'),
          h('li', null, UI.svg('smile', 18), 'Ele(a) acompanha o humor, a energia e a ansiedade que você registrar.'),
          h('li', null, UI.svg('lock', 18), 'O texto do diário só vai para ele(a) se você escolher compartilhar.')),
        null,
        general, h('div', { class: 'stack-btns' }, yes, no));
    }

    /* Pedido que o paciente fez pelo link: espera o psicólogo(a) aceitar. */
    function sentCard(q) {
      var cancel = h('button', { type: 'button', class: 'linkbtn small danger-link', onclick: function () {
        cancel.disabled = true;
        API.linkRequests.answer(q.id, false).then(function () { UI.toast('Pedido cancelado.', 'info'); refresh(); })
          .catch(function (e) { cancel.disabled = false; Diag.error('cancelar-pedido', e); UI.toast(UI.errorText(e)); });
      } }, 'Cancelar pedido');
      return h('section', { class: 'card pro-card', 'aria-label': 'Pedido enviado para ' + q.name },
        h('div', { class: 'invite-who' }, UI.avatar(q.name, { size: 'lg' }),
          h('div', { class: 'grow' }, h('b', null, q.name), h('div', { class: 'muted small' }, crp(q)))),
        UI.notice('warn', h('span', null, h('b', null, 'Pedido enviado.'))),
        h('div', { class: 'row-actions' }, cancel));
    }

    Promise.all([API.sharing.mine(), API.booking.psychologists().catch(function () { return []; }), API.linkRequests.mine().catch(function () { return []; })]).then(function (r) {
      clear(holder);
      var list = r[0], contacts = {}, reqs = r[2];
      r[1].forEach(function (c) { contacts[c.professional_id] = c; });
      var invites = reqs.filter(function (q) { return q.origin === 'professional'; }), sent = reqs.filter(function (q) { return q.origin === 'patient'; });
      var pend = S.pendingInvite(); if (pend) holder.appendChild(pend);
      invites.forEach(function (q) { holder.appendChild(inviteCard(q)); });
      sent.forEach(function (q) { holder.appendChild(sentCard(q)); });
      if (!list.length && !reqs.length) {
        var ph = ctx.me.profile.phone;
        holder.appendChild(UI.empty('heart-handshake', 'Você ainda não está vinculado(a)', null));
        holder.appendChild(h('div', { class: 'card' }, h('h2', null, 'Seu celular no Senso'),
          ph ? h('p', { class: 'mb0' }, 'Seu psicólogo(a) precisa ter este número no cadastro: ', h('b', null, UI.formatPhone ? UI.formatPhone(ph) : ph), '. Se for outro, mude em ', h('a', { href: '#/conta' }, 'Conta'), '.')
            : h('p', { class: 'mb0' }, 'Sem um celular na conta, o psicólogo(a) não encontra você. Coloque em ', h('a', { href: '#/conta/dados' }, 'Conta, Meus dados'), '.')));
      } else {
        list.forEach(function (x) { holder.appendChild(proCard(x, contacts[x.professional_id])); });
      }
      holder.appendChild(h('div', { class: 'group-title' }, 'O que o(a) psicólogo(a) vê'));
      holder.appendChild(h('div', { class: 'card' }, h('ul', { class: 'plain-list what-list mb0' },
        h('li', null, UI.svg('check', 18), 'Seus dados de cadastro.'),
        h('li', null, UI.svg('check', 18), 'Humor, energia e ansiedade.'),
        h('li', null, UI.svg('check', 18), 'Suas consultas e pedidos.'),
        h('li', null, UI.svg('lock', 18), 'O texto do diário, só se você compartilhar.'),
        h('li', null, UI.svg('lock', 18), 'A avaliação da consulta é anônima.'))));
    }).catch(function (e) { Diag.error('meu-psicologo', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar agora. Atualize a página.')); });
    return node;
  };

  /* ---------------------------------------------------------------- consultas */
  function statusBadge(a) {
    var m = { requested: ['warn', 'Aguardando resposta'], scheduled: ['ok', 'Confirmada'], reschedule_proposed: ['warn', 'Novo horário sugerido'], declined: ['bad', 'Não aceita'],
      canceled_by_patient: ['', 'Cancelada'], canceled_by_professional: ['bad', 'Cancelada pelo psicólogo(a)'], done: ['ok', 'Realizada'], no_show: ['', 'Faltou'] }[a.status] || ['', a.status];
    if (a.status === 'scheduled' && a.past) return h('span', { class: 'badge' }, 'Já aconteceu');
    return h('span', { class: 'badge ' + m[0] }, m[1]);
  }

  /* Avaliação com estrelas e tags, como iFood e Uber (15/12). Anônima. 4 e 5 estrelas: o que foi bom; 1 a 3: o que pode melhorar. */
  function reviewSheet(a, onDone) {
    var stars = 0, picked = [];
    var tagsBox = h('div', { class: 'rv-tags', 'aria-live': 'polite' });
    var st = UI.stars({ label: 'Nota da sessão, de 1 a 5 estrelas', size: 40, onChange: function (n) {
      var group = n >= 4 ? 'good' : 'bad', was = stars >= 4 ? 'good' : stars ? 'bad' : null;
      stars = n;
      if (group !== was) { picked = []; drawTags(group); }
      btn.disabled = false;
    } });
    function drawTags(group) {
      clear(tagsBox);
      var list = UI.REVIEW_TAGS[group].filter(function (t) { return !t[2] || a.mode === 'online'; });
      tagsBox.appendChild(h('p', { class: 'rv-q2' }, group === 'good' ? 'O que foi bom?' : 'O que pode melhorar?'));
      tagsBox.appendChild(h('div', { class: 'chips rv-chips', role: 'group', 'aria-label': group === 'good' ? 'O que foi bom' : 'O que pode melhorar' }, list.map(function (t) {
        var b = h('button', { type: 'button', class: 'chip rv-chip', 'aria-pressed': 'false', onclick: function () {
          var k = picked.indexOf(t[0]);
          if (k >= 0) picked.splice(k, 1); else picked.push(t[0]);
          b.setAttribute('aria-pressed', k >= 0 ? 'false' : 'true'); b.classList.toggle('on', k < 0);
        } }, t[1]);
        return b;
      })));
    }
    var com = UI.field({ label: 'Comentário', type: 'textarea', optional: true, rows: 3, maxlength: 1000, placeholder: 'Conte o que quiser sobre a sessão' });
    var general = h('div', { 'aria-live': 'polite' });
    var btn = UI.button('Enviar avaliação', { type: 'submit', disabled: true });
    var sh;
    var form = h('form', { novalidate: true, class: 'review-form', onsubmit: function (ev) {
      ev.preventDefault(); general.textContent = '';
      if (!stars) { general.appendChild(UI.notice('warn', 'Escolha de 1 a 5 estrelas.')); return; }
      UI.busy(btn, true);
      API.booking.reviewSession(a.id, stars, picked.slice(), com.value().trim()).then(function () { sh.close('done'); UI.toast('Obrigado pela avaliação.', 'circle-check'); onDone(); })
        .catch(function (e) { UI.busy(btn, false); Diag.error('avaliar', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível enviar agora. Tente de novo.'))); });
    } },
      h('p', { class: 'rv-q' }, 'Como você avalia a sua sessão?'), h('div', { class: 'rv-stars' }, st.el), tagsBox, com.el,
      h('p', { class: 'small muted' }, UI.svg('lock', 14), ' Anônima: seu psicólogo(a) não sabe quem avaliou.'), general, btn);
    sh = UI.sheet({ title: 'Avaliar a sessão', content: form, focus: null });
    return sh;
  }

  /* ---------------------------------------------------------------- 08/12: entrar na consulta, check-in de humor e Pix */
  var JOIN_EARLY = 10 * 60000;
  function endMs(a) { return Date.parse(a.starts_at) + a.duration_minutes * 60000; }
  S.canJoin = function (a, now) { now = now || Date.now(); return a.status === 'scheduled' && a.mode === 'online' && !!a.meeting_url && now >= Date.parse(a.starts_at) - JOIN_EARLY && now <= endMs(a); };
  S.canCheckin = function (a, now) { now = now || Date.now(); return a.status === 'scheduled' && !a.checkin_at && now >= Date.parse(a.starts_at) - 24 * 3600000 && now <= endMs(a); };
  S.joinButton = function (a, cls) { return h('a', { class: 'btn ' + (cls || ''), href: a.meeting_url, target: '_blank', rel: 'noopener' }, UI.svg('video', 18), 'Entrar na consulta'); };
  var CHECK_WORDS = ['Muito mal', 'Mal', 'Mais ou menos', 'Bem', 'Muito bem'];
  S.checkinSheet = function (a, onDone) {
    var mood = S.moodSlider({ label: 'Como você está chegando?' });
    var note = UI.field({ label: 'Quer contar algo antes?', type: 'textarea', rows: 3, optional: true, maxlength: 300 });
    var general = h('div', { 'aria-live': 'polite' });
    var btn = UI.button('Enviar', { type: 'submit' });
    var sh;
    var form = h('form', { novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); general.textContent = '';
      if (!mood.get()) { general.appendChild(UI.notice('warn', 'Escolha como você está.')); return; }
      UI.busy(btn, true);
      API.booking.checkin(a.id, mood.get(), note.value().trim()).then(function () { sh.close('done'); UI.toast(UI.firstName(a.professional_name) + ' vai ver antes da consulta.', 'circle-check'); if (onDone) onDone(); })
        .catch(function (e) { UI.busy(btn, false); Diag.error('checkin', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível enviar agora.'))); });
    } }, mood.el, note.el, general, btn);
    sh = UI.sheet({ title: 'Antes da consulta', content: form, focus: null });
    return sh;
  };
  function proofFile() {
    return new Promise(function (resolve, reject) {
      var input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
      document.body.appendChild(input);
      input.addEventListener('change', function () {
        var file = input.files && input.files[0]; input.remove();
        if (!file) { resolve(null); return; }
        var url = URL.createObjectURL(file), img = new Image();
        img.onload = function () {
          var k = Math.min(1, 1200 / Math.max(img.naturalWidth, img.naturalHeight)), c = document.createElement('canvas');
          c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
          var g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(img, 0, 0, c.width, c.height);
          URL.revokeObjectURL(url); resolve(c.toDataURL('image/jpeg', 0.8).split(',')[1]);
        };
        img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo_invalid')); };
        img.src = url;
      });
      if (window.AppLock && AppLock.hold) AppLock.hold();
      input.click();
    });
  }
  S.pixSheet = function (a, onDone) {
    var code = Pix.payload({ key: a.pix.key, name: a.pix.name, city: a.pix.city, amountCents: a.price_cents, txid: 'SENSO' + String(a.id).replace(/-/g, '').slice(0, 20) });
    var qr = Pix.qrSvg(code, 220);
    var copyBtn = UI.button('Copiar código Pix', { variant: 'ghost', icon: 'copy', onclick: function () {
      var done = function () { UI.toast('Código copiado. Cole no app do seu banco.', 'circle-check'); };
      if (window.Native && Native.copy) { Native.copy(code); done(); return; }
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, function () { box.select(); });
      else box.select();
    } });
    var box = h('textarea', { class: 'pix-code', readonly: true, rows: 3, 'aria-label': 'Código Pix copia e cola' }); box.value = code;
    var general = h('div', { 'aria-live': 'polite' });
    var paid = UI.button('Já paguei', { icon: 'circle-check', onclick: function () { claim(null); } });
    var attach = UI.button('Já paguei e quero mandar o comprovante', { variant: 'ghost', icon: 'paperclip', onclick: function () {
      proofFile().then(function (b64) { if (b64) claim(b64); }).catch(function () { general.appendChild(UI.notice('bad', 'Não deu para abrir essa imagem.')); });
    } });
    var sh;
    function claim(b64) {
      general.textContent = ''; UI.busy(paid, true);
      API.booking.claimPayment(a.id, b64, b64 ? 'image/jpeg' : null).then(function () { sh.close('done'); UI.toast(UI.firstName(a.professional_name) + ' foi avisado(a) do pagamento.', 'circle-check'); if (onDone) onDone(); })
        .catch(function (e) { UI.busy(paid, false); Diag.error('pix-pago', e); general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível avisar agora.'))); });
    }
    sh = UI.sheet({ title: 'Pagar com Pix', content: h('div', { class: 'pix-pay' },
      h('div', { class: 'pix-amount' }, h('b', null, UI.money(a.price_cents)), h('span', { class: 'muted' }, a.pix.name)),
      qr ? h('div', { class: 'pix-qr-box' }, qr) : null, box, copyBtn, general, h('div', { class: 'btn-col' }, paid, attach)) });
    return sh;
  };

  /* 31/12: consulta realizada, o paciente vê se foi paga e abre o recibo */
  function hasPayView(a) { return a.status === 'done' || a.status === 'no_show' || (a.payment_status === 'paid' && a.status === 'scheduled'); }
  S.myPaymentSheet = function (a, reload) {
    var body = h('div', { 'aria-live': 'polite' }, UI.loading());
    var sh = UI.sheet({ title: 'Consulta de ' + UI.fmtDate(String(a.starts_at).slice(0, 10)), content: body });
    API.booking.payment(a.id).then(function (p) {
      UI.clear(body);
      var C = window.Clinic, st;
      if (p.payment_status === 'paid') st = ['ok', 'Pago' + (p.paid_at ? ' em ' + UI.fmtDate(String(p.paid_at).slice(0, 10)) : '') + (p.pay_method && C ? ' (' + C.methodLabel(p.pay_method) + ')' : '')];
      else if (p.payment_status === 'pending') st = p.payment_claimed_at ? ['warn', 'Pagamento avisado, esperando a confirmação'] : ['warn', 'A pagar'];
      else st = ['', 'Sem cobrança'];
      var rows = [
        h('div', { class: 'item flat' }, h('span', { class: 'ico-box' }, UI.svg('calendar-days', 20)), h('span', { class: 'grow' }, h('span', { class: 't' }, UI.dt.whenLabel(p.starts_at)), h('span', { class: 's' }, (MODE[p.mode] || p.mode) + ' · ' + p.duration_minutes + ' min'))),
        h('div', { class: 'item flat' }, h('span', { class: 'ico-box' }, UI.svg('banknote', 20)), h('span', { class: 'grow' }, h('span', { class: 't' }, p.price_cents != null ? UI.money(p.price_cents) : 'Valor não informado')), h('span', { class: 'badge tag ' + st[0] }, st[1]))
      ];
      if (p.payment_status === 'paid') rows.push(h('div', { class: 'item flat' }, h('span', { class: 'ico-box' }, UI.svg('receipt', 20)),
        h('span', { class: 'grow' }, h('span', { class: 't' }, p.receipt ? 'Recibo ' + p.receipt.number : 'Recibo ainda não emitido'))));
      body.appendChild(h('div', { class: 'group' }, rows));
      var acts = [];
      if (p.receipt && S.receiptDocument && window.PrintDoc) acts.push(UI.button('Ver recibo', { icon: 'receipt', onclick: function () {
        PrintDoc.preview('Recibo ' + p.receipt.number, S.receiptDocument(p.receipt, p.issuer || {}), []);
      } }));
      if (a.pix && p.payment_status === 'pending' && !p.payment_claimed_at) acts.push(UI.button('Pagar com Pix', { variant: 'ghost', icon: 'qr-code', onclick: function () { sh.close('go'); S.pixSheet(a, reload); } }));
      if (acts.length) body.appendChild(h('div', { class: 'btn-col mt16' }, acts));
    }).catch(function (e) { Diag.error('meu-pagamento', e); UI.clear(body); body.appendChild(UI.notice('bad', UI.errorText(e, 'Não deu para abrir agora. Tente de novo.'))); });
    return sh;
  };

  function apptCard(a, reload) {
    var when = a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at;
    var future = Date.parse(when) > Date.now();
    var details = [];
    details.push(h('span', { class: 'meta' }, UI.svg(a.mode === 'online' ? 'video' : 'map-pin', 14), MODE[a.mode] || a.mode));
    details.push(h('span', { class: 'meta' }, UI.svg('clock', 14), a.duration_minutes + ' min'));
    if (a.price_cents != null) details.push(h('span', { class: 'meta' }, UI.svg('banknote', 14), UI.money(a.price_cents) + (a.payment_status === 'paid' ? ' (pago)' : '')));
    var extra = [];
    if (a.status === 'scheduled' && a.mode === 'in_person' && a.office_note) extra.push(h('p', { class: 'small muted mb0' }, UI.svg('map-pin', 14), ' ', a.office_note));
    if (a.status === 'scheduled' && a.mode === 'online' && S.canJoin(a)) extra.push(S.joinButton(a, 'sm auto'));
    if (a.checkin_at && a.checkin_mood) extra.push(h('p', { class: 'small mb0 confirmed' }, UI.svg('smile', 16), ' Você contou que está chegando: ' + CHECK_WORDS[a.checkin_mood - 1].toLowerCase() + '.'));
    if (a.payment_claimed_at && a.payment_status !== 'paid') extra.push(h('p', { class: 'small mb0 confirmed' }, UI.svg('banknote', 16), ' Pagamento avisado. ' + UI.firstName(a.professional_name) + ' confirma.'));
    if (a.status === 'declined' && a.decline_reason) extra.push(h('p', { class: 'small mb0' }, 'Recado: ', a.decline_reason));
    if (a.status === 'canceled_by_professional' && a.decline_reason) extra.push(h('p', { class: 'small mb0' }, 'Recado: ', a.decline_reason));
    if (a.status === 'reschedule_proposed') {
      extra.push(h('p', { class: 'small mb0' }, 'Seu pedido era para ', h('b', null, UI.dt.whenLabel(a.starts_at)), '. ', a.decline_reason ? 'Recado: ' + a.decline_reason : ''));
    }
    if (a.replaces_id) extra.push(h('p', { class: 'small mb0' }, 'É uma troca: até ', UI.firstName(a.professional_name), ' responder, sua consulta de ', h('b', null, UI.dt.whenLabel(a.replaces_starts_at)), ' continua marcada.'));
    var actions = [];
    if (a.status === 'scheduled' && future) {
      if (a.patient_confirmed_at) extra.push(h('p', { class: 'small mb0 confirmed' }, UI.svg('circle-check', 16), ' Presença confirmada. ', UI.firstName(a.professional_name), ' foi avisado(a).'));
      else extra.push(S.recordNote());
      if (!a.patient_confirmed_at) actions.push(UI.button('Vou comparecer', { auto: true, icon: 'circle-check', onclick: function (ev) {
        UI.busy(ev.currentTarget, true);
        API.booking.confirmAttendance(a.id).then(function () { UI.toast('Presença confirmada.', 'circle-check'); reload(); }).catch(function (e) { UI.busy(ev.currentTarget, false); Diag.error('confirmar-presenca', e); UI.toast(UI.errorText(e)); });
      } }));
    }
    if (a.status === 'reschedule_proposed') {
      actions.push(UI.button('Aceitar', { auto: true, onclick: function (ev) {
        UI.busy(ev.currentTarget, true);
        API.booking.respond(a.id, true).then(function () { UI.toast('Consulta confirmada.', 'circle-check'); reload(); }).catch(function (e) { UI.busy(ev.currentTarget, false); UI.toast(UI.errorText(e)); });
      } }));
      actions.push(UI.button('Recusar', { variant: 'ghost', auto: true, onclick: function (ev) {
        UI.busy(ev.currentTarget, true);
        API.booking.respond(a.id, false).then(function () { UI.toast('Horário recusado.', 'circle-check'); reload(); }).catch(function (e) { UI.busy(ev.currentTarget, false); UI.toast(UI.errorText(e)); });
      } }));
    }
    if (['requested', 'scheduled', 'reschedule_proposed'].indexOf(a.status) >= 0 && future && a.status !== 'reschedule_proposed') {
      actions.push(UI.button(a.status === 'requested' ? 'Cancelar pedido' : 'Cancelar consulta', { variant: 'ghost', auto: true, onclick: function () {
        UI.confirmBox({ title: a.status === 'requested' ? 'Cancelar o pedido?' : 'Cancelar a consulta?', text: UI.dt.whenLabel(a.starts_at) + ' com ' + a.professional_name + '.', ok: 'Cancelar', cancel: 'Voltar', danger: true }).then(function (yes) {
          if (!yes) return;
          return API.booking.cancel(a.id).then(function () { UI.toast('Cancelado.', 'circle-check'); reload(); });
        }).catch(function (e) { UI.toast(UI.errorText(e)); });
      } }));
    }
    if (a.pix && a.price_cents != null && a.payment_status !== 'paid' && !a.payment_claimed_at) actions.push(UI.button('Pagar com Pix', { variant: 'ghost', auto: true, icon: 'qr-code', onclick: function () { S.pixSheet(a, reload); } }));
    if (a.can_review) actions.push(UI.button('Avaliar consulta', { auto: true, icon: 'star', onclick: function () { reviewSheet(a, reload); } }));
    var payView = hasPayView(a);
    if (payView) actions.push(UI.button('Pagamento e recibo', { variant: 'ghost', auto: true, icon: 'receipt', onclick: function () { S.myPaymentSheet(a, reload); } }));
    var head = h(payView ? 'button' : 'div', payView ? { type: 'button', class: 'appt-head appt-open', 'aria-label': 'Ver pagamento e recibo da consulta de ' + UI.dt.whenLabel(when), onclick: function () { S.myPaymentSheet(a, reload); } } : { class: 'appt-head' },
      h('div', { class: 'grow' }, h('div', { class: 'appt-when' }, UI.dt.whenLabel(when)), h('div', { class: 'muted small' }, 'com ' + a.professional_name)), statusBadge(a));
    return h('article', { class: 'card appt ' + a.status },
      head,
      h('div', { class: 'metas' }, details), extra, actions.length ? h('div', { class: 'btn-row mt16' }, actions) : null);
  }

  /* Janela para marcar uma consulta (o pedido vai para o psicólogo(a) confirmar). */
  function bookingSheet(psy, onDone, pre) {
    var open = psy.filter(function (x) { return x.booking_enabled && x.verified !== false; });
    var proId = (pre && open.some(function (x) { return x.professional_id === pre; })) ? pre : open[0].professional_id;
    var sel = open.length > 1 ? UI.field({ label: 'Com quem', type: 'select', options: open.map(function (x) { return [x.professional_id, x.full_name]; }) }) : null;
    if (sel) { sel.input.value = proId; sel.input.addEventListener('change', function () { proId = sel.input.value; load(); }); }
    var area = h('div', { 'aria-live': 'polite' });
    var sh = UI.sheet({ title: 'Marcar uma consulta', wide: true, content: [sel ? sel.el : null, area] });

    function load() {
      clear(area); area.appendChild(UI.loading('Buscando horários...'));
      var from = UI.dt.today();
      Promise.all([API.booking.info(proId), API.booking.slots(proId, from, 21)]).then(function (r) { draw(r[0], r[1]); })
        .catch(function (e) { Diag.error('horarios', e); clear(area); area.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível buscar os horários agora.'))); });
    }
    function draw(info, slots) {
      clear(area);
      var name = info.name;
      if (!info.enabled) { area.appendChild(UI.notice('info', name + ' ainda não abriu a agenda para pedidos. Fale com ele(a) pelo WhatsApp em "Meu psicólogo(a)".')); return; }
      var byDay = {}, days = [];
      slots.forEach(function (s) { var d = UI.dt.dayOf(s.starts_at); if (!byDay[d]) { byDay[d] = []; days.push(d); } byDay[d].push(s); });
      if (!days.length) { area.appendChild(UI.empty('calendar-x', 'Sem horários livres agora', 'Não há horários nos próximos 21 dias. Fale com ' + name + ' pelo WhatsApp.')); return; }
      var pick = { day: null, slot: null }, dayBtns = [], slotBox = h('div', { class: 'slot-grid', role: 'group', 'aria-label': 'Horários' });
      var mode = info.accepts_in_person ? 'in_person' : 'online';
      var modeSeg = info.accepts_in_person && info.accepts_online ? UI.segmented({ label: 'Tipo de atendimento', value: mode, options: [['in_person', 'Presencial'], ['online', 'Online']], onChange: function (v) { mode = v; } }) : null;
      var note = UI.field({ label: 'Quer deixar um recado?', type: 'textarea', optional: true, rows: 2, maxlength: 300 });
      var general = h('div', { 'aria-live': 'polite' });
      var send = UI.button('Marcar consulta', { disabled: true });
      send.disabled = true;
      function chooseDay(d) {
        pick.day = d; pick.slot = null; send.disabled = true;
        dayBtns.forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-day') === d ? 'true' : 'false'); });
        clear(slotBox);
        byDay[d].forEach(function (s) {
          slotBox.appendChild(h('button', { type: 'button', class: 'slot-btn', 'aria-pressed': 'false', onclick: function (ev) {
            pick.slot = s; send.disabled = false;
            Array.prototype.forEach.call(slotBox.children, function (c) { c.setAttribute('aria-pressed', c === ev.currentTarget ? 'true' : 'false'); });
          } }, UI.dt.hmOf(s.starts_at)));
        });
      }
      var strip = h('div', { class: 'day-strip', role: 'group', 'aria-label': 'Dias com horário' }, days.map(function (d) {
        var b = h('button', { type: 'button', class: 'day-btn', 'data-day': d, 'aria-pressed': 'false', onclick: function () { chooseDay(d); } },
          h('span', { class: 'w' }, UI.dt.WEEK3[UI.dt.dow(d)]), h('span', { class: 'n' }, String(+d.slice(8))), h('span', { class: 'm' }, UI.dt.MON3[+d.slice(5, 7) - 1]));
        dayBtns.push(b); return b;
      }));
      send.addEventListener('click', function () {
        general.textContent = '';
        if (!pick.slot) return;
        UI.busy(send, true);
        API.booking.request(proId, pick.slot.starts_at, mode, note.value().trim()).then(function () {
          sh.close('done'); UI.toast('Pedido enviado. Avisamos quando ' + UI.firstName(name) + ' responder.', 'circle-check'); onDone();
        }).catch(function (e) {
          UI.busy(send, false); send.disabled = false;
          Diag.error('pedir-consulta', e);
          general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível enviar o pedido agora.')));
          if (/slot_taken/.test(String((e && e.message) || ''))) load();
        });
      });
      area.appendChild(h('p', { class: 'muted' }, 'Consulta de ' + info.session_minutes + ' minutos com ', h('b', null, name), '. O pedido vai para ele(a) confirmar.'));
      area.appendChild(h('div', { class: 'lbl' }, '1. Escolha o dia')); area.appendChild(strip);
      area.appendChild(h('div', { class: 'lbl mt16' }, '2. Escolha o horário'));
      slotBox.appendChild(h('p', { class: 'muted small mb0' }, 'Escolha um dia para ver os horários.'));
      area.appendChild(slotBox);
      if (modeSeg) area.appendChild(h('div', { class: 'field mt16' }, h('div', { class: 'lbl' }, '3. Tipo de atendimento'), modeSeg.el));
      area.appendChild(h('div', { class: 'mt16' }, note.el));
      if (info.office_note) area.appendChild(h('p', { class: 'small muted' }, UI.svg('map-pin', 14), ' ', info.office_note));
      if (info.price_cents != null) area.appendChild(h('div', { class: 'price-line' }, h('span', null, 'Valor da consulta'), h('b', null, UI.money(info.price_cents))));
      area.appendChild(S.recordNote()); area.appendChild(general); area.appendChild(send);
    }
    load();
    return sh;
  }

  S.appointments = function (ctx, q) {
    var holder = h('div', null, UI.loading());
    var openBtn = h('button', { type: 'button', class: 'btn auto sm hide' }, UI.svg('calendar-plus', 18), 'Marcar consulta');
    var node = S.shell(ctx, 'consultas', [h('div', { class: 'page-head' }, h('div', null, h('h1', null, 'Consultas')), openBtn), holder]);
    var psy = [], auto = q && q.novo;

    function reload() { load(); }
    function load() {
      Promise.all([API.booking.mine(), API.booking.psychologists()]).then(function (r) {
        var list = r[0]; psy = r[1];
        clear(holder);
        var canBook = psy.some(function (x) { return x.booking_enabled && x.verified !== false; });
        var waiting = psy.filter(function (x) { return x.verified === false; });
        openBtn.classList.toggle('hide', !canBook);
        openBtn.onclick = function () { bookingSheet(psy, reload); };
        if (!psy.length) {
          holder.appendChild(UI.empty('heart-handshake', 'Primeiro, o seu psicólogo(a) precisa vincular você', null, h('a', { class: 'btn auto', href: '#/psicologo' }, 'Ver como')));
          return;
        }
        waiting.forEach(function (x) {
          holder.appendChild(UI.notice('warn', h('span', null, h('b', null, 'Aguardando ' + x.full_name + ' conferir o seu cadastro.'))));
        });
        if (!canBook && !waiting.length) holder.appendChild(UI.notice('info', 'Seu psicólogo(a) ainda não abriu a agenda para pedidos. Você pode combinar pelo WhatsApp em "Meu psicólogo(a)".'));
        var live = list.filter(function (a) { return ['requested', 'reschedule_proposed'].indexOf(a.status) >= 0 || (a.status === 'scheduled' && !a.past); });
        var hist = list.filter(function (a) { return live.indexOf(a) < 0; });
        live.sort(function (a, b) { return Date.parse(a.status === 'reschedule_proposed' ? a.proposed_starts_at : a.starts_at) - Date.parse(b.status === 'reschedule_proposed' ? b.proposed_starts_at : b.starts_at); });
        if (canBook && !live.length && !hist.length) {
          holder.appendChild(UI.empty('calendar-plus', 'Nenhuma consulta ainda', null, h('button', { type: 'button', class: 'btn auto', onclick: function () { bookingSheet(psy, reload); } }, 'Marcar uma consulta')));
        }
        if (live.length) { holder.appendChild(h('div', { class: 'group-title' }, 'Próximas e pedidos')); live.forEach(function (a) { holder.appendChild(apptCard(a, reload)); }); }
        if (hist.length) { holder.appendChild(h('div', { class: 'group-title' }, 'Histórico')); hist.forEach(function (a) { holder.appendChild(apptCard(a, reload)); }); }
        if (auto && canBook) { auto = false; bookingSheet(psy, reload, q.p); }
      }).catch(function (e) { Diag.error('consultas', e); clear(holder); holder.appendChild(UI.notice('bad', 'Não foi possível carregar suas consultas agora. Atualize a página.')); });
    }
    load();
    return node;
  };
})();
