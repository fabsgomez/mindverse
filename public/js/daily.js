// Descubrimiento diario: un tema nuevo del banco por cada día calendario.
//
// Capas (separadas para poder cambiar una sin tocar las otras):
//  1. Reloj de confianza: la fecha del dispositivo, verificada cuando hay internet con la hora pública
//     de Wikipedia (sin credenciales). Un backend futuro solo tendría que reemplazar `serverTime`.
//  2. Calendario: un orden global y determinista de los temas (mismo para todas las personas) que
//     recorre las 19 disciplinas en cada ciclo. Cada día se le asigna el siguiente tema del orden y esa
//     asignación queda congelada en el almacenamiento (no cambia aunque cambie el código del orden).
//  3. Estados de un tema: 'today' (disponible hoy), 'discovered' (de un día anterior), 'done'
//     (estudiado: tiene ficha) y 'locked' (por descubrir).
//
// Límites (honestos): esto corre en el navegador. Sin servidor propio no hay protección perfecta.
//  - Con internet, la fecha se toma de Wikipedia: adelantar el reloj del dispositivo no sirve.
//  - Sin internet, se avanza como máximo UN día más allá de la última fecha verificada.
//  - Atrasar el reloj nunca vuelve a bloquear lo ya desbloqueado.
//  - Cambiar la zona horaria del dispositivo puede adelantar como mucho un día.
//  - Quien edite a mano el almacenamiento del navegador puede saltarse todo esto.
window.MV = window.MV || {};

MV.daily = (() => {
  const DAY = 86_400_000;
  const pad = (n) => String(n).padStart(2, '0');
  const keyOf = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
  const parse = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
  const addDays = (k, n) => { const d = parse(k); d.setDate(d.getDate() + n); return keyOf(d); };
  const diffDays = (a, b) => Math.round((parse(b) - parse(a)) / DAY); // b − a (redondeo: horario de verano)
  const minK = (a, b) => (a < b ? a : b), maxK = (a, b) => (a > b ? a : b);

  // ---------- Dependencias (reemplazables en pruebas o por un backend) ----------
  const WIKI_TIME = 'https://es.wikipedia.org/w/api.php?action=query&meta=siteinfo&siprop=general&format=json&origin=*';
  async function wikiTime() {
    if (navigator.onLine === false) return null;
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), 6000);
    try {
      const r = await fetch(WIKI_TIME, { signal: ctrl.signal, cache: 'no-store' });
      const ts = Date.parse((await r.json())?.query?.general?.time);
      return Number.isFinite(ts) ? ts : null;
    } catch { return null; } finally { clearTimeout(t); }
  }
  let deps = { now: () => Date.now(), mono: () => performance.now(), serverTime: wikiTime };

  // ---------- 2. Orden global determinista ----------
  const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
  const rng = (seed) => () => { seed = (seed + 0x6D2B79F5) | 0; let t = seed; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
  let ORDER = null, BY_ID = null;
  function order() {
    if (ORDER) return ORDER;
    const by = {};
    for (const t of MV.BANK) (by[t.f] = by[t.f] || []).push(t);
    // Dentro de cada disciplina: primero lo básico; a igual nivel, un orden fijo pero mezclado
    for (const f in by) by[f].sort((a, b) => a.n - b.n || hash(a.id) - hash(b.id));
    const out = []; let prev = null;
    for (let c = 0; ; c++) {
      // En cada ciclo pasan todas las disciplinas que aún tienen temas, en un orden distinto
      const fams = Object.keys(MV.FAMILIES).filter((f) => by[f]?.[c]);
      if (!fams.length) break;
      const r = rng(7919 + c);
      for (let i = fams.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [fams[i], fams[j]] = [fams[j], fams[i]]; }
      if (fams.length > 1 && fams[0] === prev) [fams[0], fams[1]] = [fams[1], fams[0]]; // sin repetir al cambiar de ciclo
      for (const f of fams) out.push(by[f][c].id);
      prev = fams[fams.length - 1];
    }
    ORDER = out;
    return out;
  }
  const byId = (id) => { if (!BY_ID) BY_ID = new Map(MV.BANK.map((t) => [t.id, t])); return BY_ID.get(id) || null; };
  const idOfTitle = (title) => MV.BANK.find((t) => t.t === title)?.id || null;

  // ---------- 1. Reloj de confianza ----------
  let trusted = null; // { ts, mono }: hora del servidor y momento (reloj monótono) en que se obtuvo
  const trustedNow = () => (trusted ? trusted.ts + (deps.mono() - trusted.mono) : null);
  function effectiveDay(d) {
    const device = keyOf(deps.now());
    let eff;
    if (trusted) eff = keyOf(trustedNow());
    else eff = minK(device, addDays(d.verifiedDay || d.start || device, 1)); // sin verificar: máximo +1 día
    if (d.high) eff = maxK(eff, d.high);    // atrasar el reloj no vuelve a bloquear
    if (d.start) eff = maxK(eff, d.start);
    return eff;
  }

  // ---------- Estado persistente ----------
  const state = () => MV.store.get().daily;
  const studied = () => new Set(MV.store.get().sessions.map((s) => s.topicId).filter(Boolean));

  // Fichas guardadas antes de los identificadores: se les asigna el id por su título
  function migrate() {
    const st = MV.store.get(); let changed = false;
    for (const s of st.sessions) if (!s.topicId && s.family !== 'ser') { const id = idOfTitle(s.title); if (id) { s.topicId = id; changed = true; } }
    if (changed) MV.store.setList('sessions', st.sessions);
  }

  let lastEff = '';
  // Asigna un tema a cada día desde el inicio hasta hoy. Devuelve true si cambió el día efectivo.
  function sync() {
    const d = { v: 1, start: '', days: {}, high: '', verifiedDay: '', verifiedAt: 0, ...(state() || {}) };
    d.days = { ...(d.days || {}) };
    if (!d.start) d.start = trusted ? keyOf(trustedNow()) : keyOf(deps.now());
    const eff = effectiveDay(d);
    const used = new Set(Object.values(d.days).filter(Boolean));
    const done = studied();
    const ord = order();
    let cursor = 0;
    for (let k = d.start; k <= eff; k = addDays(k, 1)) {
      if (k in d.days) continue;
      while (cursor < ord.length && (used.has(ord[cursor]) || done.has(ord[cursor]))) cursor++;
      d.days[k] = ord[cursor] || null; // null: el banco se agotó
      if (ord[cursor]) used.add(ord[cursor]);
    }
    d.high = maxK(d.high || eff, eff);
    MV.store.setList('daily', d);
    const changed = lastEff !== '' && lastEff !== eff;
    lastEff = eff;
    return changed;
  }

  // Pide la hora pública; si llega, el día efectivo pasa a depender de ella
  async function verify() {
    const ts = await deps.serverTime();
    if (ts == null) return false;
    trusted = { ts, mono: deps.mono() };
    const d = state() || {};
    MV.store.setList('daily', { ...d, verifiedDay: maxK(d.verifiedDay || '', keyOf(ts)), verifiedAt: ts, skew: deps.now() - ts });
    return sync();
  }

  function init() { migrate(); sync(); }

  // ---------- 3. Consultas ----------
  function today() {
    const d = state(); const day = lastEff || effectiveDay(d);
    const id = d.days[day] || null;
    return { day, n: diffDays(d.start, day) + 1, id, topic: id ? byId(id) : null };
  }
  function stateOf(id) {
    if (!id) return 'locked';
    if (studied().has(id)) return 'done';
    const d = state(); const day = lastEff || effectiveDay(d);
    if (d.days[day] === id) return 'today';
    return Object.values(d.days).includes(id) ? 'discovered' : 'locked';
  }
  const canAccess = (id) => stateOf(id) !== 'locked';
  const canAccessTitle = (title) => canAccess(idOfTitle(title));
  // Días ya desbloqueados, del más antiguo al más reciente
  function calendar() {
    const d = state();
    return Object.entries(d.days).sort(([a], [b]) => (a < b ? -1 : 1)).map(([day, id]) => ({ day, id, n: diffDays(d.start, day) + 1, topic: id ? byId(id) : null }));
  }
  const unlockedIds = () => new Set([...Object.values(state().days).filter(Boolean), ...studied()]);
  const remaining = () => { const u = unlockedIds(); return order().filter((id) => !u.has(id)).length; };
  // Milisegundos hasta el próximo desbloqueo; null si sin conexión ya se alcanzó el máximo (+1 día)
  function msToNext() {
    const d = state(); const day = lastEff || effectiveDay(d);
    const next = parse(addDays(day, 1)).getTime();
    if (trusted) return Math.max(0, next - trustedNow());
    const cap = addDays(d.verifiedDay || d.start, 1);
    if (day >= cap) return null;
    return Math.max(0, next - deps.now());
  }
  function info() {
    const d = state();
    return { start: d.start, day: lastEff, n: today().n, verified: Boolean(trusted), verifiedAt: d.verifiedAt || 0, skew: d.skew || 0, remaining: remaining(), total: order().length };
  }

  return {
    init, sync, verify, today, stateOf, canAccess, canAccessTitle, calendar, unlockedIds, remaining, msToNext, info,
    order, byId, idOfTitle, keyOf, addDays, diffDays,
    _setDeps(x) { deps = { ...deps, ...x }; trusted = null; lastEff = ''; ORDER = null; BY_ID = null; }, // solo pruebas
  };
})();
