/* Listas de escolha no visual do Senso (pedido do Luis em 30/11/2026): em vez da janelinha do sistema, tocar num campo de
   escolha (select) abre uma lista na tela, com voltar. Data e hora continuam com o calendário e o relógio do celular.
   O <select> continua no lugar (o valor, o "change" e os testes seguem iguais); só a abertura muda. data-native="1" mantém o do sistema. */
(function () {
  'use strict';
  var h = UI.h;
  function titleOf(sel) {
    if (sel.id) { var l = document.querySelector('label[for="' + sel.id + '"]'); if (l) return l.childNodes[0] ? String(l.childNodes[0].textContent || '').trim() : l.textContent.trim(); }
    return sel.getAttribute('aria-label') || 'Escolha';
  }
  function open(sel) {
    if (sel.disabled || sel.multiple || sel.getAttribute('data-native') === '1') return false;
    var cur = sel.value, sh;
    var rows = Array.prototype.map.call(sel.options, function (op) {
      if (op.disabled && op.value === '') return null;
      var on = op.value === cur;
      return h('button', { type: 'button', class: 'item pick-row', role: 'radio', 'aria-checked': on ? 'true' : 'false', disabled: op.disabled ? true : null, onclick: function () {
        sh.close('pick');
        if (sel.value !== op.value) {
          sel.value = op.value;
          sel.dispatchEvent(new Event('input', { bubbles: true }));
          sel.dispatchEvent(new Event('change', { bubbles: true }));
        }
        try { sel.focus({ preventScroll: true }); } catch (e) { /* ignore */ }
      } }, h('span', { class: 'grow t' }, op.textContent), h('span', { class: 'pick-dot', 'aria-hidden': 'true' }));
    });
    sh = UI.sheet({ title: titleOf(sel), page: true, content: h('div', { class: 'group pick-list', role: 'radiogroup', 'aria-label': titleOf(sel) }, rows) });
    var chosen = sh.el.querySelector('.pick-row[aria-checked="true"]');
    if (chosen) { try { chosen.focus({ preventScroll: true }); chosen.scrollIntoView({ block: 'center' }); } catch (e) { /* ignore */ } }
    return true;
  }
  function isOurs(t) { return t && t.tagName === 'SELECT' && !t.multiple && t.getAttribute('data-native') !== '1' && !t.disabled; }
  document.addEventListener('mousedown', function (e) {
    if (!isOurs(e.target) || e.button !== 0) return;
    e.preventDefault();
    open(e.target);
  }, true);
  document.addEventListener('keydown', function (e) {
    if (!isOurs(e.target)) return;
    if (e.key === 'Enter' || e.key === ' ' || (e.altKey && e.key === 'ArrowDown') || e.key === 'F4') { e.preventDefault(); open(e.target); }
  }, true);
  window.SelectList = { open: open };
})();
