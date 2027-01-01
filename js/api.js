/* Camada de API do portal. As telas so falam com window.API. Aqui ela usa o Supabase de verdade;
   sem configuracao (supabaseUrl vazio) cai no modo demonstracao (api-demo.js). */
(function () {
  'use strict';
  var cfg = window.PSI_CONFIG || {};
  if (!cfg.supabaseUrl || !cfg.supabaseAnonKey || !window.supabase) { window.API = window.API_DEMO; return; }

  /* "Manter conectado": escolha guardada no aparelho. Sem manter, a sessao fica so na aba (some ao fechar). */
  var KEEP = 'psi_keep';
  /* No app do celular a sessao sempre fica guardada (nao ha "Manter conectado"): senao fechar o app pediria senha e 2FA de novo. */
  function keep() { if (window.Android) return true; try { return localStorage.getItem(KEEP) !== '0'; } catch (e) { return true; } }
  var storage = {
    getItem: function (k) { try { return (keep() ? localStorage : sessionStorage).getItem(k); } catch (e) { return null; } },
    setItem: function (k, v) { try { (keep() ? localStorage : sessionStorage).setItem(k, v); } catch (e) { /* ignore */ } },
    removeItem: function (k) { try { localStorage.removeItem(k); sessionStorage.removeItem(k); } catch (e) { /* ignore */ } }
  };

  var sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce', storage: storage }
  });

  /* ---------------------------------------------------------------- leitura instantanea (25/12)
     Consultas que so leem (agenda, listas, financeiro...) ficam guardadas na memoria: ao voltar a uma tela, ela abre na hora com o
     que ja tinha e o app confere no servidor por tras. Se mudou, a tela se atualiza sozinha (App.softRefresh). Qualquer gravacao
     (toda chamada que nao esta na lista) apaga tudo, para nunca mostrar dado velho depois de uma mudanca. Dados clinicos com
     registro de acesso (ficha, diario compartilhado, transcricao, anexos) nao entram. */
  var READ_RPC = ['pro_agenda', 'pro_patient_list', 'pro_patients_overview', 'pro_finance_summary', 'pro_finance_report', 'pro_payments_list',
    'pro_pending_list', 'pro_expenses_list', 'pro_receipts_list', 'pro_reviews', 'pro_settings_get', 'pro_health_report', 'pro_link_requests',
    'pro_linked_patients', 'pro_patient_finance', 'pro_patient_sessions', 'pro_birthdays', 'pro_waitlist_list', 'pro_transfers',
    'pro_payment_claims', 'pro_workload', 'pro_free_slots', 'agenda_get', 'my_appointments', 'my_psychologists', 'my_mood_days',
    'get_my_progress', 'get_my_achievements', 'my_notification_prefs', 'my_link_requests', 'my_sharing', 'my_invite_link', 'booking_info',
    'available_slots', 'my_wa_reminders', 'my_wa_optin', 'my_auto_summary', 'pro_pix_get', 'pro_patient_wa'];
  var rpcCache = {}, rawRpc = sb.rpc ? sb.rpc.bind(sb) : null, rawFrom = sb.from.bind(sb);
  var FRESH = 15000, CACHE_KEEP = 10 * 60000;
  function cacheClear() { rpcCache = {}; }
  function sameData(a, b) { try { return JSON.stringify(a) === JSON.stringify(b); } catch (e) { return false; } }
  /* leituras que mudam a toda hora ou que so o app usa por dentro: nao guardam e tambem nao apagam o que esta guardado */
  var NEUTRAL_RPC = ['my_notifications', 'announcements_pending', 'app_version', 'my_auth_policy', 'my_wa_mfa', 'recording_status',
    'invite_info', 'signup_taken', 'pro_ficha_get', 'pro_shared_entries', 'pro_patient_report', 'transcript_get', 'transcripts_list',
    'pro_attachment_get', 'pro_contact_get', 'pro_doc_list', 'photos_get', 'photos_for_records', 'pro_payment_context', 'pro_payment_proof',
    'pro_receipt_get', 'pro_find_colleague', 'admin_list_pending', 'admin_list_tickets', 'admin_team', 'admin_plan_counts',
    'admin_mfa_adoption', 'admin_workload_limits', 'admin_announcements', 'draft_feedback_pending', 'my_auto_summary_get'];
  sb.rpc = function (name, args, opts) {
    if (NEUTRAL_RPC.indexOf(name) >= 0) return rawRpc(name, args, opts);
    if (READ_RPC.indexOf(name) < 0) { cacheClear(); return rawRpc(name, args, opts); }
    var key = name + ':' + JSON.stringify(args || {}), hit = rpcCache[key], now = Date.now();
    function fetchNow() {
      var p = Promise.resolve(rawRpc(name, args, opts)).then(function (res) {
        if (!res.error) {
          var prev = rpcCache[key];
          rpcCache[key] = { at: Date.now(), res: res };
          if (prev && prev.res && !sameData(prev.res.data, res.data) && window.App && App.softRefresh) App.softRefresh();
        } else delete rpcCache[key];
        return res;
      });
      if (!hit) rpcCache[key] = { at: now, pending: p };
      return p;
    }
    if (hit && hit.pending) return hit.pending;
    if (hit && hit.res && now - hit.at < CACHE_KEEP) {
      if (now - hit.at > FRESH) fetchNow();   /* confere por tras */
      return Promise.resolve(hit.res);
    }
    hit = null;
    return fetchNow();
  };
  /* tabela: so gravar (insert, update, upsert, delete) apaga o guardado; ler nao */
  sb.from = function () {
    var q = rawFrom.apply(null, arguments);
    ['insert', 'update', 'upsert', 'delete'].forEach(function (m) {
      var f = q[m];
      if (typeof f === 'function') q[m] = function () { cacheClear(); return f.apply(q, arguments); };
    });
    return q;
  };

  function wrap(e) { var x = new Error(e && e.message ? e.message : 'erro'); x.code = (e && (e.code || e.status)) ? String(e.code || e.status) : 'unknown'; return x; }
  function ok(res) { if (res.error) throw wrap(res.error); return res.data; }
  /* Sem fragmento (#): o Supabase acrescenta ?code=... e o proprio cliente troca por sessao. O app decide a tela pelo evento. */
  function redirect() { return /^https?:$/.test(location.protocol) ? location.origin + location.pathname : (cfg.portalUrl || ''); }
  /* Dentro do app Android (a pagina roda em file://) o link do e-mail abre no navegador do celular. Para o que precisa de sessao
     (redefinir senha, Google, Microsoft) o link volta para o app por senso://auth, onde esta o codigo guardado no pedido. */
  function inApp() { return !/^https?:$/.test(location.protocol) && !!window.Android; }
  function authBack() { return inApp() ? 'senso://auth' : redirect(); }
  /* Entrar com Google ou Microsoft: antes de sair da pagina guardamos na aba o que precisa sobreviver ao redirecionamento
     (tipo de conta escolhido, volta para a Conta, hora). So vale por 10 minutos e e lido uma vez. */
  var RET = 'psi_oauth', ROLE = 'psi_role';
  function ses() { try { return window.sessionStorage; } catch (e) { return null; } }
  function roleHint() { var s = ses(), v = null; try { v = s && s.getItem(ROLE); } catch (e) { /* ignore */ } return v === 'professional' || v === 'patient' ? v : null; }
  var listeners = [];
  sb.auth.onAuthStateChange(function (event) { listeners.forEach(function (f) { try { f(event); } catch (e) { /* ignore */ } }); });

  var DIARY_COLS = 'id, entry_date, entry_time, mood, energy, anxiety, tags, body, updated_at';

  window.API = {
    cacheClear: function () { cacheClear(); },
    mode: 'live',
    session: function () { return sb.auth.getSession().then(function (r) { return r.data && r.data.session ? { email: r.data.session.user.email } : null; }); },
    onAuth: function (cb) { listeners.push(cb); },

    signUp: function (role, d) {
      var meta = { role: role, full_name: d.fullName, doc_version: cfg.docVersion, accept_terms: true, accept_privacy: true };
      if (d.phone) meta.phone = d.phone;
      if (d.cpf) meta.cpf = String(d.cpf).replace(/\D/g, '');
      if (role === 'professional') { meta.crp_region = d.crpRegion; meta.crp_number = d.crpNumber; meta.accept_dpa = true; }
      else {
        meta.birth_date = d.birthDate; meta.accept_health_data = true;
        if (d.guardianName) meta.guardian_name = d.guardianName;
        if (d.guardianPhone) meta.guardian_phone = d.guardianPhone;
        if (d.inviteCode) { meta.invite_code = d.inviteCode; meta.accept_link = !!d.acceptLink; }
      }
      return sb.auth.signUp({ email: d.email.trim(), password: d.password, options: { data: meta, emailRedirectTo: redirect() } })
        .then(function (r) {
          if (r.error) throw wrap(r.error);
          /* E-mail ja cadastrado: o Supabase devolve um usuario sem identidades e nao manda e-mail. */
          var u = r.data && r.data.user;
          if (u && Array.isArray(u.identities) && !u.identities.length) { var e = new Error('email_taken'); e.code = 'email_taken'; throw e; }
          return { needsConfirmation: !(r.data && r.data.session) };
        });
    },
    /* Antes de criar a conta: o e-mail ou o celular ja estao em uso? */
    signupTaken: function (email, phone, cpf) {
      return sb.rpc('signup_taken', { p_email: String(email || '').trim(), p_phone: String(phone || ''), p_cpf: String(cpf || '') })
        .then(function (r) { if (r.error) throw wrap(r.error); return r.data || {}; });
    },
    resendConfirmation: function (email) { return sb.auth.resend({ type: 'signup', email: email.trim(), options: { emailRedirectTo: redirect() } }).then(ok); },
    signIn: function (email, password, keepSession) {
      try { localStorage.setItem(KEEP, keepSession ? '1' : '0'); } catch (e) { /* ignore */ }
      return sb.auth.signInWithPassword({ email: email.trim(), password: password }).then(ok).then(function () { return true; });
    },
    /* Entrar (ou criar conta) com Google ou Microsoft. A pagina sai para o provedor e volta com a sessao; por isso a promessa
       so resolve se o redirecionamento falhar antes. "back" pede para voltar a uma tela (Conta ou Equipe) depois de confirmar a identidade de novo. */
    oauth: function (provider, o) {
      o = o || {};
      var p = provider === 'azure' ? 'azure' : 'google';
      try { localStorage.setItem(KEEP, o.keep === false ? '0' : '1'); } catch (e) { /* ignore */ }
      var s = ses();
      try {
        if (s) {
          s.setItem(RET, JSON.stringify({ t: Date.now(), back: o.back === 'conta' || o.back === 'equipe' ? o.back : null }));
          if (o.role === 'professional' || o.role === 'patient') s.setItem(ROLE, o.role); else if (!o.back) s.removeItem(ROLE);
        }
      } catch (e) { /* ignore */ }
      var opts = { redirectTo: authBack(), queryParams: { prompt: 'select_account' } };
      if (p === 'azure') opts.scopes = 'email';
      if (inApp()) opts.skipBrowserRedirect = true;     /* no app quem abre o provedor e o navegador do celular */
      return sb.auth.signInWithOAuth({ provider: p, options: opts }).then(ok).then(function (d) {
        if (inApp() && d && d.url) { window.__oauthPending = true; window.Android.openUrl(d.url); }
        return new Promise(function () { /* a pagina esta saindo */ });
      });
    },
    /* Voltou ao app por senso://auth?code=... (redefinir senha, Google ou Microsoft): troca o codigo pela sessao. */
    completeAuthUrl: function (url) {
      window.__oauthPending = false;
      var q = String(url || '').split('#')[0].split('?')[1] || '';
      var m = /(?:^|&)code=([^&]+)/.exec(q);
      if (!m) return Promise.resolve(false);
      var code = ''; try { code = decodeURIComponent(m[1]); } catch (e) { return Promise.resolve(false); }
      return sb.auth.exchangeCodeForSession(code).then(function (r) { return !r.error; }).catch(function () { return false; });
    },
    /* Voltou do provedor? Devolve { back } uma unica vez (ou null). */
    takeOauthReturn: function () {
      var s = ses(), v = null;
      try { v = s && s.getItem(RET); if (s) s.removeItem(RET); } catch (e) { return null; }
      try { v = v ? JSON.parse(v) : null; } catch (e) { return null; }
      return v && typeof v.t === 'number' && Date.now() - v.t < 600000 ? { back: v.back === 'conta' || v.back === 'equipe' ? v.back : null } : null;
    },
    /* Como a pessoa entra: e-mail, se tem senha, quais provedores e o nome que o provedor informou (para preencher o cadastro). */
    account: function () {
      return sb.auth.getUser().then(ok).then(function (d) {
        var u = d.user || {}, ids = u.identities || [], md = u.user_metadata || {};
        return {
          email: u.email || '',
          hasPassword: ids.some(function (i) { return i.provider === 'email'; }) || !ids.length,
          providers: ids.map(function (i) { return i.provider; }).filter(function (x) { return x === 'google' || x === 'azure'; }),
          name: String(md.full_name || md.name || '').slice(0, 120),
          confirmedAt: u.email_confirmed_at || null,
          roleHint: roleHint()
        };
      });
    },
    signOut: function () { var s = ses(); try { if (s) { s.removeItem(ROLE); s.removeItem(RET); } } catch (e) { /* ignore */ } return sb.auth.signOut().then(function () { return true; }); },
    signOutOthers: function () { return sb.auth.signOut({ scope: 'others' }).then(ok).then(function () { return true; }); },
    /* Recuperar o bloqueio do app pelo e-mail (08/12): manda um codigo de 6 digitos ao e-mail da conta e confere. Nao cria conta nova. */
    lockMailSend: function () {
      return sb.auth.getUser().then(ok).then(function (d) {
        var email = d && d.user && d.user.email;
        if (!email) throw new Error('not_allowed');
        return sb.auth.signInWithOtp({ email: email, options: { shouldCreateUser: false } }).then(ok).then(function () { return email; });
      });
    },
    lockMailVerify: function (code) {
      return sb.auth.getUser().then(ok).then(function (d) {
        return sb.auth.verifyOtp({ email: d.user.email, token: String(code || '').replace(/\D/g, ''), type: 'email' }).then(ok).then(function () { return true; });
      });
    },
    keepsSession: function () { return keep(); },
    /* Confirmou a identidade ha pouco? Le a data do ultimo login (senha ou codigo) que o Supabase grava no token (amr).
       O banco confere de novo; aqui serve so para nao pedir a senha sem necessidade. */
    authFresh: function (minutes) {
      return sb.auth.getSession().then(function (r) {
        var s = r.data && r.data.session, p = null;
        try { p = JSON.parse(decodeURIComponent(escape(atob(s.access_token.split('.')[1].replace(/-/g, '+').replace(/_/g, '/'))))); } catch (e) { return false; }
        var t = 0;
        (Array.isArray(p.amr) ? p.amr : []).forEach(function (a) { if (a && typeof a.timestamp === 'number' && a.timestamp > t) t = a.timestamp; });
        return t > Date.now() / 1000 - (minutes || 10) * 60 + 20;
      }).catch(function () { return false; });
    },
    /* Confirma a identidade de novo: senha e, para quem tem autenticador, o codigo de 6 digitos. */
    reauth: function (password, code) {
      return sb.auth.getUser().then(ok).then(function (d) {
        return sb.auth.signInWithPassword({ email: d.user.email, password: password });
      }).then(ok).then(function () {
        if (!code) return true;
        return sb.auth.mfa.listFactors().then(ok).then(function (l) {
          var f = (l.totp || []).filter(function (x) { return x.status === 'verified'; })[0];
          return f ? window.API.mfa.verify(f.id, code) : true;
        });
      }).then(function () { return true; });
    },
    resetPassword: function (email) { return sb.auth.resetPasswordForEmail(email.trim(), { redirectTo: authBack() }).then(ok).then(function () { return true; }); },
    updatePassword: function (pw) { return sb.auth.updateUser({ password: pw }).then(ok).then(function () { return true; }); },
    /* Trocar o e-mail: o Supabase manda um link de confirmacao para o endereco novo (e para o antigo, se a opcao estiver ligada).
       O e-mail so muda de verdade quando a pessoa clica no link. */
    updateEmail: function (email) { return sb.auth.updateUser({ email: email.trim() }, { emailRedirectTo: redirect() }).then(ok).then(function () { return true; }); },
    /* Dados da propria conta: nome, celular, nascimento e responsavel (so o que vier preenchido muda). O banco confere:
       paciente nao deixa o nascimento em branco e, sendo menor de 18 anos, precisa do responsavel. */
    updateProfile: function (d) {
      var row = {};
      if (d.fullName != null) row.full_name = d.fullName;
      if (d.phone !== undefined) row.phone = d.phone ? d.phone : null;
      if (d.birthDate) row.birth_date = d.birthDate;
      if (d.guardianName !== undefined) row.guardian_name = d.guardianName ? d.guardianName : null;
      if (d.guardianPhone !== undefined) row.guardian_phone = d.guardianPhone ? d.guardianPhone : null;
      return sb.auth.getUser().then(ok).then(function (r) {
        return sb.from('profiles').update(row).eq('id', r.user.id).select('id').single();
      }).then(ok).then(function () { return true; });
    },

    me: function () {
      return sb.auth.getUser().then(function (u) {
        if (!u.data || !u.data.user) return null;
        return Promise.all([
          sb.from('profiles').select('id, role, full_name, email, phone, birth_date, guardian_name, guardian_phone').eq('id', u.data.user.id).maybeSingle(),
          sb.from('professionals').select('crp_region, crp_number, verification, plan').eq('id', u.data.user.id).maybeSingle().then(function (x) {
            /* Banco ainda sem a migracao dos planos (a coluna "plan" nao existe): le sem ela, para o login do psicologo nao quebrar. */
            return x.error ? sb.from('professionals').select('crp_region, crp_number, verification').eq('id', u.data.user.id).maybeSingle() : x;
          })
        ]).then(function (r) {
          if (r[0].error) throw wrap(r[0].error);
          if (!r[0].data) return null;
          /* Dados de psicólogo (CRP, recibos, consultório) só existem para quem está no papel de psicólogo. Na equipe, no modo de teste
             "Paciente", a conta continua com o cadastro de psicólogo no banco, mas a tela tem que ser a do paciente de verdade. */
          return { profile: r[0].data, professional: r[0].data.role === 'professional' ? (r[1].data || null) : null };
        });
      });
    },

    /* Situacao da conta para decidir a tela: cadastro completo, tipo, equipe, 2 fatores exigido e cadastrado (vem do banco). */
    policy: function () { return sb.rpc('my_auth_policy').then(ok); },
    /* última versão do APK (aviso de atualização). Vem do servidor porque o app só fala com ele. */
    appVersion: function () { return sb.rpc('app_version').then(ok); },
    /* Codigo pelo WhatsApp ligado no servidor? (chave "wa_codigo" no aviso de versao; fica desligado ate a Meta aprovar o modelo) */
    waOtpOn: function () { return sb.rpc('app_version').then(function (r) { return !!(r.data && r.data.wa_codigo === true); }, function () { return false; }); },
    /* Completa o cadastro de quem entrou com Google ou Microsoft. As mesmas regras do cadastro por e-mail valem no banco. */
    completeSignup: function (role, d) {
      var data = { role: role, full_name: d.fullName, doc_version: cfg.docVersion, accept_terms: true, accept_privacy: true };
      if (d.phone) data.phone = d.phone;
      if (d.cpf) data.cpf = String(d.cpf).replace(/\D/g, '');
      if (role === 'professional') { data.crp_region = d.crpRegion; data.crp_number = d.crpNumber; data.accept_dpa = true; }
      else {
        data.birth_date = d.birthDate; data.accept_health_data = true;
        if (d.guardianName) data.guardian_name = d.guardianName;
        if (d.guardianPhone) data.guardian_phone = d.guardianPhone;
        if (d.inviteCode) { data.invite_code = d.inviteCode; data.accept_link = !!d.acceptLink; }
      }
      return sb.rpc('complete_signup', { p_data: data }).then(ok).then(function () {
        var s = ses(); try { if (s) s.removeItem(ROLE); } catch (e) { /* ignore */ }
        return true;
      });
    },

    /* Codigos pelo WhatsApp (funcao wa-otp): confirmar a conta sem login; ligar e usar a segunda etapa com login. */
    waOtp: (function () {
      function call(body) {
        return sb.functions.invoke('wa-otp', { body: body }).then(function (r) {
          if (!r.error) { if (r.data && r.data.error && !r.data.ok) { var e = new Error(r.data.error); e.code = r.data.error; throw e; } return r.data || {}; }
          var ctx = r.error.context;
          var read = ctx && typeof ctx.json === 'function' ? ctx.json().then(function (b) { return (b && b.error) || 'internal'; }, function () { return 'internal'; }) : Promise.resolve('network');
          return read.then(function (code) { var e = new Error(code); e.code = code; throw e; });
        });
      }
      return {
        confirmSend: function (email) { return call({ action: 'confirm_send', email: String(email || '').trim() }); },
        confirmVerify: function (email, code) { return call({ action: 'confirm_verify', email: String(email || '').trim(), code: String(code || '') }); },
        send: function (purpose) { return call({ action: 'send', purpose: purpose }); },
        verify: function (purpose, code) { return call({ action: 'verify', purpose: purpose, code: String(code || '') }); },
        disable: function () { return sb.rpc('wa_mfa_disable').then(ok); }
      };
    })(),

    mfa: {
      /* Segunda etapa: app autenticador (Supabase, aal2) ou WhatsApp (15/12: sessao conferida pelo codigo, my_wa_mfa). */
      status: function () {
        return Promise.all([sb.auth.mfa.listFactors(), sb.auth.mfa.getAuthenticatorAssuranceLevel(),
          sb.rpc('my_wa_mfa').then(function (r) { return r.error ? {} : (r.data || {}); }, function () { return {}; })]).then(function (r) {
          var f = (r[0].data && r[0].data.totp || []).filter(function (x) { return x.status === 'verified'; })[0];
          var aal = r[1].data || {}, w = r[2] || {};
          return { enrolled: !!f || !!w.enabled, verified: aal.currentLevel === 'aal2' || !!w.session_ok, factorId: f ? f.id : null,
            totp: !!f, wa: !!w.enabled, waEnd: w.phone_end || '', hasPhone: !!w.has_phone };
        });
      },
      enroll: function () {
        /* remove tentativas antigas nao verificadas para nao acumular */
        return sb.auth.mfa.listFactors().then(function (l) {
          var old = (l.data && l.data.all || []).filter(function (x) { return x.status !== 'verified'; });
          return Promise.all(old.map(function (x) { return sb.auth.mfa.unenroll({ factorId: x.id }); }));
        }).then(function () { return sb.auth.mfa.enroll({ factorType: 'totp', friendlyName: 'Aplicativo autenticador' }); })
          .then(ok).then(function (d) { return { factorId: d.id, qrUrl: d.totp.qr_code, secret: d.totp.secret.replace(/(.{4})/g, '$1 ').trim() }; });
      },
      verify: function (factorId, code) {
        return sb.auth.mfa.challenge({ factorId: factorId }).then(ok).then(function (c) {
          return sb.auth.mfa.verify({ factorId: factorId, challengeId: c.id, code: String(code).replace(/\s/g, '') });
        }).then(ok).then(function () { return true; });
      },
      /* Desativa o autenticador (so no modo recomendado; o Supabase exige o segundo fator ativo para remover) */
      unenroll: function (factorId) {
        return sb.auth.mfa.unenroll({ factorId: factorId }).then(ok).then(function () { return sb.auth.refreshSession(); }).then(function () { return true; });
      }
    },

    /* Equipe (so contas de admin; o banco exige 2 fatores em toda funcao admin_*) */
    /* Avisos da equipe que eu ainda nao vi (servidor decide o publico). */
    notices: {
      pending: function () { return sb.rpc('announcements_pending').then(ok).then(function (d) { return Array.isArray(d) ? d : []; }); },
      seen: function (id) { return sb.rpc('announcement_seen', { p_id: id }).then(ok); }
    },
    admin: {
      notices: function () { return sb.rpc('admin_announcements').then(ok).then(function (d) { return Array.isArray(d) ? d : []; }); },
      noticeSave: function (id, title, body, audience) { return sb.rpc('admin_announcement_save', { p_id: id || null, p_title: title, p_body: body, p_audience: audience }).then(ok); },
      noticeActive: function (id, on) { return sb.rpc('admin_announcement_active', { p_id: id, p_active: !!on }).then(ok); },
      noticeDelete: function (id) { return sb.rpc('admin_announcement_delete', { p_id: id }).then(ok); },
      /* status: 'pending', 'verified', 'suspended', 'rejected' ou 'all' (todas as situacoes). plan: 'free', 'pro', 'pro_ai' ou vazio (todos). */
      professionals: function (status, plan) {
        return sb.rpc('admin_list_pending', { p_status: status === 'all' ? null : (status || 'pending'), p_plan: plan || null }).then(ok);
      },
      /* Plano do psicologo (Free, Pro ou Pro AI). So a equipe troca; fica na auditoria. */
      setPlan: function (id, plan) { return sb.rpc('admin_set_plan', { p_professional: id, p_plan: plan }).then(ok); },
      planCounts: function () { return sb.rpc('admin_plan_counts').then(ok); },
      setVerification: function (id, status, note) {
        return sb.rpc('admin_set_verification', { p_professional: id, p_status: status, p_note: note || null }).then(ok).then(function () { return true; });
      },
      tickets: function (status) { return sb.rpc('admin_list_tickets', { p_status: status || 'open' }).then(ok); },
      setTicketStatus: function (id, status) { return sb.rpc('admin_set_ticket_status', { p_ticket: id, p_status: status }).then(ok).then(function () { return true; }); },
      /* Dois fatores dos psicologos: so numeros (quantos usam) e se a obrigatoriedade esta ligada */
      mfaAdoption: function () { return sb.rpc('admin_mfa_adoption').then(ok); },
      setMfaRequired: function (required) { return sb.rpc('admin_set_mfa_required', { p_required: !!required }).then(ok).then(function () { return true; }); },
      /* Limite de atendimentos -> { daily, weekly } (null = desligado). So o dono troca; 0 ou vazio desliga. */
      workloadLimits: function () { return sb.rpc('admin_workload_limits').then(ok); },
      setWorkloadLimits: function (daily, weekly) { return sb.rpc('admin_set_workload_limits', { p_daily: daily == null ? null : daily, p_weekly: weekly == null ? null : weekly }).then(ok); },
      /* Equipe -> { me: 'owner'|'moderator', max_moderators, members: [{ user_id, role, name, email, added_at, is_me }] }.
         Moderador ve so a si e o dono. */
      team: function () { return sb.rpc('admin_team').then(ok); },
      /* So o dono. e-mail de uma conta existente -> { ok, user_id, name } ou { ok: false, error: no_account|already_team|limit_reached } */
      addModerator: function (email) { return sb.rpc('admin_add_moderator', { p_email: email }).then(ok); },
      removeModerator: function (userId) { return sb.rpc('admin_remove_moderator', { p_user: userId }).then(ok).then(function () { return true; }); },
      /* So o dono. Desativar guarda tudo, bloqueia a entrada e esconde dos pacientes; reativar devolve a situacao de antes (texto). */
      deactivate: function (id, note) { return sb.rpc('admin_deactivate_professional', { p_professional: id, p_note: note || null }).then(ok).then(function () { return true; }); },
      reactivate: function (id) { return sb.rpc('admin_reactivate_professional', { p_professional: id }).then(ok); },
      /* So o dono, so conta desativada, com o e-mail da conta digitado para confirmar. Apaga de vez. */
      deleteProfessional: function (id, confirmEmail) { return sb.rpc('admin_delete_professional', { p_professional: id, p_confirm_email: confirmEmail }).then(ok).then(function () { return true; }); },
      /* Modo de teste da conta de equipe: 'admin', 'professional' ou 'patient'. O banco recusa quem nao e da equipe. */
      setMode: function (mode) { return sb.rpc('admin_set_mode', { p_mode: mode }).then(ok); }
    },

    hasConsent: function (kind) {
      return sb.from('consents').select('granted').eq('kind', kind).order('id', { ascending: false }).limit(1).maybeSingle().then(ok).then(function (d) { return !!(d && d.granted); });
    },
    setConsent: function (kind, granted) {
      return sb.from('consents').insert({ kind: kind, doc_version: cfg.docVersion, granted: granted }).then(ok).then(function () { return true; });
    },

    createSupportTicket: function (t) {
      return sb.rpc('create_support_ticket', { p_category: t.category, p_subject: t.subject, p_message: t.message, p_app_version: t.appVersion || null, p_platform: t.platform || null, p_diagnostics: t.diagnostics || null })
        .then(ok).then(function (id) { return { id: id }; });
    },

    /* gamificacao e diario do paciente (XP e nivel sao calculados so no servidor) */
    progress: function () { return sb.rpc('get_my_progress').then(ok); },
    /* conquistas: so os numeros da propria pessoa (os marcos ficam na tela) */
    achievements: function () { return sb.rpc('get_my_achievements').then(ok); },
    /* O texto do diario e cifrado no servidor: a leitura vem da visao diary_entries_read (decifrada, so para o dono),
       a gravacao vai na tabela (o banco cifra ao gravar e nunca guarda o texto em claro). */
    diary: {
      list: function () {
        return sb.from('diary_entries_read').select(DIARY_COLS).order('entry_date', { ascending: false }).order('entry_time', { ascending: false }).order('created_at', { ascending: false }).limit(300).then(ok);
      },
      get: function (id) { return sb.from('diary_entries_read').select(DIARY_COLS).eq('id', id).maybeSingle().then(ok); },
      /* Grava pelo banco (save_diary_entry): data, hora, humor, compartilhamento e XP ficam numa funcao so.
         e.entry_time: 'HH:MM' (vazio = agora; ao editar, vazio mantem a hora que ja estava).
         e.share: true compartilha com os psicologos vinculados; false nao; ausente segue o modo de cada psicologo.
         Devolve a anotacao e, em row.ask, os psicologos para quem o app deve perguntar se compartilha ([{ professional_id, name }]). */
      save: function (e) {
        return sb.rpc('save_diary_entry', { p_date: e.entry_date, p_time: e.entry_time || null, p_mood: e.mood == null ? null : e.mood, p_energy: e.energy == null ? null : e.energy,
          p_anxiety: e.anxiety == null ? null : e.anxiety, p_tags: e.tags || [], p_body: e.body || '', p_id: e.id || null, p_share: e.share == null ? null : !!e.share })
          .then(ok).then(function (r) {
            return sb.from('diary_entries_read').select(DIARY_COLS).eq('id', r.id).single().then(ok).then(function (row) { row.created = !!r.created; row.ask = r.ask || []; return row; });
          });
      },
      /* Humor de cada dia: a media dos periodos registrados (com um so, e o proprio humor). */
      moodDays: function (days) { return sb.rpc('my_mood_days', { p_days: days || 30 }).then(ok); },
      remove: function (id) { return sb.from('diary_entries').delete().eq('id', id).then(ok).then(function () { return true; }); }
    },

    /* Link unico do psicologo. info e aberta a todos (so nome e CRP); o resto exige conta. */
    invite: {
      info: function (code) { return sb.rpc('invite_info', { p_code: String(code || '') }).then(ok); },
      mine: function () { return sb.rpc('my_invite_link').then(ok); },
      regenerate: function () { return sb.rpc('regenerate_invite_link').then(ok); },
      setEnabled: function (on) { return sb.rpc('set_invite_enabled', { p_on: !!on }).then(ok); },
      /* Paciente que ja tem conta pede para ser paciente de quem mandou o link: devolve { ok, status?, name?, error? }.
         status: 'requested' (espera o psicologo aceitar), 'already_requested' ou 'linked' (os dois lados tinham pedido).
         Erros: patients_only, consent_required, invalid_code, already_linked. */
      use: function (code, accept) { return sb.rpc('use_invite_link', { p_code: String(code || ''), p_accept: !!accept }).then(ok); }
    },

    /* Foto de perfil (30/11): a propria; o psicologo ve as dos pacientes dele e o paciente, a do psicologo. */
    photos: {
      set: function (dataUrl) { return sb.rpc('photo_set', { p_photo: dataUrl || '' }).then(ok).then(function () { return true; }); },
      forUsers: function (ids) { return sb.rpc('photos_get', { p_ids: ids }).then(ok); },
      forRecords: function (ids) { return sb.rpc('photos_for_records', { p_records: ids }).then(ok); }
    },

    /* Paciente: com quem compartilha o diario. share liga ou desliga UMA anotacao; setAuto liga o "compartilhar as novas automaticamente". */
    sharing: {
      mine: function () { return sb.rpc('my_sharing').then(ok); },
      setAuto: function (professionalId, on) { return sb.rpc('set_diary_auto_share', { p_professional: professionalId, p_on: !!on }).then(ok).then(function () { return true; }); },
      /* mode: 'ask' (perguntar depois de cada registro), 'always' (compartilhar sempre) ou 'never' (nunca, sem perguntar) */
      setMode: function (professionalId, mode) { return sb.rpc('set_diary_share_mode', { p_professional: professionalId, p_mode: mode }).then(ok).then(function () { return true; }); },
      /* Resposta da pergunta que aparece depois de registrar. choice: 'yes' (compartilha este e os proximos), 'no' (agora nao, pergunta de novo) ou 'never' (nao compartilha nem pergunta mais). */
      answerPrompt: function (entryId, professionalIds, choice) { return sb.rpc('answer_share_prompt', { p_entry: entryId, p_professionals: professionalIds || [], p_choice: choice }).then(ok).then(function () { return true; }); },
      share: function (entryId, professionalId, shared) { return sb.rpc('share_entry', { p_entry: entryId, p_professional: professionalId, p_shared: !!shared }).then(ok).then(function () { return true; }); },
      entryShares: function () { return sb.from('diary_shares').select('entry_id, professional_id').limit(2000).then(ok); },
      unlink: function (professionalId) { return sb.rpc('unlink_professional', { p_professional: professionalId }).then(ok).then(function () { return true; }); }
    },

    /* Paciente: pedidos de vinculo em aberto. Os que o psicologo mandou (origin 'professional') ele aceita ou recusa; os que ele mesmo fez
       pelo link (origin 'patient') ficam esperando o psicologo, e da para cancelar (accept false). */
    linkRequests: {
      mine: function () { return sb.rpc('my_link_requests').then(ok); },
      answer: function (requestId, accept) { return sb.rpc('answer_link_request', { p_request: requestId, p_accept: !!accept }).then(ok); }
    },

    /* psicologo: acompanhamento, pacientes (com ou sem conta), relatorio, aniversarios, avaliacoes e WhatsApp. O banco confere tudo de novo. */
    pro: {
      overview: function (days) { return sb.rpc('pro_patients_overview', { p_days: days || 30 }).then(ok); },
      sharedEntries: function (recordId, days) { return sb.rpc('pro_shared_entries', { p_record: recordId, p_days: days || 90 }).then(ok); },
      linkedPatients: function () { return sb.rpc('pro_linked_patients').then(ok); },
      unlinkPatient: function (recordId) { return sb.rpc('unlink_patient', { p_record: recordId }).then(ok).then(function () { return true; }); },
      patients: function () { return sb.rpc('pro_patient_list').then(ok); },
      /* Pedidos de vinculo em aberto: os que chegaram pelo link (origin 'patient', para aceitar ou recusar) e os que voce mandou pelo celular (origin 'professional'). */
      linkRequests: function () { return sb.rpc('pro_link_requests').then(ok); },
      /* approve true aceita (recordId opcional: ligar a um cadastro que voce ja tem; vazio acha pelo celular e e-mail ou cria um novo). Devolve o id da ficha. */
      decideLink: function (requestId, approve, recordId) { return sb.rpc('decide_link_request', { p_request: requestId, p_approve: !!approve, p_record: recordId || null }).then(ok); },
      /* Pede o vinculo pelo celular do cadastro. Devolve { ok, status } ou { ok: false, error: no_account | phone_ambiguous | phone_required | already_linked }. */
      requestLink: function (recordId) { return sb.rpc('pro_request_link', { p_record: recordId }).then(ok); },
      cancelLinkRequest: function (requestId) { return sb.rpc('pro_cancel_link_request', { p_request: requestId }).then(ok).then(function () { return true; }); },
      /* Transferir paciente para um colega pelo CRP. findColleague devolve { ok, name, crp_region, crp_number } ou { ok: false, error: crp_invalid | not_registered }. */
      findColleague: function (region, number) { return sb.rpc('pro_find_colleague', { p_region: region, p_number: number }).then(ok); },
      requestTransfer: function (recordId, region, number, attest, note) {
        return sb.rpc('pro_request_transfer', { p_record: recordId, p_region: region, p_number: number, p_attest: !!attest, p_note: note || null }).then(ok);
      },
      transfers: function () { return sb.rpc('pro_transfers').then(ok); },
      cancelTransfer: function (id) { return sb.rpc('pro_cancel_transfer', { p_id: id }).then(ok).then(function () { return true; }); },
      decideTransfer: function (id, accept) { return sb.rpc('pro_decide_transfer', { p_id: id, p_accept: !!accept }).then(ok); },
      /* d = { id (vazio = novo), name, phone, email, birth ('AAAA-MM-DD'), guardianName, guardianPhone }. Devolve o id da ficha. */
      savePatient: function (d) {
        return sb.rpc('pro_save_patient', { p_record: d.id || null, p_name: d.name, p_phone: d.phone || null, p_email: d.email || null, p_birth: d.birth || null,
          p_guardian_name: d.guardianName || null, p_guardian_phone: d.guardianPhone || null }).then(ok);
      },
      /* o psicologo confere (on = true) ou desfaz a conferencia do cadastro de um paciente */
      setVerified: function (recordId, on) { return sb.rpc('pro_set_record_verified', { p_record: recordId, p_verified: on !== false }).then(ok).then(function () { return true; }); },
      setGuardianAuth: function (recordId, on) { return sb.rpc('pro_set_guardian_authorization', { p_record: recordId, p_authorized: !!on }).then(ok).then(function () { return true; }); },
      birthdays: function (days) { return sb.rpc('pro_birthdays', { p_days: days || 30 }).then(ok); },
      /* ficha extra do paciente (so o psicologo): nome social, valor, modalidade... e o bloco clinico cifrado no servidor */
      ficha: function (recordId) { return sb.rpc('pro_ficha_get', { p_record: recordId }).then(ok); },
      /* patch = so o que mudou. Campo vazio apaga. clinical e remendado campo a campo. */
      saveFicha: function (recordId, patch) { return sb.rpc('pro_ficha_save', { p_record: recordId, p: patch }).then(ok).then(function () { return true; }); },
      deletePatient: function (recordId) { return sb.rpc('pro_delete_patient', { p_record: recordId }).then(ok).then(function () { return true; }); },
      setStatus: function (recordId, status) { return sb.rpc('pro_set_patient_status', { p_record: recordId, p_status: status }).then(ok).then(function () { return true; }); },
      /* dados do psicologo para recibos e documentos */
      settings: function () { return sb.rpc('pro_settings_get').then(ok); },
      saveSettings: function (patch) { return sb.rpc('pro_settings_save', { p: patch }).then(ok).then(function () { return true; }); },
      /* evolucao por sessao e demais documentos do psicologo (cifrados no servidor) */
      docs: function (recordId, kind, limit) { return sb.rpc('pro_doc_list', { p_record: recordId, p_kind: kind || null, p_limit: limit || 200 }).then(ok); },
      saveDoc: function (recordId, patch) { return sb.rpc('pro_doc_save', { p_record: recordId, p: patch }).then(ok); },
      deleteDoc: function (id) { return sb.rpc('pro_doc_delete', { p_doc: id }).then(ok).then(function () { return true; }); },
      attachmentSave: function (recordId, p) { return sb.rpc('pro_attachment_save', { p_record: recordId, p: p }).then(ok); },
      attachmentGet: function (id) { return sb.rpc('pro_attachment_get', { p_doc: id }).then(ok); },
      sessions: function (recordId, limit) { return sb.rpc('pro_patient_sessions', { p_record: recordId, p_limit: limit || 300 }).then(ok); },
      /* lista de espera (cifrada no servidor): { id, since, name, phone, prefer, notes } */
      waitlist: function () { return sb.rpc('pro_waitlist_list').then(ok); },
      saveWaitlist: function (patch) { return sb.rpc('pro_waitlist_save', { p: patch }).then(ok); },
      deleteWaitlist: function (id) { return sb.rpc('pro_waitlist_delete', { p_id: id }).then(ok).then(function () { return true; }); },
      /* financeiro do psicologo: pagamentos, recibos numerados, despesas, A receber, extrato e relatorios. Valores em centavos; datas 'AAAA-MM-DD'. */
      finance: {
        /* resumo do mes (qualquer dia do mes; vazio = este mes) */
        summary: function (ymd) { return sb.rpc('pro_finance_summary', { p_month: ymd || null }).then(ok); },
        /* pagamentos entre duas datas (opcional: de um paciente) */
        payments: function (from, to, recordId) { return sb.rpc('pro_payments_list', { p_from: from, p_to: to, p_record: recordId || null }).then(ok); },
        /* o que o formulario precisa: valor padrao, quem paga, pendencias */
        context: function (recordId) { return sb.rpc('pro_payment_context', { p_record: recordId }).then(ok); },
        /* p = { id?, record_id, appointment_id?, paid_on, amount_cents, sessions, method, note, receipt? } -> { id, receipt: { id, number } | null } */
        savePayment: function (p) { return sb.rpc('pro_payment_save', { p: p }).then(ok); },
        deletePayment: function (id) { return sb.rpc('pro_payment_delete', { p_id: id }).then(ok).then(function () { return true; }); },
        /* quem deve: [{ record_id, name, phone, count, cents, since, dates[] }] */
        pending: function () { return sb.rpc('pro_pending_list').then(ok); },
        claims: function () { return sb.rpc('pro_payment_claims').then(ok); },
        /* contas e extrato de um paciente: { account, pending_dates, payments, sessions } */
        patient: function (recordId) { return sb.rpc('pro_patient_finance', { p_record: recordId }).then(ok); },
        receipts: function (year) { return sb.rpc('pro_receipts_list', { p_year: year || null }).then(ok); },
        receipt: function (id) { return sb.rpc('pro_receipt_get', { p_id: id }).then(ok); },
        createReceipt: function (p) { return sb.rpc('pro_receipt_create', { p: p }).then(ok); },
        cancelReceipt: function (id, reason) { return sb.rpc('pro_receipt_cancel', { p_id: id, p_reason: reason || null }).then(ok).then(function () { return true; }); },
        reactivateReceipt: function (id) { return sb.rpc('pro_receipt_reactivate', { p_id: id }).then(ok).then(function () { return true; }); },
        expenses: function (from, to) { return sb.rpc('pro_expenses_list', { p_from: from, p_to: to }).then(ok); },
        saveExpense: function (p) { return sb.rpc('pro_expense_save', { p: p }).then(ok); },
        deleteExpense: function (id) { return sb.rpc('pro_expense_delete', { p_id: id }).then(ok).then(function () { return true; }); },
        /* graficos de um periodo; bucket: 'week' | 'month' */
        report: function (from, to, bucket) { return sb.rpc('pro_finance_report', { p_from: from, p_to: to, p_bucket: bucket || 'month' }).then(ok); }
      },
      report: function (recordId, days) { return sb.rpc('pro_patient_report', { p_record: recordId, p_days: days || 90 }).then(ok); },
      reviews: function () { return sb.rpc('pro_reviews').then(ok); },
      contact: function () { return sb.rpc('pro_contact_get').then(ok); },
      saveContact: function (enabled, phone) { return sb.rpc('pro_contact_save', { p_enabled: !!enabled, p_phone: phone || null }).then(ok); },
      /* lembrete automatico de consulta pelo WhatsApp (chave do psicologo) */
      /* Saude do psicologo -> { score 0..100, level, parts: [{ key, title, weight, score, items }], attention: [item], limits: { daily, weekly } }.
         item = { key, part, title, score|null, level: ok|warn|bad|info, text, link } */
      health: function () { return sb.rpc('pro_health_report').then(ok); },
      /* Carga de um dia (YYYY-MM-DD; vazio = hoje) e da semana dele -> { day, daily_limit, weekly_limit, day_count, week_count } (limite null = desligado) */
      workload: function (ymd) { return sb.rpc('pro_workload', { p_day: ymd || null }).then(ok); },
      waReminders: function () { return sb.rpc('my_wa_reminders').then(ok); },
      setWaReminders: function (on, consent) { return sb.rpc('set_wa_reminders', { p_on: !!on, p_consent: !!consent }).then(ok); },
      setWaHours: function (hrs) { return sb.rpc('set_wa_hours_before', { p_hours: Number(hrs) }).then(ok); },
      setWaMinutes: function (min) { return sb.rpc('set_wa_minutes_before', { p_minutes: Number(min) }).then(ok); },
      patientWa: function (recordId) { return sb.rpc('pro_patient_wa', { p_record: recordId }).then(ok); },
      setPatientWa: function (recordId, on, consent) { return sb.rpc('pro_set_patient_wa', { p_record: recordId, p_on: !!on, p_consent: !!consent }).then(ok); }
    },
    /* aceite do paciente para receber lembretes pelo WhatsApp */
    wa: {
      optin: function () { return sb.rpc('my_wa_optin').then(ok); },
      setOptin: function (on, phone) { return sb.rpc('set_wa_optin', { p_on: !!on, p_phone: phone || null }).then(ok); }
    },

    /* psicologo: agenda (horarios de atendimento, bloqueios, pedidos e consultas) */
    agenda: {
      get: function () { return sb.rpc('agenda_get').then(ok); },
      save: function (p) { return sb.rpc('agenda_save', { p: p }).then(ok).then(function () { return true; }); },
      blockAdd: function (startIso, endIso, reason) { return sb.rpc('agenda_block_add', { p_start: startIso, p_end: endIso, p_reason: reason || null }).then(ok); },
      blockRemove: function (id) { return sb.rpc('agenda_block_remove', { p_id: id }).then(ok).then(function () { return true; }); },
      view: function (fromYmd, toYmd) { return sb.rpc('pro_agenda', { p_from: fromYmd, p_to: toYmd }).then(ok); },
      proof: function (id) { return sb.rpc('pro_payment_proof', { p_appointment: id }).then(ok); },
      pixGet: function () { return sb.rpc('pro_pix_get').then(ok); },
      pixSet: function (key, name, city) { return sb.rpc('pro_pix_set', { p_key: key || '', p_name: name || null, p_city: city || null }).then(ok).then(function () { return true; }); },
      /* d = { recordId, startsAt, duration, mode, priceCents, meetingUrl } */
      create: function (d) {
        return sb.rpc('pro_create_appointment', { p_record: d.recordId, p_starts_at: d.startsAt, p_duration: d.duration || null, p_mode: d.mode || 'in_person',
          p_price_cents: d.priceCents == null ? null : d.priceCents, p_meeting_url: d.meetingUrl || null }).then(ok);
      },
      update: function (id, d) {
        return sb.rpc('pro_update_appointment', { p_id: id, p_starts_at: d.startsAt || null, p_duration: d.duration || null, p_mode: d.mode || null,
          p_price_cents: d.priceCents == null ? null : d.priceCents, p_meeting_url: d.meetingUrl == null ? null : d.meetingUrl }).then(ok).then(function () { return true; });
      },
      setStatus: function (id, status, reason) { return sb.rpc('pro_set_appointment_status', { p_id: id, p_status: status, p_reason: reason || null }).then(ok).then(function () { return true; }); },
      /* serie: d = { recordId, startsAt, every: 'weekly' | 'biweekly' | 'monthly', count (2 a 60), duration, mode, priceCents, meetingUrl } -> { series_id, created, skipped[] } */
      createSeries: function (d) {
        return sb.rpc('pro_create_appointment_series', { p_record: d.recordId, p_starts_at: d.startsAt, p_every: d.every, p_count: d.count, p_duration: d.duration || null,
          p_mode: d.mode || 'in_person', p_price_cents: d.priceCents == null ? null : d.priceCents, p_meeting_url: d.meetingUrl || null }).then(ok);
      },
      /* "esta e as proximas": cancela e devolve quantas foram */
      cancelFollowing: function (id, reason) { return sb.rpc('pro_cancel_following', { p_id: id, p_reason: reason || null }).then(ok); },
      /* "esta e as proximas": muda horario (as seguintes andam junto), duracao, modalidade, valor e link -> { updated, skipped[] } */
      updateFollowing: function (id, d) {
        return sb.rpc('pro_update_following', { p_id: id, p_starts_at: d.startsAt || null, p_duration: d.duration || null, p_mode: d.mode || null,
          p_price_cents: d.priceCents == null ? null : d.priceCents, p_meeting_url: d.meetingUrl == null ? null : d.meetingUrl }).then(ok);
      },
      /* horarios vagos dentro do atendimento -> { has_hours, duration, days: [{ day, slots: ['HH:MM'] }] } */
      freeSlots: function (fromYmd, days, duration) { return sb.rpc('pro_free_slots', { p_from: fromYmd || null, p_days: days || 21, p_duration: duration || null }).then(ok); },
      /* action: 'approve' | 'decline' | 'propose' (propose leva o novo horario em newStartsAt) */
      respond: function (id, action, newStartsAt, reason) {
        return sb.rpc('pro_respond_request', { p_id: id, p_action: action, p_new_starts_at: newStartsAt || null, p_reason: reason || null }).then(ok).then(function () { return true; });
      },
      markPaid: function (id, paid, method) { return sb.rpc('pro_mark_paid', { p_id: id, p_paid: !!paid, p_method: method || null }).then(ok).then(function () { return true; }); },
      /* cobrar (ou nao) uma falta */
      setCharge: function (id, charge) { return sb.rpc('pro_set_charge', { p_id: id, p_charge: !!charge }).then(ok).then(function () { return true; }); }
    },

    /* paciente: ver horarios, pedir consulta, responder sugestao, cancelar, avaliar */
    booking: {
      psychologists: function () { return sb.rpc('my_psychologists').then(ok); },
      info: function (professionalId) { return sb.rpc('booking_info', { p_professional: professionalId }).then(ok); },
      slots: function (professionalId, fromYmd, days) { return sb.rpc('available_slots', { p_professional: professionalId, p_from: fromYmd || null, p_days: days || 14 }).then(ok); },
      request: function (professionalId, startsAt, mode, note) {
        return sb.rpc('request_appointment', { p_professional: professionalId, p_starts_at: startsAt, p_mode: mode || 'in_person', p_note: note || null }).then(ok);
      },
      /* pedido de troca de horario: o antigo continua ate o psicologo aprovar */
      swap: function (id, startsAt, mode) { return sb.rpc('request_swap', { p_appointment: id, p_starts_at: startsAt, p_mode: mode || null }).then(ok); },
      respond: function (id, accept) { return sb.rpc('respond_proposal', { p_id: id, p_accept: !!accept }).then(ok).then(function () { return true; }); },
      cancel: function (id) { return sb.rpc('cancel_my_appointment', { p_appointment: id }).then(ok).then(function () { return true; }); },
      mine: function () { return sb.rpc('my_appointments').then(ok); },
      /* 31/12: pagamento e recibo de uma consulta, para o paciente */
      payment: function (id) { return sb.rpc('my_appointment_payment', { p_appointment: id }).then(ok); },
      /* "Vou comparecer": um toque, sem texto. Devolve a hora da confirmacao. */
      confirmAttendance: function (id) { return sb.rpc('confirm_my_attendance', { p_appointment: id }).then(ok); },
      /* 08/12: humor antes da sessão e "Já paguei" (comprovante opcional, base64 sem o prefixo data:) */
      checkin: function (id, mood, note) { return sb.rpc('patient_checkin', { p_appointment: id, p_mood: mood, p_note: note || null }).then(ok).then(function () { return true; }); },
      claimPayment: function (id, data, mime) { return sb.rpc('patient_payment_claim', { p_appointment: id, p_data: data || null, p_mime: data ? mime : null }).then(ok).then(function () { return true; }); },
      /* aspects (08/12) = { atendimento: 1..5, pontualidade, ambiente, som, imagem, conexao }; stars pode vir nulo (vira a média) */
      /* estrelas e tags (15/12): tags = ['acolhimento', ...]; comment opcional */
      reviewSession: function (id, stars, tags, comment) {
        return sb.rpc('submit_session_review', { p_appointment: id, p_stars: stars, p_tags: tags && tags.length ? tags : null, p_comment: comment || null }).then(ok).then(function () { return true; });
      },
      review: function (id, stars, liked, suggestion, aspects) {
        return sb.rpc('submit_review', { p_appointment: id, p_stars: stars || null, p_liked: liked || null, p_suggestion: suggestion || null, p_aspects: aspects || null }).then(ok).then(function () { return true; });
      }
    },

    /* gravacao da consulta para transcricao (so psicologo, so no app do celular). O aceite do paciente entra sozinho ao confirmar a consulta
       e ele desliga em Conta; o banco decide se pode gravar (status), registra cada gravacao (start) e o tempo total (finish). */
    recording: {
      status: function (appointmentId) { return sb.rpc('recording_status', { p_appointment: appointmentId }).then(ok); },
      start: function (appointmentId) { return sb.rpc('start_session_recording', { p_appointment: appointmentId }).then(ok); },
      /* anotacao de voz fora de consulta (sem aceite, sem aviso); recordId e opcional: o paciente a que ela se refere */
      startNote: function (recordId) { return sb.rpc('start_note_recording', { p_record: recordId || null }).then(ok); },
      finish: function (id, seconds) { return sb.rpc('finish_session_recording', { p_id: id, p_seconds: Math.max(0, Math.round(seconds || 0)) }).then(ok).then(function () { return true; }); }
    },

    /* transcricao da gravacao (AssemblyAI, pela funcao de borda transcribe-start). O audio sobe para um balde privado, vira texto com as vozes
       separadas e e apagado; o texto fica cifrado no banco e so a psicologa dona le. */
    transcripts: (function () {
      /* Chama uma funcao de borda; no erro, o codigo que o servidor mandou no corpo (ex.: 'rate_limited') vira a mensagem do Error. */
      function edge(name, body) {
        return sb.functions.invoke(name, { body: body }).then(function (r) {
          if (!r.error) return r.data;
          var ctx = r.error.context;
          var read = ctx && typeof ctx.json === 'function' ? ctx.json().then(function (b) { return (b && b.error) || 'internal'; }, function () { return 'internal'; }) : Promise.resolve('network');
          return read.then(function (code) { throw new Error(code); });
        });
      }
      return {
        ticket: function (recordingId) { return sb.rpc('audio_ticket', { p_recording: recordingId }).then(ok); },
        /* Para onde o app nativo sobe o arquivo: endereco do balde + o login do proprio psicologo (o banco so deixa subir o arquivo da gravacao dele). */
        target: function (ticket) {
          return sb.auth.getSession().then(function (r) {
            var s = r.data && r.data.session;
            if (!s) throw new Error('not_authenticated');
            return { url: cfg.supabaseUrl + '/storage/v1/object/' + ticket.bucket + '/' + ticket.path, token: s.access_token, apikey: cfg.supabaseAnonKey };
          });
        },
        request: function (recordingId, bytes) {
          return edge('transcribe-start', { recording_id: recordingId, bytes: bytes || null }).then(function () { return true; });
        },
        /* Rascunho da evolucao escrito pelo Claude (funcao de borda draft-generate) a partir do texto desta gravacao. Devolve { doc_id, record_id };
           o rascunho ja esta na ficha, marcado "Gerado por IA" e "Rascunho". Erro = codigo do servidor (rate_limited, draft_exists, provider_busy...). */
        draft: function (recordingId) {
          return edge('draft-generate', { recording_id: recordingId });
        },
        /* Resumo automatico: a chave da psicologa (desligada por padrao). Ligada, o servidor escreve o resumo assim que a transcricao fica pronta,
           mesmo com o app fechado, e deixa o rascunho na ficha. Devolve { on, since }. */
        /* Nota do resumo (1 a 5 estrelas e um comentario opcional). feedbackPending = resumos prontos ainda sem nota (de um paciente, ou de todos). */
        feedbackPending: function (recordId) { return sb.rpc('draft_feedback_pending', { p_record: recordId || null }).then(ok); },
        feedbackSave: function (recordingId, stars, comment) { return sb.rpc('draft_feedback_save', { p_recording: recordingId, p_stars: stars, p_comment: comment || null }).then(ok).then(function () { return true; }); },
        autoSummary: function () { return sb.rpc('my_auto_summary').then(ok); },
        setAutoSummary: function (on) { return sb.rpc('set_auto_summary', { p_on: !!on }).then(ok); },
        list: function (recordId) { return sb.rpc('transcripts_list', { p_record: recordId || null, p_limit: 40 }).then(ok); },
        get: function (id) { return sb.rpc('transcript_get', { p_recording: id }).then(ok); },
        swapRoles: function (id) { return sb.rpc('transcript_swap_roles', { p_recording: id }).then(ok); },
        remove: function (id) { return sb.rpc('transcript_delete', { p_recording: id }).then(ok).then(function () { return true; }); },
        /* nota escrita a mao e correcao do texto (30/11) */
        writeNote: function (recordId, text) { return sb.rpc('note_write', { p_record: recordId || null, p_text: text }).then(ok); },
        /* foto de anotacao escrita a mao (08/12): devolve o texto lido, para revisar antes de salvar. A foto nao fica guardada. */
        readPhoto: function (b64, type) { return edge('note-ocr', { image: b64, type: type || 'image/jpeg' }).then(function (r) { return r.text; }); },
        editLine: function (id, index, text) { return sb.rpc('transcript_edit_line', { p_recording: id, p_index: index, p_text: text || '' }).then(ok).then(function () { return true; }); }
      };
    })(),

    /* central de avisos (sininho). O psicologo escolhe o que quer receber; o paciente recebe tudo. */
    notify: {
      list: function (limit) { return sb.rpc('my_notifications', { p_limit: limit || 30 }).then(ok); },
      markRead: function (ids) { return sb.rpc('mark_notifications_read', { p_ids: ids && ids.length ? ids : null }).then(ok).then(function () { return true; }); },
      prefs: function () { return sb.rpc('my_notification_prefs').then(ok); },
      setPrefs: function (off) { return sb.rpc('set_notification_prefs', { p_off: off || [] }).then(ok).then(function () { return true; }); }
    },

    exportMyData: function () { return sb.rpc('export_my_data').then(ok); },
    deleteMyAccount: function () { return sb.rpc('delete_my_account').then(ok).then(function () { return sb.auth.signOut(); }).then(function () { return true; }); }
  };
})();
