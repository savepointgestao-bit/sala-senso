/* Psicólogo: lista de espera (quem quer uma vaga e ainda não é paciente). Os dados ficam cifrados no servidor; só o psicólogo vê.
   S.waitlistSheet(item, onSaved): incluir ou editar. S.waitlistView(list, term, reload): lista com as ações de cada pessoa. */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};

  function plain(s) { return String(s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase(); }
  function meta(icon, text) { return h('span', { class: 'meta' }, UI.svg(icon, 14), text); }

  var PRIO = [['', 'Sem prioridade'], ['leve', 'Leve'], ['medio', 'Médio'], ['grave', 'Grave']];
  var PRIO_RANK = { grave: 0, medio: 1, leve: 2 };
  var PRIO_LABEL = { leve: 'Leve', medio: 'Médio', grave: 'Grave' };
  var SORT_KEY = 'senso-espera-ordem';

  S.waitlistSheet = function (item, onSaved) {
    var isNew = !item, w = item || {}, C = window.Clinic;
    var today = UI.today();
    function txt(f) { return f.value().trim(); }
    var name = UI.field({ label: 'Nome completo', required: true, autocapitalize: 'words', maxlength: 120, value: w.name || '' });
    var social = UI.field({ label: 'Nome social', optional: true, autocapitalize: 'words', maxlength: 120, value: w.social_name || '' });
    var cpf = C.cpfField({ label: 'CPF', optional: true, value: w.cpf || '' });
    var birth = UI.field({ label: 'Data de nascimento', type: 'date', optional: true, max: today, min: '1900-01-01', value: w.birth || '' });
    var phone = UI.phoneField({ label: 'Celular (WhatsApp)', optional: true, value: w.phone || '', hint: 'Com DDD.' });
    var email = UI.field({ label: 'E-mail', type: 'email', optional: true, inputmode: 'email', maxlength: 200, value: w.email || '' });
    var gender = UI.field({ label: 'Gênero', type: 'select', options: C.listOpts(C.LISTS.gender), value: w.gender || '' });
    var city = UI.field({ label: 'Cidade', optional: true, maxlength: 80, autocapitalize: 'words', value: w.city || '' });
    var rName = UI.field({ label: 'Nome do responsável', optional: true, autocapitalize: 'words', maxlength: 120, value: w.resp_name || '' });
    var rPhone = UI.phoneField({ label: 'Celular do responsável', optional: true, value: w.resp_phone || '' });
    var minorBox = h('div', { class: 'hide' }, h('div', { class: 'grid2' }, rName.el, rPhone.el));
    function checkAge() { var a = UI.ageFrom(birth.value()); minorBox.classList.toggle('hide', !(a !== null && a >= 0 && a < 18)); }
    birth.input.addEventListener('input', checkAge); birth.input.addEventListener('change', checkAge); checkAge();
    var prio = UI.field({ label: 'Prioridade', type: 'select', options: PRIO, value: w.priority || '' });
    var modality = UI.field({ label: 'Modalidade', type: 'select', options: C.opts(C.LABEL.modality, 'Não definida'), value: w.modality || '' });
    var prefer = UI.field({ label: 'Horário que prefere', optional: true, maxlength: 200, value: w.prefer || '', placeholder: 'Ex.: noites, depois das 19h' });
    var referred = UI.field({ label: 'Encaminhado por', optional: true, maxlength: 120, value: w.referred_by || '' });
    var complaint = UI.field({ label: 'Queixa principal', type: 'textarea', optional: true, rows: 3, cls: 'short', maxlength: 4000, value: w.complaint || '' });
    var since = UI.field({ label: 'Na lista desde', type: 'date', required: true, max: today, min: '2000-01-01', value: w.since || today });
    var notes = UI.field({ label: 'Observações', type: 'textarea', optional: true, rows: 3, cls: 'short', maxlength: 1000, value: w.notes || '' });
    var general = h('div', { 'aria-live': 'polite' });
    var btn = UI.button(isNew ? 'Incluir na lista' : 'Salvar', { type: 'submit' });
    var sh;
    function section(t, kids) { return h('fieldset', { class: 'form-sec' }, h('legend', null, t), kids); }
    var form = h('form', { novalidate: true, onsubmit: function (ev) {
      ev.preventDefault(); general.textContent = '';
      var bads = [];
      function bad(f, m) { f.setError(m); bads.push(f.input); }
      if (txt(name).length < 2) bad(name, 'Digite o nome da pessoa.');
      if (txt(phone) && !UI.phoneOk(phone.value())) bad(phone, 'Confira o número, com DDD.');
      if (txt(rPhone) && !UI.phoneOk(rPhone.value())) bad(rPhone, 'Confira o número, com DDD.');
      if (txt(cpf) && !C.validCpf(cpf.value())) bad(cpf, 'Confira o CPF.');
      if (txt(email) && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(txt(email))) bad(email, 'Confira o e-mail.');
      if (birth.value() && (birth.value() > today || birth.value() < '1900-01-01')) bad(birth, 'Confira a data.');
      if (!/^\d{4}-\d{2}-\d{2}$/.test(since.value()) || since.value() > today) bad(since, 'Escolha uma data até hoje.');
      if (bads.length) { S.focusFirst(bads); return; }
      UI.busy(btn, true);
      var minor = !minorBox.classList.contains('hide');
      var patch = { name: txt(name), social_name: txt(social), cpf: txt(cpf), birth: birth.value() || '', phone: txt(phone), email: txt(email), gender: gender.value(),
        city: txt(city), resp_name: minor ? txt(rName) : '', resp_phone: minor ? txt(rPhone) : '', priority: prio.value(), modality: modality.value(),
        prefer: txt(prefer), referred_by: txt(referred), complaint: txt(complaint), notes: txt(notes), since: since.value() };
      if (item) patch.id = item.id;
      API.pro.saveWaitlist(patch).then(function () {
        sh.close('done'); UI.toast(isNew ? 'Incluído(a) na lista de espera.' : 'Lista de espera atualizada.', 'circle-check'); if (onSaved) onSaved();
      }).catch(function (e) {
        UI.busy(btn, false); Diag.error('lista-de-espera', e);
        general.appendChild(UI.notice('bad', UI.errorText(e, 'Não foi possível salvar agora. Tente de novo.')));
      });
    } },
      section('Quem é', [name.el, social.el, h('div', { class: 'grid2' }, cpf.el, birth.el, gender.el, city.el), minorBox]),
      section('Contato', [h('div', { class: 'grid2' }, phone.el, email.el)]),
      section('Espera', [h('div', { class: 'grid2' }, prio.el, since.el, modality.el, prefer.el), referred.el, complaint.el, notes.el]),
      general, btn);
    sh = UI.sheet({ title: isNew ? 'Incluir na lista de espera' : 'Editar ' + UI.firstName(w.name), content: form, wide: true, focus: isNew ? name.input : null });
    return sh;
  };

  /* Tornar paciente: abre o cadastro com tudo da lista; depois de salvar, leva o resto para a ficha e tira da lista. */
  function makePatient(w) {
    S.patientSheet(null, function (id) {
      var clinical = {}, extra = {};
      [['cpf', 'cpf'], ['gender', 'gender'], ['city', 'city'], ['referred_by', 'referred_by'], ['complaint', 'complaint'], ['prefer', 'pref_time'], ['notes', 'notes'], ['resp_name', 'resp_name'], ['resp_phone', 'resp_phone']]
        .forEach(function (m) { if (w[m[0]]) clinical[m[1]] = w[m[0]]; });
      if (w.social_name) extra.social_name = w.social_name;
      if (w.modality) extra.modality = w.modality;
      if (Object.keys(clinical).length) extra.clinical = clinical;
      var save = Object.keys(extra).length ? API.pro.saveFicha(id, extra).catch(function (e) { Diag.error('lista-de-espera-ficha', e); }) : Promise.resolve();
      save.then(function () { return API.pro.deleteWaitlist(w.id).catch(function (e) { Diag.error('lista-de-espera-tirar', e); }); })
        .then(function () { location.hash = '#/pacientes/' + id; });
    }, { name: w.name, phone: w.phone, email: w.email, birth: w.birth, guardian_name: w.resp_name, guardian_phone: w.resp_phone });
  }

  function waitMatches(list, term) {
    term = plain(term);
    return (list || []).filter(function (w) { return !term || plain((w.name || '') + ' ' + (w.prefer || '') + ' ' + (w.notes || '') + ' ' + (w.cpf || '') + ' ' + (w.email || '')).indexOf(term) >= 0 || (UI.digits(term) && UI.digits(w.phone).indexOf(UI.digits(term)) >= 0); });
  }
  S.waitlistMatches = waitMatches;

  S.waitlistView = function (list, term, reload, opt) {
    opt = opt || {};
    var box = h('div');
    var add = UI.button('Incluir na lista', { auto: true, icon: 'user-plus', onclick: function () { S.waitlistSheet(null, reload); } });
    if (!opt.bare) box.appendChild(h('div', { class: 'row-gap mb16' }, add));
    var sortBy = 'since';
    try { sortBy = localStorage.getItem(SORT_KEY) === 'prio' ? 'prio' : 'since'; } catch (e) { /* sem armazenamento */ }
    var listBox = h('div');
    if (!opt.bare && list.length > 1) {
      var seg = UI.segmented({ label: 'Ordenar a lista de espera', value: sortBy, options: [['since', 'Ordem de chegada'], ['prio', 'Prioridade']], cls: 'mb16 wait-sort', onChange: function (v) {
        sortBy = v; try { localStorage.setItem(SORT_KEY, v); } catch (e) { /* ignore */ } drawRows();
      } });
      box.appendChild(seg.el);
    }
    box.appendChild(listBox);
    var rows = waitMatches(list, term);
    function sorted() {
      var r = rows.slice();
      if (sortBy === 'prio') r.sort(function (a, b) { var pa = PRIO_RANK[a.priority], pb = PRIO_RANK[b.priority]; pa = pa == null ? 3 : pa; pb = pb == null ? 3 : pb; return pa - pb || (a.since < b.since ? -1 : a.since > b.since ? 1 : 0); });
      return r;
    }
    if (!rows.length) {
      listBox.appendChild(list.length ? UI.empty('search', 'Ninguém por aqui', 'Ninguém na lista com essa busca. Limpe a busca para ver todos.')
        : UI.empty('hourglass', 'Lista de espera vazia', 'Guarde aqui quem pediu uma vaga e ainda não tem horário. Quando abrir uma vaga, é só chamar pelo WhatsApp.'));
      return box;
    }
    function drawRows() { UI.clear(listBox); sorted().forEach(function (w) { listBox.appendChild(card(w)); }); }
    function card(w) {
      var wa = w.phone ? UI.waLink(w.phone, 'Olá, ' + UI.firstName(w.name) + '! Abriu uma vaga na minha agenda. Ainda tem interesse?') : null;
      var ms = [meta('clock', 'Desde ' + UI.fmtDate(w.since))];
      if (w.birth) { var age = UI.ageFrom(w.birth); if (age !== null) ms.push(meta('cake', age + (age === 1 ? ' ano' : ' anos'))); }
      if (w.prefer) ms.push(meta('calendar', w.prefer));
      if (w.phone) ms.push(meta('phone', w.phone));
      return h('article', { class: 'card pt-item wait-item', 'aria-label': w.name + (w.priority ? ', prioridade ' + PRIO_LABEL[w.priority] : '') },
        UI.avatar(w.social_name || w.name),
        h('div', { class: 'grow' }, h('div', { class: 'pt-name' }, w.social_name || w.name, w.priority ? h('span', { class: 'prio prio-' + w.priority }, PRIO_LABEL[w.priority]) : null), h('div', { class: 'metas' }, ms),
          w.notes ? h('p', { class: 'small muted mb0' }, w.notes) : null,
          h('div', { class: 'row-gap mt8' },
            wa ? h('a', { class: 'btn ghost sm auto', href: wa, target: '_blank', rel: 'noopener', 'aria-label': 'Chamar ' + w.name + ' pelo WhatsApp' }, UI.svg('message-circle', 16), 'WhatsApp') : null,
            h('button', { type: 'button', class: 'btn sm auto', 'aria-label': 'Tornar ' + w.name + ' paciente', onclick: function () { makePatient(w); } }, UI.svg('user-plus', 16), 'Tornar paciente'),
            h('button', { type: 'button', class: 'btn ghost sm auto', 'aria-label': 'Editar ' + w.name, onclick: function () { S.waitlistSheet(w, reload); } }, UI.svg('pencil', 16), 'Editar'),
            h('button', { type: 'button', class: 'btn ghost sm auto danger-link', 'aria-label': 'Tirar ' + w.name + ' da lista', onclick: function () {
              UI.confirmBox({ title: 'Tirar da lista de espera?', text: w.name + ' sai da lista. Isso não tem volta.', ok: 'Tirar', danger: true }).then(function (yes) {
                if (!yes) return;
                API.pro.deleteWaitlist(w.id).then(function () { UI.toast('Tirado(a) da lista.', 'circle-check'); reload(); })
                  .catch(function (e) { Diag.error('lista-de-espera-tirar', e); UI.toast(UI.errorText(e)); });
              });
            } }, 'Tirar da lista'))));
    }
    drawRows();
    return box;
  };
})();
