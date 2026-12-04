// Servicios sin IA. Mindverse no llama a ningún modelo de lenguaje ni usa claves de API.
// Las únicas conexiones externas son a fuentes públicas: la API de Wikipedia en español
// (desde el navegador, sin credenciales) y enlaces que la persona abre a buscadores académicos.
window.MV = window.MV || {};

MV.SERENDIPIA = { name: 'Serendipia (Wikipedia aleatoria)', color: '#94A3B8' };
MV.fam = (f) => MV.FAMILIES[f] || (f === 'ser' ? MV.SERENDIPIA : { name: f || 'Otra', color: '#94A3B8' });

MV.services = (() => {
  const online = () => navigator.onLine !== false;
  const offlineError = () => Object.assign(new Error('Sin conexión a internet'), { code: 'offline' });

  async function getJson(url, ms = 8000) {
    if (!online()) throw offlineError();
    const ctrl = new AbortController(); const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctrl.signal });
      if (!r.ok) throw new Error(`Error ${r.status}`);
      return await r.json();
    } catch (e) { if (e.name === 'AbortError' || e.message === 'Failed to fetch') throw offlineError(); throw e; }
    finally { clearTimeout(t); }
  }

  // --- Wikipedia en español (API pública con CORS, sin clave) ---
  const WIKI = 'https://es.wikipedia.org';
  async function wikiSummary(title) {
    const d = await getJson(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
    return { title: d.title, extract: d.extract || '', url: d.content_urls?.desktop?.page || `${WIKI}/wiki/${encodeURIComponent(title)}`, type: d.type };
  }
  async function wikiSearch(q, limit = 5) {
    const d = await getJson(`${WIKI}/w/api.php?action=query&list=search&format=json&origin=*&srlimit=${limit}&srsearch=${encodeURIComponent(q)}`);
    return (d.query?.search || []).map((s) => ({
      title: s.title,
      snippet: s.snippet.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
      url: `${WIKI}/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`,
    }));
  }
  async function wikiRandom() {
    for (let i = 0; i < 6; i++) {
      const d = await getJson(`${WIKI}/api/rest_v1/page/random/summary`);
      const ok = d.type === 'standard' && (d.extract || '').length > 280 && !/^\d+$/.test(d.title) && !/^(Anexo|Categoría)/.test(d.title);
      if (ok) return { title: d.title, extract: d.extract, url: d.content_urls?.desktop?.page };
    }
    throw new Error('No se encontró un artículo adecuado');
  }

  const firstSentences = (text, n = 2) => (text.match(/[^.!?]+[.!?]+/g) || [text]).slice(0, n).join(' ').trim();

  // Palabras largas frecuentes como conceptos aproximados (solo para temas de serendipia)
  function roughConcepts(text) {
    const stop = new Set('sobre entre durante contra desde hasta donde cuando porque aunque también puede pueden fueron había siendo tiene tienen sus esta este estos estas para como más pero una uno unos unas cual cuales otros otras ellos ellas cuyo cuya según'.split(' '));
    const freq = {};
    for (const w of text.toLowerCase().match(/[a-záéíóúñü]{6,}/g) || []) if (!stop.has(w)) freq[w] = (freq[w] || 0) + 1;
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([w]) => w);
  }

  const levelName = (n) => ['Básico', 'Intermedio', 'Avanzado'][(n || 1) - 1];

  // Reparto del tiempo estimado de un tema entre las etapas de la sesión (minutos).
  // Es una guía, no un cronómetro obligatorio: la persona puede seguir si necesita más tiempo.
  // questions: preguntas de reflexión; words: extensión esperada de la explicación.
  const PLANS = {
    5: { research: 2, reflect: 1, explain: 1.5, close: 0.5, questions: 1, words: 80 },
    10: { research: 4, reflect: 2, explain: 3, close: 1, questions: 2, words: 150 },
    15: { research: 7, reflect: 2, explain: 4.5, close: 1.5, questions: 3, words: 220 },
    20: { research: 10, reflect: 3, explain: 5, close: 2, questions: 3, words: 300 },
  };
  const sessionPlan = (m) => ({ minutes: PLANS[m] ? m : 15, ...(PLANS[m] || PLANS[15]) });
  const findInBank = (title) => [...MV.BANK, ...MV.store.get().extraTopics].find((t) => t.t === title);

  // «Por qué vale la pena»: se arma con datos del propio tema, sin inventar afirmaciones
  function whyText(t) {
    const near = (MV.UNIVERSE.neighbors[t.f] || []).slice(0, 3).map((f) => MV.fam(f).name);
    return `Toca conceptos como ${t.k.slice(0, 3).map((k) => `«${k}»`).join(', ')}${near.length ? ` y conecta con ${near.join(', ')}` : ''}.`;
  }

  async function topicFromBank(t) {
    let wiki = null;
    try { wiki = await wikiSummary(t.w); } catch { /* sin conexión: seguimos con el banco */ }
    return {
      id: t.id, minutes: t.m, title: t.t, family: t.f, discipline: MV.fam(t.f).name, level: levelName(t.n),
      hook: wiki?.extract ? firstSentences(wiki.extract, 3) : '',
      extract: wiki?.extract || '',
      question: t.q, guides: t.g, keyConcepts: t.k, why: whyText(t),
      learn: `Al terminar deberías poder explicar con tus palabras: ${t.g.map((g) => g.replace(/[¿?]/g, '').replace(/^\s*\S/, (c) => c.toLowerCase())).join('; ')}.`,
      wiki, wikiQuery: t.w, origin: 'bank',
    };
  }

  async function topicSerendipia() {
    const a = await wikiRandom();
    return {
      id: null, minutes: 15, title: a.title, family: 'ser', discipline: MV.SERENDIPIA.name, level: 'Variable',
      hook: firstSentences(a.extract, 3), extract: a.extract,
      question: `¿Por qué existe —o por qué importa— «${a.title}»?`,
      guides: [`¿Qué es exactamente «${a.title}» y a qué disciplina pertenece?`, '¿Cuál es su origen o contexto histórico?', '¿Con qué otros conceptos que ya conoces se conecta?'],
      keyConcepts: roughConcepts(a.extract),
      why: 'Lo eligió el azar entre los artículos de Wikipedia: practicarás investigar algo desde cero, sin guion previo.',
      learn: 'Un tema que el azar eligió por ti: practicarás investigar algo desde cero.',
      wiki: a, wikiQuery: a.title, origin: 'serendipia',
    };
  }

  // Prepara un tema. Los temas del banco solo se abren si el calendario diario ya los desbloqueó
  // (el de hoy o uno de días anteriores). opts: title (uno concreto) o serendipia (Wikipedia al azar).
  // Sin opciones, devuelve el descubrimiento de hoy.
  async function newTopic({ title, serendipia } = {}) {
    if (serendipia) {
      try { return await topicSerendipia(); }
      catch { throw Object.assign(new Error('La serendipia necesita conexión a internet.'), { code: 'offline' }); }
    }
    const t = title ? findInBank(title) : MV.daily.today().topic;
    if (!t) throw Object.assign(new Error('Ya descubriste todos los temas del banco.'), { code: 'exhausted' });
    if (t.id && !MV.daily.canAccess(t.id)) throw Object.assign(new Error('Este tema todavía no se desbloquea: cada día se revela uno nuevo.'), { code: 'locked' });
    return topicFromBank(t);
  }

  async function research(topic, query) {
    const results = await wikiSearch(query, 4);
    const top = await Promise.all(results.slice(0, 3).map(async (r) => {
      try { const s = await wikiSummary(r.title); return { ...r, extract: s.extract }; } catch { return { ...r, extract: r.snippet }; }
    }));
    return { results: top };
  }

  // Pista local: señala un concepto clave que aún no aparece en tus notas (3 niveles, cada vez más directa)
  function hint(topic, notes, level) {
    const norm = MV.evaluator.normalize;
    const missing = topic.keyConcepts.filter((k) => !MV.evaluator.mentions(norm(notes), k));
    const pick = missing[level - 1] || missing[0];
    if (!pick) return 'Tus notas ya mencionan los conceptos clave. Ahora intenta conectarlos: ¿qué causa qué?';
    if (level === 1) return `Todavía no aparece en tus notas un concepto que empieza por «${pick.slice(0, 3)}…». ¿Cuál podría ser?`;
    if (level === 2) return `Busca «${pick}» y anota cómo se relaciona con la pregunta central.`;
    return `Investiga «${pick}» y cómo responde a: ${topic.guides[Math.min(level - 1, topic.guides.length - 1)]}`;
  }

  // Otra forma de entender un concepto: molde para construir tu analogía + definición de una fuente pública
  async function explain(topic, concept, style) {
    const frames = (MV.UNIVERSE.analogyFrames[style] || MV.UNIVERSE.analogyFrames.cotidiana)(concept);
    let def = null;
    try {
      const r = await wikiSearch(concept, 1);
      if (r[0]) { const s = await wikiSummary(r[0].title); def = { text: firstSentences(s.extract, 3), url: s.url, title: s.title }; }
    } catch (e) { if (e.code !== 'offline') throw e; }
    return { frames, def, offline: !online() };
  }

  const evaluate = (payload) => ({ mode: 'heuristic', ...MV.evaluator.heuristic(payload) });

  // Definición para el glosario desde Wikipedia (null si no hay conexión o no existe)
  async function define(term) {
    try {
      const r = await wikiSearch(term, 1);
      if (r[0]) { const s = await wikiSummary(r[0].title); return { text: firstSentences(s.extract, 2), source: `Wikipedia: ${s.title}`, url: s.url }; }
    } catch { /* sin conexión */ }
    return null;
  }

  function saveFile(filename, content, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(content instanceof Blob ? content : new Blob([content], { type })); a.download = filename;
    document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 1500);
  }

  // Enlaces a buscadores académicos según la disciplina (se abren en otra pestaña)
  function academicLinks(topic) {
    const q = encodeURIComponent(topic.wikiQuery || topic.title);
    const links = [
      { name: 'Google Académico', url: `https://scholar.google.com/scholar?q=${q}` },
      { name: 'SciELO', url: `https://search.scielo.org/?q=${q}&lang=es` },
      { name: 'Wikipedia', url: `${WIKI}/w/index.php?search=${q}` },
    ];
    const f = topic.family;
    if (['fil', 'der', 'lit', 'psi', 'mat'].includes(f)) links.push({ name: 'Stanford Encyclopedia of Philosophy', url: `https://plato.stanford.edu/search/searcher.py?query=${q}` });
    if (['med', 'psi', 'bio', 'qui'].includes(f)) links.push({ name: 'PubMed', url: `https://pubmed.ncbi.nlm.nih.gov/?term=${q}` });
    if (['fis', 'mat', 'tec', 'est', 'eco'].includes(f)) links.push({ name: 'arXiv', url: `https://arxiv.org/search/?searchtype=all&query=${q}` });
    if (['eco', 'neg'].includes(f)) links.push({ name: 'SSRN', url: `https://papers.ssrn.com/sol3/results.cfm?txtKey_Words=${q}` });
    return links;
  }

  return { online, newTopic, findInBank, sessionPlan, research, hint, explain, evaluate, define, academicLinks, wikiSearch, wikiSummary, saveFile, levelName };
})();
