// Persistencia local (localStorage). Todo queda en el navegador de cada persona.
// Las grabaciones de audio no van aquí (pesan demasiado): viven en IndexedDB (ver audio-db.js).
window.MV = window.MV || {};

MV.store = (() => {
  const KEY = 'mindverse:v1';
  const empty = () => ({
    sessions: [],      // fichas de aprendizaje
    glossary: [],      // palabras guardadas
    settings: { theme: 'auto', name: '', reminderTime: '', reminderOn: false, minutes: 10, transcribe: true, weeklyGoal: 3 },
    seenTopics: [],    // títulos ya mostrados: nunca se vuelven a mostrar
    extraTopics: [],   // temas extra guardados por versiones anteriores (se siguen usando)
    achSeen: [],       // logros que ya se mostraron como «nuevos»
    mapSeen: [],       // fichas que ya aparecieron en el mapa (las nuevas se iluminan)
    msgSeen: [],       // mensajes de motivación recientes (para no repetirlos)
    daily: null,       // calendario de descubrimientos (lo administra daily.js)
  });
  let memory = null;   // respaldo si localStorage no está disponible
  let lastError = '';

  function load() {
    try {
      const raw = localStorage.getItem(KEY);
      const data = raw ? JSON.parse(raw) : empty();
      const base = empty();
      return { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } };
    } catch { return memory || empty(); }
  }
  let state = load();

  function save() {
    try { localStorage.setItem(KEY, JSON.stringify(state)); lastError = ''; }
    catch (e) {
      memory = state;
      lastError = e?.name === 'QuotaExceededError' ? 'El almacenamiento del navegador está lleno.' : 'No se pudo guardar en este navegador.';
      window.dispatchEvent(new CustomEvent('mv:storage-error', { detail: lastError }));
    }
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dayKey = (d = new Date()) => {
    const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };

  return {
    get: () => state,
    uid, dayKey,
    lastError: () => lastError,
    addSession(s) { state.sessions.unshift({ id: uid(), fav: false, review: false, tags: [], reflections: [], ...s }); save(); return state.sessions[0]; },
    updateSession(id, patch) { const s = state.sessions.find((x) => x.id === id); if (s) { Object.assign(s, patch); save(); } return s; },
    deleteSession(id) { state.sessions = state.sessions.filter((s) => s.id !== id); state.glossary.forEach((g) => { if (g.sessionId === id) delete g.sessionId; }); save(); },
    markSeen(title) {
      state.seenTopics = [title, ...state.seenTopics.filter((t) => t !== title)].slice(0, 20000);
      state.extraTopics = state.extraTopics.filter((t) => t.t !== title);
      save();
    },
    addWord(w) {
      const exists = state.glossary.find((g) => g.term.toLowerCase() === w.term.toLowerCase());
      if (exists) { for (const [k, v] of Object.entries(w)) if (v !== '' && v != null) exists[k] = v; }
      else state.glossary.unshift({ id: uid(), created: Date.now(), fav: false, example: '', ...w });
      save();
    },
    updateWord(id, patch) { const g = state.glossary.find((x) => x.id === id); if (g) { Object.assign(g, patch); save(); } },
    deleteWord(id) { state.glossary = state.glossary.filter((g) => g.id !== id); save(); },
    setSettings(patch) { state.settings = { ...state.settings, ...patch }; save(); },
    setList(name, list) { state[name] = list; save(); },
    exportJson() { return JSON.stringify(state, null, 2); },
    importJson(text) {
      const data = JSON.parse(text);
      if (!Array.isArray(data.sessions)) throw new Error('Archivo no válido');
      const base = empty();
      state = { ...base, ...data, settings: { ...base.settings, ...(data.settings || {}) } }; save();
    },
    reset() { state = empty(); save(); },

    // --- Estadísticas derivadas ---
    streak() {
      const days = new Set(state.sessions.map((s) => dayKey(s.date)));
      let count = 0; const d = new Date();
      if (!days.has(dayKey(d))) d.setDate(d.getDate() - 1); // la racha sigue viva si estudiaste ayer
      while (days.has(dayKey(d))) { count++; d.setDate(d.getDate() - 1); }
      return count;
    },
    byFamily() {
      const out = {};
      for (const s of state.sessions) out[s.family] = (out[s.family] || 0) + 1;
      return out;
    },
    researchMinutes() { return Math.round(state.sessions.reduce((a, s) => a + (s.researchSeconds || 0), 0) / 60); },
    speakMinutes() { return Math.round(state.sessions.reduce((a, s) => a + (s.speakSeconds || 0), 0) / 60); },
    totalMinutes() { return Math.round(state.sessions.reduce((a, s) => a + (s.researchSeconds || 0) + (s.speakSeconds || 0), 0) / 60); },
  };
})();
