// Utilidades de interfaz compartidas por todas las pantallas.
window.MV = window.MV || {};

MV.ui = (() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  // Escapar SIEMPRE cualquier texto que venga de Wikipedia, de la persona o del almacenamiento
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;

  function toast(msg, kind = '') {
    const t = $('#toast'); t.textContent = msg; t.className = `toast show ${kind}`;
    clearTimeout(toast.t); toast.t = setTimeout(() => { t.className = 'toast'; }, kind === 'long' ? 5200 : 2800);
  }
  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, Math.floor(sec % 60))).padStart(2, '0')}`;
  const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d).toLocaleDateString('es-PE', opts);
  const words = (s) => (String(s || '').trim().match(/\S+/g) || []).length;
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;

  // Ícono de disciplina (SVG de línea)
  const glyph = (f, cls = 'glyph') => `<svg class="${cls}" viewBox="0 0 24 24" aria-hidden="true">${MV.UNIVERSE.glyph[f] || MV.UNIVERSE.glyph.ser}</svg>`;

  // Confirmación propia (más accesible y con el estilo de la app)
  function askConfirm(message, okLabel = 'Aceptar', danger = false) {
    const dlg = $('#confirmDlg');
    $('#confirmMsg').textContent = message;
    $('#confirmOk').textContent = okLabel;
    $('#confirmOk').className = `btn small ${danger ? 'danger' : 'primary'}`;
    dlg.showModal();
    return new Promise((resolve) => {
      const done = (v) => { dlg.close(); $('#confirmOk').onclick = null; $('#confirmCancel').onclick = null; dlg.oncancel = null; resolve(v); };
      $('#confirmOk').onclick = () => done(true);
      $('#confirmCancel').onclick = () => done(false);
      dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    });
  }

  // Estados vacíos con ícono (los textos son fijos, no vienen de la persona)
  const EMPTY_ICONS = {
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21a2 2 0 0 1 2-2h13"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    words: '<path d="M4 7V5h12v2M10 5v14M7 19h6M15 12h6M18 12v7"/>',
    map: '<circle cx="6" cy="7" r="2"/><circle cx="18" cy="6" r="2"/><circle cx="12" cy="17" r="2"/><path d="M8 7.5l8-1M7 9l4 6.5M17 8l-4 7.5"/>',
    chart: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  };
  const emptyState = (icon, text, action = '') => `<div class="empty-state"><svg viewBox="0 0 24 24" aria-hidden="true">${EMPTY_ICONS[icon]}</svg><p>${text}</p>${action}</div>`;

  // Hace que un elemento con data-* responda a Enter y Espacio como un botón
  function keyActivate(root) {
    root.addEventListener('keydown', (e) => {
      if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[role="button"]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click', { bubbles: true })); }
    });
  }

  return { $, $$, esc, reduced, toast, fmt, fmtDate, words, plural, glyph, askConfirm, emptyState, keyActivate };
})();
