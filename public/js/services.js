// Capa de servicios: habla con el backend propio (/api/*) y con Wikipedia.
// El frontend NUNCA conoce la API key: solo llama a endpoints del propio servidor.
window.MV = window.MV || {};

MV.SERENDIPIA = { name: 'Serendipia (Wikipedia aleatoria)', color: '#94A3B8' };
MV.fam = (f) => MV.FAMILIES[f] || (f === 'ser' ? MV.SERENDIPIA : { name: f || 'Otra', color: '#94A3B8' });

MV.services = (() => {
  // ai: servidor propio con API key · sample: versión publicada como link (usa la cuenta de Claude de quien la abre)
  const status = { ai: false, sample: false, webSearch: false, model: null, checked: false, hosted: false };
  const runtime = { sample: null, dictation: null, downloads: null };

  async function postJson(url, body, timeoutMs = 90_000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const r = await fetch(url, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: ctrl.signal,
      });
      const data = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(data.error || `Error ${r.status}`);
      return data;
    } finally { clearTimeout(t); }
  }

  // La página publicada en claude.ai expone window.claude.use(...): ahí no hay servidor propio
  async function initRuntime() {
    if (!window.claude || typeof window.claude.use !== 'function') return;
    status.hosted = true;
    const get = (n) => window.claude.use(n).catch(() => null);
    [runtime.sample, runtime.dictation, runtime.downloads] = await Promise.all([get('sample'), get('dictation'), get('downloads')]);
    status.sample = Boolean(runtime.sample);
  }

  async function checkHealth() {
    if (window.claude && typeof window.claude.use === 'function') { await initRuntime(); status.checked = true; return status; }
    try {
      const ctrl = new AbortController();
      setTimeout(() => ctrl.abort(), 4000);
      const r = await fetch('api/health', { signal: ctrl.signal });
      const d = await r.json();
      Object.assign(status, { ai: !!d.ai, webSearch: !!d.webSearch, model: d.model });
    } catch { status.ai = false; }
    status.checked = true;
    return status;
  }
  const aiOn = () => (status.ai || status.sample) && !MV.store.get().settings.forceDemo;

  // Traduce los códigos de error de la versión publicada a mensajes útiles
  function sampleError(e) {
    const code = e?.code || 'upstream_error';
    if (['not_granted', 'sampling_disabled', 'not_declared', 'capability_disabled', 'capability_removed'].includes(code)) {
      status.sample = false; // no volver a preguntar en esta visita
      return new Error('La IA no está disponible en esta visita (no se dio permiso o tu cuenta no lo permite). Sigues en modo demo.');
    }
    if (code === 'rate_limited') return new Error('Llegaste al límite de uso de Claude por ahora. Intenta más tarde.');
    if (code === 'session_expired') return new Error('Tu sesión de Claude expiró: vuelve a iniciar sesión.');
    if (code === 'invalid_json') return new Error('La IA respondió en un formato inesperado. Intenta de nuevo.');
    return new Error('La IA no respondió. Intenta de nuevo en un momento.');
  }

  // Un único punto de entrada para todas las llamadas a la IA
  async function ai(kind, payload, { timeoutMs = 90_000, tier = 'default' } = {}) {
    if (status.ai) return postJson(`api/${kind}`, payload, timeoutMs);
    const P = MV.prompts;
    const prompt = `${P.system}\n\n${kind === 'research' ? P.research(payload, false) : P[kind](payload)}`;
    const opts = { modelTier: tier };
    if (kind === 'topic') opts.cache = false; // «otro tema» siempre debe traer uno nuevo
    try { return await runtime.sample.json(prompt, opts); }
    catch (e) { throw sampleError(e); }
  }

  // --- Wikipedia (API pública con CORS, no necesita clave) ---
  const WIKI = 'https://es.wikipedia.org';
  async function wikiSummary(title) {
    const r = await fetch(`${WIKI}/api/rest_v1/page/summary/${encodeURIComponent(title.replace(/ /g, '_'))}`);
    if (!r.ok) throw new Error('Sin resumen en Wikipedia');
    const d = await r.json();
    return { title: d.title, extract: d.extract || '', url: d.content_urls?.desktop?.page || `${WIKI}/wiki/${encodeURIComponent(title)}`, type: d.type };
  }
  async function wikiSearch(q, limit = 5) {
    const u = `${WIKI}/w/api.php?action=query&list=search&format=json&origin=*&srlimit=${limit}&srsearch=${encodeURIComponent(q)}`;
    const r = await fetch(u);
    if (!r.ok) throw new Error('Búsqueda no disponible');
    const d = await r.json();
    return (d.query?.search || []).map((s) => ({
      title: s.title,
      snippet: s.snippet.replace(/<[^>]+>/g, '').replace(/&quot;/g, '"').replace(/&amp;/g, '&'),
      url: `${WIKI}/wiki/${encodeURIComponent(s.title.replace(/ /g, '_'))}`,
    }));
  }
  async function wikiRandom() {
    for (let i = 0; i < 6; i++) {
      const r = await fetch(`${WIKI}/api/rest_v1/page/random/summary`);
      const d = await r.json();
      const ok = d.type === 'standard' && (d.extract || '').length > 280 && !/^\d+$/.test(d.title) && !/^(Anexo|Categoría)/.test(d.title);
      if (ok) return { title: d.title, extract: d.extract, url: d.content_urls?.desktop?.page };
    }
    throw new Error('No se encontró un artículo adecuado');
  }

  const firstSentences = (text, n = 2) => (text.match(/[^.!?]+[.!?]+/g) || [text]).slice(0, n).join(' ').trim();

  // Extrae palabras largas frecuentes como conceptos aproximados (para serendipia)
  function roughConcepts(text) {
    const stop = new Set('sobre entre durante contra desde hasta donde cuando porque aunque también puede pueden fueron había siendo tiene tienen sus esta este estos estas para como más pero una uno unos unas cual cuales otros otras ellos ellas cuyo cuya según'.split(' '));
    const freq = {};
    for (const w of text.toLowerCase().match(/[a-záéíóúñü]{6,}/g) || []) if (!stop.has(w)) freq[w] = (freq[w] || 0) + 1;
    return Object.entries(freq).sort((a, b) => b[1] - a[1]).slice(0, 7).map(([w]) => w);
  }

  const levelName = (n) => ['Básico', 'Intermedio', 'Avanzado'][(n || 1) - 1];

  async function topicFromBank(t) {
    let wiki = null;
    if (!status.hosted) { try { wiki = await wikiSummary(t.w); } catch { /* sin conexión: seguimos con el banco */ } }
    return {
      title: t.t, family: t.f, discipline: MV.fam(t.f).name, level: levelName(t.n),
      hook: wiki?.extract ? firstSentences(wiki.extract, 3) : '',
      question: t.q, guides: t.g, keyConcepts: t.k,
      learn: `En esta sesión deberías poder explicar con tus palabras: ${t.g.map((g) => g.replace(/[¿?]/g, '').replace(/^\s*\S/, (c) => c.toLowerCase())).join('; ')}.`,
      wiki, wikiQuery: t.w, origin: 'bank',
    };
  }

  async function topicSerendipia() {
    const a = await wikiRandom();
    return {
      title: a.title, family: 'ser', discipline: MV.SERENDIPIA.name, level: 'Variable',
      hook: firstSentences(a.extract, 3),
      question: `¿Por qué existe —o por qué importa— «${a.title}»?`,
      guides: [`¿Qué es exactamente «${a.title}» y a qué disciplina pertenece?`, '¿Cuál es su origen o contexto histórico?', '¿Con qué otros conceptos que ya conoces se conecta?'],
      keyConcepts: roughConcepts(a.extract),
      learn: 'Un tema que el azar eligió por ti: practicarás investigar algo desde cero, sin guion previo.',
      wiki: a, wikiQuery: a.title, origin: 'serendipia',
    };
  }

  // --- Lotes de temas nuevos (cuando el banco se agota) ---
  const BATCH_SIZE = 38; // 2 por disciplina: una sola consulta rinde para semanas
  async function refillTopics() {
    if (!aiOn()) throw Object.assign(new Error('Se necesita la IA para generar temas nuevos.'), { code: 'no_ai' });
    const payload = {
      count: BATCH_SIZE,
      families: Object.entries(MV.FAMILIES).map(([code, f]) => ({ code, name: f.name })),
      exclude: MV.variety.allKnownTitles(),
    };
    let list;
    if (status.ai) list = (await postJson('api/topics-batch', payload, 180_000)).topics;
    else {
      try { list = await runtime.sample.json(`${MV.prompts.system}\n\n${MV.prompts.topicBatch(payload)}`, { cache: false }); }
      catch (e) { throw sampleError(e); }
    }
    // Validación: formato correcto, disciplina conocida y ningún título repetido
    const known = new Set(payload.exclude.map(MV.variety.norm));
    const clean = [];
    for (const t of Array.isArray(list) ? list : []) {
      if (!t || typeof t.t !== 'string' || !MV.FAMILIES[t.f] || typeof t.q !== 'string' || !Array.isArray(t.g) || t.g.length < 3) continue;
      const key = MV.variety.norm(t.t);
      if (!key || known.has(key)) continue;
      known.add(key);
      clean.push({
        t: t.t.slice(0, 120), f: t.f, n: [1, 2, 3].includes(Number(t.n)) ? Number(t.n) : 2, q: String(t.q).slice(0, 300),
        g: t.g.slice(0, 3).map((x) => String(x).slice(0, 200)),
        k: (Array.isArray(t.k) ? t.k : []).slice(0, 8).map((x) => String(x).slice(0, 60)),
        w: String(t.w || t.t).slice(0, 120), ai: true,
      });
    }
    if (!clean.length) throw new Error('La IA no devolvió temas válidos. Intenta de nuevo.');
    MV.store.addExtraTopics(clean);
    return clean.length;
  }

  // --- API pública del módulo ---
  // onStatus: mensajes de progreso para la interfaz. Error con code 'exhausted': no quedan temas sin repetir.
  async function newTopic(opts = {}, onStatus = () => {}) {
    let notice = '';
    const t = await pickTopic(opts, (m) => { notice = m; }, onStatus);
    return notice ? { ...t, notice } : t;
  }
  async function pickTopic({ excludeFamily, excludeTitle, family: forced } = {}, setNotice, onStatus) {
    // 1) Opcional: un tema generado por IA en cada clic (gasta uso de Claude en cada tema)
    if (aiOn() && MV.store.get().settings.aiTopics) {
      const family = forced || MV.variety.pickFamily(excludeFamily);
      try {
        const recent = MV.variety.allKnownTitles().slice(0, 300);
        const d = await ai('topic', { discipline: MV.fam(family).name, facet: MV.variety.pickFacet(), recent }, { timeoutMs: 60_000 });
        let wiki = null;
        if (d.wikiQuery && !status.hosted) { try { wiki = await wikiSummary(d.wikiQuery); } catch { /* opcional */ } }
        return {
          title: d.title, family, discipline: MV.fam(family).name, level: d.level || 'Intermedio',
          hook: d.hook, question: d.question, guides: (d.guides || []).slice(0, 3), learn: d.learn,
          keyConcepts: d.keyConcepts || [], wiki, wikiQuery: d.wikiQuery, origin: 'ai',
        };
      } catch (e) { console.warn('IA no disponible para el tema, uso el banco:', e.message); setNotice(e.message); }
    }

    // 2) Banco de temas sin repetir. Si se agotó, se pide un lote nuevo (una sola consulta).
    if (MV.variety.remaining() === 0) {
      if (!aiOn()) throw Object.assign(new Error('Ya viste todos los temas disponibles.'), { code: 'exhausted' });
      onStatus('Viste todos los temas. Preparando un lote nuevo sin repetidos…');
      const n = await refillTopics();
      setNotice(`Se agregaron ${n} temas nuevos.`);
    }

    // 3) De vez en cuando, un artículo aleatorio de Wikipedia (solo con internet y fuera del link publicado)
    const allowSer = !status.hosted && excludeFamily !== 'ser' && MV.store.get().sessions.length > 0;
    if (allowSer && Math.random() < 0.1) {
      try { return await topicSerendipia(); } catch { /* sin red */ }
    }

    let family = forced && MV.variety.pickLocalTopic(forced, excludeTitle) ? forced : MV.variety.pickFamily(excludeFamily, true);
    let local = family && MV.variety.pickLocalTopic(family, excludeTitle);
    if (!local) { family = MV.variety.pickFamily(null, true); local = family && MV.variety.pickLocalTopic(family, excludeTitle); }
    if (!local) throw Object.assign(new Error('Ya viste todos los temas disponibles.'), { code: 'exhausted' });
    return topicFromBank(local);
  }

  async function research(topic, query) {
    if (aiOn()) {
      const d = await ai('research', { topic: topic.title, discipline: topic.discipline, query }, { timeoutMs: 120_000 });
      return { mode: 'ai', web: status.ai ? d.web !== false : false, ...d };
    }
    if (status.hosted) throw new Error('en este link no hay acceso a Wikipedia; activa la IA o usa los enlaces académicos de abajo');
    const results = await wikiSearch(`${query}`, 4);
    const top = await Promise.all(results.slice(0, 3).map(async (r) => {
      try { const s = await wikiSummary(r.title); return { ...r, extract: s.extract }; } catch { return { ...r, extract: r.snippet }; }
    }));
    return { mode: 'wiki', results: top };
  }

  async function hint(topic, notes, level) {
    if (aiOn()) return (await ai('hint', { topic: topic.title, guides: topic.guides, notes, level }, { tier: 'quick' })).hint;
    // Pista local: señala un concepto clave que aún no aparece en tus notas
    const norm = MV.evaluator.normalize;
    const missing = topic.keyConcepts.filter((k) => !norm(notes).includes(norm(k).slice(0, 5)));
    const pick = missing[level - 1] || missing[0];
    if (!pick) return 'Tus notas ya mencionan los conceptos clave. Ahora intenta conectarlos: ¿qué causa qué?';
    return level >= 3
      ? `Investiga «${pick}» y cómo responde a: ${topic.guides[Math.min(level - 1, 2)]}`
      : `Pista: todavía no aparece en tus notas un concepto que empieza por «${pick.slice(0, 3)}…». ¿Cuál podría ser?`;
  }

  async function explain(topic, concept, style) {
    if (aiOn()) return { mode: 'ai', ...(await ai('explain', { topic: topic.title, concept, style })) };
    if (status.hosted) throw new Error('En este link no hay acceso a Wikipedia. Recarga la página y permite la IA de Claude para obtener explicaciones alternativas.');
    const results = await wikiSearch(concept, 1);
    if (!results.length) throw new Error('No encontré ese concepto en Wikipedia');
    const s = await wikiSummary(results[0].title);
    return { mode: 'wiki', explanation: s.extract, url: s.url, title: s.title };
  }

  async function evaluate(payload) {
    if (aiOn()) {
      try { return { mode: 'ai', ...(await ai('evaluate', payload, { timeoutMs: 120_000 })) }; }
      catch (e) { console.warn('Evaluación IA falló, uso heurística:', e.message); }
    }
    return { mode: 'heuristic', ...MV.evaluator.heuristic(payload) };
  }

  // Definición para el glosario: Wikipedia si hay red; si no, la IA
  async function define(term, topicTitle) {
    try {
      const r = await wikiSearch(term, 1);
      if (r[0]) { const s = await wikiSummary(r[0].title); return { text: s.extract.split('. ').slice(0, 2).join('. ').replace(/\.?$/, '.'), source: `Wikipedia: ${s.title}` }; }
    } catch { /* Wikipedia no disponible (p. ej. en el link publicado) */ }
    if (aiOn()) {
      try { const d = await ai('define', { term, topic: topicTitle }, { tier: 'quick' }); if (d?.definition) return { text: d.definition, source: 'IA' }; }
      catch { /* sin definición */ }
    }
    return null;
  }

  // Descargar un archivo: en el link publicado pasa por el permiso de la plataforma
  const canDownload = (filename) => !status.hosted || (runtime.downloads && /\.(json|txt|md|csv)$/i.test(filename));
  async function saveFile(filename, content, type) {
    if (status.hosted) {
      if (!runtime.downloads) throw new Error('Las descargas no están disponibles aquí.');
      try { await runtime.downloads.save({ filename, data: content }); return true; }
      catch (e) { if (e?.code === 'declined') return false; throw new Error('No se pudo descargar el archivo.'); }
    }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([content], { type })); a.download = filename; a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 1000);
    return true;
  }

  // Enlaces a buscadores académicos según la disciplina (se abren en otra pestaña)
  function academicLinks(topic) {
    const q = encodeURIComponent(topic.wikiQuery || topic.title);
    const links = [
      { name: 'Google Académico', url: `https://scholar.google.com/scholar?q=${q}` },
      { name: 'SciELO', url: `https://search.scielo.org/?q=${q}&lang=es` },
      { name: 'Britannica', url: `https://www.britannica.com/search?query=${q}` },
    ];
    const f = topic.family;
    if (['fil', 'der', 'lit'].includes(f)) links.push({ name: 'Stanford Encyclopedia of Philosophy', url: `https://plato.stanford.edu/search/searcher.py?query=${q}` });
    if (['med', 'psi', 'bio'].includes(f)) links.push({ name: 'PubMed', url: `https://pubmed.ncbi.nlm.nih.gov/?term=${q}` });
    if (['fis', 'mat', 'tec', 'est'].includes(f)) links.push({ name: 'arXiv', url: `https://arxiv.org/search/?searchtype=all&query=${q}` });
    if (['eco', 'neg'].includes(f)) links.push({ name: 'SSRN', url: `https://papers.ssrn.com/sol3/results.cfm?txtKey_Words=${q}` });
    return links;
  }

  return { status, runtime, checkHealth, aiOn, newTopic, refillTopics, research, hint, explain, evaluate, define, academicLinks, wikiSearch, wikiSummary, saveFile, canDownload };
})();
