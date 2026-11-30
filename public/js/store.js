// Persistencia local (localStorage). Todo queda en el navegador de la usuaria.
window.MV = window.MV || {};

MV.store = (() => {
  const KEY = 'mindverse:v1';
  const empty = () => ({
    sessions: [],      // fichas de aprendizaje
    glossary: [],      // palabras guardadas
    settings: { theme: 'auto', name: '', reminderTime: '', reminderOn: false, forceDemo: false, minutes: 10, aiTopics: false },
    seenTopics: [],    // títulos ya mostrados: nunca se vuelven a mostrar
    extraTopics: [],   // lotes nuevos de temas (sin usar) que se agregan cuando el banco se agota
  });
  let memory = null;   // respaldo si localStorage no está disponible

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
    try { localStorage.setItem(KEY, JSON.stringify(state)); }
    catch { memory = state; }
  }

  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
  const dayKey = (d = new Date()) => {
    const x = new Date(d); return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  };

  return {
    get: () => state,
    uid, dayKey,
    addSession(s) { state.sessions.unshift({ id: uid(), ...s }); save(); return state.sessions[0]; },
    deleteSession(id) { state.sessions = state.sessions.filter((s) => s.id !== id); save(); },
    markSeen(title) {
      state.seenTopics = [title, ...state.seenTopics.filter((t) => t !== title)].slice(0, 20000);
      // Un tema extra ya usado se borra: solo queda su título en el historial para no repetirlo
      state.extraTopics = state.extraTopics.filter((t) => t.t !== title);
      save();
    },
    addExtraTopics(list) {
      const seen = new Set(state.seenTopics);
      state.extraTopics = [...state.extraTopics.filter((t) => !seen.has(t.t)), ...list];
      save();
    },
    addWord(w) {
      const exists = state.glossary.find((g) => g.term.toLowerCase() === w.term.toLowerCase());
      if (exists) Object.assign(exists, w); else state.glossary.unshift({ id: uid(), created: Date.now(), ...w });
      save();
    },
    deleteWord(id) { state.glossary = state.glossary.filter((g) => g.id !== id); save(); },
    setSettings(patch) { state.settings = { ...state.settings, ...patch }; save(); },
    exportJson() { return JSON.stringify(state, null, 2); },
    importJson(text) {
      const data = JSON.parse(text);
      if (!Array.isArray(data.sessions)) throw new Error('Archivo no válido');
      state = { ...empty(), ...data }; save();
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
    totalMinutes() { return Math.round(state.sessions.reduce((a, s) => a + (s.researchSeconds || 0) + (s.speakSeconds || 0), 0) / 60); },
  };
})();
