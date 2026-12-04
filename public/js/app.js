// Arranque: navegación entre pantallas, tema claro/oscuro, estado de conexión, logros y recordatorio.
window.MV = window.MV || {};

MV.app = (() => {
  const { $, $$, toast, reduced, glyph, esc } = MV.ui;
  const store = MV.store;

  // ---------- Tema ----------
  function applyTheme() {
    const pref = store.get().settings.theme;
    const dark = pref === 'dark' || (pref === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name="theme-color"]').content = dark ? '#070918' : '#F4F5FB';
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);

  // ---------- Navegación ----------
  const SESSION_VIEWS = ['topic', 'study', 'reflect', 'speak', 'report'];
  let current = '';
  function show(view) {
    const swap = () => {
      $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
      $$('.nav-item, .topbar .icon-btn').forEach((b) => { if (b.dataset.nav === view) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); });
      document.body.classList.toggle('in-session', SESSION_VIEWS.includes(view));
      document.body.dataset.view = view;
      window.scrollTo({ top: 0 });
      MV.views.render[view]?.();
    };
    const changed = view !== current; current = view;
    // Transición suave entre pantallas cuando el navegador la soporta
    if (changed && document.startViewTransition && !reduced() && !document.hidden) {
      const vt = document.startViewTransition(swap);
      vt.ready.catch(() => {}); vt.finished.catch(() => {}); // si se interrumpe, la pantalla igual cambia
    } else swap();
    $('#main').focus({ preventScroll: true });
  }
  document.addEventListener('click', async (e) => {
    const nav = e.target.closest('[data-nav]');
    if (!nav) return;
    e.preventDefault();
    if (MV.session.active() && !(await MV.ui.askConfirm('Tienes una sesión en curso. ¿Salir? Tu borrador (notas y audio) se conserva y puedes retomarlo desde el inicio.', 'Salir'))) return;
    if ($('#modal').open) $('#modal').close();
    await MV.session.stopAll();
    show(nav.dataset.nav);
    if (nav.dataset.anchor) setTimeout(() => document.getElementById(nav.dataset.anchor)?.scrollIntoView({ block: 'start' }), 60);
  });

  // ---------- Celebración de logros (breve, solo cuando se desbloquea uno) ----------
  function celebrate(list) {
    const seen = new Set(store.get().achSeen || []);
    const fresh = list.filter((a) => !seen.has(a.id));
    if (!fresh.length) return;
    store.setList('achSeen', [...seen, ...fresh.map((a) => a.id)]);
    const box = $('#celebrate');
    box.innerHTML = fresh.map((a) => `<div class="cele-card"><span class="cele-icon">${glyph(a.glyph)}</span><div><small>Logro desbloqueado</small><b>${esc(a.name)}</b><span>${esc(a.desc)}</span></div></div>`).join('');
    box.classList.remove('show'); void box.offsetWidth; box.classList.add('show');
    clearTimeout(celebrate.t); celebrate.t = setTimeout(() => box.classList.remove('show'), 5200);
  }

  // ---------- Conexión ----------
  function netStatus() {
    const on = navigator.onLine !== false;
    $('#netNote').textContent = on ? 'Sin IA · tus datos se quedan en este navegador' : 'Sin conexión · el banco de temas, tus notas y tu biblioteca siguen disponibles';
    document.body.classList.toggle('offline', !on);
  }
  addEventListener('online', () => { netStatus(); toast('Conexión recuperada'); MV.daily.verify().then((c) => c && newDay()); });
  addEventListener('offline', () => { netStatus(); toast('Sin conexión: Wikipedia no estará disponible, pero puedes seguir con tu sesión.', 'long'); });
  addEventListener('mv:storage-error', (e) => toast(`${e.detail} Exporta una copia desde Ajustes.`, 'long'));

  // ---------- Descubrimiento diario: cambio de día mientras la app está abierta ----------
  function newDay() {
    if (MV.session.active()) return; // no interrumpe una sesión; se verá al volver al inicio
    toast('Se desbloqueó un nuevo descubrimiento.');
    MV.views.refreshActive();
  }
  setInterval(() => { if (MV.daily.sync()) newDay(); }, 30_000);
  addEventListener('visibilitychange', () => { if (!document.hidden && MV.daily.sync()) newDay(); });

  // ---------- Recordatorio (solo mientras la app está abierta) ----------
  setInterval(() => {
    const st = store.get().settings;
    if (!st.reminderOn || !st.reminderTime || window.Notification?.permission !== 'granted') return;
    const now = new Date(); const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const studiedToday = store.get().sessions.some((s) => store.dayKey(s.date) === store.dayKey());
    if (hm === st.reminderTime && !studiedToday && localStorage.getItem('mindverse:lastReminder') !== store.dayKey()) {
      localStorage.setItem('mindverse:lastReminder', store.dayKey());
      new Notification('Mindverse', { body: '¿Un tema nuevo hoy? Tu universo te espera.' });
    }
  }, 30_000);

  // ---------- Arranque ----------
  applyTheme();
  netStatus();
  MV.daily.init();
  // La fecha se confirma con la hora pública de Wikipedia (si hay internet); ver daily.js
  MV.daily.verify().then((changed) => { if (changed) newDay(); else MV.views.refreshActive(); });
  // Los logros conseguidos antes de esta versión no se celebran de golpe
  if (!store.get().achSeen?.length && store.get().sessions.length) store.setList('achSeen', MV.knowledge.achievements().filter((a) => a.done).map((a) => a.id));
  // Modo sin conexión: guarda la app en caché. Solo en la versión publicada (no con doble clic
  // ni en localhost, para que al editar el código siempre veas los cambios al recargar)
  if ('serviceWorker' in navigator && location.protocol.startsWith('http') && location.hostname !== 'localhost') {
    addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
  }
  const api = { show, applyTheme, celebrate };
  queueMicrotask(() => show('home'));
  return api;
})();
