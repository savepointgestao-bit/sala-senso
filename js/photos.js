/* Foto de perfil (pedido do Luis em 30/11/2026).
   - Photos.pick(): escolhe uma imagem do aparelho, recorta o centro em quadrado, reduz para 320 px e comprime em JPEG.
   - UI.avatar(nome, { userId } ou { recordId }) marca o avatar; Photos.fill() troca as iniciais pela foto, buscando em lote.
   As fotos so passam pelas funcoes do banco (quem pode ver: a propria pessoa, o psicologo e os pacientes dele). Nunca usa innerHTML. */
(function () {
  'use strict';
  var h = UI.h;
  var users = {}, records = {};      /* cache: id -> dataUrl ou '' (sem foto) */
  var pending = null;

  function apply(el, url) {
    if (!url || el.querySelector('img')) return;
    while (el.firstChild) el.removeChild(el.firstChild);
    el.appendChild(h('img', { src: url, alt: '', draggable: 'false' }));
    el.classList.add('has-photo');
  }
  function fill(root) {
    if (!window.API || !API.photos) return;
    root = root || document;
    var needU = [], needR = [];
    Array.prototype.forEach.call(root.querySelectorAll('.avatar[data-photo-user], .avatar[data-photo-rec]'), function (el) {
      var u = el.getAttribute('data-photo-user'), r = el.getAttribute('data-photo-rec');
      if (u) { if (users[u] != null) apply(el, users[u]); else if (needU.indexOf(u) < 0) needU.push(u); }
      if (r) { if (records[r] != null) apply(el, records[r]); else if (needR.indexOf(r) < 0) needR.push(r); }
    });
    var jobs = [];
    if (needU.length) { needU.forEach(function (id) { users[id] = ''; }); jobs.push(Promise.resolve().then(function () { return API.photos.forUsers(needU.slice(0, 200)); }).then(function (m) { Object.keys(m || {}).forEach(function (k) { users[k] = m[k]; }); })); }
    if (needR.length) { needR.forEach(function (id) { records[id] = ''; }); jobs.push(Promise.resolve().then(function () { return API.photos.forRecords(needR.slice(0, 500)); }).then(function (m) { Object.keys(m || {}).forEach(function (k) { records[k] = m[k]; }); })); }
    if (jobs.length) Promise.all(jobs).then(function () { fill(root); }).catch(function () { /* sem sessao ou sem permissao: ficam as iniciais */ });
  }
  function soon() { if (pending) return; pending = setTimeout(function () { pending = null; fill(document); }, 120); }

  /* troca automatica: qualquer tela nova que aparecer com avatar marcado */
  function watch() {
    var app = document.getElementById('app');
    if (!app || !window.MutationObserver) return;
    new MutationObserver(soon).observe(app, { childList: true, subtree: true });
    soon();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', watch); else watch();

  function shrink(file) {
    return new Promise(function (resolve, reject) {
      if (!file || !/^image\//.test(file.type || 'image/')) { reject(new Error('photo_invalid')); return; }
      var url = URL.createObjectURL(file), img = new Image();
      img.onload = function () {
        var side = Math.min(img.naturalWidth, img.naturalHeight), SIZE = 320;
        if (!side) { URL.revokeObjectURL(url); reject(new Error('photo_invalid')); return; }
        var c = document.createElement('canvas'); c.width = SIZE; c.height = SIZE;
        var g = c.getContext('2d');
        g.fillStyle = '#ffffff'; g.fillRect(0, 0, SIZE, SIZE);
        g.drawImage(img, (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side, 0, 0, SIZE, SIZE);
        URL.revokeObjectURL(url);
        var q = 0.82, out = c.toDataURL('image/jpeg', q);
        while (out.length > 120000 && q > 0.4) { q -= 0.12; out = c.toDataURL('image/jpeg', q); }
        resolve(out);
      };
      img.onerror = function () { URL.revokeObjectURL(url); reject(new Error('photo_invalid')); };
      img.src = url;
    });
  }

  /* Janela para escolher, ver e salvar a foto. me = { id, name }. onDone(dataUrl ou '') */
  function editor(me, onDone) {
    var current = users[me.id] || '';
    var chosen = null;
    var preview = h('span', { class: 'avatar xl photo-preview', 'aria-hidden': 'true' }, UI.initials(me.name));
    if (current) apply(preview, current);
    var input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
    var general = h('div', { 'aria-live': 'polite' });
    var pickBtn = UI.button(current ? 'Escolher outra foto' : 'Escolher foto', { variant: 'ghost', icon: 'image', onclick: function () { input.click(); } });
    var save = UI.button('Salvar foto', { disabled: true, onclick: function () {
      UI.busy(save, true);
      API.photos.set(chosen).then(function () {
        users[me.id] = chosen; refreshMine(); sh.close('done'); UI.toast('Foto salva.', 'circle-check'); if (onDone) onDone(chosen);
      }).catch(function (e) { UI.busy(save, false); general.appendChild(UI.notice('bad', UI.errorText(e))); });
    } });
    var remove = current ? UI.button('Tirar a foto', { variant: 'ghost', onclick: function () {
      API.photos.set('').then(function () { users[me.id] = ''; refreshMine(true); sh.close('done'); UI.toast('Foto removida.', 'circle-check'); if (onDone) onDone(''); })
        .catch(function (e) { general.appendChild(UI.notice('bad', UI.errorText(e))); });
    } }) : null;
    if (remove) remove.classList.add('danger-link');
    input.addEventListener('change', function () {
      var f = input.files && input.files[0]; input.value = '';
      if (!f) return;
      general.textContent = '';
      if (window.AppLock && AppLock.hold) AppLock.hold();
      shrink(f).then(function (d) {
        chosen = d; while (preview.firstChild) preview.removeChild(preview.firstChild); preview.classList.remove('has-photo'); apply(preview, d);
        save.disabled = false; save.focus();
      }).catch(function () { general.appendChild(UI.notice('bad', 'Não deu para abrir essa imagem. Tente outra.')); });
    });
    var sh = UI.sheet({ title: 'Foto de perfil', content: [
      h('div', { class: 'photo-edit' }, preview),
      general, input, h('div', { class: 'btn-row' }, pickBtn, save), remove] });
    return sh;
  }
  function refreshMine(clear) {
    Array.prototype.forEach.call(document.querySelectorAll('.avatar[data-photo-user]'), function (el) {
      if (clear && el.classList.contains('has-photo') && users[el.getAttribute('data-photo-user')] === '') {
        var img = el.querySelector('img'); if (img) el.removeChild(img);
        el.classList.remove('has-photo'); el.textContent = el.getAttribute('data-initials') || '';
      }
    });
    fill(document);
  }

  /* Tocar na foto (Conta): abre direto a galeria e salva a escolhida (30/11). Tirar a foto fica em Meus dados, Foto de perfil. */
  function quickPick(me) {
    var input = h('input', { type: 'file', accept: 'image/*', class: 'sr-only', tabindex: '-1', 'aria-hidden': 'true' });
    document.body.appendChild(input);
    function done() { if (input.parentNode) input.parentNode.removeChild(input); }
    input.addEventListener('change', function () {
      var f = input.files && input.files[0]; done();
      if (!f) return;
      shrink(f).then(function (d) {
        return API.photos.set(d).then(function () { users[me.id] = d; refreshMine(); UI.toast('Foto salva.', 'circle-check'); });
      }).catch(function (e) {
        if (window.Diag) Diag.error('foto-salvar', e);
        UI.toast(/photo_invalid/.test(String(e && e.message)) ? 'Não deu para abrir essa imagem. Tente outra.' : UI.errorText(e, 'Não deu para salvar a foto agora.'));
      });
    });
    if (window.AppLock && AppLock.hold) AppLock.hold();
    input.click();
    setTimeout(done, 120000);
  }

  window.Photos = { fill: fill, editor: editor, quickPick: quickPick, shrink: shrink, _cache: { users: users, records: records } };
})();
