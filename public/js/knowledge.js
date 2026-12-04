// Segundo cerebro: conexiones entre fichas, logros, rutas, estadísticas y mensajes.
// Las conexiones NO se inventan: cada una guarda el motivo verificable que la creó
// (un concepto clave compartido, o una mención real en tus notas, explicación o glosario).
window.MV = window.MV || {};

MV.knowledge = (() => {
  const norm = (s) => MV.evaluator.normalize(s).replace(/[^a-z0-9ñ ]/g, ' ').replace(/\s+/g, ' ').trim();
  // Palabras demasiado generales para justificar una conexión por sí solas
  const GENERIC = new Set('informacion ciencia historia teoria sistema proceso cambio tiempo energia relacion evidencia ejemplo problema modelo estructura funcion origen concepto'.split(' '));
  const keyOf = (c) => { const n = norm(c); return n.includes(' ') ? n : n.slice(0, 7); };

  function conceptsOf(s) {
    const bank = MV.services.findInBank(s.title);
    const list = [...(s.keyConcepts || bank?.k || []), ...(s.concepts || [])];
    const seen = new Set(); const out = [];
    for (const c of list) { const k = keyOf(c); if (k.length >= 4 && !seen.has(k)) { seen.add(k); out.push(c); } }
    return out;
  }
  const textOf = (s) => norm(`${s.notes || ''} ${s.transcript || ''} ${(s.reflections || []).map((r) => r.text).join(' ')} ${Object.values(s.reflection || {}).join(' ')}`);

  let cache = { sig: '', edges: [] };
  function edges() {
    const { sessions, glossary } = MV.store.get();
    const sig = sessions.map((s) => `${s.id}:${(s.notes || '').length}:${(s.reflections || []).length}`).join('|') + glossary.length;
    if (sig === cache.sig) return cache.edges;
    const info = sessions.map((s) => ({ s, concepts: conceptsOf(s), keys: new Map(conceptsOf(s).map((c) => [keyOf(c), c])), text: textOf(s) }));
    const out = [];
    for (let i = 0; i < info.length; i++) {
      for (let j = i + 1; j < info.length; j++) {
        const A = info[i], B = info[j]; const reasons = [];
        for (const [k, c] of A.keys) if (B.keys.has(k) && !GENERIC.has(k)) reasons.push({ kind: 'concept', text: `Comparten el concepto «${c}».` });
        const mention = (X, Y) => {
          for (const c of Y.concepts) {
            const k = keyOf(c);
            if (norm(c).length < 6 || GENERIC.has(k) || X.keys.has(k)) continue;
            if (MV.evaluator.mentions(X.text, c)) reasons.push({ kind: 'mention', text: `En «${X.s.title}» mencionaste «${c}», concepto clave de «${Y.s.title}».` });
          }
        };
        mention(A, B); mention(B, A);
        // Palabras del glosario guardadas en una ficha que aparecen en la otra
        for (const g of glossary) {
          const from = g.sessionId ? info.find((x) => x.s.id === g.sessionId) : info.find((x) => x.s.title === g.topic);
          if (!from || (from !== A && from !== B) || norm(g.term).length < 5) continue;
          const other = from === A ? B : A;
          if (MV.evaluator.mentions(other.text, g.term)) reasons.push({ kind: 'glossary', text: `La palabra «${g.term}» de tu glosario aparece en «${other.s.title}».` });
        }
        // Ambas son paradas de una misma ruta intelectual (relación definida a mano en Mindverse)
        for (const r of MV.UNIVERSE.routes) if (r.steps.includes(A.s.title) && r.steps.includes(B.s.title)) reasons.push({ kind: 'route', text: `Las dos son paradas de la ruta «${r.name}».` });
        if (reasons.length) out.push({ a: A.s.id, b: B.s.id, reasons: reasons.slice(0, 4), strength: reasons.length });
      }
    }
    cache = { sig, edges: out };
    return out;
  }
  // Concepto clave que comparten dos temas del banco (o null). Base de las líneas de una constelación.
  function sharedConcept(t1, t2) {
    const a = new Set((t1.k || []).map(keyOf));
    return (t2.k || []).find((k) => a.has(keyOf(k)) && !GENERIC.has(keyOf(k)) && keyOf(k).length >= 4) || null;
  }
  const edgesOf = (id) => edges().filter((e) => e.a === id || e.b === id);

  // Sugerencias de conexión (reglas locales, NO verificadas): fichas de disciplinas vecinas que
  // todavía no tienen una conexión real. Como máximo una por ficha, para no llenar el mapa de ruido.
  function suggestedEdges() {
    const { sessions } = MV.store.get();
    const real = new Set(edges().map((e) => [e.a, e.b].sort().join('|')));
    const used = new Set(); const out = [];
    for (const A of sessions) {
      if (used.has(A.id)) continue;
      const near = new Set(MV.UNIVERSE.neighbors[A.family] || []);
      const B = sessions.find((x) => x.id !== A.id && !used.has(x.id) && near.has(x.family) && !real.has([A.id, x.id].sort().join('|')));
      if (!B) continue;
      used.add(A.id); used.add(B.id);
      out.push({ a: A.id, b: B.id, suggested: true, reasons: [{ kind: 'suggested', text: `Sugerencia: ${MV.fam(A.family).name} y ${MV.fam(B.family).name} son disciplinas vecinas. Mindverse no comprobó una relación entre estos dos temas; si la encuentras, escríbela en una reflexión.` }] });
    }
    return out.slice(0, 40);
  }

  // Temas del banco aún no vistos que comparten conceptos o están en disciplinas vecinas
  function suggestions(s, n = 3) {
    const seen = new Set(MV.store.get().seenTopics.map(MV.variety.norm));
    const keys = new Set(conceptsOf(s).map(keyOf));
    const near = new Set(MV.UNIVERSE.neighbors[s.family] || []);
    const pool = MV.BANK.filter((t) => !seen.has(MV.variety.norm(t.t)) && t.t !== s.title).map((t) => {
      const shared = t.k.filter((k) => keys.has(keyOf(k)) && !GENERIC.has(keyOf(k)));
      const score = shared.length * 3 + (t.f === s.family ? 1 : 0) + (near.has(t.f) ? 1.5 : 0) + Math.random() * 0.5;
      const why = shared.length ? `Comparte «${shared[0]}»` : t.f === s.family ? 'Misma disciplina' : near.has(t.f) ? `Disciplina vecina: ${MV.fam(t.f).name}` : '';
      return { t, score, why };
    }).filter((x) => x.why).sort((a, b) => b.score - a.score);
    return pool.slice(0, n);
  }

  // --- Rutas ---
  function routes() {
    const done = new Set(MV.store.get().sessions.map((s) => s.title));
    const list = MV.UNIVERSE.routes.map((r) => ({ ...r, done: r.steps.filter((t) => done.has(t)).length }));
    const completed = list.filter((r) => r.done === r.steps.length).length;
    let free = 3 + completed; // empiezas con 3 rutas; cada ruta completada desbloquea una más
    for (const r of list) {
      r.complete = r.done === r.steps.length; r.unlocked = r.done > 0 || free-- > 0;
      const bank = r.steps.map((t) => MV.services.findInBank(t));
      // Disciplinas que recorre, en orden y sin repetir seguidas
      r.flow = bank.map((t) => t?.f).filter((f, i, a) => f && f !== a[i - 1]);
      // Conceptos que comparten dos paradas seguidas (solo si el banco lo respalda)
      r.links = bank.slice(1).map((t, i) => {
        const prev = new Map((bank[i]?.k || []).map((k) => [keyOf(k), k]));
        const shared = (t?.k || []).find((k) => prev.has(keyOf(k)) && !GENERIC.has(keyOf(k)));
        return shared ? { from: r.steps[i], to: r.steps[i + 1], concept: shared } : null;
      }).filter(Boolean);
    }
    return list;
  }

  // --- Logros (se calculan con actividad real, nunca se otorgan por entrar) ---
  function achievements() {
    const { sessions, glossary } = MV.store.get();
    const fams = new Set(sessions.map((s) => s.family).filter((f) => MV.FAMILIES[f]));
    const conceptEdges = edges().length;
    const critical = sessions.filter((s) => (s.evaluation?.metrics?.hedges || 0) >= 1 && (s.evaluation?.metrics?.contrast || 0) >= 1).length;
    const days = new Set(sessions.map((s) => MV.store.dayKey(s.date))).size;
    const science = ['fis', 'qui', 'bio', 'med', 'mat', 'est'].filter((f) => fams.has(f)).length;
    const concepts = new Set([...sessions.flatMap((s) => s.concepts || []), ...glossary.map((g) => g.term)].map(keyOf)).size;
    const routeDone = routes().filter((r) => r.complete).length;
    const A = (id, name, desc, have, need, glyph) => ({ id, name, desc, have: Math.min(have, need), need, done: have >= need, glyph });
    return [
      A('first', 'Primer descubrimiento', 'Completa tu primera sesión y guarda tu primera ficha.', sessions.length, 1, 'ser'),
      A('multi', 'Exploradora multidisciplinaria', 'Guarda fichas en 5 disciplinas distintas.', fams.size, 5, 'geo'),
      A('connector', 'Conectora de ideas', 'Logra 3 conexiones reales entre tus fichas.', conceptEdges, 3, 'tec'),
      A('critical', 'Pensamiento crítico', 'Explica un tema distinguiendo lo comprobado de lo que sigue en debate.', critical, 1, 'fil'),
      A('curious', 'Curiosidad constante', 'Aprende algo en 7 días distintos (no hace falta que sean seguidos).', days, 7, 'psi'),
      A('science', 'Exploradora científica', 'Guarda fichas en 3 ciencias: física, química, biología, medicina, matemáticas o estadística.', science, 3, 'fis'),
      A('builder', 'Constructora de conocimiento', 'Reúne 30 conceptos entre tus fichas y tu glosario.', concepts, 30, 'arq'),
      A('route', 'Ruta completada', 'Termina las 5 paradas de una ruta intelectual.', routeDone, 1, 'his'),
      A('cartographer', 'Cartógrafa del universo', 'Explora las 19 disciplinas.', fams.size, 19, 'mat'),
    ];
  }

  // --- Estadísticas ---
  function stats() {
    const { sessions, glossary } = MV.store.get();
    const DAY = 86_400_000;
    const now = new Date(); now.setHours(0, 0, 0, 0);
    const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const weeks = Array.from({ length: 8 }, (_, i) => {
      const start = new Date(monday.getTime() - (7 - i) * 7 * DAY);
      return { start, end: new Date(start.getTime() + 7 * DAY), n: 0, research: 0, speak: 0 };
    });
    const months = Array.from({ length: 6 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 5 + i, 1); return { start: d, end: new Date(d.getFullYear(), d.getMonth() + 1, 1), n: 0, research: 0, speak: 0 }; });
    for (const s of sessions) {
      const t = new Date(s.date);
      for (const b of [...weeks, ...months]) if (t >= b.start && t < b.end) { b.n++; b.research += (s.researchSeconds || 0) / 60; b.speak += (s.speakSeconds || 0) / 60; }
    }
    const scores = sessions.filter((s) => typeof s.evaluation?.overall === 'number' && !s.evaluation?.noText).map((s) => ({ date: s.date, v: s.evaluation.overall, title: s.title })).reverse();
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b.v, 0) / scores.length) : null;
    const concepts = new Set([...sessions.flatMap((s) => s.concepts || []), ...glossary.map((g) => g.term)].map(keyOf)).size;
    return { weeks, months, scores, avg, concepts };
  }

  // --- Mensajes: hechos concretos sobre tu actividad, sin elogios vacíos ---
  function messages() {
    const { sessions } = MV.store.get();
    const fams = MV.store.byFamily();
    const out = [];
    const unexplored = Object.keys(MV.FAMILIES).filter((f) => !fams[f]);
    if (!sessions.length) return ['Tu universo está en blanco. Cada sesión que completes enciende una disciplina en la esfera.'];
    if (unexplored.length) out.push(`Hay ${unexplored.length === 1 ? 'una disciplina' : `${unexplored.length} disciplinas`} que todavía no exploras, como ${MV.fam(unexplored[Math.floor(Math.random() * unexplored.length)]).name}.`);
    const mins = MV.store.totalMinutes();
    if (mins) out.push(`Has dedicado ${mins} minutos a investigar y explicar ideas.`);
    const e = edges().length;
    if (e) out.push(`Tu biblioteca tiene ${e} ${e === 1 ? 'conexión real' : 'conexiones reales'} entre fichas.`);
    const near = routes().find((r) => r.unlocked && !r.complete && r.done >= 1);
    if (near) out.push(`Te ${near.steps.length - near.done === 1 ? 'falta 1 tema' : `faltan ${near.steps.length - near.done} temas`} para completar la ruta «${near.name}».`);
    const week = sessions.filter((s) => Date.now() - s.date < 7 * 86_400_000).length;
    if (week) out.push(`Esta semana completaste ${week} ${week === 1 ? 'sesión' : 'sesiones'}.`);
    const review = sessions.filter((s) => s.review).length;
    if (review) out.push(`Marcaste ${review} ${review === 1 ? 'ficha' : 'fichas'} para repasar.`);
    return out;
  }
  function pickMessage() {
    const all = messages(); const recent = MV.store.get().msgSeen || [];
    const m = all.find((x) => !recent.includes(x)) || all[0];
    MV.store.setList('msgSeen', [m, ...recent.filter((x) => x !== m)].slice(0, Math.max(1, all.length - 1)));
    return m;
  }

  // Qué cambió al guardar una ficha (para la pantalla final). before = estado previo.
  function diffAfterSave(saved, before) {
    const now = edgesOf(saved.id);
    const lines = [];
    if (!before.families.has(saved.family) && MV.FAMILIES[saved.family]) lines.push(`Primera vez que exploras ${MV.fam(saved.family).name}: se encendió en tu universo.`);
    if (now.length) {
      const other = MV.store.get().sessions.filter((s) => now.some((e) => e.a === s.id || e.b === s.id) && s.id !== saved.id);
      const newPairs = [...new Set(other.map((o) => o.family))].filter((f) => f !== saved.family && !before.famPairs.has([f, saved.family].sort().join('-')));
      lines.push(`Tu biblioteca incorporó ${now.length} ${now.length === 1 ? 'conexión nueva' : 'conexiones nuevas'}.`);
      if (newPairs.length) lines.push(`Hoy conectaste ${MV.fam(saved.family).name} con ${newPairs.map((f) => MV.fam(f).name).join(' y ')}, que antes explorabas por separado.`);
    }
    const unlocked = achievements().filter((a) => a.done && !before.ach.has(a.id));
    return { lines, unlocked, edges: now };
  }
  function snapshot() {
    const ids = Object.fromEntries(MV.store.get().sessions.map((s) => [s.id, s.family]));
    return {
      families: new Set(Object.values(ids)),
      famPairs: new Set(edges().map((e) => [ids[e.a], ids[e.b]].sort().join('-'))),
      ach: new Set(achievements().filter((a) => a.done).map((a) => a.id)),
    };
  }

  return { conceptsOf, edges, edgesOf, suggestedEdges, sharedConcept, suggestions, routes, achievements, stats, pickMessage, snapshot, diffAfterSave, keyOf };
})();
