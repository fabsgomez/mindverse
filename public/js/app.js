// Controlador de la interfaz: navegación, flujo de sesión y renderizado de vistas.
(() => {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const store = MV.store, svc = MV.services;
  const RING = 326.7; // circunferencia del anillo (2πr, r = 52)
  const SPEAK_SECONDS = 180;
  const DRAFT_KEY = 'mindverse:draft';

  // ---------- Utilidades ----------
  function toast(msg) {
    const t = $('#toast'); t.textContent = msg; t.classList.add('show');
    clearTimeout(toast.t); toast.t = setTimeout(() => t.classList.remove('show'), 2600);
  }
  const fmt = (sec) => `${Math.floor(sec / 60)}:${String(Math.max(0, sec % 60)).padStart(2, '0')}`;
  const fmtDate = (d, opts = { day: 'numeric', month: 'short', year: 'numeric' }) => new Date(d).toLocaleDateString('es-PE', opts);
  const words = (s) => (String(s).trim().match(/\S+/g) || []).length;

  // Temporizador basado en la hora real (no se desfasa si la pestaña queda en segundo plano)
  class Countdown {
    constructor(total, onTick, onDone) { Object.assign(this, { total, onTick, onDone, left: total, paused: false }); }
    start() { this.endAt = Date.now() + this.left * 1000; this.iv = setInterval(() => this.tick(), 250); this.tick(); }
    tick() {
      if (this.paused) return;
      const left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000));
      if (left !== this.left || left === this.total) { this.left = left; this.onTick(left); }
      if (left <= 0) { this.stop(); this.onDone(); }
    }
    pause() { this.paused = true; this.left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000)); }
    resume() { this.paused = false; this.endAt = Date.now() + this.left * 1000; }
    stop() { clearInterval(this.iv); }
    elapsed() { return this.total - this.left; }
  }
  function setRing(el, fraction) { el.style.strokeDashoffset = String(RING * (1 - fraction)); }

  // Confirmación propia (en el link publicado el navegador bloquea confirm())
  function askConfirm(message, okLabel = 'Aceptar') {
    const dlg = $('#confirmDlg');
    $('#confirmMsg').textContent = message;
    $('#confirmOk').textContent = okLabel;
    dlg.showModal();
    return new Promise((resolve) => {
      const done = (v) => { dlg.close(); $('#confirmOk').onclick = null; $('#confirmCancel').onclick = null; dlg.oncancel = null; resolve(v); };
      $('#confirmOk').onclick = () => done(true);
      $('#confirmCancel').onclick = () => done(false);
      dlg.oncancel = (e) => { e.preventDefault(); done(false); };
    });
  }

  // ---------- Tema claro/oscuro ----------
  function applyTheme() {
    const pref = store.get().settings.theme;
    const dark = pref === 'dark' || (pref === 'auto' && !matchMedia('(prefers-color-scheme: light)').matches);
    document.documentElement.dataset.theme = dark ? 'dark' : 'light';
    $('meta[name="theme-color"]').content = dark ? '#0F1115' : '#FAF9F6';
  }
  matchMedia('(prefers-color-scheme: light)').addEventListener?.('change', applyTheme);

  // ---------- Navegación ----------
  const FOCUS_VIEWS = ['topic', 'study', 'speak', 'report'];
  function show(view) {
    $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${view}`));
    $$('.nav-item').forEach((b) => { if (b.dataset.nav !== view) b.removeAttribute('aria-current'); else b.setAttribute('aria-current', 'page'); });
    document.body.classList.toggle('focus', FOCUS_VIEWS.includes(view));
    window.scrollTo({ top: 0 });
    $('#main').focus({ preventScroll: true });
    const render = { home: renderHome, library: renderLibrary, glossary: renderGlossary, progress: renderProgress, settings: renderSettings }[view];
    render?.();
  }
  document.addEventListener('click', async (e) => {
    const nav = e.target.closest('[data-nav]');
    if (!nav) return;
    if ((session.timer || session.speakTimer) && !(await askConfirm('Tienes una sesión en curso. ¿Salir? Tu borrador se conservará.', 'Salir'))) return;
    if ($('#modal').open) $('#modal').close();
    stopTimers();
    show(nav.dataset.nav);
  });

  // ---------- Estado de la sesión ----------
  let session = {};
  function stopTimers() { session.timer?.stop(); session.speakTimer?.stop(); session.timer = null; session.speakTimer = null; if (session.listening) { MV.speech.stop(); session.listening = false; } }
  function saveDraft() {
    if (!session.topic || session.done) return; // ya guardada en la biblioteca: no es un borrador
    const { timer, speakTimer, ...rest } = session;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...rest, left: timer?.left ?? rest.left })); } catch { /* sin almacenamiento */ }
  }
  const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch { /* nada */ } };
  const loadDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; } };

  // Estado vacío con ícono (los textos son fijos, no vienen de la usuaria)
  const EMPTY_ICONS = {
    book: '<path d="M4 5a2 2 0 0 1 2-2h13v16H6a2 2 0 0 0-2 2z"/><path d="M4 21a2 2 0 0 1 2-2h13"/>',
    search: '<circle cx="11" cy="11" r="6"/><path d="M20 20l-4.5-4.5"/>',
    words: '<path d="M4 7V5h12v2M10 5v14M7 19h6M15 12h6M18 12v7"/>',
  };
  const emptyState = (icon, text) => `<div class="empty-state"><svg viewBox="0 0 24 24" aria-hidden="true">${EMPTY_ICONS[icon]}</svg><p>${text}</p></div>`;

  // ---------- INICIO ----------
  function renderHome() {
    const s = store.get();
    const h = new Date().getHours();
    const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    $('#greet').textContent = s.settings.name ? `${saludo}, ${s.settings.name}` : saludo;
    const today = fmtDate(new Date(), { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
    $('#today').textContent = today.charAt(0).toUpperCase() + today.slice(1);

    $$('#timeChips .chip').forEach((c) => c.setAttribute('aria-pressed', String(Number(c.dataset.min) === s.settings.minutes)));

    const fams = store.byFamily();
    const explored = Object.keys(MV.FAMILIES).filter((f) => fams[f]).length;
    const statsHtml = `
      <div class="stat"><b>${s.sessions.length}</b><span>temas aprendidos</span></div>
      <div class="stat streak"><b>${store.streak()}</b><span>días de racha</span></div>
      <div class="stat"><b>${explored}<small class="muted">/${Object.keys(MV.FAMILIES).length}</small></b><span>disciplinas exploradas</span></div>
      <div class="stat"><b>${store.totalMinutes()}</b><span>minutos de estudio</span></div>`;
    $('#homeStats').innerHTML = statsHtml;
    $('#famCount').textContent = `${explored} de ${Object.keys(MV.FAMILIES).length}`;
    $('#constellation').innerHTML = Object.entries(MV.FAMILIES).map(([k, f]) =>
      `<span class="star ${fams[k] ? 'on' : ''}" style="--c:${f.color}" title="${fams[k] || 0} sesión(es)"><i></i>${esc(f.name)}</span>`).join('');
    $('#recentList').innerHTML = s.sessions.slice(0, 6).map((x) => `
      <li><button data-open="${x.id}" style="--c:${MV.fam(x.family).color}"><span class="dot"></span><span>${esc(x.title)}</span><small>${fmtDate(x.date, { day: 'numeric', month: 'short' })}</small></button></li>`).join('')
      || `<li>${emptyState('book', 'Aún no hay aprendizajes. Tu primer tema está a un clic.')}</li>`;

    const draft = loadDraft();
    $('#resumeBox').hidden = !draft?.topic;
    if (draft?.topic) $('#resumeTitle').textContent = draft.topic.title;
  }
  $('#timeChips').addEventListener('click', (e) => {
    const c = e.target.closest('.chip'); if (!c) return;
    store.setSettings({ minutes: Number(c.dataset.min) }); renderHome();
  });
  $('#recentList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openSession(b.dataset.open); });
  $('#resumeBtn').addEventListener('click', () => {
    const d = loadDraft(); if (!d) return;
    session = { ...d, timer: null };
    if (d.stage === 'speak') { showSpeakIntro(); return; }
    startStudy(d.left);
  });
  $('#discardBtn').addEventListener('click', () => { clearDraft(); renderHome(); });

  // ---------- REVELACIÓN DEL TEMA ----------
  async function surprise(opts = {}) {
    const btn = $('#surpriseBtn'); btn.classList.add('loading'); btn.disabled = true;
    $('#anotherBtn').disabled = true;
    show('topic');
    $('#topicCard').hidden = true; $('#reel').hidden = false; $('#exhausted').hidden = true;
    $('#reelNote').textContent = '';
    // Animación tipo ruleta con nombres de disciplinas mientras se genera el tema
    const names = Object.values(MV.FAMILIES).map((f) => f.name).sort(() => Math.random() - 0.5);
    const track = $('#reelTrack');
    track.style.transition = 'none'; track.style.transform = 'translateY(0)';
    track.innerHTML = [...names, ...names].map((n) => `<div>${esc(n)}</div>`).join('');
    requestAnimationFrame(() => { track.style.transition = ''; track.style.transform = `translateY(-${64 * (names.length + 3)}px)`; });
    const started = Date.now();
    let topic;
    try { topic = await svc.newTopic(opts, (m) => { $('#reelNote').textContent = m; }); }
    catch (e) {
      btn.classList.remove('loading'); btn.disabled = false; $('#anotherBtn').disabled = false;
      if (e.code === 'exhausted') { showExhausted(); return; }
      toast(e.message || 'No pude preparar un tema. Intenta otra vez.'); console.error(e); show('home'); return;
    }
    await new Promise((r) => setTimeout(r, Math.max(0, 1500 - (Date.now() - started))));
    btn.classList.remove('loading'); btn.disabled = false; $('#anotherBtn').disabled = false;
    store.markSeen(topic.title);
    if (topic.notice) toast(topic.notice);
    updatePill();
    session = { topic, notes: '', sources: [], checks: [], hints: 0, research: [] };
    renderTopic(topic);
  }
  // Pantalla cuando ya no quedan temas sin repetir
  function showExhausted() {
    $('#reel').hidden = true; $('#reelNote').textContent = ''; $('#topicCard').hidden = true;
    $('#exhausted').hidden = false;
    const total = store.get().seenTopics.length;
    $('#exhaustedText').textContent = svc.aiOn()
      ? `Ya exploraste ${total} temas. Genera un lote nuevo: una sola consulta a la IA agrega unos 38 temas sin repetir ninguno.`
      : `Ya exploraste ${total} temas y Mindverse no repite ninguno. Para seguir, activa la IA (una consulta agrega unos 38 temas nuevos) o agrega temas al banco desde el código.`;
    $('#refillBtn').hidden = !svc.aiOn();
  }
  async function refill(btn) {
    btn.disabled = true; const label = btn.textContent; btn.textContent = 'Generando temas nuevos… (puede tardar un minuto)';
    try { const n = await svc.refillTopics(); toast(`Se agregaron ${n} temas nuevos`); return true; }
    catch (e) { toast(e.message); return false; }
    finally { btn.disabled = false; btn.textContent = label; renderSettingsTopics(); }
  }
  $('#refillBtn').addEventListener('click', async () => { if (await refill($('#refillBtn'))) surprise(); });

  function renderTopic(t) {
    $('#reel').hidden = true; $('#reelNote').textContent = '';
    const card = $('#topicCard'); card.hidden = false;
    $('#view-topic').style.setProperty('--disc', MV.fam(t.family).color);
    $('#tDisc').textContent = t.discipline;
    $('#tLevel').textContent = t.level;
    $('#tTitle').textContent = t.title;
    $('#tHook').textContent = t.hook || '';
    $('#tHook').hidden = !t.hook;
    // Introducción recortada a 5 líneas; el botón aparece solo si el texto no cabe
    $('#tHook').classList.add('clamped');
    requestAnimationFrame(() => { const h = $('#tHook'); $('#tHookMore').hidden = !t.hook || h.scrollHeight <= h.clientHeight + 2; });
    $('#tSource').innerHTML = t.wiki?.url
      ? `Introducción basada en <a href="${esc(t.wiki.url)}" target="_blank" rel="noopener">Wikipedia: ${esc(t.wiki.title)}</a> (fuente de consulta inicial, no académica).`
      : t.origin === 'ai' ? 'Introducción generada por IA. Verifícala durante tu investigación.' : '';
    $('#tQuestion').textContent = t.question;
    $('#tGuides').innerHTML = t.guides.map((g) => `<li>${esc(g)}</li>`).join('');
    $('#tLearn').textContent = t.learn || '';
    $('#startBtn').textContent = `Empezar ${store.get().settings.minutes} minutos`;
    scrollTo(0, 0); $('#startBtn').focus({ preventScroll: true });
  }
  $('#tHookMore').addEventListener('click', () => { $('#tHook').classList.remove('clamped'); $('#tHookMore').hidden = true; });
  $('#surpriseBtn').addEventListener('click', () => surprise());
  // «Explorar otro tema» desde el inicio: fuerza una disciplina aún no explorada (o la menos explorada)
  $('#exploreBtn').addEventListener('click', () => {
    const counts = store.byFamily();
    const fams = Object.keys(MV.FAMILIES);
    const min = Math.min(...fams.map((f) => counts[f] || 0));
    const pool = fams.filter((f) => (counts[f] || 0) === min);
    surprise({ family: pool[Math.floor(Math.random() * pool.length)] });
  });
  $('#anotherBtn').addEventListener('click', () => surprise({ excludeFamily: session.topic?.family, excludeTitle: session.topic?.title }));
  $('#backHomeBtn').addEventListener('click', () => show('home'));
  $('#startBtn').addEventListener('click', () => startStudy());

  // ---------- SESIÓN DE INVESTIGACIÓN ----------
  function startStudy(leftSeconds) {
    const t = session.topic;
    const total = store.get().settings.minutes * 60;
    session.total = session.total || total;
    session.stage = 'study';
    session.startedAt = session.startedAt || Date.now();
    show('study');
    $('#view-study').style.setProperty('--disc', MV.fam(t.family).color);
    $('#sDisc').textContent = t.discipline;
    $('#sTitle').textContent = t.title;
    $('#sQuestion').textContent = t.question;
    $('#sGuides').innerHTML = t.guides.map((g, i) => `<li><label><input type="checkbox" data-i="${i}" ${session.checks.includes(i) ? 'checked' : ''}><span>${esc(g)}</span></label></li>`).join('');
    $('#notes').value = session.notes || '';
    updateNotesCount();
    $('#hintOut').hidden = true; $('#explainOut').hidden = true;
    $('#results').innerHTML = session.research?.length ? '' : '<p class="loading-line">Empieza buscando la primera pregunta orientadora.</p>';
    $('#searchInput').value = t.wikiQuery || t.title;
    $('#researchMode').textContent = svc.aiOn()
      ? (svc.status.ai && svc.status.webSearch ? 'Investigación con IA y búsqueda web: cada respuesta trae sus fuentes.'
        : 'Investigación con IA sin acceso a internet: responde con lo que sabe y te dice dónde verificarlo. Contrasta con los enlaces académicos.')
      : svc.status.hosted ? 'Modo demo: en este link no hay acceso a Wikipedia. Usa los enlaces académicos o permite la IA de Claude.'
        : 'Modo demo: resultados de Wikipedia en español. Úsalos como punto de partida y contrasta con las fuentes académicas.';
    $('#academicLinks').innerHTML = svc.academicLinks(t).map((l) => `<a class="chip" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`).join('');
    renderSources();
    selectTab('research');
    $('#pauseBtn').textContent = 'Pausar';
    $('#view-study').classList.remove('paused');

    const ring = $('#studyRing');
    const left = leftSeconds ?? session.total;
    session.timer = new Countdown(session.total, (l) => {
      $('#studyTime').textContent = fmt(l);
      setRing(ring, l / session.total);
      ring.classList.toggle('low', l <= 60);
      if (l % 10 === 0) saveDraft();
    }, () => finishStudy(true));
    session.timer.left = left;
    session.timer.start();
    saveDraft();
  }
  function finishStudy(auto) {
    if (!session.timer && !auto) return;
    session.researchSeconds = session.timer ? session.timer.elapsed() : session.total;
    session.timer?.stop(); session.timer = null;
    session.notes = $('#notes').value;
    if (auto) toast('¡Tiempo! Hora de explicar.');
    showSpeakIntro();
  }
  $('#finishEarlyBtn').addEventListener('click', () => finishStudy(false));
  $('#pauseBtn').addEventListener('click', () => {
    const t = session.timer; if (!t) return;
    if (t.paused) { t.resume(); $('#pauseBtn').textContent = 'Pausar'; $('#view-study').classList.remove('paused'); }
    else { t.pause(); $('#pauseBtn').textContent = 'Reanudar'; $('#view-study').classList.add('paused'); saveDraft(); }
  });
  $('#sGuides').addEventListener('change', (e) => {
    const i = Number(e.target.dataset.i);
    session.checks = e.target.checked ? [...new Set([...session.checks, i])] : session.checks.filter((x) => x !== i);
    saveDraft();
  });

  // Pestañas
  function selectTab(name) {
    $$('.tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.tab === name)));
    $$('.tabpanel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  }
  $('.tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) selectTab(t.dataset.tab); });

  // Notas
  function updateNotesCount() { $('#notesCount').textContent = `${words($('#notes').value)} palabras`; }
  $('#notes').addEventListener('input', () => { session.notes = $('#notes').value; updateNotesCount(); clearTimeout(saveDraft.t); saveDraft.t = setTimeout(saveDraft, 800); });
  $('#saveWordBtn').addEventListener('click', async () => {
    const ta = $('#notes');
    const term = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
    if (!term) { toast('Selecciona primero una palabra en tus notas.'); return; }
    const def = await svc.define(term, session.topic.title);
    const definition = def ? `${def.text} (${def.source})` : '';
    store.addWord({ term, definition, topic: session.topic.title, family: session.topic.family });
    session.words = [...(session.words || []), term];
    toast(`«${term}» guardada en tu glosario`);
  });

  // Investigación
  $('#searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#searchInput').value.trim(); if (!q) return;
    const btn = e.submitter || $('#searchForm button'); btn.disabled = true;
    $('#results').innerHTML = `<p class="loading-line">${svc.aiOn() ? 'Investigando en fuentes confiables… puede tardar unos segundos.' : 'Buscando en Wikipedia…'}</p>`;
    try {
      const r = await svc.research(session.topic, q);
      session.research.push({ q, at: Date.now() });
      renderResults(r);
    } catch (err) {
      const msg = svc.status.hosted && !svc.aiOn()
        ? 'En este link no hay acceso a Wikipedia. Usa los enlaces académicos de abajo o recarga la página y permite la IA de Claude.'
        : `No se pudo completar la búsqueda (${err.message === 'Failed to fetch' ? 'sin conexión con el servicio' : err.message}). Revisa tu conexión o usa los enlaces académicos de abajo.`;
      $('#results').innerHTML = `<p class="warn">${esc(msg)}</p>`;
    } finally { btn.disabled = false; }
  });
  function sourceActions(url, title) {
    return `<div class="actions"><a href="${esc(url)}" target="_blank" rel="noopener">Abrir fuente</a><button data-add-src="${esc(url)}" data-title="${esc(title)}">Guardar como fuente</button><button data-to-notes="${esc(title)}">Llevar a notas</button></div>`;
  }
  function renderResults(r) {
    if (r.mode === 'ai') {
      const facts = (r.facts || []).map((f) => `<li><span class="tag fact">Hecho</span>${esc(f)}</li>`).join('');
      const hyps = (r.hypotheses || []).map((h) => `<li><span class="tag hyp">Hipótesis o debate</span>${esc(h)}</li>`).join('');
      const srcs = (r.sources || []).map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a> <button class="link" data-add-src="${esc(s.url)}" data-title="${esc(s.title)}">Guardar</button></li>`).join('');
      $('#results').innerHTML = `<div class="result"><p>${esc(r.answer)}</p>
        ${facts || hyps ? `<ul class="fact-list">${facts}${hyps}</ul>` : ''}
        <h4 style="margin-top:14px">${r.web === false ? 'Dónde verificar' : 'Fuentes consultadas'}</h4>
        ${srcs ? `<ul class="fact-list">${srcs}</ul>`
          : r.web === false ? `<p class="muted small">Respuesta sin búsqueda web, basada en lo que la IA ya sabe. Verifícala en:</p><ul class="fact-list">${(r.verifyIn || []).map((v) => `<li>${esc(v)}</li>`).join('')}</ul>`
          : '<p class="warn">La IA no devolvió fuentes verificables para esta respuesta: tómala con cautela.</p>'}
        <div class="actions"><button data-to-notes-text="${esc(r.answer)}">Llevar resumen a notas</button></div></div>`;
      return;
    }
    if (!r.results.length) { $('#results').innerHTML = '<p class="loading-line">Sin resultados. Prueba con otras palabras o un término más general.</p>'; return; }
    $('#results').innerHTML = r.results.map((x) => `
      <div class="result"><h4>${esc(x.title)}</h4><p>${esc(x.extract)}</p>${sourceActions(x.url, `Wikipedia: ${x.title}`)}</div>`).join('');
  }
  $('#results').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add-src]');
    if (add) {
      if (!session.sources.find((s) => s.url === add.dataset.addSrc)) session.sources.push({ url: add.dataset.addSrc, title: add.dataset.title });
      renderSources(); saveDraft(); toast('Fuente guardada'); return;
    }
    const tn = e.target.closest('[data-to-notes]'); const tt = e.target.closest('[data-to-notes-text]');
    if (tn || tt) {
      const text = tt ? tt.dataset.toNotesText : tn.closest('.result').querySelector('p').textContent;
      const ta = $('#notes');
      ta.value = `${ta.value ? ta.value + '\n\n' : ''}[${tn ? tn.dataset.toNotes : 'Investigación'}] ${text}\n→ Mi interpretación: `;
      session.notes = ta.value; updateNotesCount(); saveDraft(); selectTab('notes');
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  });
  function renderSources() {
    $('#srcCount').textContent = session.sources.length;
    $('#sourcesList').innerHTML = session.sources.map((s, i) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a><button data-del-src="${i}" aria-label="Quitar fuente">✕</button></li>`).join('')
      || '<li class="muted">Aún no guardaste fuentes.</li>';
  }
  $('#sourcesList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del-src]'); if (!b) return;
    session.sources.splice(Number(b.dataset.delSrc), 1); renderSources(); saveDraft();
  });

  // Pista y explicación alternativa
  $('#hintBtn').addEventListener('click', async () => {
    const btn = $('#hintBtn'); btn.disabled = true;
    session.hints = Math.min(3, (session.hints || 0) + 1);
    try {
      const h = await svc.hint(session.topic, $('#notes').value, session.hints);
      $('#hintOut').textContent = h; $('#hintOut').hidden = false;
      btn.textContent = session.hints < 3 ? 'Otra pista, más directa' : 'Última pista usada';
    } catch (e) { toast(`Sin pista: ${e.message}`); }
    finally { btn.disabled = session.hints >= 3; }
  });
  $('#explainForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const concept = $('#explainConcept').value.trim(); if (!concept) return;
    const out = $('#explainOut'); out.hidden = false; out.innerHTML = '<p class="loading-line">Preparando otra explicación…</p>';
    try {
      const r = await svc.explain(session.topic, concept, $('#explainForm [name=style]:checked').value);
      out.innerHTML = r.mode === 'ai'
        ? `<p>${esc(r.explanation)}</p>${r.analogy ? `<p><strong>Analogía:</strong> ${esc(r.analogy)}</p>` : ''}${r.caveat ? `<p><em>Dónde falla la analogía: ${esc(r.caveat)}</em></p>` : ''}`
        : `<p>${esc(r.explanation)}</p><p><em>Modo demo: esta es la definición de Wikipedia, no una reformulación. Con IA activa obtendrás analogías adaptadas al estilo elegido.</em> <a href="${esc(r.url)}" target="_blank" rel="noopener">Leer más</a></p>`;
    } catch (err) { out.innerHTML = `<p class="warn">${esc(err.message)}</p>`; }
  });

  // ---------- SPEAKING ----------
  function showSpeakIntro() {
    session.stage = 'speak'; saveDraft();
    show('speak');
    $('#speakIntro').hidden = false; $('#speakLive').hidden = true;
    $('#spTopic').textContent = session.topic.title;
    $('#view-speak').style.setProperty('--disc', MV.fam(session.topic.family).color);
    const w = $('#speakWarn');
    if (!MV.speech.isSupported()) {
      w.hidden = false;
      w.textContent = svc.status.hosted
        ? 'En esta versión compartida el dictado por voz no está disponible para ti (solo funciona en Chrome o en la app de escritorio de Claude, y no para cuentas de fuera de la organización de quien creó la página). Escribe tu explicación como si la dijeras en voz alta.'
        : 'Tu navegador no tiene reconocimiento de voz (por ejemplo, Firefox). Usa Chrome, Edge o Safari para hablar, o escribe tu explicación.';
      $('#micBtn').textContent = 'Escribir mi explicación';
    } else { w.hidden = true; $('#micBtn').textContent = 'Activar micrófono y empezar'; }
  }
  $('#micBtn').addEventListener('click', async () => {
    if (!MV.speech.isSupported()) return startSpeaking(false);
    // El dictado de la plataforma debe arrancar directo desde el clic, sin esperas previas
    if (MV.speech.mode() === 'dictation') return startSpeaking(true);
    const btn = $('#micBtn'); btn.disabled = true;
    try { await MV.speech.requestMic(); startSpeaking(true); }
    catch (e) {
      const w = $('#speakWarn'); w.hidden = false;
      w.textContent = e.name === 'NotAllowedError'
        ? 'No diste permiso al micrófono. Actívalo desde el candado de la barra de direcciones, o escribe tu explicación.'
        : `No se pudo usar el micrófono: ${e.message}`;
    } finally { btn.disabled = false; }
  });
  $('#typeInsteadBtn').addEventListener('click', () => startSpeaking(false));

  function startSpeaking(voice) {
    session.voice = voice;
    $('#speakIntro').hidden = true; $('#speakLive').hidden = false;
    $('#transcript').hidden = !voice; $('#typedExplanation').hidden = voice;
    $('#listening').textContent = voice ? 'Escuchando…' : 'Escribe como si se lo explicaras a alguien';
    $('#listening').classList.toggle('typing', !voice);
    $('.final', $('#transcript')).textContent = ''; $('.interim', $('#transcript')).textContent = '';
    $('#typedExplanation').value = '';
    const orb = $('#orb');
    if (voice) {
      MV.speech.start({
        onText: (fin, interim) => {
          $('.final', $('#transcript')).textContent = fin;
          $('.interim', $('#transcript')).textContent = interim ? ` ${interim}` : '';
          $('#transcript').scrollTop = 1e6;
        },
        onLevel: (l) => { orb.style.setProperty('--lvl', l.toFixed(2)); clearTimeout(orb.t); orb.t = setTimeout(() => orb.style.setProperty('--lvl', 0), 300); },
        onError: (m) => toast(m),
        onDenied: (m) => { toast(m); switchToTyping(); },
      });
      session.listening = true;
    } else { $('#typedExplanation').focus(); }
    const ring = $('#speakRing');
    session.speakTimer = new Countdown(SPEAK_SECONDS, (l) => {
      $('#speakTime').textContent = fmt(l); setRing(ring, l / SPEAK_SECONDS); ring.classList.toggle('low', l <= 20);
    }, () => finishSpeaking());
    session.speakTimer.start();
  }
  // Si el micrófono falla a mitad de camino, seguimos con el mismo reloj pero escribiendo
  function switchToTyping() {
    if (!session.voice) return;
    const said = $('.final', $('#transcript')).textContent;
    MV.speech.stop(); session.listening = false; session.voice = false;
    $('#transcript').hidden = true; $('#typedExplanation').hidden = false;
    $('#typedExplanation').value = said ? `${said} ` : '';
    $('#listening').textContent = 'Escribe como si se lo explicaras a alguien';
    $('#typedExplanation').focus();
  }

  async function finishSpeaking() {
    if (session.finishing) return; session.finishing = true;
    session.speakSeconds = session.speakTimer?.elapsed() || SPEAK_SECONDS;
    session.speakTimer?.stop(); session.speakTimer = null;
    let transcript = '';
    if (session.voice) {
      const fin = await MV.speech.stop(); session.listening = false;
      const interim = $('.interim', $('#transcript')).textContent;
      transcript = `${fin}${interim}`.trim();
    } else transcript = $('#typedExplanation').value.trim();
    session.transcript = transcript;
    session.finishing = false;
    await analyze();
  }
  $('#stopSpeakBtn').addEventListener('click', finishSpeaking);

  // ---------- INFORME ----------
  async function analyze() {
    show('report');
    $('#analyzing').hidden = false; $('#report').hidden = true;
    const t = session.topic;
    const ev = await svc.evaluate({
      topic: t.title, discipline: t.discipline, guides: t.guides, keyConcepts: t.keyConcepts,
      notes: session.notes, transcript: session.transcript, speakSeconds: session.speakSeconds, approx: t.origin === 'serendipia',
    });
    const saved = store.addSession({
      date: Date.now(), title: t.title, family: t.family, discipline: t.discipline, level: t.level,
      question: t.question, guides: t.guides, origin: t.origin,
      researchSeconds: session.researchSeconds || 0, speakSeconds: session.speakSeconds || 0,
      notes: session.notes, transcript: session.transcript, voice: session.voice,
      sources: [...session.sources, ...(t.wiki?.url ? [{ url: t.wiki.url, title: `Wikipedia: ${t.wiki.title}` }] : [])]
        .filter((s, i, arr) => arr.findIndex((x) => x.url === s.url) === i),
      evaluation: ev,
      concepts: [...new Set([...(ev.newConcepts || []), ...(session.words || [])])],
    });
    session.done = true; clearDraft();
    $('#analyzing').hidden = true;
    const rep = $('#report'); rep.hidden = false;
    rep.innerHTML = reportHtml(saved, true);
    requestAnimationFrame(() => animateReport(rep));
  }
  const CRIT = [['comprension', 'Comprensión del tema'], ['precision', 'Precisión conceptual'], ['claridad', 'Claridad al comunicar'], ['relacion', 'Relación entre conceptos'], ['profundidad', 'Profundidad del razonamiento']];
  function list(title, items, color) {
    if (!items?.length) return '';
    return `<div class="panel" style="--c:${color}"><h3>${title}</h3><ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>`;
  }
  function reportHtml(s, fresh) {
    const ev = s.evaluation || {};
    const color = MV.fam(s.family).color;
    const note = ev.mode === 'ai'
      ? 'Evaluación generada por IA a partir de tu transcripción. Es orientativa: el reconocimiento de voz puede haber alterado algunas palabras.'
      : 'Evaluación heurística (modo demo, sin IA): mide cobertura de conceptos clave, conectores lógicos, ejemplos y fluidez. No puede verificar si lo que dijiste es correcto ni detectar errores conceptuales. Configura la API para una evaluación completa.';
    const crit = CRIT.map(([k, label]) => {
      const v = ev.scores?.[k];
      return v == null
        ? `<div class="crit"><span>${label}</span><span class="na">No evaluable sin IA</span></div>`
        : `<div class="crit"><span>${label}</span><div class="bar"><i data-w="${v * 10}"></i></div><b>${v}</b></div>`;
    }).join('');
    const metrics = ev.metrics ? `<p class="muted small">${ev.metrics.words} palabras · ≈${ev.metrics.wpm} palabras por minuto</p>` : '';
    return `
      <div class="report-top" style="--disc:${color}">
        <div class="score-ring"><svg class="ring" viewBox="0 0 120 120"><circle class="ring-bg" cx="60" cy="60" r="52"/><circle class="ring-fg" data-score="${ev.overall || 0}" cx="60" cy="60" r="52" style="stroke-dashoffset:${RING}"/></svg><b>${ev.overall ?? '–'}</b><small>de 100</small></div>
        <div>
          <span class="disc" style="--disc:${color}">${esc(s.discipline)}</span>
          <h1 style="margin:6px 0 10px">${esc(s.title)}</h1>
          <p>${esc(ev.summary || '')}</p>
          ${metrics}
          <p class="mode-note">${note}</p>
        </div>
      </div>
      <div class="panel criteria" style="--disc:${color}">${crit}</div>
      <div class="report-cols">
        ${list('Lo que explicaste correctamente', ev.correct, 'var(--ok)')}
        ${list('Lo que entendiste parcialmente', ev.partial, 'var(--chalk)')}
        ${list('Errores conceptuales', ev.errors, 'var(--danger)')}
        ${list('Información importante que omitiste', ev.omissions, 'var(--danger)')}
        ${list('Para investigar de nuevo', ev.reinvestigate, 'var(--accent)')}
        ${list('Forma de comunicar', ev.style, 'var(--muted)')}
      </div>
      ${ev.complement ? `<div class="panel complement"><h3>Explicación complementaria</h3><p>${esc(ev.complement)}</p></div>` : ''}
      ${s.concepts?.length ? `<div class="panel"><h3>Conceptos incorporados</h3><div class="chips" style="margin-top:10px">${s.concepts.map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</div></div>` : ''}
      <details class="panel transcript-box"><summary>Tu explicación (${s.voice ? 'transcripción de voz' : 'texto'})</summary><p>${esc(s.transcript || 'Sin contenido.')}</p></details>
      ${s.notes ? `<details class="panel transcript-box"><summary>Tus notas</summary><p>${esc(s.notes)}</p></details>` : ''}
      ${s.sources?.length ? `<div class="panel"><h3>Fuentes consultadas</h3><ul>${s.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></li>`).join('')}</ul></div>` : ''}
      ${fresh ? `<div class="report-actions"><button class="btn primary" data-again>Otro tema</button><button class="btn ghost" data-nav="library">Ir a mi biblioteca</button><button class="btn ghost" data-nav="home">Inicio</button></div>` : ''}`;
  }
  function animateReport(root) {
    $$('.bar i', root).forEach((b) => { b.style.width = `${b.dataset.w}%`; });
    const r = $('.score-ring .ring-fg', root); if (r) setRing(r, Number(r.dataset.score) / 100);
  }
  document.addEventListener('click', (e) => { if (e.target.closest('[data-again]')) surprise(); });

  // ---------- BIBLIOTECA ----------
  function renderLibrary() {
    // Filtros en píldoras: «Todas» y solo las disciplinas que ya tienen fichas
    const used = [...new Set(store.get().sessions.map((s) => s.family))];
    if (!used.includes(libFam)) libFam = '';
    $('#libFamily').hidden = used.length < 2;
    $('#libFamily').innerHTML = [['', 'Todas', ''], ...used.map((k) => [k, MV.fam(k).name, MV.fam(k).color])]
      .map(([k, name, c]) => `<button class="chip" data-fam="${k}" aria-pressed="${k === libFam}"${c ? ` style="--c:${c}"` : ''}>${c ? '<i></i>' : ''}${esc(name)}</button>`).join('');
    const q = MV.evaluator.normalize($('#libSearch').value);
    const fam = libFam;
    const items = store.get().sessions.filter((s) => (!fam || s.family === fam) && (!q || MV.evaluator.normalize(`${s.title} ${s.discipline} ${s.notes} ${s.transcript}`).includes(q)));
    $('#libraryList').innerHTML = items.map((s) => `
      <button class="lib-card" data-open="${s.id}" style="--c:${MV.fam(s.family).color}">
        <span class="disc" style="--disc:${MV.fam(s.family).color}">${esc(s.discipline)}</span>
        <h3>${esc(s.title)}</h3>
        <span class="meta"><span>${fmtDate(s.date)}</span><span class="score">${s.evaluation?.overall ?? '–'}/100</span></span>
      </button>`).join('') || (store.get().sessions.length
        ? emptyState('search', 'Nada coincide con tu búsqueda.')
        : emptyState('book', 'Tu biblioteca está vacía. Completa tu primera sesión para crear tu primera ficha.'));
  }
  let libFam = '';
  $('#libSearch').addEventListener('input', renderLibrary);
  $('#libFamily').addEventListener('click', (e) => { const b = e.target.closest('[data-fam]'); if (b) { libFam = b.dataset.fam; renderLibrary(); } });
  $('#libraryList').addEventListener('click', (e) => { const b = e.target.closest('[data-open]'); if (b) openSession(b.dataset.open); });

  function openSession(id) {
    const s = store.get().sessions.find((x) => x.id === id); if (!s) return;
    const mins = Math.round((s.researchSeconds || 0) / 60);
    $('#modalBody').innerHTML = `<p class="muted">${fmtDate(s.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${mins} min de investigación</p>
      <div class="report">${reportHtml(s, false)}</div>
      <button class="btn danger small" data-del-session="${s.id}">Eliminar esta ficha</button>`;
    const m = $('#modal'); m.showModal();
    requestAnimationFrame(() => animateReport($('#modalBody')));
  }
  $('#modalClose').addEventListener('click', () => $('#modal').close());
  $('#modal').addEventListener('click', (e) => {
    if (e.target === $('#modal')) $('#modal').close();
    const d = e.target.closest('[data-del-session]');
    if (d) {
      const id = d.dataset.delSession;
      $('#modal').close();
      askConfirm('¿Eliminar esta ficha de aprendizaje? No se puede deshacer.', 'Eliminar').then((ok) => {
        if (ok) { store.deleteSession(id); toast('Ficha eliminada'); }
        renderLibrary(); renderHome();
      });
    }
  });

  // ---------- GLOSARIO ----------
  function renderGlossary() {
    const q = MV.evaluator.normalize($('#glSearch').value);
    const items = store.get().glossary.filter((g) => !q || MV.evaluator.normalize(`${g.term} ${g.definition}`).includes(q));
    $('#glossaryList').innerHTML = items.map((g) => `<div class="entry"><dt>${esc(g.term)}</dt><dd>${esc(g.definition || 'Sin definición todavía.')}</dd>${g.topic ? `<small>De: ${esc(g.topic)}</small>` : ''}<button data-del-word="${g.id}" aria-label="Eliminar ${esc(g.term)}">✕</button></div>`).join('')
      || emptyState('words', 'Guarda palabras nuevas desde tus notas o escríbelas aquí.');
  }
  $('#wordForm').addEventListener('submit', (e) => {
    e.preventDefault();
    store.addWord({ term: $('#wTerm').value.trim(), definition: $('#wDef').value.trim() });
    $('#wTerm').value = ''; $('#wDef').value = ''; renderGlossary(); toast('Palabra guardada');
  });
  $('#wLookup').addEventListener('click', async () => {
    const term = $('#wTerm').value.trim(); if (!term) { toast('Escribe primero la palabra.'); return; }
    const btn = $('#wLookup'); btn.disabled = true;
    const def = await svc.define(term);
    btn.disabled = false;
    if (def) $('#wDef').value = `${def.text} (${def.source})`;
    else toast(svc.status.hosted ? 'Sin Wikipedia en este link: permite la IA o escribe tu definición.' : 'No encontré una definición. Escríbela con tus palabras.');
  });
  $('#glSearch').addEventListener('input', renderGlossary);
  $('#glossaryList').addEventListener('click', (e) => { const b = e.target.closest('[data-del-word]'); if (b) { store.deleteWord(b.dataset.delWord); renderGlossary(); } });

  // ---------- PROGRESO ----------
  let calMonth = new Date(); calMonth.setDate(1);
  function renderProgress() {
    const s = store.get();
    const fams = store.byFamily();
    const scores = s.sessions.map((x) => x.evaluation?.overall).filter((x) => typeof x === 'number');
    const avg = scores.length ? Math.round(scores.reduce((a, b) => a + b, 0) / scores.length) : '–';
    $('#progStats').innerHTML = `
      <div class="stat"><b>${s.sessions.length}</b><span>sesiones</span></div>
      <div class="stat streak"><b>${store.streak()}</b><span>días de racha</span></div>
      <div class="stat"><b>${avg}</b><span>comprensión media</span></div>
      <div class="stat"><b>${s.glossary.length}</b><span>palabras en el glosario</span></div>`;
    // Calendario
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    $('#calTitle').textContent = calMonth.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
    const perDay = {};
    for (const x of s.sessions) { const k = store.dayKey(x.date); perDay[k] = (perDay[k] || 0) + 1; }
    const offset = (new Date(y, m, 1).getDay() + 6) % 7; // semana empieza en lunes
    const days = new Date(y, m + 1, 0).getDate();
    const todayK = store.dayKey();
    let html = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span class="dow">${d}</span>`).join('');
    html += '<span></span>'.repeat(offset);
    for (let d = 1; d <= days; d++) {
      const k = store.dayKey(new Date(y, m, d)); const n = perDay[k] || 0;
      html += `<span class="day ${n >= 2 ? 'l2' : n ? 'l1' : ''} ${k === todayK ? 'today' : ''}" title="${n} sesión(es)">${d}</span>`;
    }
    $('#calendar').innerHTML = html;
    // Barras por disciplina
    const max = Math.max(1, ...Object.values(fams));
    const all = [...Object.entries(MV.FAMILIES), ['ser', MV.SERENDIPIA]].filter(([k]) => k !== 'ser' || fams.ser);
    $('#famBars').innerHTML = all.sort((a, b) => (fams[b[0]] || 0) - (fams[a[0]] || 0)).map(([k, f]) =>
      `<div class="bar-row" style="--c:${f.color}"><span title="${esc(f.name)}">${esc(f.name)}</span><span class="track"><i style="width:${((fams[k] || 0) / max) * 100}%"></i></span><b>${fams[k] || 0}</b></div>`).join('');
  }
  $('#calPrev').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() - 1); renderProgress(); });
  $('#calNext').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() + 1); renderProgress(); });

  // ---------- AJUSTES ----------
  function renderSettingsTopics() {
    const left = MV.variety.remaining();
    $('#topicsLeft').textContent = `Te quedan ${left} temas sin repetir (ya viste ${store.get().seenTopics.length}).`;
    $('#setAiTopics').checked = store.get().settings.aiTopics;
    $('#setAiTopics').disabled = !svc.aiOn();
    $('#refillSettingsBtn').disabled = !svc.aiOn();
    $('#refillSettingsBtn').title = svc.aiOn() ? '' : 'Necesita la IA activa';
  }
  $('#setAiTopics').addEventListener('change', (e) => store.setSettings({ aiTopics: e.target.checked }));
  $('#refillSettingsBtn').addEventListener('click', () => refill($('#refillSettingsBtn')));

  function renderSettings() {
    renderSettingsTopics();
    const st = store.get().settings;
    $('#setName').value = st.name; $('#setTheme').value = st.theme;
    $('#setReminder').value = st.reminderTime; $('#setReminderOn').checked = st.reminderOn;
    $('#setForceDemo').checked = st.forceDemo;
    const s = svc.status;
    const voice = MV.speech.isSupported();
    const line = (on, text) => `<span class="${on ? 'on' : 'off'}">${on ? '●' : '○'} ${text}</span>`;
    $('#serviceStatus').innerHTML = s.hosted
      ? line(s.sample, `IA: ${s.sample ? 'usa tu propia cuenta de Claude (te pedirá permiso la primera vez)' : 'no disponible en esta visita — modo demo'}`)
        + line(false, 'Búsqueda web: no disponible en la versión compartida')
        + line(voice, `Dictado por voz: ${voice ? 'disponible' : 'no disponible aquí (escribe tu explicación)'}`)
        + line(false, 'Wikipedia: bloqueada en la versión compartida')
      : line(s.ai, `IA: ${s.ai ? `activa (${esc(s.model)})` : 'no configurada — se usa el modo demo'}`)
        + line(s.webSearch, `Búsqueda web con fuentes: ${s.webSearch ? 'activa' : 'no disponible'}`)
        + line(voice, `Reconocimiento de voz: ${voice ? 'disponible en este navegador' : 'no disponible (usa Chrome, Edge o Safari)'}`)
        + line(true, 'Wikipedia (modo demo): sin clave');
    const canIcs = svc.canDownload('x.ics');
    $('#icsBtn').hidden = !canIcs;
    $('#notifyBox').hidden = s.hosted;
    $('#reminderHostedNote').hidden = !s.hosted;
    $('#exportBtn').hidden = !svc.canDownload('x.json');
  }
  $('#setName').addEventListener('change', (e) => store.setSettings({ name: e.target.value.trim() }));
  $('#setTheme').addEventListener('change', (e) => { store.setSettings({ theme: e.target.value }); applyTheme(); });
  $('#setReminder').addEventListener('change', (e) => store.setSettings({ reminderTime: e.target.value }));
  $('#setForceDemo').addEventListener('change', (e) => { store.setSettings({ forceDemo: e.target.checked }); updatePill(); });
  $('#setReminderOn').addEventListener('change', async (e) => {
    if (e.target.checked) {
      if (!('Notification' in window)) { toast('Este navegador no admite notificaciones.'); e.target.checked = false; return; }
      const p = await Notification.requestPermission();
      if (p !== 'granted') { toast('Sin permiso para notificaciones.'); e.target.checked = false; return; }
      if (!store.get().settings.reminderTime) { store.setSettings({ reminderTime: '20:00' }); $('#setReminder').value = '20:00'; }
    }
    store.setSettings({ reminderOn: e.target.checked });
    toast(e.target.checked ? 'Recordatorio activado' : 'Recordatorio desactivado');
  });
  // Archivo .ics con evento diario recurrente: funciona en Google Calendar, Apple y Outlook
  $('#icsBtn').addEventListener('click', () => {
    const [hh, mm] = (store.get().settings.reminderTime || '20:00').split(':').map(Number);
    const start = new Date(); start.setHours(hh, mm, 0, 0);
    const end = new Date(start.getTime() + 15 * 60_000);
    const p2 = (n) => String(n).padStart(2, '0');
    const local = (d) => `${d.getFullYear()}${p2(d.getMonth() + 1)}${p2(d.getDate())}T${p2(d.getHours())}${p2(d.getMinutes())}00`;
    const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d+/, '');
    const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Mindverse//ES', 'BEGIN:VEVENT', `UID:mindverse-${Date.now()}@local`,
      `DTSTAMP:${stamp}`, `DTSTART:${local(start)}`, `DTEND:${local(end)}`,
      'RRULE:FREQ=DAILY', 'SUMMARY:Mindverse: 13 minutos de gimnasio intelectual', 'DESCRIPTION:Un tema aleatorio\\, 10 minutos de investigación y 3 de explicación.',
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Hora de Mindverse', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    download('mindverse-recordatorio.ics', ics, 'text/calendar');
  });
  async function download(name, content, type) {
    try { await svc.saveFile(name, content, type); } catch (e) { toast(e.message); }
  }
  $('#exportBtn').addEventListener('click', () => download(`mindverse-copia-${store.dayKey()}.json`, store.exportJson(), 'application/json'));
  $('#importInput').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try { store.importJson(await f.text()); toast('Copia importada'); renderSettings(); }
    catch (err) { toast(`No se pudo importar: ${err.message}`); }
  });
  $('#resetBtn').addEventListener('click', async () => {
    if (!(await askConfirm('Esto borra todas tus sesiones, glosario y ajustes de este navegador. ¿Continuar?', 'Borrar todo'))) return;
    store.reset(); clearDraft(); applyTheme(); toast('Datos borrados'); show('home');
  });

  // Comprobación del recordatorio cada minuto (solo mientras la app está abierta)
  setInterval(() => {
    const st = store.get().settings;
    if (!st.reminderOn || !st.reminderTime || window.Notification?.permission !== 'granted') return;
    const now = new Date(); const hm = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const studiedToday = store.get().sessions.some((s) => store.dayKey(s.date) === store.dayKey());
    if (hm === st.reminderTime && !studiedToday && localStorage.getItem('mindverse:lastReminder') !== store.dayKey()) {
      localStorage.setItem('mindverse:lastReminder', store.dayKey());
      new Notification('Mindverse', { body: `Tu racha es de ${store.streak()} días. ¿Un tema nuevo hoy?` });
    }
  }, 30_000);

  // ---------- Arranque ----------
  function updatePill() {
    const p = $('#modePill');
    p.textContent = !svc.aiOn() ? 'Modo demo' : svc.status.ai ? 'IA activa' : 'IA con tu cuenta de Claude';
    p.classList.toggle('ai', svc.aiOn());
  }
  applyTheme();
  show('home');
  svc.checkHealth().then(() => {
    updatePill();
    if ($('#view-settings').classList.contains('active')) renderSettings();
  });
  window.addEventListener('beforeunload', saveDraft);
})();
