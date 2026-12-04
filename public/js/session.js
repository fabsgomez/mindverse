// Flujo de una sesión: Descubrir → Investigar → Comprender → Explicar → Evaluar → Guardar.
// El borrador se guarda solo (texto en localStorage, audio en IndexedDB) para poder retomarlo.
window.MV = window.MV || {};

MV.session = (() => {
  const { $, $$, esc, toast, fmt, fmtDate, words, askConfirm, glyph, reduced, plural } = MV.ui;
  const store = MV.store, svc = MV.services, K = MV.knowledge;
  const RING = 326.7; // circunferencia del anillo (2πr, r = 52)
  let SPEAK_GOAL = 180; // meta orientativa de la explicación (depende de la duración del tema)
  const plan = () => svc.sessionPlan(session.topic?.minutes);
  const DRAFT_KEY = 'mindverse:draft';
  const show = (v) => MV.app.show(v);

  let session = {};
  let timer = null;              // temporizador de investigación
  let segs = [];                 // segmentos de audio ya grabados
  let player = null, track = null, peaksCache = [];
  let dictStart = 0, typingLast = 0;
  const live = { levels: [], saveT: 0 };

  // Temporizador basado en la hora real (no se desfasa si la pestaña queda en segundo plano)
  class Countdown {
    constructor(total, onTick, onDone) { Object.assign(this, { total, onTick, onDone, left: total, paused: false }); }
    start() { this.endAt = Date.now() + this.left * 1000; this.iv = setInterval(() => this.tick(), 250); this.tick(true); }
    tick(force) {
      if (this.paused) return;
      const left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000));
      if (left !== this.left || force) { this.left = left; this.onTick(left); }
      if (left <= 0) { this.stop(); this.onDone(); }
    }
    pause() { this.paused = true; this.left = Math.max(0, Math.ceil((this.endAt - Date.now()) / 1000)); }
    resume() { this.paused = false; this.endAt = Date.now() + this.left * 1000; }
    stop() { clearInterval(this.iv); this.iv = 0; }
    extend(sec) { this.total += sec; this.left += sec; this.endAt = Date.now() + this.left * 1000; if (!this.iv) this.start(); else this.tick(true); }
    elapsed() { return this.total - this.left; }
  }
  const setRing = (el, f) => { el.style.strokeDashoffset = String(RING * (1 - Math.max(0, Math.min(1, f)))); };
  const setStep = (step) => { $('#stepper').dataset.current = step; $$('#stepper li').forEach((li) => li.toggleAttribute('aria-current', li.dataset.step === step)); };

  // ---------- Borrador ----------
  function saveDraft() {
    if (!session.topic || session.done || !session.stage) return; // un tema solo visto no es un borrador
    if (session.stage === 'speak') session.explanation = $('#explanation').value;
    try { localStorage.setItem(DRAFT_KEY, JSON.stringify({ ...session, left: timer?.left ?? session.left, segCount: segs.length })); } catch { /* sin almacenamiento */ }
  }
  const clearDraft = () => { try { localStorage.removeItem(DRAFT_KEY); } catch { /* nada */ } MV.audioDb.del('draft'); };
  const loadDraft = () => { try { return JSON.parse(localStorage.getItem(DRAFT_KEY)); } catch { return null; } };
  const active = () => Boolean(timer || MV.recorder.state !== 'idle' || MV.speech.running);

  // Detiene todo lo que esté corriendo, guardando lo grabado
  async function stopAll() {
    if (timer) { session.left = timer.left; timer.stop(); timer = null; }
    if (MV.recorder.state !== 'idle') await finishRecording();
    if (MV.speech.running) await stopDictation();
    player?.pause();
    saveDraft();
  }

  // ---------- DESCUBRIR ----------
  async function surprise(opts = {}) {
    show('topic'); setStep('topic');
    $('#topicCard').hidden = true; $('#reel').hidden = false; $('#exhausted').hidden = true;
    const names = Object.entries(MV.FAMILIES).sort(() => Math.random() - 0.5);
    const track = $('#reelTrack'); const orb = $('#selectorOrb');
    track.style.transition = 'none'; track.style.transform = 'translateY(0)';
    track.innerHTML = [...names, ...names].map(([, f]) => `<div>${esc(f.name)}</div>`).join('');
    let i = 0; clearInterval(surprise.iv);
    if (!reduced()) surprise.iv = setInterval(() => { orb.style.setProperty('--c', names[i++ % names.length][1].color); }, 120);
    requestAnimationFrame(() => { track.style.transition = ''; track.style.transform = `translateY(-${56 * (names.length + 2)}px)`; });
    const started = Date.now();
    let topic;
    try { topic = await svc.newTopic(opts); }
    catch (e) {
      clearInterval(surprise.iv);
      if (e.code === 'exhausted') { showExhausted(); return; }
      toast(e.message || 'No pude preparar un tema. Intenta otra vez.', 'long'); show('home'); return;
    }
    const min = opts.title ? 700 : 1500;
    await new Promise((r) => setTimeout(r, Math.max(0, min - (Date.now() - started))));
    clearInterval(surprise.iv);
    store.markSeen(topic.title);
    if (topic.notice) toast(topic.notice, 'long');
    session = { topic, notes: '', sources: [], checks: [], hints: 0, research: [], words: [], reflection: {}, explanation: '', mode: '', explainMs: 0 };
    renderTopic(topic);
  }
  function showExhausted() {
    $('#reel').hidden = true; $('#topicCard').hidden = true; $('#exhausted').hidden = false;
    $('#exhaustedText').textContent = 'Ya descubriste todos los temas del banco de Mindverse. Puedes volver a estudiar cualquiera desde tu biblioteca o explorar un artículo al azar con la serendipia.';
  }

  function renderTopic(t) {
    $('#reel').hidden = true;
    const card = $('#topicCard'); card.hidden = false;
    const color = MV.fam(t.family).color;
    $('#view-topic').style.setProperty('--disc', color);
    $('#tDisc').innerHTML = `${glyph(t.family)}${esc(t.discipline)}`;
    $('#tLevel').textContent = t.level;
    const p = svc.sessionPlan(t.minutes);
    $('#tDur').textContent = `${p.minutes} min`;
    $('#tPlan').textContent = `Sesión de unos ${p.minutes} minutos: investigar ${p.research} · comprender ${p.reflect} · explicar ${String(p.explain).replace('.', ',')} · evaluar y guardar ${String(p.close).replace('.', ',')}. Es una estimación: puedes tomarte más tiempo.`;
    $('#tTitle').textContent = t.title;
    $('#tQuestion').textContent = t.question;
    const hook = $('#tHook');
    hook.textContent = t.hook || (svc.online() ? 'No encontré una introducción en Wikipedia para este tema. Empieza por la pregunta central.' : 'Sin conexión: la introducción de Wikipedia no está disponible. Puedes investigar con la pregunta central y las preguntas orientadoras.');
    hook.classList.add('clamped');
    requestAnimationFrame(() => { $('#tHookMore').hidden = !t.hook || hook.scrollHeight <= hook.clientHeight + 2; });
    $('#tSource').innerHTML = t.wiki?.url ? `Fuente: <a href="${esc(t.wiki.url)}" target="_blank" rel="noopener">Wikipedia, «${esc(t.wiki.title)}»</a>. Es un punto de partida, no una fuente académica.` : '';
    $('#tWhy').textContent = t.why || '';
    $('#tGuides').innerHTML = t.guides.map((g) => `<li>${esc(g)}</li>`).join('');
    $('#tLearn').textContent = t.learn || '';
    $('#startBtn').textContent = `Empezar · ${p.minutes} min`;
    card.classList.remove('enter'); void card.offsetWidth; card.classList.add('enter');
    scrollTo(0, 0); $('#startBtn').focus({ preventScroll: true });
  }
  $('#tHookMore').addEventListener('click', () => { $('#tHook').classList.remove('clamped'); $('#tHookMore').hidden = true; });
  $('#backHomeBtn').addEventListener('click', () => show('home'));
  $('#startBtn').addEventListener('click', () => startStudy());

  // ---------- INVESTIGAR ----------
  function startStudy(leftSeconds) {
    const t = session.topic;
    if (!session.stage) { segs = []; MV.audioDb.del('draft'); } // empieza un borrador nuevo
    session.total = session.total || plan().research * 60;
    $('#timeUpNote').hidden = true;
    session.stage = 'study';
    session.startedAt = session.startedAt || Date.now();
    show('study'); setStep('study');
    $('#view-study').style.setProperty('--disc', MV.fam(t.family).color);
    $('#sDisc').innerHTML = `${glyph(t.family)}${esc(t.discipline)}`;
    $('#sTitle').textContent = t.title;
    $('#sQuestion').textContent = t.question;
    $('#sGuides').innerHTML = t.guides.map((g, i) => `<li><label><input type="checkbox" data-i="${i}" ${session.checks.includes(i) ? 'checked' : ''}><span>${esc(g)}</span></label></li>`).join('');
    $('#conceptChips').innerHTML = (t.keyConcepts || []).slice(0, 6).map((k) => `<button type="button" class="chip small" data-concept="${esc(k)}">${esc(k)}</button>`).join('');
    $('#notes').value = session.notes || '';
    updateNotesCount();
    $('#hintOut').hidden = true; $('#explainOut').hidden = true;
    $('#hintBtn').disabled = session.hints >= 3;
    $('#results').innerHTML = '<p class="loading-line">Empieza buscando la primera pregunta orientadora.</p>';
    $('#searchInput').value = t.wikiQuery || t.title;
    $('#academicLinks').innerHTML = svc.academicLinks(t).map((l) => `<a class="chip" href="${esc(l.url)}" target="_blank" rel="noopener">${esc(l.name)}</a>`).join('');
    renderSources();
    selectTab('research');
    setPaused(false);
    const left = leftSeconds ?? session.left ?? session.total;
    timer = new Countdown(session.total, (l) => {
      $('#studyTime').textContent = fmt(l);
      setRing($('#studyRing'), l / session.total);
      $('#studyBar').style.width = `${(1 - l / session.total) * 100}%`;
      $('#studyRing').classList.toggle('low', l <= 60);
      if (l % 10 === 0) saveDraft();
    }, () => { $('#timeUpNote').hidden = false; toast('Se cumplió el tiempo estimado. Puedes seguir investigando.'); saveDraft(); });
    timer.left = left;
    timer.start();
    saveDraft();
  }
  function setPaused(p) {
    $('#pauseBtn').textContent = p ? 'Reanudar' : 'Pausar';
    $('#view-study').classList.toggle('paused', p);
    $('#pausedNote').hidden = !p;
  }
  function finishStudy(auto) {
    if (!timer && !auto) return;
    session.researchSeconds = timer ? timer.elapsed() : session.total;
    timer?.stop(); timer = null; session.left = 0;
    session.notes = $('#notes').value;
    showReflect();
  }
  $('#finishEarlyBtn').addEventListener('click', () => finishStudy(false));
  $('#moreTimeBtn').addEventListener('click', () => {
    if (!timer) return;
    timer.extend(300); session.total = timer.total; $('#timeUpNote').hidden = true; saveDraft();
    toast('5 minutos más de investigación');
  });
  $('#pauseBtn').addEventListener('click', () => {
    if (!timer) return;
    if (timer.paused) { timer.resume(); setPaused(false); } else { timer.pause(); setPaused(true); saveDraft(); }
  });
  $('#sGuides').addEventListener('change', (e) => {
    const i = Number(e.target.dataset.i);
    session.checks = e.target.checked ? [...new Set([...session.checks, i])] : session.checks.filter((x) => x !== i);
    saveDraft();
  });

  function selectTab(name) {
    $$('#view-study .tab').forEach((t) => { const on = t.dataset.tab === name; t.setAttribute('aria-selected', String(on)); t.tabIndex = on ? 0 : -1; });
    $$('#view-study .tabpanel').forEach((p) => { p.hidden = p.id !== `tab-${name}`; });
  }
  $('#view-study .tabs').addEventListener('click', (e) => { const t = e.target.closest('.tab'); if (t) selectTab(t.dataset.tab); });
  $('#view-study .tabs').addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight'].includes(e.key)) return;
    const tabs = $$('#view-study .tab'); const i = tabs.findIndex((t) => t.getAttribute('aria-selected') === 'true');
    const n = tabs[(i + (e.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length]; selectTab(n.dataset.tab); n.focus();
  });

  function updateNotesCount() { $('#notesCount').textContent = `${plural(words($('#notes').value), 'palabra', 'palabras')} · se guarda solo`; }
  $('#notes').addEventListener('input', () => { session.notes = $('#notes').value; updateNotesCount(); clearTimeout(saveDraft.t); saveDraft.t = setTimeout(saveDraft, 700); });
  $('#saveWordBtn').addEventListener('click', async () => {
    const ta = $('#notes');
    const term = ta.value.slice(ta.selectionStart, ta.selectionEnd).trim();
    if (!term) { toast('Selecciona primero una palabra en tus notas.'); return; }
    if (term.length > 60) { toast('Selecciona una palabra o expresión corta.'); return; }
    const def = await svc.define(term);
    store.addWord({ term, definition: def ? def.text : '', source: def?.source || '', sourceUrl: def?.url || '', topic: session.topic.title, family: session.topic.family });
    session.words = [...new Set([...(session.words || []), term])]; saveDraft();
    toast(`«${term}» guardada en tu glosario${def ? '' : ' (sin definición: complétala después)'}`);
  });

  // Investigación en Wikipedia
  $('#searchForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const q = $('#searchInput').value.trim(); if (!q) return;
    const btn = e.submitter || $('#searchForm button'); btn.disabled = true;
    $('#results').innerHTML = '<p class="loading-line">Buscando en Wikipedia…</p>';
    try {
      const r = await svc.research(session.topic, q);
      session.research.push({ q, at: Date.now() });
      renderResults(r);
    } catch (err) {
      const t = session.topic;
      $('#results').innerHTML = err.code === 'offline'
        ? `<div class="result offline"><h3>Sin conexión</h3><p>No se puede consultar Wikipedia ahora. Mientras tanto, trabaja con lo que tienes:</p>
           <p><strong>Conceptos clave del tema:</strong> ${t.keyConcepts.map(esc).join(', ')}.</p>
           <p>Intenta definir cada uno en tus notas y relacionarlo con la pregunta central.</p></div>`
        : `<p class="warn">No se pudo completar la búsqueda (${esc(err.message)}). Usa los buscadores académicos de abajo.</p>`;
    } finally { btn.disabled = false; }
  });
  function renderResults(r) {
    if (!r.results.length) { $('#results').innerHTML = '<p class="loading-line">Sin resultados. Prueba con otras palabras o un término más general.</p>'; return; }
    $('#results').innerHTML = r.results.map((x) => `
      <div class="result"><h3>${esc(x.title)}</h3><p>${esc(x.extract)}</p>
        <div class="actions"><a href="${esc(x.url)}" target="_blank" rel="noopener">Abrir en Wikipedia</a><button data-add-src="${esc(x.url)}" data-title="Wikipedia: ${esc(x.title)}">Guardar como fuente</button><button data-to-notes="${esc(x.title)}">Llevar a notas</button></div></div>`).join('');
  }
  $('#results').addEventListener('click', (e) => {
    const add = e.target.closest('[data-add-src]');
    if (add) { addSource(add.dataset.addSrc, add.dataset.title); return; }
    const tn = e.target.closest('[data-to-notes]');
    if (tn) {
      const text = tn.closest('.result').querySelector('p').textContent;
      const ta = $('#notes');
      ta.value = `${ta.value ? ta.value + '\n\n' : ''}[Wikipedia: ${tn.dataset.toNotes}] ${text}\n→ Con mis palabras: `;
      session.notes = ta.value; updateNotesCount(); saveDraft(); selectTab('notes');
      ta.focus(); ta.setSelectionRange(ta.value.length, ta.value.length);
    }
  });
  function addSource(url, title) {
    if (!session.sources.find((s) => s.url === url)) session.sources.push({ url, title });
    renderSources(); saveDraft(); toast('Fuente guardada');
  }
  function renderSources() {
    $('#srcCount').textContent = session.sources.length;
    $('#sourcesList').innerHTML = session.sources.map((s, i) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a><button class="icon-btn small" data-del-src="${i}" aria-label="Quitar fuente ${esc(s.title)}">✕</button></li>`).join('')
      || '<li class="muted small">Aún no guardaste fuentes.</li>';
  }
  $('#sourcesList').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del-src]'); if (!b) return;
    session.sources.splice(Number(b.dataset.delSrc), 1); renderSources(); saveDraft();
  });
  $('#addSourceForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const url = $('#srcUrl').value.trim();
    if (!/^https?:\/\//i.test(url)) { toast('El enlace debe empezar con http:// o https://'); return; }
    let host = url; try { host = new URL(url).hostname.replace(/^www\./, ''); } catch { /* nada */ }
    addSource(url, host); $('#srcUrl').value = '';
  });

  // Pistas y otras explicaciones (locales; la definición viene de Wikipedia si hay conexión)
  $('#hintBtn').addEventListener('click', () => {
    session.hints = Math.min(3, (session.hints || 0) + 1);
    $('#hintOut').textContent = svc.hint(session.topic, $('#notes').value, session.hints); $('#hintOut').hidden = false;
    $('#hintBtn').textContent = session.hints < 3 ? 'Otra pista, más directa' : 'Usaste las 3 pistas';
    $('#hintBtn').disabled = session.hints >= 3; saveDraft();
  });
  $('#conceptChips').addEventListener('click', (e) => { const c = e.target.closest('[data-concept]'); if (c) { $('#explainConcept').value = c.dataset.concept; $('#explainConcept').focus(); } });
  $('#explainForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const concept = $('#explainConcept').value.trim(); if (!concept) return;
    const out = $('#explainOut'); out.hidden = false; out.innerHTML = '<p class="loading-line">Preparando…</p>';
    try {
      const r = await svc.explain(session.topic, concept, $('#explainForm [name=style]:checked').value);
      out.innerHTML = `<h3>Construye tu analogía</h3><ol>${r.frames.map((f) => `<li>${esc(f)}</li>`).join('')}</ol>
        ${r.def ? `<h3>Definición de referencia</h3><p>${esc(r.def.text)}</p><p class="muted small">Fuente: <a href="${esc(r.def.url)}" target="_blank" rel="noopener">Wikipedia, «${esc(r.def.title)}»</a></p>`
          : `<p class="muted small">${r.offline ? 'Sin conexión: no se pudo traer una definición de Wikipedia.' : 'No encontré ese concepto en Wikipedia.'}</p>`}
        <p class="muted small">Mindverse no inventa la analogía: construirla tú es parte de entender.</p>
        <div class="actions"><button type="button" data-frame-notes>Llevar a notas</button></div>`;
      out.dataset.concept = concept;
    } catch (err) { out.innerHTML = `<p class="warn">${esc(err.message)}</p>`; }
  });
  $('#explainOut').addEventListener('click', (e) => {
    if (!e.target.closest('[data-frame-notes]')) return;
    const ta = $('#notes');
    ta.value = `${ta.value ? ta.value + '\n\n' : ''}[Analogía: ${$('#explainOut').dataset.concept}] ___ es como ___ porque ___; se diferencia en ___.`;
    session.notes = ta.value; updateNotesCount(); saveDraft(); selectTab('notes'); ta.focus();
  });

  // ---------- COMPRENDER ----------
  function showReflect() {
    session.stage = 'reflect'; saveDraft();
    show('reflect'); setStep('reflect');
    $('#view-reflect').style.setProperty('--disc', MV.fam(session.topic.family).color);
    $('#rTopic').textContent = session.topic.title;
    const f = $('#reflectForm');
    for (const k of ['surprise', 'hard', 'example']) f.elements[k].value = session.reflection?.[k] || '';
    // Menos preguntas en los temas breves: la reflexión se ajusta a la duración
    const nq = plan().questions;
    ['surprise', 'hard', 'example'].forEach((k, i) => { f.elements[k].closest('label').hidden = i >= nq && !session.reflection?.[k]; });
    renderEssentials();
  }
  // Lo esencial del tema: contenido local del banco + lo que anotaste. Nada se genera con IA.
  function renderEssentials() {
    const t = session.topic; const notes = MV.evaluator.normalize(session.notes || '');
    const concepts = t.keyConcepts || [];
    const inNotes = concepts.filter((k) => MV.evaluator.mentions(notes, k));
    const frame = concepts[0] ? MV.UNIVERSE.analogyFrames.cotidiana(concepts[0]) : null;
    $('#essentials').innerHTML = `
      <h2 class="mini-title">Lo esencial</h2>
      ${t.hook ? `<p class="ess-intro">${esc(t.hook)}</p><p class="muted small">De Wikipedia. Contrástalo con tus fuentes.</p>` : ''}
      <h3 class="mini-title">Conceptos clave <small class="muted">${inNotes.length} de ${concepts.length} en tus notas</small></h3>
      <div class="chips">${concepts.map((k) => `<span class="chip static small${inNotes.includes(k) ? ' on' : ''}">${inNotes.includes(k) ? '✓ ' : ''}${esc(k)}</span>`).join('')}</div>
      <h3 class="mini-title">Preguntas orientadoras</h3>
      <ul class="ess-guides">${t.guides.map((g, i) => `<li class="${session.checks.includes(i) ? 'ok' : ''}">${session.checks.includes(i) ? '<span class="sr-only">Respondida: </span>' : ''}${esc(g)}</li>`).join('')}</ul>
      ${frame ? `<h3 class="mini-title">Molde para una analogía</h3><ol class="ess-frame">${frame.map((x) => `<li>${esc(x)}</li>`).join('')}</ol>` : ''}`;
  }
  $('#reflectForm').addEventListener('input', () => {
    const f = $('#reflectForm'); session.reflection = { surprise: f.elements.surprise.value, hard: f.elements.hard.value, example: f.elements.example.value };
    clearTimeout(saveDraft.r); saveDraft.r = setTimeout(saveDraft, 700);
  });
  $('#reflectForm').addEventListener('submit', (e) => { e.preventDefault(); showSpeak(); });
  $('#backToStudy').addEventListener('click', () => {
    if (!session.total) return;
    startStudy(Math.max(60, session.total - (session.researchSeconds || 0)));
  });

  // ---------- EXPLICAR ----------
  async function showSpeak() {
    session.stage = 'speak'; saveDraft();
    show('speak'); setStep('speak');
    $('#view-speak').style.setProperty('--disc', MV.fam(session.topic.family).color);
    $('#spTopic').textContent = session.topic.title;
    SPEAK_GOAL = Math.round(plan().explain * 60);
    $('#speakGoal').textContent = `Meta: unos ${String(plan().explain).replace('.', ',')} minutos (unas ${plan().words} palabras). Es una guía: no hace falta hacerlo de corrido, puedes pausar y retomar.`;
    $('#explanation').value = session.explanation || '';
    updateExplainCount();
    $('#speakWarn').hidden = true;
    // Recuperar el audio del borrador
    const d = await MV.audioDb.get('draft');
    segs = d?.segments || [];
    await refreshPlayer();
    const mode = session.mode || (MV.recorder.supported ? 'audio' : 'text');
    setMode(mode);
    const st = store.get().settings;
    const canTranscribe = MV.speech.isSupported() && !MV.speech.isMobile && st.transcribe;
    $('#transcribeWrap').hidden = !canTranscribe;
    $('#transcribeToggle').checked = canTranscribe && session.transcribe !== false;
    if (!MV.recorder.supported) $('#recNote').textContent = 'Este navegador no permite grabar audio. Usa «Escribir».';
  }
  function setMode(mode) {
    if (MV.recorder.state !== 'idle' && mode !== 'audio') { toast('Finaliza o pausa la grabación antes de cambiar de modo.'); return; }
    if (MV.speech.running && mode !== 'dictation') stopDictation();
    session.mode = mode;
    $$('.mode-tab').forEach((t) => t.setAttribute('aria-selected', String(t.dataset.mode === mode)));
    $$('.mode-panel').forEach((p) => { p.hidden = p.id !== `mode-${mode}`; });
    $('#explanationLabel').textContent = mode === 'text' ? 'Tu explicación' : 'Transcripción y texto (revísalo antes de enviar)';
    if (mode === 'dictation') {
      const ok = MV.speech.isSupported() && store.get().settings.transcribe;
      $('#dictBtn').disabled = !ok;
      $('#dictNote').textContent = !MV.speech.isSupported()
        ? 'Este navegador no tiene reconocimiento de voz (por ejemplo, Firefox). Escribe tu explicación o graba audio.'
        : !store.get().settings.transcribe ? 'Desactivaste la transcripción en Ajustes.'
          : 'El dictado escribe lo que dices en el cuadro de abajo, donde puedes corregirlo. En Chrome y Edge, el reconocimiento lo hace el servicio de voz del navegador (Google o Microsoft), no Mindverse.';
    }
    if (mode === 'text') $('#explanation').focus();
    saveDraft();
  }
  $('.mode-tabs').addEventListener('click', (e) => { const t = e.target.closest('.mode-tab'); if (t) setMode(t.dataset.mode); });

  function updateExplainCount() { $('#explainCount').textContent = `${plural(words($('#explanation').value), 'palabra', 'palabras')} · se guarda solo`; }
  $('#explanation').addEventListener('input', () => {
    updateExplainCount();
    // Tiempo activo escribiendo: cuenta los intervalos entre teclas menores de 20 s
    const now = Date.now(); if (session.mode === 'text' && typingLast && now - typingLast < 20_000) session.explainMs = (session.explainMs || 0) + (now - typingLast);
    typingLast = now;
    if (MV.speech.running) MV.speech.setText($('#explanation').value);
    clearTimeout(saveDraft.e); saveDraft.e = setTimeout(saveDraft, 700);
  });

  // --- Grabación ---
  const segMs = () => segs.reduce((a, s) => a + (s.ms || 0), 0);
  function recUi() {
    const st = MV.recorder.state;
    $('#recorder').dataset.state = st;
    $('#recBtn').setAttribute('aria-label', st === 'recording' ? 'Pausar grabación' : st === 'paused' ? 'Reanudar grabación' : segs.length ? 'Grabar un fragmento más' : 'Empezar a grabar');
    $('#recState').textContent = st === 'recording' ? 'Grabando…' : st === 'paused' ? 'En pausa: lo grabado se conserva' : segs.length ? `${plural(segs.length, 'fragmento grabado', 'fragmentos grabados')}` : 'Toca el micrófono para empezar';
    $('#recFinish').hidden = st === 'idle';
    $('#recActions').hidden = st !== 'idle' || !segs.length;
    $('#recMore').hidden = segMs() >= MV.recorder.MAX_MS;
    $('#transcribeToggle').disabled = st !== 'idle';
  }
  function tickRec(ms) {
    const total = segMs() + ms;
    $('#recTime').textContent = fmt(total / 1000);
    setRing($('#recRing'), total / 1000 / SPEAK_GOAL);
    $('#recRing').classList.toggle('done', total / 1000 >= SPEAK_GOAL);
    if (Date.now() - live.saveT > 3000 && MV.recorder.state === 'recording') {
      live.saveT = Date.now();
      const p = MV.recorder.partial(); if (p) MV.audioDb.put('draft', [...segs, p]).catch(() => {});
    }
  }
  function drawLive(lvl) {
    live.levels.push(lvl); if (live.levels.length > 90) live.levels.shift();
    const c = $('#liveWave'); const pad = Array(Math.max(0, 90 - live.levels.length)).fill(0);
    MV.viz.wave(c, [...pad, ...live.levels], 1, getComputedStyle(c).getPropertyValue('--wave').trim() || '#8B9CFF');
    $('#recBtn').style.setProperty('--lvl', lvl.toFixed(2));
  }
  async function startRecording() {
    if (segMs() >= MV.recorder.MAX_MS) { toast('Llegaste al máximo de 10 minutos de grabación.'); return; }
    player?.pause();
    try {
      live.levels = [];
      await MV.recorder.start({
        onLevel: drawLive, onTick: tickRec,
        onLimit: () => { toast('Llegaste al máximo de 10 minutos.'); finishRecording(); },
      });
      if ($('#transcribeToggle').checked && !$('#transcribeWrap').hidden) startTranscript();
      session.transcribe = $('#transcribeToggle').checked;
    } catch (e) {
      const w = $('#speakWarn'); w.hidden = false;
      w.textContent = e.name === 'NotAllowedError' ? 'No diste permiso al micrófono. Actívalo desde el candado de la barra de direcciones, o elige «Escribir».'
        : e.name === 'NotFoundError' ? 'No se encontró ningún micrófono. Elige «Escribir».' : `No se pudo grabar: ${e.message}`;
    }
    recUi();
  }
  function startTranscript() {
    MV.speech.start({
      onText: (fin, interim) => { $('#explanation').value = `${fin}${interim ? ` ${interim}` : ''}`; updateExplainCount(); },
      onDenied: (m) => { toast(m, 'long'); },
      onError: () => {},
    }, $('#explanation').value.trim());
  }
  $('#recBtn').addEventListener('click', async () => {
    const st = MV.recorder.state;
    if (st === 'idle') return startRecording();
    if (st === 'recording') { MV.recorder.pause(); recUi(); if (MV.speech.running) await MV.speech.stop(); }
    else { MV.recorder.resume(); recUi(); if (session.transcribe && !$('#transcribeWrap').hidden) startTranscript(); }
    saveDraft();
  });
  async function finishRecording() {
    if (MV.speech.running) { const t = await MV.speech.stop(); if (t) $('#explanation').value = t; updateExplainCount(); }
    const seg = await MV.recorder.stop();
    if (seg) { segs.push(seg); try { await MV.audioDb.put('draft', segs); } catch { toast('No hay espacio para guardar el audio en este navegador.', 'long'); } }
    $('#recBtn').style.setProperty('--lvl', 0);
    recUi(); saveDraft();
    await refreshPlayer();
  }
  $('#recFinish').addEventListener('click', finishRecording);
  $('#recMore').addEventListener('click', startRecording);
  async function deleteAudio(msg, label) {
    if (!(await askConfirm(msg, label, true))) return false;
    player?.destroy(); player = null; segs = []; await MV.audioDb.del('draft');
    $('#recTime').textContent = '0:00'; setRing($('#recRing'), 0);
    await refreshPlayer(); recUi(); saveDraft(); return true;
  }
  $('#recRedo').addEventListener('click', async () => { if (await deleteAudio('¿Borrar la grabación y empezar de nuevo? La transcripción escrita se mantiene.', 'Volver a grabar')) startRecording(); });
  $('#recDelete').addEventListener('click', () => deleteAudio('¿Eliminar la grabación? No se puede deshacer.', 'Eliminar'));

  // --- Reproducción con forma de onda ---
  async function refreshPlayer() {
    player?.destroy(); player = null; track = null;
    $('#player').hidden = !segs.length;
    $('#liveWave').hidden = Boolean(segs.length) && MV.recorder.state === 'idle';
    $('#recTime').textContent = fmt(segMs() / 1000); setRing($('#recRing'), segMs() / 1000 / SPEAK_GOAL);
    recUi();
    if (!segs.length) return;
    try {
      track = await MV.recorder.decode(segs);
      peaksCache = MV.recorder.peaks(track.data, 120);
      player = new MV.recorder.Player(track, {
        onTime: (t) => drawPlay(t),
        onEnd: () => $('#player').classList.remove('playing'),
      });
      drawPlay(0);
    } catch {
      $('#player').innerHTML = '<p class="muted small">La grabación está guardada, pero este navegador no puede reproducirla aquí.</p>';
    }
  }
  function drawPlay(t) {
    if (!track) return;
    const c = $('#playWave'); const f = t / track.duration;
    MV.viz.wave(c, peaksCache, f, getComputedStyle(c).getPropertyValue('--wave').trim() || '#8B9CFF');
    $('#playTime').textContent = `${fmt(t)} / ${fmt(track.duration)}`;
    c.setAttribute('aria-valuenow', String(Math.round(f * 100)));
    c.setAttribute('aria-valuetext', `${fmt(t)} de ${fmt(track.duration)}`);
  }
  $('#playBtn').addEventListener('click', () => {
    if (!player) return;
    if (player.playing) { player.pause(); $('#player').classList.remove('playing'); }
    else { player.play(); $('#player').classList.add('playing'); }
  });
  $('#playWave').addEventListener('click', (e) => { if (!player) return; const r = e.currentTarget.getBoundingClientRect(); player.seek(((e.clientX - r.left) / r.width) * player.duration); });
  $('#playWave').addEventListener('keydown', (e) => {
    if (!player) return;
    if (e.key === 'ArrowRight') { player.seek(player.time + 5); e.preventDefault(); }
    if (e.key === 'ArrowLeft') { player.seek(player.time - 5); e.preventDefault(); }
  });
  addEventListener('resize', () => { if (track) drawPlay(player?.time || 0); });

  // --- Dictado (solo transcripción, sin grabar) ---
  $('#dictBtn').addEventListener('click', async () => {
    if (MV.speech.running) { await stopDictation(); return; }
    try { await MV.speech.requestMic(); }
    catch (e) { const w = $('#speakWarn'); w.hidden = false; w.textContent = e.name === 'NotAllowedError' ? 'No diste permiso al micrófono. Puedes escribir tu explicación.' : `No se pudo usar el micrófono: ${e.message}`; return; }
    dictStart = Date.now();
    MV.speech.start({
      onText: (fin, interim) => { $('#explanation').value = `${fin}${interim ? ` ${interim}` : ''}`; updateExplainCount(); },
      onDenied: (m) => { toast(m, 'long'); stopDictation(); },
      onError: (m) => toast(m),
    }, $('#explanation').value.trim());
    $('#dictBtn').textContent = 'Detener dictado'; $('#dictState').hidden = false;
  });
  async function stopDictation() {
    const t = await MV.speech.stop();
    if (t) { $('#explanation').value = t; updateExplainCount(); }
    if (dictStart) { session.explainMs = (session.explainMs || 0) + (Date.now() - dictStart); dictStart = 0; }
    $('#dictBtn').textContent = 'Empezar dictado'; $('#dictState').hidden = true; saveDraft();
  }
  $('#backToReflect').addEventListener('click', async () => { await stopAll(); showReflect(); });

  // --- Enviar ---
  $('#sendBtn').addEventListener('click', async () => {
    if (MV.recorder.state !== 'idle') await finishRecording();
    if (MV.speech.running) await stopDictation();
    const text = $('#explanation').value.trim();
    if (!text && !segs.length) { const w = $('#speakWarn'); w.hidden = false; w.textContent = 'Todavía no hay explicación: graba audio, dicta o escribe.'; return; }
    if (!text && !(await askConfirm('No hay texto. La evaluación local solo puede analizar texto, no el audio. ¿Guardar la ficha con la grabación, sin evaluación? (También puedes escribir un resumen de lo que dijiste.)', 'Guardar sin evaluación'))) return;
    session.explanation = text;
    await analyze();
  });

  // ---------- EVALUAR Y GUARDAR ----------
  async function analyze() {
    show('report'); setStep('report');
    $('#analyzing').hidden = false; $('#report').hidden = true;
    const t = session.topic;
    const spoken = session.mode !== 'text' || segs.length > 0;
    const speakSeconds = Math.round((segMs() + (session.explainMs || 0)) / 1000);
    const ev = svc.evaluate({
      topic: t.title, guides: t.guides, keyConcepts: t.keyConcepts, notes: session.notes,
      transcript: session.explanation, speakSeconds: Math.max(speakSeconds, 1), approx: t.origin === 'serendipia', targetWords: plan().words,
      spoken: spoken && session.mode !== 'text',
    });
    const before = K.snapshot();
    await new Promise((r) => setTimeout(r, reduced() ? 0 : 900));
    const saved = store.addSession({
      date: Date.now(), topicId: t.id || null, minutes: t.minutes, title: t.title, family: t.family, discipline: t.discipline, level: t.level,
      question: t.question, guides: t.guides, keyConcepts: t.keyConcepts, origin: t.origin,
      summary: t.hook || '', extract: t.extract || '', wikiUrl: t.wiki?.url || '',
      researchSeconds: session.researchSeconds || 0, speakSeconds,
      notes: session.notes, transcript: session.explanation, explainMode: session.mode, voice: session.mode !== 'text',
      hasAudio: segs.length > 0, reflection: session.reflection || {},
      sources: [...session.sources, ...(t.wiki?.url ? [{ url: t.wiki.url, title: `Wikipedia: ${t.wiki.title}` }] : [])]
        .filter((s, i, arr) => arr.findIndex((x) => x.url === s.url) === i),
      evaluation: ev,
      concepts: [...new Set([...(ev.newConcepts || []), ...(session.words || [])])],
    });
    // Enlaza las palabras guardadas durante la sesión con su ficha
    for (const g of store.get().glossary) if (g.topic === t.title && !g.sessionId) store.updateWord(g.id, { sessionId: saved.id });
    if (segs.length) { try { await MV.audioDb.move('draft', saved.id); } catch { store.updateSession(saved.id, { hasAudio: false }); } }
    session.done = true; try { localStorage.removeItem(DRAFT_KEY); } catch { /* nada */ }
    segs = []; player?.destroy(); player = null;
    const diff = K.diffAfterSave(saved, before);
    $('#analyzing').hidden = true;
    const rep = $('#report'); rep.hidden = false;
    rep.innerHTML = reportHtml(saved, diff);
    requestAnimationFrame(() => animateReport(rep));
    setTimeout(() => setStep('saved'), reduced() ? 0 : 1400);
    if (diff.unlocked.length) MV.app.celebrate(diff.unlocked);
  }

  const CRIT = [['comprension', 'Comprensión del tema'], ['precision', 'Precisión conceptual'], ['claridad', 'Claridad al comunicar'], ['relacion', 'Relación entre conceptos'], ['profundidad', 'Profundidad del razonamiento']];
  const list = (title, items, tone, empty = '') => (items?.length || empty)
    ? `<div class="panel fb ${tone}"><h3>${title}</h3>${items?.length ? `<ul>${items.map((i) => `<li>${esc(i)}</li>`).join('')}</ul>` : `<p class="muted small">${empty}</p>`}</div>` : '';

  // Informe completo; diff solo existe justo después de guardar (pantalla «Guardar»)
  function reportHtml(s, diff) {
    const ev = s.evaluation || {};
    const color = MV.fam(s.family).color;
    const m = ev.metrics || {};
    const note = ev.mode === 'ai'
      ? 'Esta ficha se evaluó con IA en una versión anterior de Mindverse.'
      : 'Evaluación estructural local: cuenta conceptos clave, preguntas orientadoras, conectores, ejemplos, aplicaciones, estructura y cuánto se mantiene en el tema. No es una verificación de exactitud: no comprueba si lo que dijiste es correcto; eso solo puedes contrastarlo con tus fuentes.';
    const crit = CRIT.map(([k, label]) => {
      const v = ev.scores?.[k];
      return v == null
        ? `<div class="crit na"><span>${label}</span><span class="na-text">No verificable sin una fuente de comprobación</span></div>`
        : `<div class="crit"><span>${label}</span><div class="bar"><i data-w="${v * 10}"></i></div><b>${v}</b></div>`;
    }).join('');
    const ind = (n, of, label) => `<div class="ind"><b>${n ?? '–'}${of != null ? `<small>/${of}</small>` : ''}</b><span>${label}</span></div>`;
    const indicators = ev.noText ? '' : `<div class="indicators">
      ${ind(m.keyHit, m.keyTotal, 'conceptos clave')}${ind(m.guidesHit, m.guidesTotal, 'preguntas orientadoras')}
      ${ind(m.examples, null, 'ejemplos o analogías')}${ind(m.causal, null, 'conectores causales')}
      ${ind(m.hedges, null, 'matices (evidencia, debate)')}${m.applications != null ? ind(m.applications, null, 'aplicaciones o usos') : ''}${m.coherence != null ? ind(`${m.coherence}%`, null, 'frases centradas en el tema') : ''}${ind(m.structure, null, 'marcas de estructura')}${ind(m.words, null, 'palabras')}${m.wpm ? ind(m.wpm, null, 'palabras por minuto') : ''}</div>`;
    const refl = s.reflection || {};
    const reflItems = [['¿Qué fue lo más sorprendente?', refl.surprise], ['¿Qué concepto te costó entender?', refl.hard], ['¿Cómo lo explicarías con un ejemplo cotidiano?', refl.example]].filter(([, v]) => v?.trim());
    const mins = (x) => Math.max(0, Math.round((x || 0) / 60));
    const saveCard = diff ? `
      <div class="saved-card panel" style="--disc:${color}">
        <div class="saved-orb" aria-hidden="true">${glyph(s.family)}</div>
        <div>
          <p class="eyebrow">Ficha guardada en tu biblioteca</p>
          <p class="saved-lead">${diff.lines.length ? diff.lines.map(esc).join(' ') : 'Tu universo tiene una estrella más.'}</p>
          ${diff.unlocked.length ? `<p class="saved-ach">Logro desbloqueado: ${diff.unlocked.map((a) => `<strong>${esc(a.name)}</strong>`).join(', ')}</p>` : ''}
        </div>
      </div>` : '';
    const next = diff ? K.suggestions(s, 3) : [];
    return `
      ${saveCard}
      <div class="report-top" style="--disc:${color}">
        <div class="score-ring"><svg class="ring" viewBox="0 0 120 120" aria-hidden="true"><circle class="ring-bg" cx="60" cy="60" r="52"/><circle class="ring-fg" data-score="${ev.overall || 0}" cx="60" cy="60" r="52" style="stroke-dashoffset:${RING}"/></svg><b>${ev.noText ? '–' : ev.overall ?? '–'}</b><small>índice heurístico</small></div>
        <div>
          <span class="disc" style="--disc:${color}">${glyph(s.family)}${esc(s.discipline)}</span>
          <h1 class="report-title">${esc(s.title)}</h1>
          <p class="report-meta">${fmtDate(s.date, { day: 'numeric', month: 'long', year: 'numeric' })} · ${mins(s.researchSeconds)} min investigando · ${mins(s.speakSeconds)} min explicando</p>
          <p class="report-summary">${esc(ev.noText ? 'No hay texto para evaluar: la ficha se guardó con tu grabación. Escribe un resumen desde la biblioteca si quieres revisarla.' : ev.summary || '')}</p>
          <p class="mode-note">${note}</p>
        </div>
      </div>
      ${ev.noText ? '' : `<div class="report-viz">
        <div class="panel radar-box">${MV.viz.radar(ev.scores || {})}</div>
        <div class="panel criteria" style="--disc:${color}">${crit}</div>
      </div>${indicators}`}
      <div class="report-cols">
        ${list('Fortalezas', ev.correct, 'ok')}
        ${list('Comprendido a medias', ev.partial, 'mid')}
        ${ev.noText ? '' : list('Errores conceptuales', ev.errors, 'bad', 'Un análisis local de palabras no puede detectar errores conceptuales. Compara tu explicación con las fuentes de esta ficha.')}
        ${list('Lo que omitiste', ev.omissions, 'bad')}
        ${list('Para investigar de nuevo', ev.reinvestigate, 'accent')}
        ${list('Forma de comunicar', ev.style, 'muted')}
      </div>
      ${s.extract ? `<div class="panel complement"><h3>Explicación complementaria</h3><p>${esc(s.extract)}</p><p class="muted small">Extracto de <a href="${esc(s.wikiUrl)}" target="_blank" rel="noopener">Wikipedia</a>. Mindverse no lo verifica: úsalo para contrastar.</p></div>` : ''}
      ${s.concepts?.length ? `<div class="panel"><h3>Conceptos incorporados</h3><div class="chips">${s.concepts.map((c) => `<span class="chip static">${esc(c)}</span>`).join('')}</div></div>` : ''}
      ${reflItems.length ? `<div class="panel"><h3>Tu reflexión</h3>${reflItems.map(([q, a]) => `<p class="refl-q">${q}</p><p class="refl-a">${esc(a)}</p>`).join('')}</div>` : ''}
      <details class="panel transcript-box"><summary>Tu explicación (${s.explainMode === 'audio' ? 'audio y transcripción' : s.explainMode === 'dictation' ? 'dictado' : s.voice ? 'voz' : 'texto'})</summary><p>${esc(s.transcript || 'Sin texto.')}</p></details>
      ${s.notes ? `<details class="panel transcript-box"><summary>Tus notas</summary><p>${esc(s.notes)}</p></details>` : ''}
      ${s.sources?.length ? `<div class="panel"><h3>Fuentes</h3><ul class="src-list">${s.sources.map((x) => `<li><a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.title)}</a></li>`).join('')}</ul></div>` : ''}
      ${next.length ? `<div class="panel"><h3>Para seguir explorando</h3><div class="sugg">${next.map((x) => `<button class="sugg-item" data-start-title="${esc(x.t.t)}" style="--c:${MV.fam(x.t.f).color}"><span class="dot"></span><span>${esc(x.t.t)}<small>${esc(x.why)}</small></span></button>`).join('')}</div></div>` : ''}
      ${diff ? `<div class="report-actions"><button class="btn primary" data-nav="home">Volver al inicio</button><button class="btn ghost" data-open-session="${s.id}">Abrir la ficha</button><button class="btn ghost" data-nav="map">Ver en el mapa</button></div>` : ''}`;
  }
  function animateReport(root) {
    $$('.bar i', root).forEach((b) => { b.style.width = `${b.dataset.w}%`; });
    const r = $('.score-ring .ring-fg', root); if (r) setRing(r, Number(r.dataset.score) / 100);
  }
  document.addEventListener('click', (e) => {
    const st = e.target.closest('[data-start-title]');
    if (st) { if ($('#modal').open) $('#modal').close(); startTopic(st.dataset.startTitle); }
  });

  // Empezar un tema concreto (desde una ruta, una disciplina o una pregunta curiosa)
  async function startTopic(title) {
    const id = MV.daily.idOfTitle(title);
    if (id && !MV.daily.canAccess(id)) { toast('Este tema todavía no se desbloquea: cada día se revela uno nuevo.'); return; }
    if (active() && !(await askConfirm('Tienes una sesión en curso. ¿Dejarla para después? Tu borrador se conserva.', 'Empezar otro tema'))) return;
    await stopAll();
    surprise({ title });
  }

  // ---------- Retomar ----------
  function resume() {
    const d = loadDraft(); if (!d?.topic) return;
    session = { ...d }; delete session.segCount;
    if (d.stage === 'speak') return showSpeak();
    if (d.stage === 'reflect') return showReflect();
    if (d.stage === 'study') return startStudy(d.left);
    renderTopic(d.topic); show('topic');
  }
  const draftInfo = () => { const d = loadDraft(); return d?.topic ? { title: d.topic.title, stage: d.stage } : null; };

  addEventListener('beforeunload', () => { if (MV.recorder.state !== 'idle') { const p = MV.recorder.partial(); if (p) MV.audioDb.put('draft', [...segs, p]); } saveDraft(); });

  return { surprise, startTopic, resume, draftInfo, clearDraft, stopAll, active, reportHtml, animateReport, setStep, stage: () => session.stage };
})();
