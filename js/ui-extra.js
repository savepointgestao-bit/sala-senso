/* Componentes extras: janela (sheet), estrelas, datas e horas em portugues, telefone, copiar, abas, estado vazio.
   Nunca usa innerHTML. */
(function () {
  'use strict';
  var h = UI.h;

  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  /* ---------------------------------------------------------------- janela
     No celular sobe de baixo; no computador fica no centro. Fecha com Esc, clicando fora ou no X. Devolve { el, body, close }. */
  var FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
  function sheet(o) {
    o = o || {};
    if (o.page == null) o.page = !o.small;   /* 30/11: janelas abrem como tela cheia com voltar; perguntas curtas (small) seguem como janela */
    var prev = document.activeElement, closed = false, ov, box, idT = 'sh-t' + Math.floor(Math.random() * 1e6);
    function close(reason) {
      if (closed) return; closed = true;
      document.removeEventListener('keydown', onKey, true);
      if (ov.parentNode) ov.parentNode.removeChild(ov);
      document.body.classList.remove('has-sheet');
      if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ignore */ } }
      if (o.onClose) o.onClose(reason || 'close');
    }
    function onKey(ev) {
      if (ev.key === 'Escape') { ev.stopPropagation(); close('esc'); return; }
      if (ev.key !== 'Tab') return;
      var f = Array.prototype.filter.call(box.querySelectorAll(FOCUSABLE), function (n) { return n.offsetParent !== null || n === document.activeElement; });
      if (!f.length) return;
      var first = f[0], last = f[f.length - 1];
      if (ev.shiftKey && document.activeElement === first) { ev.preventDefault(); last.focus(); }
      else if (!ev.shiftKey && document.activeElement === last) { ev.preventDefault(); first.focus(); }
    }
    var body = h('div', { class: 'sheet-body' });
    /* o.page: abre como tela cheia com "voltar" (teste de 30/11: popup virando lista na tela) */
    var closeBtn = o.page
      ? h('button', { type: 'button', class: 'sheet-back', 'aria-label': 'Voltar', onclick: function () { close('x'); } }, UI.svg('chevron-left', 22))
      : h('button', { type: 'button', class: 'sheet-x', 'aria-label': 'Fechar', onclick: function () { close('x'); } }, UI.svg('x', 20));
    box = h('div', { class: 'sheet' + (o.wide ? ' wide' : '') + (o.page ? ' as-page' : '') + (o.tone ? ' ' + o.tone : ''), role: o.role || 'dialog', 'aria-modal': 'true', 'aria-labelledby': idT },
      h('div', { class: 'sheet-head' }, o.page && !o.noClose ? closeBtn : null, h('h2', { id: idT }, o.title || ''), o.noClose || o.page ? null : closeBtn), body);
    ov = h('div', { class: 'overlay sheet-ov' + (o.page ? ' page-ov' : ''), onmousedown: function (ev) { if (ev.target === ov && !o.noClose) close('backdrop'); } }, box);
    (Array.isArray(o.content) ? o.content : [o.content]).forEach(function (c) { if (c) body.appendChild(c); });
    document.body.appendChild(ov);
    document.body.classList.add('has-sheet');
    document.addEventListener('keydown', onKey, true);
    var focusTarget = o.focus || box.querySelector('input, textarea, select, button:not(.sheet-x)') || closeBtn;
    try { focusTarget.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
    return { el: box, body: body, close: close, setTitle: function (t) { var n = box.querySelector('#' + idT); if (n) n.textContent = t; } };
  }

  /* Pergunta de confirmacao. Devolve Promise<boolean>. */
  function confirmBox(o) {
    return new Promise(function (resolve) {
      var done = false, s;
      function fin(v) { if (done) return; done = true; resolve(v); s.close('done'); }
      var ok = UI.button(o.ok || 'Confirmar', { variant: o.danger ? 'danger' : null, onclick: function () { fin(true); } });
      var no = UI.button(o.cancel || 'Cancelar', { variant: 'ghost', onclick: function () { fin(false); } });
      s = sheet({ title: o.title, small: true, onClose: function () { if (!done) { done = true; resolve(false); } },
        content: [o.text ? h('p', { class: 'muted' }, o.text) : null, o.node || null, h('div', { class: 'dialog-actions' }, ok, no)], focus: o.danger ? no : ok });
    });
  }

  /* ---------------------------------------------------------------- estrelas (1 a 5) */
  var STAR_WORDS = ['Ruim', 'Regular', 'Bom', 'Muito bom', 'Excelente'];
  function stars(o) {
    o = o || {};
    var value = o.value || 0, btns = [];
    var wrap = h('div', { class: 'stars' + (o.readonly ? ' ro' : ''), role: o.readonly ? 'img' : 'radiogroup', 'aria-label': o.label || 'Nota de 1 a 5' });
    var word = h('span', { class: 'stars-word', 'aria-live': 'polite' });
    function paint() {
      btns.forEach(function (b, i) {
        b.classList.toggle('on', i < value);
        if (!o.readonly) { b.setAttribute('aria-checked', value === i + 1 ? 'true' : 'false'); b.tabIndex = (value === i + 1 || (!value && i === 0)) ? 0 : -1; }
      });
      word.textContent = value ? STAR_WORDS[value - 1] : '';
      if (o.readonly) wrap.setAttribute('aria-label', (o.label || 'Nota') + ': ' + value + ' de 5');
    }
    for (var i = 0; i < 5; i++) (function (n) {
      var b = o.readonly ? h('span', { class: 'star' }, UI.svg('star', o.size || 26)) : h('button', { type: 'button', class: 'star', role: 'radio', 'aria-label': n + (n === 1 ? ' estrela' : ' estrelas') + ', ' + STAR_WORDS[n - 1], onclick: function () { value = n; paint(); if (o.onChange) o.onChange(n); },
        onkeydown: function (ev) {
          var d = ev.key === 'ArrowRight' || ev.key === 'ArrowUp' ? 1 : ev.key === 'ArrowLeft' || ev.key === 'ArrowDown' ? -1 : 0;
          if (!d) return;
          ev.preventDefault(); value = Math.min(5, Math.max(1, (value || 0) + d)); paint(); btns[value - 1].focus(); if (o.onChange) o.onChange(value);
        } }, UI.svg('star', o.size || 26));
      btns.push(b); wrap.appendChild(b);
    })(i + 1);
    paint();
    return { el: h('div', { class: 'stars-row' }, wrap, o.readonly ? null : word), get: function () { return value; }, set: function (v) { value = v; paint(); } };
  }

  /* ---------------------------------------------------------------- datas e horas (fuso de Sao Paulo) */
  var MONTHS = ['janeiro', 'fevereiro', 'março', 'abril', 'maio', 'junho', 'julho', 'agosto', 'setembro', 'outubro', 'novembro', 'dezembro'];
  var MON3 = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
  var WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];
  var WEEK3 = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];
  var FMT = null;
  function parts(ms) {
    if (!FMT) FMT = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Sao_Paulo', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    var o = {}; FMT.formatToParts(new Date(ms)).forEach(function (p) { o[p.type] = p.value; });
    return o;
  }
  function toMs(v) { return typeof v === 'number' ? v : Date.parse(v); }
  function dayOf(v) { var p = parts(toMs(v)); return p.year + '-' + p.month + '-' + p.day; }
  function hmOf(v) { var p = parts(toMs(v)); return p.hour + ':' + p.minute; }
  function todaySP() { return dayOf(Date.now()); }
  function addDays(day, n) { return dayOf(Date.parse(day + 'T12:00:00-03:00') + n * 86400000); }
  function dowOf(day) { return new Date(Date.parse(day + 'T12:00:00-03:00')).getUTCDay(); }
  function atSP(day, hm) { return Date.parse(day + 'T' + hm + ':00-03:00'); }
  function dayLabel(day, withWeek) {
    var t = todaySP();
    if (day === t) return 'Hoje';
    if (day === addDays(t, 1)) return 'Amanhã';
    if (day === addDays(t, -1)) return 'Ontem';
    var m = +day.slice(5, 7), d = +day.slice(8, 10);
    return (withWeek === false ? '' : WEEK3[dowOf(day)] + ', ') + d + ' ' + MON3[m - 1] + (day.slice(0, 4) !== t.slice(0, 4) ? ' ' + day.slice(0, 4) : '');
  }
  /* "ter, 3 nov às 14:00" */
  function whenLabel(v) { var d = dayOf(v); return dayLabel(d) + ' às ' + hmOf(v); }
  function monthName(ym) { return MONTHS[+ym.slice(5, 7) - 1] + ' de ' + ym.slice(0, 4); }
  function money(cents) { return cents == null ? '' : 'R$ ' + (cents / 100).toLocaleString('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function ageOn(birth, day) {
    var y = +day.slice(0, 4) - +birth.slice(0, 4);
    if (day.slice(5) < birth.slice(5)) y -= 1;
    return y;
  }

  /* ---------------------------------------------------------------- telefone */
  function digits(s) { return String(s || '').replace(/\D/g, ''); }
  /* (16) 98128-4763. Aceita com +55 na frente. */
  function formatPhone(raw) {
    var d = digits(raw);
    if (d.length > 11 && d.slice(0, 2) === '55') d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return '(' + d.slice(0, 2) + ') ' + d.slice(2);
    if (d.length <= 10) return '(' + d.slice(0, 2) + ') ' + d.slice(2, 6) + '-' + d.slice(6);
    return '(' + d.slice(0, 2) + ') ' + d.slice(2, 7) + '-' + d.slice(7);
  }
  function phoneOk(raw) { var n = digits(raw).length; return n >= 10 && n <= 13; }
  function phoneField(o) {
    var f = UI.field(Object.assign({ type: 'tel', autocomplete: 'tel', inputmode: 'tel', maxlength: 20, placeholder: '(16) 99999-9999' }, o));
    f.input.addEventListener('input', function () { var v = formatPhone(f.input.value); if (v !== f.input.value) f.input.value = v; });
    if (f.input.value) f.input.value = formatPhone(f.input.value);
    return f;
  }
  /* CPF (15/12): mascara 000.000.000-00 e conferencia dos digitos verificadores. */
  function cpfDigits(v) { return String(v || '').replace(/\D/g, '').slice(0, 11); }
  function formatCpf(v) {
    var d = cpfDigits(v);
    return d.replace(/^(\d{3})(\d)/, '$1.$2').replace(/^(\d{3})\.(\d{3})(\d)/, '$1.$2.$3').replace(/\.(\d{3})(\d{1,2})$/, '.$1-$2');
  }
  function cpfOk(v) {
    var d = cpfDigits(v);
    if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
    function dv(n) { var s = 0; for (var i = 0; i < n; i++) s += +d[i] * (n + 1 - i); var r = (s * 10) % 11; return r === 10 ? 0 : r; }
    return dv(9) === +d[9] && dv(10) === +d[10];
  }
  function cpfField(o) {
    var f = UI.field(Object.assign({ type: 'text', inputmode: 'numeric', autocomplete: 'off', maxlength: 14, placeholder: '000.000.000-00' }, o));
    f.input.addEventListener('input', function () { var v = formatCpf(f.input.value); if (v !== f.input.value) f.input.value = v; });
    return f;
  }
  /* Falar em vez de digitar (16/12): no app, o reconhecimento de voz do Android; no navegador, o do navegador (Chrome). Sem custo.
     Devolve null se o aparelho nao tem. onText(texto final); onState('on' | 'off'). */
  function voiceSupported() {
    if (window.Native && Native.canListen && Native.canListen()) return 'native';
    return (window.SpeechRecognition || window.webkitSpeechRecognition) ? 'web' : null;
  }
  function micButton(o) {
    var kind = voiceSupported();
    if (!kind) return null;
    var on = false, rec = null;
    var b = h('button', { type: 'button', class: 'mic-btn', 'aria-pressed': 'false', 'aria-label': o.label || 'Falar em vez de digitar', onclick: function () { if (on) stop(); else start(); } },
      UI.svg('mic', 18), h('span', { class: 'mic-lbl' }, o.text || 'Falar'));
    function set(v) {
      on = v; b.setAttribute('aria-pressed', v ? 'true' : 'false'); b.classList.toggle('on', v);
      b.lastChild.textContent = v ? 'Ouvindo... toque para parar' : (o.text || 'Falar');
      if (o.onState) o.onState(v ? 'on' : 'off');
    }
    function fail(code) {
      set(false);
      var msg = code === 'perm' || code === 'not-allowed' || code === '9' ? 'Libere o microfone para o Senso para falar em vez de digitar.'
        : (code === '7' || code === 'no-speech' || code === '6' ? 'Não ouvi nada. Toque em Falar e tente de novo.' : 'Não deu para ouvir agora. Tente de novo.');
      UI.toast(msg, 'mic');
    }
    function start() {
      set(true);
      if (kind === 'native') {
        Native.listen(function (type, text) {
          if (type === 'final') { if (text) o.onText(text); set(false); }
          else if (type === 'partial' && o.onPartial) o.onPartial(text);
          else if (type === 'error') fail(text);
        });
        return;
      }
      var R = window.SpeechRecognition || window.webkitSpeechRecognition;
      rec = new R(); rec.lang = 'pt-BR'; rec.interimResults = !!o.onPartial; rec.continuous = false;
      rec.onresult = function (ev) {
        var r = ev.results[ev.results.length - 1];
        if (r.isFinal) o.onText(r[0].transcript); else if (o.onPartial) o.onPartial(r[0].transcript);
      };
      rec.onerror = function (ev) { fail(ev.error); };
      rec.onend = function () { if (on) set(false); };
      try { rec.start(); } catch (e) { fail('start'); }
    }
    function stop() {
      if (kind === 'native') Native.stopListen(); else if (rec) try { rec.stop(); } catch (e) { /* ignore */ }
      set(false);
    }
    return b;
  }
  /* Junta o texto falado ao fim de um campo (com espaco e primeira letra maiuscula quando comeca frase). */
  function appendSpoken(input, text) {
    var t = String(text || '').trim();
    if (!t) return;
    var cur = input.value.replace(/\s+$/, '');
    if (!cur || /[.!?]$/.test(cur)) t = t.charAt(0).toUpperCase() + t.slice(1);
    input.value = cur ? cur + ' ' + t : t;
    input.dispatchEvent(new Event('input', { bubbles: true }));
  }

  /* Numero para o link do WhatsApp: so digitos, com 55 na frente. */
  function waNumber(raw) {
    var d = digits(raw).replace(/^0+/, '');
    if (d.length >= 10 && d.length <= 11) return '55' + d;
    return d.length >= 12 && d.length <= 13 ? d : null;
  }
  function waLink(raw, text) { var n = waNumber(raw); return n ? 'https://wa.me/' + n + (text ? '?text=' + encodeURIComponent(text) : '') : null; }

  /* ---------------------------------------------------------------- copiar */
  function copyText(text) {
    function fallback() {
      var ta = h('textarea', { 'aria-hidden': 'true', tabindex: '-1', class: 'sr-only' });
      ta.value = text; document.body.appendChild(ta); ta.select();
      var ok = false; try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      document.body.removeChild(ta);
      return ok ? Promise.resolve(true) : Promise.reject(new Error('copy'));
    }
    if (navigator.clipboard && navigator.clipboard.writeText) return navigator.clipboard.writeText(text).then(function () { return true; }, fallback);
    return fallback();
  }

  /* ---------------------------------------------------------------- abas em formato de segmentos, com painel por aba.
     o.tabs = [[key, label], ...]; o.render(key) devolve o no do painel (montado so na primeira vez). */
  function tabs(o) {
    var panels = {}, cur = o.value || o.tabs[0][0];
    var holder = h('div', { class: 'tab-panels' });
    var seg = UI.segmented({ label: o.label || 'Seções', value: cur, options: o.tabs, cls: o.cls, onChange: show });
    function show(k) {
      cur = k;
      if (!panels[k]) { panels[k] = h('div', { class: 'tab-panel' }, o.render(k)); holder.appendChild(panels[k]); }
      Object.keys(panels).forEach(function (x) { panels[x].classList.toggle('hide', x !== k); });
      if (o.onChange) o.onChange(k);
    }
    show(cur);
    return { el: h('div', null, seg.el, holder), show: function (k) { seg.set(k); show(k); }, get: function () { return cur; } };
  }

  function empty(icon, title, text, action) {
    return h('div', { class: 'empty' }, h('div', { class: 'ico-box' }, UI.svg(icon, 28)), h('h2', null, title), text ? h('p', null, text) : null, action || null);
  }
  function pageHead(title, sub, action) {
    return h('div', { class: 'page-head' }, h('div', null, h('h1', null, title), sub ? h('p', null, sub) : null), action || null);
  }
  function loading(text) { return h('p', { class: 'muted', role: 'status' }, text || 'Carregando...'); }

  /* Mensagem de erro amigavel para erros do banco (codigo vem na mensagem). */
  var ERRORS = {
    not_linked: 'Você não está mais vinculado(a) a essa pessoa.', consent_required: 'Falta a sua autorização para continuar.', invalid_data: 'Confira os dados e tente de novo.',
    slot_taken: 'Esse horário acabou de ser ocupado. Escolha outro.', booking_closed: 'Esse(a) psicólogo(a) não está recebendo pedidos agora.', mode_not_accepted: 'Esse tipo de atendimento não está disponível.',
    invalid_time: 'Esse horário não é válido.', too_many_requests: 'Você já tem 3 pedidos aguardando resposta. Espere uma resposta para pedir outro.',
    hours_overlap: 'Dois horários do mesmo dia estão se cruzando.', phone_invalid: 'Confira o número de celular.', email_invalid: 'Confira o e-mail.', email_required: 'Digite o e-mail do paciente.',
    not_verified: 'Seu cadastro ainda precisa ser confirmado pelo(a) psicólogo(a). Avisamos você assim que ele(a) confirmar.',
    full_name_invalid: 'Digite o nome completo.', birth_date_invalid: 'Confira a data de nascimento.', birth_date_required: 'Informe a data de nascimento.',
    guardian_required: 'Para menores de 18 anos, informe o nome e o celular do responsável.', guardian_invalid: 'Confira o nome do responsável.',
    not_allowed: 'Essa ação não está liberada para a sua conta.', too_early: 'Ainda não dá para fazer isso, a consulta não aconteceu.', too_late: 'Essa consulta já passou.', already_reviewed: 'Essa consulta já foi avaliada.',
    invalid_stars: 'Escolha de 1 a 5 estrelas.', appointment_not_found: 'Essa consulta não foi encontrada.', invalid_status: 'Essa consulta mudou de situação. Atualize a tela.',
    not_found: 'Não encontramos esse item. Atualize a tela.', too_many_blocks: 'Você já tem muitos fechamentos. Apague os antigos.', request_not_found: 'Esse pedido não existe mais. Atualize a tela.', request_expired: 'Esse pedido venceu. Peça de novo.',
    record_not_available: 'Esse cadastro já está ligado a uma conta.', attest_required: 'Marque a confirmação para enviar o encaminhamento.',
    already_pending: 'Já existe um encaminhamento esperando resposta.', already_transferred: 'Esse paciente já foi transferido.', same_professional: 'Esse CRP é o seu.',
    empty_entry: 'Escolha o humor ou escreva algo para salvar.', invalid_date: 'Essa data não é válida.', rate_limited: 'Muitas tentativas. Espere um pouco.',
    cpf_invalid: 'Confira o CPF.', document_invalid: 'Confira o CPF ou CNPJ.', social_name_invalid: 'O nome social precisa ter de 2 a 120 letras.', price_invalid: 'Confira o valor.',
    minutes_invalid: 'A duração deve ficar entre 5 e 600 minutos.', date_invalid: 'Essa data não é válida.', image_invalid: 'Use uma imagem PNG ou JPEG pequena.',
    field_too_long: 'Um dos textos ficou grande demais. Reduza e tente de novo.', status_invalid: 'Essa situação não existe.', file_too_large: 'O arquivo passa de 5 MB. Reduza ou comprima e tente de novo.', too_large: 'A ficha ficou grande demais. Reduza os textos.',
    photo_invalid: 'Essa imagem não deu certo. Tente outra foto.', photo_too_big: 'A foto ficou grande demais. Tente outra.', cpf_invalid: 'Confira o CPF.',
    note_empty: 'Escreva ao menos um dos campos da evolução.', appointment_invalid: 'Essa sessão não é deste paciente. Escolha outra.', mood_invalid: 'O humor vai de 1 a 5.', origin_invalid: 'Origem do texto inválida.', invalid_kind: 'Esse tipo de documento ainda não está liberado.',
    modality_invalid: 'Escolha uma modalidade válida.', frequency_invalid: 'Escolha uma frequência válida.', care_type_invalid: 'Escolha um tipo de atendimento válido.', payer_invalid: 'Escolha quem paga.',
    name_required: 'Digite o nome da pessoa.', waitlist_full: 'A lista de espera chegou a 200 pessoas. Tire alguém para incluir outra.',
    amount_invalid: 'Confira o valor. Ele precisa ser maior que zero.', sessions_invalid: 'Confira o número de sessões pagas.', method_invalid: 'Escolha uma forma de pagamento válida.',
    already_paid: 'Essa sessão já está paga.', price_missing: 'Essa sessão está sem valor. Coloque o valor na consulta ou na ficha do paciente.',
    paid_by_package: 'Essa sessão está paga por um pagamento avulso. Mude ou apague esse pagamento em Financeiro.',
    payment_has_receipt: 'Esse pagamento tem recibo. Cancele o recibo antes de mudar o valor, a data ou apagar.', receipt_exists: 'Esse pagamento já tem recibo.',
    payer_required: 'Informe quem pagou.', already_canceled: 'Esse recibo já está cancelado.', not_canceled: 'Esse recibo não está cancelado.',
    range_invalid: 'Esse período não é válido.', category_invalid: 'Escolha a categoria da despesa.', description_required: 'Descreva a despesa.',
    med_name_required: 'Digite o nome do medicamento.', plan_title_required: 'Dê um nome ao plano.', plan_items_required: 'O plano precisa de ao menos uma tarefa.', items_invalid: 'Confira as tarefas do plano.',
    answers_invalid: 'Responda todas as perguntas da escala.', doc_type_invalid: 'Esse tipo de documento não existe.', field_required: 'Preencha os campos obrigatórios.', time_invalid: 'Confira o horário.',
    file_invalid: 'Não foi possível ler esse arquivo. Tente outro.', file_type_invalid: 'Use uma foto (JPEG, PNG ou WebP) ou um PDF.',
    storage_full: 'O espaço de anexos acabou (200 MB). Apague anexos antigos.', limit_reached: 'Você chegou ao limite desse tipo de registro neste paciente.'
  };
  function errorText(e, fallback) {
    var m = String((e && e.message) || '') + ' ' + String((e && e.code) || '');
    var keys = Object.keys(ERRORS);
    for (var i = 0; i < keys.length; i++) if (m.indexOf(keys[i]) >= 0) return ERRORS[keys[i]];
    if (/failed to fetch|network|load failed/i.test(m)) return 'Sem conexão. Verifique a internet e tente de novo.';
    if (/42501|row-level|security/i.test(m)) return 'Essa ação não está liberada para a sua conta.';
    return fallback || 'Não deu certo agora. Tente de novo.';
  }

  /* ---------------------------------------------------------------- escolher horário (14/12)
     No celular o relógio do Android às vezes não devolvia o horário escolhido. Agora todo campo de horário abre esta janela,
     com hora, minuto e o botão Salvar. No computador o campo continua normal (dá para digitar). */
  function pad2(n) { return (n < 10 ? '0' : '') + n; }
  /* Roda de rolagem (hora ou minuto), como no despertador do celular (25/12). */
  function wheel(values, cur, label) {
    /* rolagem sem fim: a lista se repete e, quando para, volta para a cópia do meio sem o olho perceber */
    var ROW = 44, N = values.length, COPIES = 7, MID = 3;
    var pos = MID * N + Math.max(0, values.indexOf(cur));
    var col = h('div', { class: 'tw-col', tabindex: '0', role: 'spinbutton', 'aria-label': label, 'aria-valuemin': String(values[0]), 'aria-valuemax': String(values[N - 1]) });
    var items = [];
    for (var c = 0; c < COPIES; c++) values.forEach(function (v, i) {
      var k = c * N + i;
      var it = h('div', { class: 'tw-it', 'aria-hidden': 'true', onclick: function () { go(k, true); } }, pad2(v));
      items.push(it); col.appendChild(it);
    });
    var t = null, onIt = null;
    function val() { return values[((pos % N) + N) % N]; }
    function mark() {
      if (onIt) onIt.classList.remove('on');
      onIt = items[pos]; if (onIt) onIt.classList.add('on');
      col.setAttribute('aria-valuenow', String(val())); col.setAttribute('aria-valuetext', pad2(val()));
    }
    function recenter() {
      var r = ((pos % N) + N) % N, np = MID * N + r;
      if (np !== pos) { pos = np; col.scrollTop = pos * ROW; mark(); }
    }
    function go(k, smooth) {
      pos = Math.max(0, Math.min(COPIES * N - 1, k)); mark();
      try { col.scrollTo({ top: pos * ROW, behavior: smooth ? 'smooth' : 'auto' }); } catch (e) { col.scrollTop = pos * ROW; }
    }
    col.addEventListener('scroll', function () {
      var k = Math.round(col.scrollTop / ROW);
      if (k !== pos && k >= 0 && k < COPIES * N) { pos = k; mark(); }
      clearTimeout(t);
      t = setTimeout(function () {
        if (Math.abs(col.scrollTop - pos * ROW) > 1) { go(pos, true); return; }
        recenter();
      }, 160);
    }, { passive: true });
    col.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowUp') { ev.preventDefault(); clearTimeout(t); recenter(); go(pos - 1, false); }
      else if (ev.key === 'ArrowDown') { ev.preventDefault(); clearTimeout(t); recenter(); go(pos + 1, false); }
    });
    mark();
    var tries = 0;
    (function place() { if (col.offsetHeight) { col.scrollTop = pos * ROW; return; } if (++tries < 40) setTimeout(place, 25); })();
    var box = h('div', { class: 'tw' }, h('span', { class: 'lbl' }, label), h('div', { class: 'tw-win' }, col));
    return { el: box, col: col, get: val };
  }
  function timeSheet(input) {
    var cur = /^\d{2}:\d{2}/.test(input.value) ? input.value.slice(0, 5) : '';
    var hh = cur ? +cur.slice(0, 2) : 9, mm = cur ? +cur.slice(3, 5) : 0;
    var lbl = (input.id && document.querySelector('label[for="' + input.id + '"]')) || null;
    var title = (lbl ? lbl.childNodes[0] && lbl.childNodes[0].textContent : '') || input.getAttribute('aria-label') || 'Horário';
    var mins = []; for (var m = 0; m < 60; m += 5) mins.push(m);
    if (mins.indexOf(mm) < 0) { mins.push(mm); mins.sort(function (a, b) { return a - b; }); }
    var hrs = []; for (var i = 0; i < 24; i++) hrs.push(i);
    var hourW = wheel(hrs, hh, 'Hora'), minW = wheel(mins, mm, 'Minuto');
    var s;
    function put(v) {
      input.value = v;
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
      s.close('done');
    }
    var save = UI.button('Salvar', { onclick: function () { put(pad2(hourW.get()) + ':' + pad2(minW.get())); } });
    var clearBtn = !input.required && cur ? UI.button('Limpar', { variant: 'ghost', onclick: function () { put(''); } }) : null;
    s = sheet({ title: title, small: true, content: [
      h('div', { class: 'time-pick' }, hourW.el, h('b', { class: 'time-sep', 'aria-hidden': 'true' }, ':'), minW.el),
      h('div', { class: 'dialog-actions' }, save, clearBtn)], focus: hourW.col });
  }
  var coarse = false;
  try { coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches; } catch (e) { /* ignore */ }
  function isTime(t) { return t && t.tagName === 'INPUT' && t.type === 'time' && !t.disabled; }
  if (coarse) {
    /* antes do relógio do sistema abrir: trava o campo e abre a nossa janela no toque */
    document.addEventListener('pointerdown', function (ev) { if (isTime(ev.target)) ev.target.readOnly = true; }, true);
    document.addEventListener('focusin', function (ev) { if (isTime(ev.target)) ev.target.readOnly = true; }, true);
    document.addEventListener('click', function (ev) { if (!isTime(ev.target)) return; ev.preventDefault(); timeSheet(ev.target); }, true);
  }

  /* Avaliação da sessão com estrelas e tags (15/12). online: só aparece em consulta online. */
  /* Avaliacao (25/12): os mesmos 6 nomes nos dois lados; o lado de melhoria tem chaves proprias para a contagem. */
  var REVIEW_TAGS = {
    good: [['acolhimento', 'Acolhimento'], ['pontualidade', 'Pontualidade'], ['escuta', 'Escuta'], ['clareza', 'Orientações claras'],
      ['internet', 'Conexão de internet', 'online'], ['audio_video', 'Qualidade de áudio e vídeo', 'online']],
    bad: [['falta_acolhimento', 'Acolhimento'], ['atraso', 'Pontualidade'], ['falta_escuta', 'Escuta'], ['orientacoes_confusas', 'Orientações claras'],
      ['conexao_instavel', 'Conexão de internet', 'online'], ['problema_audio_video', 'Qualidade de áudio e vídeo', 'online']]
  };
  var REVIEW_TAG_OLD = { ritmo: 'Ritmo', espaco_fala: 'Espaço de fala', conexao: 'Conexão' };   /* sairam da lista; avaliacoes antigas ainda mostram o nome */
  function reviewTagName(k) { var all = REVIEW_TAGS.good.concat(REVIEW_TAGS.bad); for (var i = 0; i < all.length; i++) if (all[i][0] === k) return all[i][1]; return REVIEW_TAG_OLD[k] || k; }

  Object.assign(UI, { REVIEW_TAGS: REVIEW_TAGS, reviewTagName: reviewTagName, timeSheet: timeSheet, sheet: sheet, confirmBox: confirmBox, stars: stars, clear: clear, formatPhone: formatPhone, phoneOk: phoneOk, phoneField: phoneField, micButton: micButton, appendSpoken: appendSpoken, voiceSupported: voiceSupported, cpfField: cpfField, cpfOk: cpfOk, cpfDigits: cpfDigits, formatCpf: formatCpf, waNumber: waNumber, waLink: waLink, copyText: copyText,
    tabs: tabs, empty: empty, pageHead: pageHead, loading: loading, errorText: errorText, digits: digits,
    dt: { parts: parts, dayOf: dayOf, hmOf: hmOf, today: todaySP, addDays: addDays, dow: dowOf, at: atSP, dayLabel: dayLabel, whenLabel: whenLabel, monthName: monthName, ageOn: ageOn, MONTHS: MONTHS, MON3: MON3, WEEK: WEEK, WEEK3: WEEK3 },
    money: money });
})();
