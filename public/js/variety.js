// Sistema de variedad: decide QUÉ disciplina toca y evita repetir temas.
// Lógica:
//  1. Cada familia de disciplinas tiene un peso. Las usadas en las últimas sesiones casi no pueden
//     salir; las que hace tiempo no aparecen (o nunca) pesan más.
//  2. Dentro de la familia se elige un tema no visto. Si ya se agotó el banco, se usa
//     «serendipia» (artículo aleatorio de Wikipedia) o la IA.
window.MV = window.MV || {};

MV.variety = (() => {
  const DAY = 86_400_000;

  // Todos los temas disponibles: banco fijo + lotes nuevos, menos los ya mostrados
  const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9 ]/g, '').trim();
  function unseen() {
    const { seenTopics, extraTopics } = MV.store.get();
    const seen = new Set(seenTopics.map(norm));
    return [...MV.BANK, ...extraTopics].filter((t) => !seen.has(norm(t.t)));
  }
  const remaining = () => unseen().length;
  // Títulos que nunca deben volver a aparecer (para pedir lotes nuevos sin repetidos)
  const allKnownTitles = () => [...new Set([...MV.BANK.map((t) => t.t), ...MV.store.get().extraTopics.map((t) => t.t), ...MV.store.get().seenTopics])];

  // onlyWithTopics: solo familias que aún tienen temas sin ver (modo sin IA)
  function familyWeights(excludeFamily, onlyWithTopics = false) {
    const { sessions } = MV.store.get();
    const left = {};
    for (const t of unseen()) left[t.f] = (left[t.f] || 0) + 1;
    const recentFamilies = sessions.slice(0, 4).map((s) => s.family);
    const lastSeen = {};
    for (const s of sessions) if (!lastSeen[s.family]) lastSeen[s.family] = new Date(s.date).getTime();
    const weights = {};
    for (const f of Object.keys(MV.FAMILIES)) {
      let w;
      if (!lastSeen[f]) w = 3;                                   // nunca explorada: prioridad
      else w = Math.min(3, 0.5 + (Date.now() - lastSeen[f]) / DAY / 3);
      const idx = recentFamilies.indexOf(f);
      if (idx !== -1) w *= [0.02, 0.1, 0.3, 0.6][idx];          // penaliza lo reciente
      if (f === excludeFamily) w = 0;
      if (!left[f]) w = onlyWithTopics ? 0 : w * 0.4; // familia agotada
      weights[f] = w;
    }
    return weights;
  }

  function pickWeighted(weights) {
    const entries = Object.entries(weights).filter(([, w]) => w > 0);
    if (!entries.length) return null;
    const total = entries.reduce((a, [, w]) => a + w, 0);
    let r = Math.random() * total;
    for (const [k, w] of entries) { r -= w; if (r <= 0) return k; }
    return entries[entries.length - 1][0];
  }

  function pickFamily(excludeFamily, onlyWithTopics = false) {
    return pickWeighted(familyWeights(excludeFamily, onlyWithTopics))
      ?? (excludeFamily ? pickWeighted(familyWeights(null, onlyWithTopics)) : null); // si solo quedaba la excluida
  }

  function pickLocalTopic(family, excludeTitle) {
    const pool = unseen().filter((t) => t.f === family && t.t !== excludeTitle);
    if (!pool.length) return null;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  const pickFacet = () => MV.FACETS[Math.floor(Math.random() * MV.FACETS.length)];

  return { pickFamily, pickLocalTopic, pickFacet, familyWeights, remaining, allKnownTitles, norm };
})();
