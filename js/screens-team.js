/* Equipe: fila de verificacao de CRP, plano de cada psicologo (Free, Pro, Pro AI) e chamados de suporte. So aparece para contas de admin
   com dois fatores; o banco confere de novo a cada pedido (funcoes admin_*), entao esconder o menu nao e a protecao, so a conveniencia. */
(function () {
  'use strict';
  var h = UI.h;
  var S = window.Screens = window.Screens || {};
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  var PRO_FILTER = [['pending', 'Pendentes'], ['verified', 'Verificados'], ['suspended', 'Pausados'], ['rejected', 'Recusados'], ['deactivated', 'Desativados'], ['all', 'Todos']];
  var STATUS_LABEL = { pending: 'CRP em análise', verified: 'Verificado', suspended: 'Acesso pausado', rejected: 'Recusado', deactivated: 'Conta desativada' };
  var PLAN_FILTER = [['', 'Todos os planos']].concat(Plans.LIST);
  var TICKET_FILTER = [['open', 'Abertos'], ['answered', 'Respondidos'], ['closed', 'Fechados']];
  var CATEGORY = { duvida: 'Dúvida', erro: 'Algo não funciona', sugestao: 'Sugestão', conta: 'Conta e acesso', pagamento: 'Pagamentos', privacidade: 'Privacidade e dados' };

  function day(iso) { var d = new Date(iso); return isNaN(d) ? '' : UI.fmtDate(UI.ymd(d)); }

  function errText(e) {
    var m = String((e && e.message) || '') + ' ' + String((e && e.code) || '');
    if (/recent_login_required/.test(m)) return 'Confirme sua identidade de novo e tente outra vez.';
    if (/not_allowed/.test(m)) return 'Sem permissão. Confira se o segundo fator está ativo.';
    if (/not_found/.test(m)) return 'Este item não existe mais. Atualize a lista.';
    if (/invalid_plan/.test(m)) return 'Esse plano não existe. Atualize a página.';
    if (/confirm_mismatch/.test(m)) return 'O e-mail digitado não é o da conta. Nada foi apagado.';
    if (/deactivate_first/.test(m)) return 'Desative a conta antes de apagar.';
    if (/team_member/.test(m)) return 'Essa conta é da equipe. Tire da equipe antes.';
    if (/account_deactivated/.test(m)) return 'Essa conta está desativada. Reative antes.';
    if (/failed to fetch|network|load failed/i.test(m)) return 'Sem conexão. Verifique a internet e tente de novo.';
    return 'Não foi possível concluir agora. Tente de novo.';
  }

  /* Janela com um campo de anotacao obrigatorio. Devolve Promise<string|null> (null = cancelou). */
  function noteDialog(o) {
    return new Promise(function (resolve) {
      var prev = document.activeElement, done = false, ov;
      function finish(v) {
        if (done) return; done = true;
        document.removeEventListener('keydown', onKey);
        if (ov.parentNode) ov.parentNode.removeChild(ov);
        if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ignore */ } }
        resolve(v);
      }
      function onKey(ev) { if (ev.key === 'Escape') finish(null); }
      var note = UI.field({ label: o.label, type: 'textarea', rows: 3, maxlength: 500, hint: o.hint });
      var ok = UI.button(o.confirm, { type: 'submit', variant: o.danger ? 'danger' : null });
      var cancel = UI.button('Cancelar', { variant: 'ghost', onclick: function () { finish(null); } });
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        var v = note.value().trim();
        if (v.length < 5) { note.setError('Escreva em poucas palavras (mínimo 5 letras).'); note.input.focus(); return; }
        finish(v);
      } }, h('h2', { id: 'nd-t' }, o.title), h('p', null, o.text), note.el, h('div', { class: 'dialog-actions' }, ok, cancel));
      ov = h('div', { class: 'overlay' }, h('div', { class: 'dialog form', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'nd-t' }, form));
      document.body.appendChild(ov);
      document.addEventListener('keydown', onKey);
      note.input.focus();
    });
  }

  /* Verificar libera acesso a dados de pacientes: o banco exige login recente; aqui pedimos senha e codigo antes. */
  function ensureFresh() {
    return API.authFresh(10).then(function (fresh) {
      if (fresh) return true;
      return S.confirmIdentity({ needsCode: true, back: 'equipe', title: 'Confirme que é você', text: 'Verificar um CRP libera o acesso a dados de pacientes.', confirmLabel: 'Confirmar' });
    });
  }

  var DECISION = {
    verified: { title: 'Verificar CRP', confirm: 'Verificar', hint: 'Fica registrado com seu nome e a data.', label: 'Como você conferiu?', toast: 'CRP verificado',
      text: function (p) { return p.full_name + ', CRP ' + p.crp_region + '/' + p.crp_number + '.'; } },
    rejected: { title: 'Recusar cadastro', confirm: 'Recusar', danger: true, hint: 'Fica registrado. A pessoa não acessa dados de pacientes.', label: 'Motivo', toast: 'Cadastro recusado',
      text: function (p) { return p.full_name + ' não terá acesso a pacientes.'; } },
    suspended: { title: 'Pausar acesso', confirm: 'Pausar', danger: true, hint: 'Corta o acesso agora. Fica registrado.', label: 'Motivo', toast: 'Acesso pausado',
      text: function (p) { return p.full_name + ' continua entrando, mas perde o acesso aos pacientes e à agenda na hora.'; } },
    deactivated: { title: 'Desativar conta', confirm: 'Desativar', danger: true, hint: 'Guarda tudo e dá para reativar depois. Fica registrado.', label: 'Motivo', toast: 'Conta desativada',
      text: function (p) { return p.full_name + ' não entra mais no Senso, o link de cadastro dele(a) para e ele(a) some da lista dos pacientes.'; } }
  };

  function decide(p, status, refresh) {
    var d = DECISION[status];
    return noteDialog({ title: d.title, text: d.text(p), label: d.label, hint: d.hint, confirm: d.confirm, danger: d.danger }).then(function (note) {
      if (note === null) return;
      return (status === 'verified' || status === 'deactivated' ? ensureFresh() : Promise.resolve(true)).then(function (ok) {
        if (!ok) return;
        var run = status === 'deactivated' ? API.admin.deactivate(p.id, note) : API.admin.setVerification(p.id, status, note);
        return run.then(function () { UI.toast(d.toast, 'circle-check'); refresh(); });
      });
    }).catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
  }

  /* So o dono: reativar (volta a situacao de antes) e apagar de vez (so desativada, digitando o e-mail da conta). */
  function reactivate(p, refresh) {
    return ensureFresh().then(function (ok) {
      if (!ok) return;
      return API.admin.reactivate(p.id).then(function (st) { UI.toast('Conta reativada: ' + (STATUS_LABEL[st] || st).toLowerCase(), 'circle-check'); refresh(); });
    }).catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
  }
  function removeForGood(p, refresh) {
    return new Promise(function (resolve) {
      var done = false, ov;
      function finish(v) { if (done) return; done = true; document.removeEventListener('keydown', onKey); if (ov.parentNode) ov.parentNode.removeChild(ov); resolve(v); }
      function onKey(ev) { if (ev.key === 'Escape') finish(null); }
      var mail = UI.field({ label: 'Digite o e-mail da conta para confirmar', type: 'email', autocomplete: 'off', hint: p.email });
      var ok = UI.button('Apagar de vez', { type: 'submit', variant: 'danger' });
      var cancel = UI.button('Cancelar', { variant: 'ghost', onclick: function () { finish(null); } });
      var form = h('form', { novalidate: true, onsubmit: function (ev) {
        ev.preventDefault();
        if (mail.value().trim().toLowerCase() !== String(p.email || '').toLowerCase()) { mail.setError('Não é o e-mail desta conta.'); mail.input.focus(); return; }
        finish(mail.value().trim());
      } }, h('h2', { id: 'del-t' }, 'Apagar a conta de vez'),
        h('p', null, 'Apaga a conta de ' + p.full_name + ', as fichas, a agenda e o financeiro dele(a). Pacientes com conta ficam sem vínculo. Não dá para desfazer.'),
        mail.el, h('div', { class: 'dialog-actions' }, ok, cancel));
      ov = h('div', { class: 'overlay' }, h('div', { class: 'dialog form', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'del-t' }, form));
      document.body.appendChild(ov);
      document.addEventListener('keydown', onKey);
      mail.input.focus();
    }).then(function (email) {
      if (email === null) return;
      return ensureFresh().then(function (fresh) {
        if (!fresh) return;
        return API.admin.deleteProfessional(p.id, email).then(function () { UI.toast('Conta apagada', 'circle-check'); refresh(); });
      });
    }).catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
  }

  function actionBtn(label, o) {
    var b = UI.button(label, { variant: o.variant, onclick: function () { b.disabled = true; Promise.resolve(o.run()).then(function () { b.disabled = false; }, function () { b.disabled = false; }); } });
    b.classList.add('sm', 'auto');
    return b;
  }

  /* Plano do psicologo: troca na hora, sem confirmacao (da para voltar). Se o banco recusar, o seletor volta para o plano de antes. */
  function planRow(p, onPlan) {
    var f = UI.field({ label: 'Plano', type: 'select', options: Plans.LIST });
    f.input.value = Plans.rank(p.plan) < 0 ? 'free' : p.plan;
    f.input.setAttribute('aria-label', 'Plano de ' + p.full_name);
    f.input.addEventListener('change', function () {
      var want = f.value(), prev = p.plan;
      f.input.disabled = true;
      API.admin.setPlan(p.id, want).then(function (r) {
        p.plan = r.plan;
        UI.toast('Plano de ' + p.full_name + ': ' + Plans.label(r.plan), 'circle-check');
        if (onPlan) onPlan();
      }).catch(function (e) {
        Diag.error('equipe', e);
        f.input.value = prev;
        UI.toast(errText(e), 'circle-alert');
      }).then(function () { f.input.disabled = false; });
    });
    return h('div', { class: 'plan-row' }, f.el);
  }

  function proCard(p, refresh, onPlan, owner) {
    var acts = [];
    if (p.verification === 'deactivated') {
      if (owner) {
        acts.push(actionBtn('Reativar', { run: function () { return reactivate(p, refresh); } }));
        acts.push(actionBtn('Apagar de vez', { variant: 'ghost', run: function () { return removeForGood(p, refresh); } }));
      }
    } else if (p.verification === 'pending') {
      acts.push(actionBtn('Verificar', { run: function () { return decide(p, 'verified', refresh); } }));
      acts.push(actionBtn('Recusar', { variant: 'ghost', run: function () { return decide(p, 'rejected', refresh); } }));
    } else if (p.verification === 'verified') {
      acts.push(actionBtn('Pausar acesso', { variant: 'ghost', run: function () { return decide(p, 'suspended', refresh); } }));
    } else if (p.verification === 'suspended') {
      acts.push(actionBtn('Liberar acesso', { run: function () { return decide(p, 'verified', refresh); } }));
    } else {
      acts.push(actionBtn('Verificar de novo', { variant: 'ghost', run: function () { return decide(p, 'verified', refresh); } }));
    }
    if (owner && p.verification !== 'deactivated') acts.push(actionBtn('Desativar conta', { variant: 'ghost', run: function () { return decide(p, 'deactivated', refresh); } }));
    return h('div', { class: 'card person' },
      h('div', { class: 'head' }, h('span', { class: 'avatar', 'aria-hidden': 'true' }, UI.initials(p.full_name)),
        h('div', { class: 'who' }, h('b', null, p.full_name), h('span', null, 'CRP ' + p.crp_region + '/' + p.crp_number)),
        h('span', { class: 'tag' }, STATUS_LABEL[p.verification] || p.verification)),
      h('div', { class: 'meta' }, h('span', null, p.email), h('span', null, 'Cadastro em ' + day(p.created_at) + (p.verified_at ? '. Verificado em ' + day(p.verified_at) : ''))),
      p.verification_note ? h('p', { class: 'note' }, h('b', null, 'Anotação: '), p.verification_note) : null,
      planRow(p, onPlan),
      h('div', { class: 'actions' }, acts));
  }

  function ticketCard(t, refresh) {
    function setStatus(status, msg) {
      return API.admin.setTicketStatus(t.id, status).then(function () { UI.toast(msg, 'circle-check'); refresh(); })
        .catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
    }
    var acts = [];
    if (UI.emailValid(t.user_email)) {
      acts.push(h('a', { class: 'btn sm auto', href: 'mailto:' + t.user_email + '?subject=' + encodeURIComponent('Re: ' + t.subject), rel: 'noopener' }, UI.svg('mail', 18), 'Responder por e-mail'));
    }
    if (t.status === 'open') acts.push(actionBtn('Marcar respondido', { variant: 'ghost', run: function () { return setStatus('answered', 'Marcado como respondido'); } }));
    if (t.status !== 'closed') acts.push(actionBtn('Fechar', { variant: 'ghost', run: function () { return setStatus('closed', 'Chamado fechado'); } }));
    else acts.push(actionBtn('Reabrir', { variant: 'ghost', run: function () { return setStatus('open', 'Chamado reaberto'); } }));
    var tech = null;
    if (t.diagnostics) {
      tech = h('details', { class: 'faq' }, h('summary', null, 'Informações técnicas'),
        h('div', { class: 'body' }, h('pre', { class: 'preview' }, JSON.stringify(t.diagnostics, null, 2)),
          h('p', { class: 'small muted' }, [t.app_version ? 'Versão ' + t.app_version : '', t.platform || ''].filter(Boolean).join('. '))));
    }
    return h('div', { class: 'card person' },
      h('div', { class: 'head' }, h('div', { class: 'who' }, h('b', null, t.subject), h('span', null, CATEGORY[t.category] || t.category)),
        h('span', { class: 'tag' }, day(t.created_at))),
      h('div', { class: 'meta' }, h('span', null, t.user_name), h('span', null, t.user_email)),
      h('p', { class: 'msg' }, t.message),
      tech,
      h('div', { class: 'actions' }, acts));
  }

  /* Aba Equipe: o dono ve todos e adiciona ou tira moderador (no maximo 2); o moderador so ve. */
  /* Avisos (15/12): a janela ja esta no app, o texto vem daqui. Ligado, cada pessoa do publico escolhido ve uma vez ao abrir o app ou o site.
     So o dono escreve, liga e apaga; o moderador so ve a lista. */
  var AUDIENCE = [['all', 'Todos'], ['patient', 'Pacientes'], ['professional', 'Psicólogos']];
  var AUD_LABEL = { all: 'Todos', patient: 'Pacientes', professional: 'Psicólogos' };
  function noticeSheet(n, done) {
    n = n || {};
    var title = UI.field({ label: 'Título', maxlength: 80, value: n.title || '', required: true });
    var body = UI.field({ label: 'Mensagem', type: 'textarea', rows: 5, maxlength: 1000, value: n.body || '', required: true });
    var aud = UI.segmented({ label: 'Quem vê', value: n.audience || 'all', options: AUDIENCE });
    var save = UI.button(n.id ? 'Salvar' : 'Criar aviso', { type: 'submit' });
    var s = UI.sheet({ title: n.id ? 'Editar aviso' : 'Novo aviso', content: [h('form', { novalidate: true, onsubmit: function (ev) {
      ev.preventDefault();
      if (title.value().trim().length < 2) { title.setError('Escreva um título.'); title.input.focus(); return; }
      if (body.value().trim().length < 2) { body.setError('Escreva a mensagem.'); body.input.focus(); return; }
      UI.busy(save, true);
      API.admin.noticeSave(n.id || null, title.value(), body.value(), aud.get()).then(function () {
        s.close('ok'); UI.toast(n.id ? 'Aviso salvo.' : 'Aviso criado. Ligue quando quiser mostrar.', 'circle-check'); done();
      }).catch(function (e) { UI.busy(save, false); Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
    } }, title.el, body.el, h('div', { class: 'field' }, h('div', { class: 'lbl' }, 'Quem vê'), aud.el),
      n.id ? h('p', { class: 'small muted' }, 'Quem já viu não vê de novo.') : null, save)] });
  }

  function noticesPanel(holder, owner, isCurrent) {
    function draw() {
      API.admin.notices().then(function (list) {
        if (!isCurrent()) return;
        clear(holder);
        holder.appendChild(h('p', { class: 'small muted' }, 'Ligado, o aviso aparece uma vez para cada pessoa do público escolhido, na próxima vez que ela abrir o app ou o site.'));
        if (owner) holder.appendChild(h('div', { class: 'mb16' }, UI.button('Novo aviso', { icon: 'plus', auto: true, onclick: function () { noticeSheet(null, draw); } })));
        if (!list.length) { holder.appendChild(h('div', { class: 'empty' }, h('span', { class: 'ico-box' }, UI.svg('bell', 28)), h('h2', null, 'Nenhum aviso'), h('p', null, owner ? 'Crie um aviso para mostrar a todos, só pacientes ou só psicólogos.' : 'A equipe ainda não criou avisos.'))); return; }
        list.forEach(function (n) {
          var sw = UI.toggle({ value: !!n.active, label: 'Mostrar o aviso ' + n.title, onChange: function (want) {
            var go = want ? UI.confirmBox({ title: 'Mostrar este aviso?', text: 'Vai aparecer para ' + (n.audience === 'all' ? 'todos' : (n.audience === 'patient' ? 'os pacientes' : 'os psicólogos')) + ' na próxima vez que abrirem o Senso.', ok: 'Mostrar' }) : Promise.resolve(true);
            return go.then(function (yes) {
              if (!yes) throw new Error('cancelado');
              return API.admin.noticeActive(n.id, want).then(function () { UI.toast(want ? 'Aviso ligado.' : 'Aviso desligado.', 'circle-check'); draw(); },
                function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); throw e; });
            });
          } });
          if (!owner) sw.el.disabled = true;
          var actions = owner ? h('div', { class: 'row gap8 mt8' },
            UI.button('Editar', { variant: 'ghost sm', auto: true, onclick: function () { noticeSheet(n, draw); } }),
            UI.button('Apagar', { variant: 'ghost sm', auto: true, onclick: function () {
              UI.confirmBox({ title: 'Apagar este aviso?', text: 'Não dá para desfazer.', ok: 'Apagar', danger: true }).then(function (yes) {
                if (!yes) return;
                API.admin.noticeDelete(n.id).then(function () { UI.toast('Aviso apagado.', 'circle-check'); draw(); })
                  .catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
              });
            } })) : null;
          holder.appendChild(h('div', { class: 'card person notice-card' },
            h('div', { class: 'head' }, h('div', { class: 'who' }, h('b', null, n.title), h('span', null, AUD_LABEL[n.audience] + ', ' + (n.active ? 'ligado' : 'desligado') + ', ' + n.seen + (n.seen === 1 ? ' pessoa viu' : ' pessoas viram'))), sw.el),
            h('p', { class: 'small notice-text' }, n.body), actions));
        });
      }).catch(function (e) { if (!isCurrent()) return; Diag.error('equipe', e); clear(holder); holder.appendChild(UI.notice('bad', errText(e))); });
    }
    draw();
  }

  function teamPanel(holder, owner, isCurrent) {
    API.admin.team().then(function (t) {
      if (!isCurrent()) return;
      clear(holder);
      var mods = t.members.filter(function (m) { return m.role === 'moderator'; }).length;
      var list = h('div', { class: 'group' }, t.members.map(function (m) {
        var right = owner && m.role === 'moderator' ? actionBtn('Tirar da equipe', { variant: 'ghost', run: function () {
          return API.admin.removeModerator(m.user_id).then(function () { UI.toast((m.name || m.email) + ' saiu da equipe', 'circle-check'); teamPanel(holder, owner, isCurrent); })
            .catch(function (e) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
        } }) : null;
        return h('div', { class: 'item' }, h('span', { class: 'ico-box' }, UI.svg(m.role === 'owner' ? 'shield-check' : 'user', 20)),
          h('span', { class: 'grow' }, h('span', { class: 't' }, (m.name || m.email) + (m.is_me ? ' (você)' : '')),
            h('span', { class: 's' }, (m.role === 'owner' ? 'Dono' : 'Moderador(a)') + (m.email ? '. ' + m.email : ''))), right);
      }));
      holder.appendChild(list);
      if (!owner) {
        holder.appendChild(h('p', { class: 'small muted' }, 'Como moderador(a), você confere CRP, pausa e libera acesso, troca plano e responde o suporte. Desativar contas e montar a equipe fica com o dono.'));
        return;
      }
      if (mods >= t.max_moderators) {
        holder.appendChild(h('p', { class: 'small muted' }, 'Você já tem ' + t.max_moderators + ' moderadores, o máximo. Tire um para colocar outro.'));
        return;
      }
      var mail = UI.field({ label: 'E-mail da conta do novo moderador(a)', type: 'email', autocomplete: 'off', hint: 'A pessoa precisa ter conta no Senso. Moderador(a) confere CRP, pausa e libera acesso, troca plano e responde o suporte.' });
      var add = UI.button('Adicionar moderador(a)', { type: 'submit' });
      var form = h('form', { novalidate: true, class: 'card', onsubmit: function (ev) {
        ev.preventDefault();
        if (!UI.emailValid(mail.value())) { mail.setError('Digite um e-mail válido.'); mail.input.focus(); return; }
        UI.busy(add, true);
        ensureFresh().then(function (ok) {
          if (!ok) return null;
          return API.admin.addModerator(mail.value().trim());
        }).then(function (r) {
          UI.busy(add, false);
          if (!r) return;
          if (r.ok) { UI.toast((r.name || 'Moderador(a)') + ' entrou na equipe', 'circle-check'); teamPanel(holder, owner, isCurrent); return; }
          mail.setError(r.error === 'no_account' ? 'Não há conta com esse e-mail. Peça para a pessoa criar a conta antes.'
            : r.error === 'already_team' ? 'Essa conta já é da equipe.' : 'Já são 2 moderadores, o máximo.');
        }).catch(function (e) { UI.busy(add, false); Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
      } }, mail.el, add);
      holder.appendChild(h('div', { class: 'group-title' }, 'Adicionar moderador(a) (' + mods + ' de ' + t.max_moderators + ')'));
      holder.appendChild(form);
    }).catch(function (e) { if (!isCurrent()) return; Diag.error('equipe', e); clear(holder); holder.appendChild(UI.notice('bad', errText(e))); });
  }

  S.team = function (ctx) {
    var owner = ((ctx.policy && ctx.policy.team_role) || 'owner') === 'owner';
    var tab = 'pro', filters = { pro: 'pending', plan: '', tix: 'open' };
    var holder = h('div', { 'aria-live': 'polite' });
    var filterHolder = h('div', { class: 'filters' });
    var countsHolder = h('div', { 'aria-live': 'polite' });
    var seq = 0;

    /* Quantos psicologos em cada plano (so numeros). Atualiza depois de cada troca de plano. */
    function drawCounts() {
      if (tab !== 'pro') { clear(countsHolder); return; }
      API.admin.planCounts().then(function (c) {
        if (tab !== 'pro') return;
        clear(countsHolder);
        countsHolder.appendChild(h('div', { class: 'stat-row plans', role: 'group', 'aria-label': 'Psicólogos por plano' },
          Plans.LIST.map(function (pl) { return h('div', { class: 'stat' }, h('b', null, String(c[pl[0]] || 0)), h('span', null, pl[1])); })));
      }).catch(function (e) { Diag.error('equipe', e); clear(countsHolder); });
    }

    function empty(text) { return h('div', { class: 'empty' }, h('span', { class: 'ico-box' }, UI.svg('check', 28)), h('h2', null, 'Nada por aqui'), h('p', null, text)); }

    function load() {
      var my = ++seq;
      clear(holder); holder.appendChild(h('p', { class: 'muted' }, 'Carregando...'));
      if (tab !== 'pro') clear(countsHolder);
      if (tab === 'seg') { securityPanel(my); return; }
      if (tab === 'team') { teamPanel(holder, owner, function () { return my === seq; }); return; }
      if (tab === 'avisos') { noticesPanel(holder, owner, function () { return my === seq; }); return; }
      var isPro = tab === 'pro';
      if (isPro) drawCounts();
      (isPro ? API.admin.professionals(filters.pro, filters.plan) : API.admin.tickets(filters.tix)).then(function (rows) {
        if (my !== seq) return;
        clear(holder);
        if (!rows.length) {
          holder.appendChild(empty(isPro ? (filters.pro === 'pending' && !filters.plan ? 'Nenhum cadastro esperando conferência.' : 'Nenhum psicólogo com este filtro.') : (filters.tix === 'open' ? 'Nenhum chamado aberto.' : 'Nenhum chamado nesta situação.')));
          return;
        }
        rows.forEach(function (r) { holder.appendChild(isPro ? proCard(r, load, drawCounts, owner) : ticketCard(r, load)); });
      }).catch(function (e) {
        if (my !== seq) return;
        Diag.error('equipe', e);
        clear(holder); holder.appendChild(UI.notice('bad', errText(e)));
      });
    }

    /* Limite de atendimentos por psicologo (por dia e por semana). Vazio desliga. Passou do limite: o portal sugere uma pausa
       e pede confirmacao antes de marcar, e a aba Saude avisa. So o dono ve esta parte (a aba Seguranca e so dele). */
    function limitsCard() {
      var box = h('div', { class: 'card person' }, h('p', { class: 'muted mb0' }, 'Carregando...'));
      API.admin.workloadLimits().then(function (lim) {
        clear(box);
        var day = UI.field({ label: 'Por dia', type: 'number', min: 1, max: 30, optional: true, value: lim.daily || '' });
        var week = UI.field({ label: 'Por semana', type: 'number', min: 1, max: 150, optional: true, value: lim.weekly || '' });
        var save = UI.button('Salvar limites', { type: 'submit' });
        var form = h('form', { novalidate: true, onsubmit: function (ev) {
          ev.preventDefault();
          var d = day.value().trim() === '' ? null : Number(day.value()), w = week.value().trim() === '' ? null : Number(week.value());
          if (d != null && !(d >= 0 && d <= 30 && d % 1 === 0)) { day.setError('Use de 1 a 30, ou deixe vazio.'); return; }
          if (w != null && !(w >= 0 && w <= 150 && w % 1 === 0)) { week.setError('Use de 1 a 150, ou deixe vazio.'); return; }
          if (d && w && w < d) { week.setError('O limite da semana não pode ser menor que o do dia.'); return; }
          UI.busy(save, true);
          API.admin.setWorkloadLimits(d, w).then(function (r) {
            UI.busy(save, false);
            UI.toast(r.daily || r.weekly ? 'Limites salvos.' : 'Limites desligados.', 'circle-check');
          }).catch(function (e) { UI.busy(save, false); Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); });
        } }, h('div', { class: 'grid2' }, day.el, week.el), save);
        box.appendChild(h('div', { class: 'head' }, h('div', { class: 'who' }, h('b', null, 'Limite de atendimentos'), h('span', null, 'Vale para cada psicólogo. Vazio = sem limite.'))));
        box.appendChild(h('p', { class: 'small muted' }, 'Ao passar do limite, o Senso sugere uma pausa e pede confirmação antes de marcar. A aba Saúde do psicólogo também avisa.'));
        box.appendChild(form);
      }).catch(function (e) { Diag.error('equipe', e); clear(box); box.appendChild(UI.notice('bad', errText(e))); });
      return box;
    }

    /* Verificacao em duas etapas dos psicologos: quantos usam e a chave que torna obrigatorio. So numeros, sem nomes. */
    function securityPanel(my) {
      API.admin.mfaAdoption().then(function (a) {
        if (my !== seq) return;
        clear(holder);
        var pct = a.professionals ? Math.round(a.with_mfa * 100 / a.professionals) : 0;
        var status = h('p', { class: 'mb0', 'aria-live': 'polite' });
        var sw = UI.toggle({ value: !!a.required, label: 'Tornar obrigatória para psicólogos', onChange: function (next) {
          var step = next
            ? S.confirmIdentity({ needsCode: true, back: 'equipe', title: 'Tornar a verificação obrigatória', confirmLabel: 'Tornar obrigatória', text: 'Psicólogos que ainda não ativaram vão precisar ativar no próximo acesso. Quem já ativou não muda.' })
            : ensureFresh();
          return step.then(function (ok) {
            if (!ok) throw new Error('cancelado');
            return API.admin.setMfaRequired(next);
          }).then(function () {
            UI.toast(next ? 'Agora é obrigatória para psicólogos.' : 'Voltou a ser recomendada.', 'shield-check');
            a.required = next; draw();
          }).catch(function (e) {
            if (!(e && e.message === 'cancelado')) { Diag.error('equipe', e); UI.toast(errText(e), 'circle-alert'); }
            throw e;
          });
        } });
        function draw() {
          status.textContent = a.required ? 'Obrigatória: psicólogos sem o app autenticador não entram até ativar.' : 'Recomendada: psicólogos veem o aviso e ativam se quiserem.';
        }
        draw();
        holder.appendChild(h('div', { class: 'card person' },
          h('div', { class: 'head' }, h('div', { class: 'who' }, h('b', null, 'Verificação em duas etapas'), h('span', null, 'Psicólogos cadastrados'))),
          h('p', { class: 'stat mb0' }, h('b', null, a.with_mfa + ' de ' + a.professionals), ' já ativaram' + (a.professionals ? ' (' + pct + '%)' : '') + '.'),
          h('div', { class: 'sw-row' }, h('span', { class: 't' }, 'Tornar obrigatória para psicólogos'), sw.el),
          status));
        holder.appendChild(limitsCard());
        holder.appendChild(h('p', { class: 'small muted' }, 'A verificação é obrigatória só para a conta de administrador. Para os psicólogos é opcional e recomendada, com aviso até ativar. Quem já ativou o app sempre precisa do código, mesmo com a chave desligada.'));
      }).catch(function (e) {
        if (my !== seq) return;
        Diag.error('equipe', e);
        clear(holder); holder.appendChild(UI.notice('bad', errText(e)));
      });
    }

    function drawFilter() {
      clear(filterHolder);
      if (tab === 'seg' || tab === 'team' || tab === 'avisos') return;
      var isPro = tab === 'pro';
      var f = UI.field({ label: isPro ? 'Mostrar' : 'Mostrar chamados', type: 'select', options: isPro ? PRO_FILTER : TICKET_FILTER });
      f.input.value = isPro ? filters.pro : filters.tix;
      f.input.addEventListener('change', function () { filters[isPro ? 'pro' : 'tix'] = f.value(); load(); });
      filterHolder.appendChild(h('div', { class: 'filter' }, f.el));
      if (isPro) {
        var pf = UI.field({ label: 'Plano', type: 'select', options: PLAN_FILTER });
        pf.input.value = filters.plan;
        pf.input.addEventListener('change', function () { filters.plan = pf.value(); load(); });
        filterHolder.appendChild(h('div', { class: 'filter' }, pf.el));
      }
    }

    /* Seguranca (obrigatoriedade do 2FA) e so do dono; Equipe aparece para os dois (o moderador so ve). */
    var tabs = [['pro', 'Psicólogos'], ['tix', 'Suporte']].concat(owner ? [['seg', 'Segurança']] : []).concat([['avisos', 'Avisos'], ['team', 'Equipe']]);
    var seg = UI.segmented({ label: 'Seção', value: tab, options: tabs, onChange: function (v) { tab = v; drawFilter(); load(); } });
    drawFilter(); load();

    var cfg = (window.PSI_CONFIG && window.PSI_CONFIG.team) || {};
    var lookup = cfg.crpLookupUrl && /^https:\/\//.test(cfg.crpLookupUrl)
      ? h('a', { class: 'btn ghost sm auto', href: cfg.crpLookupUrl, target: '_blank', rel: 'noopener noreferrer' }, UI.svg('id-card', 18), 'Consultar CRP no CFP') : null;

    return S.shell(ctx, 'equipe', [
      h('div', { class: 'hello' }, h('div', { class: 'grow' }, h('h1', null, 'Equipe'), h('div', { class: 'sub' }, owner ? 'Contas dos psicólogos, suporte, segurança e moderadores' : 'Moderação: CRP, acesso, planos e suporte')), lookup),
      S.mfaTip(ctx),
      seg.el, countsHolder, filterHolder, holder
    ]);
  };
})();
