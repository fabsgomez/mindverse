// Pantallas de navegación: inicio, explorar, biblioteca (y ficha), mapa, glosario, progreso y ajustes.
window.MV = window.MV || {};

MV.views = (() => {
  const { $, $$, esc, toast, fmtDate, askConfirm, emptyState, glyph, plural, keyActivate, reduced } = MV.ui;
  const store = MV.store, svc = MV.services, K = MV.knowledge;
  const S = () => MV.session;
  const famName = (f) => MV.fam(f).name;
  const shortName = (f) => famName(f).split(/ y |, /)[0];

  // ===================== INICIO =====================
  let sphere = null, nextTimer = 0;
  const durTag = (m) => (m ? `<span class="dur">${m} min</span>` : '');
  const durOf = (s) => s.minutes || MV.daily.byId(s.topicId)?.m || null; // duración estimada (fichas antiguas: del banco)
  const sessionOf = (id) => store.get().sessions.find((x) => x.topicId === id);
  // Datos reales para la esfera: cada tema del banco es un punto con su estado
  function sphereData() {
    const sessions = store.get().sessions;
    const score = new Map(sessions.filter((s) => s.topicId).map((s) => [s.topicId, s.evaluation?.noText ? null : s.evaluation?.overall]));
    const unlocked = MV.daily.unlockedIds(); const today = MV.daily.today().id;
    const points = MV.BANK.map((t) => ({ id: t.id, f: t.f, score: score.get(t.id), state: score.has(t.id) ? 'done' : t.id === today ? 'today' : unlocked.has(t.id) ? 'discovered' : 'locked' }));
    return {
      points,
      journey: [...sessions].reverse().map((s) => s.topicId).filter(Boolean), // recorrido en orden cronológico
      fams: [...new Set(sessions.map((s) => s.family).filter((f) => MV.FAMILIES[f]))],
      done: score.size, unlocked: unlocked.size,
    };
  }
  const STAGES = [[0, 'Un universo por descubrir'], [1, 'Universo naciente'], [3, 'Constelaciones en formación'], [10, 'Universo en expansión'], [25, 'Galaxia propia'], [60, 'Universo luminoso']];
  const stageOf = (n) => STAGES.filter(([k]) => n >= k).at(-1)[1];

  function renderHome() {
    const s = store.get();
    const data = sphereData();
    if (!sphere) sphere = MV.viz.sphere($('#heroCanvas'), data); else sphere.setData(data);
    $('#heroCanvas').setAttribute('aria-label', `Esfera del conocimiento: ${data.done} de ${MV.BANK.length} temas estudiados, ${data.fams.length} de 19 disciplinas exploradas.`);
    $('#sphereCaption').innerHTML = `<b>${stageOf(data.done)}</b>
      <span>${plural(data.done, 'tema estudiado', 'temas estudiados')} · ${plural(data.unlocked, 'descubierto', 'descubiertos')} · ${data.fams.length}/19 disciplinas</span>
      <span class="sc-legend"><span><i class="lg-star done"></i>estudiado</span><span><i class="lg-star seen"></i>descubierto</span><span><i class="lg-star today"></i>hoy</span><span><i class="lg-star"></i>por descubrir</span></span>`;
    const h = new Date().getHours();
    const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
    $('#greet').textContent = s.settings.name ? `${saludo}, ${s.settings.name}` : 'A universe of knowledge';
    renderDaily();
    renderDays();
    $('#homeMsg').textContent = K.pickMessage();
    $('#homeRoutes').innerHTML = routeCards(K.routes().filter((r) => r.unlocked && !r.complete).slice(0, 3), true);
    $('#recentList').innerHTML = s.sessions.slice(0, 5).map((x) => `
      <li><button data-open-session="${x.id}" style="--c:${MV.fam(x.family).color}"><span class="dot"></span><span class="r-title">${esc(x.title)}</span><small>${fmtDate(x.date, { day: 'numeric', month: 'short' })}</small></button></li>`).join('')
      || `<li>${emptyState('book', 'Aún no hay temas estudiados. El descubrimiento de hoy es el primero.')}</li>`;
    const ach = K.achievements().filter((a) => !a.done).sort((a, b) => b.have / b.need - a.have / a.need).slice(0, 3);
    $('#homeAch').innerHTML = ach.map(achCard).join('') || '<p class="muted small">Desbloqueaste todos los logros.</p>';
    const d = S().draftInfo(); const T = MV.daily.today();
    $('#resumeBox').hidden = !d || d.title === T.topic?.t; // la sesión de hoy se retoma desde su tarjeta
    if (d) { $('#resumeTitle').textContent = d.title; $('#resumeStage').textContent = `(${{ study: 'investigando', reflect: 'reflexionando', speak: 'explicando' }[d.stage] || 'en curso'})`; }
  }

  // Tarjeta del descubrimiento de hoy: qué toca, cuánto dura y qué viene después
  function renderDaily() {
    const T = MV.daily.today(); const t = T.topic; const card = $('#dailyCard');
    if (!t) {
      card.innerHTML = `<p class="eyebrow">Día ${T.n}</p><h2 class="daily-title" id="dailyTitle">Descubriste todo el banco de Mindverse</h2>
        <p class="daily-q">Puedes volver a estudiar cualquier tema desde tu biblioteca o dejar que el azar elija un artículo de Wikipedia.</p>
        <div class="daily-actions"><button class="btn primary" data-serendipia>Serendipia</button></div>`;
      return;
    }
    const st = MV.daily.stateOf(T.id); const d = S().draftInfo(); const c = MV.fam(t.f).color;
    card.style.setProperty('--c', c);
    const action = st === 'done'
      ? `<span class="done-badge">✓ Estudiado</span><button class="btn ghost" data-open-session="${sessionOf(t.id)?.id}">Abrir la ficha</button><button class="btn ghost" data-start-title="${esc(t.t)}">Volver a estudiar</button>`
      : d && d.title === t.t ? '<button class="btn primary big" id="dailyResume">Continuar la sesión</button>'
        : `<button class="btn primary big spark" id="dailyGo">Descubrir · ${t.m} min</button>`;
    card.innerHTML = `
      <div class="daily-top"><p class="eyebrow">Descubrimiento de hoy · Día ${T.n}</p>${durTag(t.m)}</div>
      <span class="disc" style="--disc:${c}">${glyph(t.f)}${esc(famName(t.f))}</span>
      <h2 class="daily-title" id="dailyTitle">${esc(t.t)}</h2>
      <p class="daily-q">${esc(t.q)}</p>
      <div class="daily-actions">${action}</div>
      <p class="daily-next"><span class="mystery" aria-hidden="true">?</span><span id="dailyNext"></span></p>
      <button class="link daily-explore" data-nav="explore">Explorar el universo →</button>`;
    updateNext();
    clearInterval(nextTimer);
    nextTimer = setInterval(() => { if ($('#view-home').classList.contains('active')) updateNext(); }, 30_000);
  }
  function updateNext() {
    const el = $('#dailyNext'); if (!el) return;
    const ms = MV.daily.msToNext();
    if (ms == null) { el.textContent = 'El próximo descubrimiento se revelará cuando Mindverse pueda confirmar la fecha (necesita conexión).'; return; }
    const h = Math.floor(ms / 3_600_000), m = Math.floor((ms % 3_600_000) / 60_000);
    el.textContent = `Próximo descubrimiento en ${h ? `${h} h ` : ''}${m} min`;
  }

  // Tu recorrido: los últimos días desbloqueados y los que vienen (sin revelar su contenido)
  function renderDays() {
    const cal = MV.daily.calendar().filter((x) => x.topic); const T = MV.daily.today();
    const past = cal.slice(-8).map((x) => {
      const st = MV.daily.stateOf(x.id); const ses = st === 'done' ? sessionOf(x.id) : null;
      const label = x.day === T.day ? 'Hoy' : `Día ${x.n}`;
      return `<li class="day ${st}" style="--c:${MV.fam(x.topic.f).color}"><button ${ses ? `data-open-session="${ses.id}"` : `data-start-title="${esc(x.topic.t)}"`} aria-label="${label}: ${esc(x.topic.t)}, ${{ done: 'estudiado', today: 'disponible hoy', discovered: 'descubierto, sin estudiar' }[st]}, ${x.topic.m} minutos">
        <small>${label}</small><i class="d-dot"></i><span class="d-title">${esc(x.topic.t)}</span>${durTag(x.topic.m)}</button></li>`;
    }).join('');
    const left = MV.daily.remaining();
    const future = Array.from({ length: Math.min(3, left) }, (_, i) => `<li class="day locked" aria-label="Día por descubrir"><div><small>${i ? `En ${i + 1} días` : 'Mañana'}</small><i class="d-dot"></i><span class="d-title">Por descubrir</span></div></li>`).join('');
    $('#daysStrip').innerHTML = past + future;
    $('#daysMeta').textContent = `${plural(cal.length, 'tema descubierto', 'temas descubiertos')} · empezaste el ${fmtDate(MV.daily.info().start + 'T12:00', { day: 'numeric', month: 'long' })}`;
    const strip = $('#daysStrip'); strip.scrollLeft = strip.scrollWidth;
  }
  $('#dailyCard').addEventListener('click', (e) => {
    if (e.target.closest('#dailyGo')) { sphere?.burst(MV.fam(MV.daily.today().topic?.f).color); setTimeout(() => S().surprise(), reduced() ? 0 : 450); }
    if (e.target.closest('#dailyResume')) S().resume();
  });
  document.addEventListener('click', (e) => { if (e.target.closest('[data-serendipia]')) S().surprise({ serendipia: true }); });
  $('#resumeBtn').addEventListener('click', () => S().resume());
  $('#discardBtn').addEventListener('click', async () => { if (await askConfirm('¿Descartar la sesión sin terminar? Se borran sus notas y su grabación.', 'Descartar', true)) { S().clearDraft(); renderHome(); } });

  function achCard(a) {
    return `<div class="ach ${a.done ? 'done' : ''}" title="${esc(a.desc)}"><span class="ach-icon">${glyph(a.glyph)}</span><div><b>${esc(a.name)}</b><p>${esc(a.desc)}</p><div class="ach-bar" role="progressbar" aria-valuemin="0" aria-valuemax="${a.need}" aria-valuenow="${a.have}" aria-label="${esc(a.name)}"><i style="width:${(a.have / a.need) * 100}%"></i></div><small>${a.have}/${a.need}</small></div></div>`;
  }
  function routeCards(list, compact) {
    if (!list.length) return '<p class="muted small">Completaste todas las rutas abiertas.</p>';
    const done = new Set(store.get().sessions.map((s) => s.title));
    const open = (t) => MV.daily.canAccessTitle(t); // las paradas futuras no revelan su título
    return list.map((r) => {
      const next = r.steps.find((t) => !done.has(t));
      return `<div class="route ${r.complete ? 'complete' : ''} ${r.unlocked ? '' : 'locked'}">
        <div class="route-head"><h3>${esc(r.name)}</h3><span class="route-n">${r.done}/${r.steps.length}</span></div>
        ${compact ? '' : `<p class="route-goal">${esc(r.goal)}</p>
        <p class="route-flow">${r.flow.map((f) => `<span style="--c:${MV.fam(f).color}"><i></i>${esc(shortName(f))}</span>`).join('<b aria-hidden="true">→</b>')}</p>`}
        <ol class="route-steps" aria-label="Paradas: ${r.done} de ${r.steps.length} completadas">${r.steps.map((t) => { const f = svc.findInBank(t)?.f; return open(t) ? `<li class="${done.has(t) ? 'done' : 'open'}" style="--c:${MV.fam(f).color}" title="${esc(t)}"><span>${esc(t)}</span></li>` : `<li class="locked" style="--c:${MV.fam(f).color}"><span>Parada por descubrir</span></li>`; }).join('')}</ol>
        ${!compact && r.links.length ? `<details class="route-links"><summary>Cómo se conectan las paradas</summary><ul>${r.links.filter((l) => open(l.from) && open(l.to)).map((l) => `<li>«${esc(l.from)}» y «${esc(l.to)}» comparten el concepto <b>${esc(l.concept)}</b>.</li>`).join('')}</ul><p class="muted small">Las demás paradas se relacionan por el tema de la ruta, no por un concepto del banco.</p></details>` : ''}
        ${r.complete ? '<p class="route-done">Ruta completada</p>' : open(next) ? `<button class="btn small ${compact ? 'ghost' : 'primary'}" data-start-title="${esc(next)}">Siguiente: ${esc(next)}</button>` : '<p class="muted small">La siguiente parada se revelará en un descubrimiento diario.</p>'}
      </div>`;
    }).join('');
  }

  // ===================== EXPLORAR =====================
  // selFam: mundo (disciplina) abierto; selTopic: tema elegido dentro de su constelación
  let selFam = null, selTopic = null, lastFam = null;
  const BASE_VB = [40, 0, 920, 760];
  function familyCounts() {
    const unlocked = MV.daily.unlockedIds();
    const totals = {}, seen = {};
    for (const t of MV.BANK) { totals[t.f] = (totals[t.f] || 0) + 1; if (unlocked.has(t.id)) seen[t.f] = (seen[t.f] || 0) + 1; }
    return { counts: store.byFamily(), totals, seen };
  }
  const STATE_LABEL = { done: 'Estudiado', today: 'Descubrimiento de hoy', discovered: 'Descubierto · sin estudiar', locked: 'Por descubrir' };
  function worldTopics(f) {
    return MV.BANK.filter((t) => t.f === f).sort((a, b) => a.n - b.n || a.id.localeCompare(b.id))
      .map((t) => ({ id: t.id, t: t.t, n: t.n, m: t.m, bank: t, state: MV.daily.stateOf(t.id) }));
  }
  function renderExplore() {
    const c = familyCounts();
    const svg = $('#universeSvg');
    if (selFam) MV.viz.constellation(svg, { fam: selFam, topics: worldTopics(selFam), selected: selTopic });
    else MV.viz.universe(svg, { ...c, selected: lastFam });
    svg.setAttribute('aria-label', selFam ? `Constelación de ${famName(selFam)}: sus temas` : 'Mapa de las 19 disciplinas');
    $('#worldBar').hidden = !selFam;
    $('#uLegend').hidden = Boolean(selFam); $('#wLegend').hidden = !selFam;
    if (selFam) $('#worldName').textContent = famName(selFam);
    if (selTopic) renderTopicDetail(selTopic); else renderDiscDetail(c);
    $('#discList').innerHTML = Object.entries(MV.FAMILIES).map(([f, fam]) => {
      const n = c.counts[f] || 0; const lvl = MV.UNIVERSE.level(n);
      return `<button class="disc-card ${selFam === f ? 'sel' : ''}" data-fam="${f}" style="--c:${fam.color}">
        <span class="dc-icon">${glyph(f)}</span><span class="dc-name">${esc(fam.name)}</span>
        <span class="dc-meta">${plural(n, 'estudiado', 'estudiados')} · ${c.seen[f] || 0}/${c.totals[f] || 0} descubiertos</span>
        <span class="dc-bar" aria-hidden="true"><i style="width:${((c.seen[f] || 0) / (c.totals[f] || 1)) * 100}%"></i></span>
        <span class="dc-level lv${lvl.n}">${lvl.name}</span></button>`;
    }).join('');
    $('#routesList').innerHTML = routeCards(K.routes(), false);
  }
  function renderDiscDetail(c) {
    const box = $('#discDetail');
    if (!selFam) {
      box.style.removeProperty('--c');
      box.innerHTML = `<p class="eyebrow">Elige un mundo</p><h2 class="dd-title">19 disciplinas, una red</h2><p class="muted">Cada esfera es una disciplina: una forma distinta de entender el mundo. El anillo muestra cuántos de sus temas ya descubriste; las líneas unen disciplinas vecinas que comparten preguntas.</p>
        <p class="muted small">Los temas se revelan de a uno por día, mezclando disciplinas. Si quieres algo fuera del calendario, deja que el azar elija un artículo de Wikipedia.</p>
        <button class="btn ghost" data-serendipia>Serendipia · artículo al azar</button>`;
      return;
    }
    const f = selFam, fam = MV.FAMILIES[f], n = c.counts[f] || 0, lvl = MV.UNIVERSE.level(n);
    const topics = worldTopics(f);
    const ready = topics.filter((t) => t.state === 'today' || t.state === 'discovered');
    const mine = store.get().sessions.filter((s) => s.family === f).slice(0, 4);
    const locked = topics.filter((t) => t.state === 'locked').length;
    box.style.setProperty('--c', fam.color);
    box.innerHTML = `
      <div class="dd-head"><span class="dd-icon">${glyph(f)}</span><div><p class="eyebrow">${lvl.name}</p><h2 class="dd-title">${esc(fam.name)}</h2></div></div>
      <p>${esc(MV.UNIVERSE.intro[f])}</p>
      <div class="dd-stats"><span><b>${n}</b> ${n === 1 ? 'estudiado' : 'estudiados'}</span><span><b>${c.seen[f] || 0}</b> descubiertos</span><span><b>${locked}</b> por descubrir</span></div>
      ${ready.length ? `<h3 class="mini-title">Listos para estudiar</h3><div class="sugg">${ready.map((t) => `<button class="sugg-item" data-topic="${t.id}" style="--c:${fam.color}"><span class="dot"></span><span>${esc(t.t)}<small>${t.state === 'today' ? 'Descubrimiento de hoy' : 'Descubierto'} · ${t.m} min</small></span></button>`).join('')}</div>` : ''}
      ${mine.length ? `<h3 class="mini-title">Tus fichas</h3><ul class="dd-mine">${mine.map((s) => `<li><button class="link" data-open-session="${s.id}">${esc(s.title)}</button></li>`).join('')}</ul>` : ''}
      ${locked ? `<p class="muted small">${plural(locked, 'tema sigue oculto', 'temas siguen ocultos')} en esta constelación: se revelarán en tus próximos descubrimientos diarios.</p>` : ''}
      <h3 class="mini-title">Disciplinas vecinas</h3>
      <div class="chips">${(MV.UNIVERSE.neighbors[f] || []).map((x) => `<button class="chip" data-fam="${x}" style="--c:${MV.FAMILIES[x].color}"><i></i>${esc(shortName(x))}</button>`).join('')}</div>
      <p class="muted small">Toca una estrella de la constelación para ver ese tema.</p>`;
  }
  // Ficha previa de un tema de la constelación. Los temas futuros no revelan su contenido.
  function renderTopicDetail(id) {
    const t = MV.daily.byId(id); if (!t) { selTopic = null; renderDiscDetail(familyCounts()); return; }
    const fam = MV.fam(t.f); const box = $('#discDetail');
    const st = MV.daily.stateOf(id);
    box.style.setProperty('--c', fam.color);
    if (st === 'locked') {
      box.innerHTML = `<button class="link back-link" data-topic-back>← ${esc(fam.name)}</button>
        <p class="eyebrow">Por descubrir</p><h2 class="dd-title">Una estrella todavía oculta</h2>
        <p>Este tema de ${esc(fam.name)} se revelará en uno de tus próximos descubrimientos diarios. Cada día se desbloquea uno nuevo y el orden mezcla las 19 disciplinas.</p>`;
      return;
    }
    const ses = store.get().sessions.find((s) => s.topicId === id);
    const near = MV.BANK.filter((o) => o.f === t.f && o.id !== t.id && MV.daily.canAccess(o.id)).map((o) => ({ o, c: K.sharedConcept(t, o) })).filter((x) => x.c).slice(0, 4);
    box.innerHTML = `
      <button class="link back-link" data-topic-back>← ${esc(fam.name)}</button>
      <div class="daily-top"><p class="eyebrow">${STATE_LABEL[st]} · ${svc.levelName(t.n)}</p>${durTag(t.m)}</div>
      <h2 class="dd-title">${esc(t.t)}</h2>
      <p class="q-text">${esc(t.q)}</p>
      <h3 class="mini-title">Preguntas que vas a responder</h3>
      <ul class="dd-guides">${t.g.map((g) => `<li>${esc(g)}</li>`).join('')}</ul>
      <h3 class="mini-title">Conceptos que explorarás</h3>
      <div class="chips">${t.k.map((k) => `<span class="chip static small">${esc(k)}</span>`).join('')}</div>
      ${near.length ? `<h3 class="mini-title">Conectado en esta constelación</h3><div class="sugg">${near.map(({ o, c }) => `<button class="sugg-item" data-topic="${o.id}" style="--c:${fam.color}"><span class="dot"></span><span>${esc(o.t)}<small>Comparten «${esc(c)}»</small></span></button>`).join('')}</div>` : ''}
      ${ses ? `<button class="btn primary wide" data-open-session="${ses.id}">Abrir tu ficha</button><button class="btn ghost wide" data-start-title="${esc(t.t)}">Estudiarlo de nuevo</button>`
        : `<button class="btn primary wide" data-start-title="${esc(t.t)}">Empezar · ${t.m} min</button>`}`;
  }
  const scrollDetail = () => { if (matchMedia('(max-width: 980px)').matches) $('#discDetail').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' }); };
  // Entrar a un mundo: acercamiento a la disciplina y aparece su constelación de temas
  let zooming = false;
  async function enterWorld(f, fromGrid) {
    if (zooming) return; zooming = true;
    const svg = $('#universeSvg');
    if (fromGrid) $('.universe-wrap').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth', block: 'start' });
    if (!selFam && !fromGrid) { const [x, y] = MV.UNIVERSE.pos[f]; svg.classList.add('zooming'); await MV.viz.zoomTo(svg, [x - 110, y - 90, 220, 180], 420); }
    selFam = f; lastFam = f; selTopic = null;
    svg.setAttribute('viewBox', BASE_VB.join(' ')); svg.classList.remove('zooming');
    renderExplore();
    svg.classList.remove('world-in'); void svg.getBoundingClientRect(); svg.classList.add('world-in');
    clearTimeout(enterWorld.t); enterWorld.t = setTimeout(() => svg.classList.remove('world-in'), 1200); // solo al entrar, no al elegir un tema
    zooming = false;
  }
  async function leaveWorld() {
    if (zooming || !selFam) return; zooming = true;
    const f = selFam; selFam = null; selTopic = null;
    const svg = $('#universeSvg'); svg.classList.remove('world-in');
    const [x, y] = MV.UNIVERSE.pos[f];
    svg.setAttribute('viewBox', `${x - 110} ${y - 90} 220 180`);
    renderExplore();
    await MV.viz.zoomTo(svg, BASE_VB, 520);
    zooming = false;
    svg.querySelector(`[data-fam="${f}"]`)?.focus({ preventScroll: true });
  }
  $('#worldBack').addEventListener('click', leaveWorld);
  $('#view-explore').addEventListener('click', (e) => {
    const w = e.target.closest('[data-topic]'); if (w) { selTopic = w.dataset.topic; renderExplore(); $('#universeSvg').querySelector(`[data-topic="${selTopic}"]`)?.focus({ preventScroll: true }); if (w.closest('svg')) scrollDetail(); return; }
    if (e.target.closest('[data-topic-back]')) { selTopic = null; renderExplore(); return; }
    const n = e.target.closest('[data-fam]'); if (n) { enterWorld(n.dataset.fam, !n.closest('.u-node')); return; }
  });
  keyActivate($('#universeSvg'));

  // ===================== BIBLIOTECA =====================
  const lib = { fam: '', fav: false, review: false };
  function renderLibrary() {
    const all = store.get().sessions;
    const used = [...new Set(all.map((s) => s.family))];
    if (!used.includes(lib.fam)) lib.fam = '';
    $('#libSummary').textContent = all.length ? `${plural(all.length, 'ficha', 'fichas')} · ${plural(used.length, 'disciplina', 'disciplinas')} · ${plural(K.edges().length, 'conexión', 'conexiones')}` : '';
    $('#libFamily').hidden = used.length < 2;
    $('#libFamily').innerHTML = [['', 'Todas', ''], ...used.map((k) => [k, shortName(k), MV.fam(k).color])]
      .map(([k, name, c]) => `<button class="chip" data-libfam="${k}" aria-pressed="${k === lib.fam}"${c ? ` style="--c:${c}"` : ''}>${c ? '<i></i>' : ''}${esc(name)}</button>`).join('');
    $('#libFav').setAttribute('aria-pressed', String(lib.fav)); $('#libReview').setAttribute('aria-pressed', String(lib.review));
    const q = MV.evaluator.normalize($('#libSearch').value);
    let items = all.filter((s) => (!lib.fam || s.family === lib.fam) && (!lib.fav || s.fav) && (!lib.review || s.review)
      && (!q || MV.evaluator.normalize(`${s.title} ${s.discipline} ${s.notes} ${s.transcript} ${(s.tags || []).join(' ')} ${(s.concepts || []).join(' ')}`).includes(q)));
    const sort = $('#libSort').value;
    items = [...items].sort((a, b) => sort === 'fam' ? famName(a.family).localeCompare(famName(b.family), 'es') || b.date - a.date : sort === 'old' ? a.date - b.date : sort === 'score' ? (b.evaluation?.overall ?? -1) - (a.evaluation?.overall ?? -1) : sort === 'az' ? a.title.localeCompare(b.title, 'es') : b.date - a.date);
    const edges = K.edges();
    let group = '';
    $('#libraryList').innerHTML = items.map((s) => {
      const c = MV.fam(s.family).color; const sc = s.evaluation?.noText ? null : s.evaluation?.overall;
      const head = sort === 'fam' && famName(s.family) !== group ? `<h2 class="gl-letter lib-group" style="--c:${c}">${glyph(s.family)}${esc((group = famName(s.family)))}</h2>` : '';
      const conn = edges.filter((e) => e.a === s.id || e.b === s.id).length;
      const concepts = K.conceptsOf(s).slice(0, 3);
      return `${head}<article class="lib-card" style="--c:${c}">
        <button class="lib-open" data-open-session="${s.id}" aria-label="Abrir ficha: ${esc(s.title)}"></button>
        <div class="lib-top"><span class="disc" style="--disc:${c}">${glyph(s.family)}${esc(shortName(s.family))}</span>
          <button class="fav ${s.fav ? 'on' : ''}" data-fav="${s.id}" aria-pressed="${Boolean(s.fav)}" aria-label="${s.fav ? 'Quitar de favoritas' : 'Marcar como favorita'}">★</button></div>
        <h3>${esc(s.title)}</h3>
        ${s.summary ? `<p class="lib-sum">${esc(s.summary)}</p>` : `<p class="lib-sum">${esc(s.question || '')}</p>`}
        <div class="chips">${concepts.map((k) => `<span class="chip static small">${esc(k)}</span>`).join('')}${(s.tags || []).map((t) => `<span class="chip static small tag">#${esc(t)}</span>`).join('')}</div>
        <div class="lib-meta"><span>${fmtDate(s.date)}</span><span title="Tiempo que dedicaste">${Math.round(((s.researchSeconds || 0) + (s.speakSeconds || 0)) / 60)} min dedicados</span>${durOf(s) ? `<span class="dur" title="Duración estimada del tema">${durOf(s)} min</span>` : ''}${conn ? `<span>${plural(conn, 'conexión', 'conexiones')}</span>` : ''}${s.review ? '<span class="rev">Para repasar</span>' : ''}${s.hasAudio ? '<span>Audio</span>' : ''}</div>
        <div class="lib-score" aria-label="Índice heurístico: ${sc ?? 'sin evaluar'}"><span class="track"><i style="width:${sc ?? 0}%"></i></span><b>${sc ?? '–'}</b></div>
      </article>`;
    }).join('') || (all.length ? emptyState('search', 'Nada coincide con estos filtros.') : emptyState('book', 'Tu biblioteca está vacía. Completa tu primera sesión para crear tu primera ficha.', '<button class="btn primary small" data-go-surprise>Descubrir un tema</button>'));
  }
  $('#libSearch').addEventListener('input', renderLibrary);
  $('#libSort').addEventListener('change', renderLibrary);
  $('#libFamily').addEventListener('click', (e) => { const b = e.target.closest('[data-libfam]'); if (b) { lib.fam = b.dataset.libfam; renderLibrary(); } });
  $('#libFav').addEventListener('click', () => { lib.fav = !lib.fav; renderLibrary(); });
  $('#libReview').addEventListener('click', () => { lib.review = !lib.review; renderLibrary(); });
  document.addEventListener('click', (e) => {
    const f = e.target.closest('[data-fav]');
    if (f) { const s = store.get().sessions.find((x) => x.id === f.dataset.fav); store.updateSession(s.id, { fav: !s.fav }); refreshActive(); if ($('#modal').open) openSession(s.id); return; }
    const o = e.target.closest('[data-open-session]'); if (o) { openSession(o.dataset.openSession); return; }
    if (e.target.closest('[data-go-surprise]')) S().surprise();
  });

  // ----- Ficha (ventana) -----
  let modalPlayer = null;
  async function openSession(id) {
    const s = store.get().sessions.find((x) => x.id === id); if (!s) return;
    const c = MV.fam(s.family).color;
    const rel = K.edgesOf(id).map((e) => ({ e, other: store.get().sessions.find((x) => x.id === (e.a === id ? e.b : e.a)) })).filter((x) => x.other);
    const sugg = K.suggestions(s, 3);
    modalPlayer?.destroy(); modalPlayer = null;
    $('#modalBody').innerHTML = `
      <div class="ficha" style="--disc:${c}">
        <div class="ficha-tools">
          <button class="chip ${s.fav ? 'on' : ''}" data-fav="${s.id}" aria-pressed="${Boolean(s.fav)}">★ ${s.fav ? 'Favorita' : 'Marcar favorita'}</button>
          <button class="chip" data-review="${s.id}" aria-pressed="${Boolean(s.review)}">${s.review ? 'Para repasar ✓' : 'Repasar después'}</button>
        </div>
        <div class="daily-top"><span class="disc" style="--disc:${c}">${glyph(s.family)}${esc(s.discipline)}</span>${durOf(s) ? durTag(durOf(s)) : ''}</div>
        <h2 class="ficha-title" id="modalTitle">${esc(s.title)}</h2>
        ${s.question ? `<p class="q-text">${esc(s.question)}</p>` : ''}
        <div class="ficha-edit panel">
          <label>Etiquetas <input id="fTags" value="${esc((s.tags || []).join(', '))}" placeholder="separadas por comas"></label>
          <label>Notas <textarea id="fNotes" rows="4">${esc(s.notes || '')}</textarea></label>
          <label>Resumen o explicación escrita <textarea id="fText" rows="3">${esc(s.transcript || '')}</textarea></label>
          <button class="btn small primary" data-save-ficha="${s.id}">Guardar cambios</button>
          <p class="muted small">Editar la explicación no cambia la evaluación ya hecha.</p>
        </div>
        ${s.hasAudio ? `<div class="panel"><h3>Tu grabación</h3><div class="player" id="fPlayer"><button class="icon-btn play" id="fPlay" aria-label="Escuchar"><svg class="i-play" viewBox="0 0 24 24"><path d="M7 5l12 7-12 7z"/></svg><svg class="i-pause" viewBox="0 0 24 24"><path d="M9 5v14M15 5v14"/></svg></button><canvas class="wave" id="fWave" aria-hidden="true"></canvas><span class="play-time" id="fTime">…</span></div>
          <div class="row wrap"><button class="btn ghost small" data-dl-audio="${s.id}">Descargar</button><button class="btn ghost small danger-text" data-del-audio="${s.id}">Eliminar grabación</button></div></div>` : ''}
        <div class="panel"><h3>Reflexiones posteriores</h3>
          ${(s.reflections || []).map((r) => `<p class="refl-a"><small class="muted">${fmtDate(r.date)}</small><br>${esc(r.text)}</p>`).join('') || '<p class="muted small">Vuelve a esta ficha más adelante y anota qué entiendes ahora.</p>'}
          <form class="row add-refl" data-add-refl="${s.id}"><input name="t" placeholder="Hoy entiendo que…" aria-label="Nueva reflexión" required><button class="btn ghost small">Añadir</button></form>
        </div>
        <div class="panel"><h3>Relaciones con otros aprendizajes</h3>
          ${rel.length ? `<ul class="rel-list">${rel.map(({ e, other }) => `<li><button class="link" data-open-session="${other.id}">${esc(other.title)}</button><small>${e.reasons.map((r) => esc(r.text)).join(' ')}</small></li>`).join('')}</ul>` : '<p class="muted small">Aún no comparte conceptos con otras fichas. Las conexiones aparecen solas cuando aprendes temas relacionados.</p>'}
          ${sugg.length ? `<h3 class="mini-title">Temas que se conectarían</h3><div class="sugg">${sugg.map((x) => `<button class="sugg-item" data-start-title="${esc(x.t.t)}" style="--c:${MV.fam(x.t.f).color}"><span class="dot"></span><span>${esc(x.t.t)}<small>${esc(x.why)}</small></span></button>`).join('')}</div>` : ''}
        </div>
        <div class="report">${S().reportHtml(s, null)}</div>
        <button class="btn danger small" data-del-session="${s.id}">Eliminar esta ficha</button>
      </div>`;
    const m = $('#modal'); if (!m.open) m.showModal();
    $('#modalBody').scrollTop = 0;
    requestAnimationFrame(() => S().animateReport($('#modalBody')));
    if (s.hasAudio) loadFichaAudio(s.id);
  }
  async function loadFichaAudio(id) {
    const rec = await MV.audioDb.get(id);
    if (!rec?.segments?.length) { $('#fPlayer').innerHTML = '<p class="muted small">La grabación ya no está en este navegador.</p>'; return; }
    try {
      const track = await MV.recorder.decode(rec.segments); const peaks = MV.recorder.peaks(track.data, 100);
      const draw = (t) => { const w = $('#fWave'); if (!w) return; MV.viz.wave(w, peaks, t / track.duration, getComputedStyle(w).getPropertyValue('--wave').trim()); $('#fTime').textContent = `${MV.ui.fmt(t)} / ${MV.ui.fmt(track.duration)}`; };
      modalPlayer = new MV.recorder.Player(track, { onTime: draw, onEnd: () => $('#fPlayer')?.classList.remove('playing') });
      draw(0);
      $('#fPlay').onclick = () => { if (modalPlayer.playing) { modalPlayer.pause(); $('#fPlayer').classList.remove('playing'); } else { modalPlayer.play(); $('#fPlayer').classList.add('playing'); } };
      $('#fWave').onclick = (e) => { const r = e.currentTarget.getBoundingClientRect(); modalPlayer.seek(((e.clientX - r.left) / r.width) * modalPlayer.duration); };
    } catch { $('#fTime').textContent = 'No se puede reproducir en este navegador'; }
  }
  $('#modalClose').addEventListener('click', () => $('#modal').close());
  $('#modal').addEventListener('close', () => { modalPlayer?.destroy(); modalPlayer = null; });
  $('#modal').addEventListener('click', async (e) => {
    if (e.target === $('#modal')) { $('#modal').close(); return; }
    const rv = e.target.closest('[data-review]');
    if (rv) { const s = store.get().sessions.find((x) => x.id === rv.dataset.review); store.updateSession(s.id, { review: !s.review }); openSession(s.id); refreshActive(); return; }
    const sv = e.target.closest('[data-save-ficha]');
    if (sv) {
      const tags = $('#fTags').value.split(',').map((t) => t.trim().replace(/^#/, '')).filter(Boolean).slice(0, 12);
      store.updateSession(sv.dataset.saveFicha, { tags, notes: $('#fNotes').value, transcript: $('#fText').value });
      toast('Ficha actualizada'); refreshActive(); return;
    }
    const dl = e.target.closest('[data-dl-audio]');
    if (dl) { const r = await MV.audioDb.get(dl.dataset.dlAudio); r?.segments.forEach((sg, i) => svc.saveFile(`mindverse-grabacion${r.segments.length > 1 ? `-${i + 1}` : ''}.${/mp4/.test(sg.mime) ? 'm4a' : /ogg/.test(sg.mime) ? 'ogg' : 'webm'}`, sg.blob)); return; }
    const da = e.target.closest('[data-del-audio]');
    if (da) {
      const id = da.dataset.delAudio;
      if (await askConfirm('¿Eliminar la grabación de esta ficha? La transcripción y la evaluación se conservan.', 'Eliminar', true)) { await MV.audioDb.del(id); store.updateSession(id, { hasAudio: false }); toast('Grabación eliminada'); openSession(id); }
      return;
    }
    const d = e.target.closest('[data-del-session]');
    if (d) {
      const id = d.dataset.delSession;
      $('#modal').close();
      if (await askConfirm('¿Eliminar esta ficha de aprendizaje y su grabación? No se puede deshacer.', 'Eliminar', true)) { store.deleteSession(id); MV.audioDb.del(id); toast('Ficha eliminada'); }
      refreshActive();
    }
  });
  $('#modal').addEventListener('submit', (e) => {
    const f = e.target.closest('[data-add-refl]'); if (!f) return;
    e.preventDefault();
    const s = store.get().sessions.find((x) => x.id === f.dataset.addRefl);
    store.updateSession(s.id, { reflections: [...(s.reflections || []), { date: Date.now(), text: f.elements.t.value.trim() }] });
    toast('Reflexión añadida'); openSession(s.id);
  });

  // ===================== MAPA =====================
  let pz = null, mapSel = null;
  function renderMap() {
    const sessions = store.get().sessions;
    const edges = K.edges();
    const seen = new Set(store.get().mapSeen || []);
    const fresh = new Set(sessions.filter((s) => !seen.has(s.id)).map((s) => s.id));
    // Temas descubiertos que aún no estudias (incluido el de hoy) y temas todavía ocultos por disciplina
    const todayId = MV.daily.today().id;
    const pending = MV.daily.calendar().filter((x) => x.topic && ['today', 'discovered'].includes(MV.daily.stateOf(x.id)))
      .map((x) => ({ id: `t:${x.id}`, fam: x.topic.f, label: x.topic.t, today: x.id === todayId }));
    const unlocked = MV.daily.unlockedIds(); const locked = {};
    for (const t of MV.BANK) if (!unlocked.has(t.id)) locked[t.f] = (locked[t.f] || 0) + 1;
    if (!sessions.some((s) => s.id === mapSel) && !pending.some((p) => p.id === mapSel)) mapSel = null;
    const suggested = $('#mapSugg').checked ? K.suggestedEdges() : [];
    const at = MV.viz.knowledgeMap($('#kmap'), { sessions, edges, suggested, pending, locked, fresh: seen.size || sessions.length > 1 ? fresh : new Set(), selected: mapSel });
    if (!pz) pz = MV.viz.panZoom($('#kmap'), { x: 0, y: 0, w: 1000, h: 760 });
    // Encuadre inicial: acerca la vista a tus fichas (sin pasar de la vista completa)
    const pts = [...at.values()];
    if (pts.length) {
      const xs = pts.map((p) => p.x), ys = pts.map((p) => p.y);
      const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
      let w = Math.min(1000, Math.max(520, Math.max(...xs) - Math.min(...xs) + 260));
      let h = w * 0.76; h = Math.max(h, Math.min(760, Math.max(...ys) - Math.min(...ys) + 220)); w = h / 0.76;
      pz.fit({ x: cx - w / 2, y: cy - h / 2, w, h });
    } else pz.fit({ x: 0, y: 0, w: 1000, h: 760 });
    store.setList('mapSeen', sessions.map((s) => s.id));
    const panel = $('#mapPanel');
    panel.style.removeProperty('--c');
    if (mapSel?.startsWith('t:')) { mapTopicPanel(mapSel.slice(2)); return; }
    if (!sessions.length && !pending.length) { panel.innerHTML = emptyState('map', 'Tu mapa empieza vacío. Cada tema que estudies se convierte en una estrella aquí.', '<button class="btn primary small" data-go-surprise>Descubrimiento de hoy</button>'); return; }
    if (!mapSel) {
      const review = sessions.filter((s) => s.review).length;
      panel.innerHTML = `<p class="eyebrow">Tu universo</p><h2 class="dd-title">${plural(sessions.length, 'estrella', 'estrellas')}, ${plural(edges.length, 'conexión', 'conexiones')}</h2>
        <p class="muted">Tu mapa muestra lo que ya descubriste. ${plural(Object.values(locked).reduce((a, b) => a + b, 0), 'tema sigue oculto', 'temas siguen ocultos')} como polvo tenue junto a su disciplina: se revelarán día a día.</p>
        <ul class="map-legend-list"><li><i class="lg-dot"></i>Estudiado (tamaño: índice heurístico)</li><li><i class="lg-pending"></i>Descubierto, sin estudiar${pending.some((p) => p.today) ? ' (en cian: el de hoy)' : ''}</li>${review ? `<li><i class="lg-review"></i>Para repasar (${review})</li>` : ''}<li><i class="lg-dust"></i>Por descubrir (oculto)</li><li><i class="lg-link"></i>Conexión con motivo real (concepto, mención o ruta)</li>${suggested.length ? '<li><i class="lg-sugg"></i>Sugerencia por disciplinas vecinas (no comprobada)</li>' : ''}<li><i class="lg-hub"></i>Disciplina</li></ul>
        ${edges.length ? '' : '<p class="muted small">Todavía no hay conexiones: aparecen cuando dos fichas comparten un concepto o cuando mencionas en una algo que aprendiste en otra.</p>'}`;
      return;
    }
    const s = sessions.find((x) => x.id === mapSel);
    const rel = K.edgesOf(s.id).map((e) => ({ e, other: sessions.find((x) => x.id === (e.a === s.id ? e.b : e.a)) })).filter((x) => x.other);
    const sugg = K.suggestions(s, 3);
    const guess = suggested.filter((e) => e.a === s.id || e.b === s.id).map((e) => ({ e, other: sessions.find((x) => x.id === (e.a === s.id ? e.b : e.a)) }));
    panel.style.setProperty('--c', MV.fam(s.family).color);
    panel.innerHTML = `<span class="disc" style="--disc:${MV.fam(s.family).color}">${glyph(s.family)}${esc(shortName(s.family))}</span>
      <h2 class="dd-title">${esc(s.title)}</h2><p class="muted small">${fmtDate(s.date)}</p>
      <h3 class="mini-title">Conceptos</h3><div class="chips">${K.conceptsOf(s).slice(0, 8).map((c) => `<span class="chip static small">${esc(c)}</span>`).join('')}</div>
      <h3 class="mini-title">Conexiones</h3>
      ${rel.length ? `<ul class="rel-list">${rel.map(({ e, other }) => `<li><button class="link" data-map-sel="${other.id}">${esc(other.title)}</button><small>${e.reasons.map((r) => esc(r.text)).join(' ')}</small></li>`).join('')}</ul>` : '<p class="muted small">Sin conexiones todavía.</p>'}
      ${guess.length ? `<h3 class="mini-title">Sugerencias (sin comprobar)</h3><ul class="rel-list sugg-list">${guess.map(({ e, other }) => `<li><button class="link" data-map-sel="${other.id}">${esc(other.title)}</button><small>${esc(e.reasons[0].text)}</small></li>`).join('')}</ul>` : ''}
      ${sugg.length ? `<h3 class="mini-title">Nuevos temas sugeridos</h3><div class="sugg">${sugg.map((x) => `<button class="sugg-item" data-start-title="${esc(x.t.t)}" style="--c:${MV.fam(x.t.f).color}"><span class="dot"></span><span>${esc(x.t.t)}<small>${esc(x.why)}</small></span></button>`).join('')}</div><p class="muted small">Sugerencias por conceptos compartidos o disciplinas vecinas, no por IA.</p>` : ''}
      <button class="btn primary wide" data-open-session="${s.id}">Abrir la ficha</button>`;
  }
  // Panel de un tema descubierto que aún no estudias
  function mapTopicPanel(id) {
    const t = MV.daily.byId(id); const panel = $('#mapPanel'); const st = MV.daily.stateOf(id);
    panel.style.setProperty('--c', MV.fam(t.f).color);
    panel.innerHTML = `<span class="disc" style="--disc:${MV.fam(t.f).color}">${glyph(t.f)}${esc(shortName(t.f))}</span>
      <div class="daily-top"><p class="eyebrow">${STATE_LABEL[st]}</p>${durTag(t.m)}</div>
      <h2 class="dd-title">${esc(t.t)}</h2><p class="q-text">${esc(t.q)}</p>
      <h3 class="mini-title">Conceptos que explorarás</h3><div class="chips">${t.k.map((c) => `<span class="chip static small">${esc(c)}</span>`).join('')}</div>
      <button class="btn primary wide" data-start-title="${esc(t.t)}">Estudiar · ${t.m} min</button>
      <p class="muted small">Al estudiarlo se convierte en una estrella encendida y puede conectarse con tus otras fichas.</p>`;
  }
  $('#kmap').addEventListener('click', (e) => { const n = e.target.closest('.m-node'); if (n) { mapSel = n.dataset.id; renderMap(); if (matchMedia('(max-width: 980px)').matches) $('#mapPanel').scrollIntoView({ behavior: reduced() ? 'auto' : 'smooth' }); } });
  $('#mapPanel').addEventListener('click', (e) => { const b = e.target.closest('[data-map-sel]'); if (b) { mapSel = b.dataset.mapSel; renderMap(); } });
  keyActivate($('#kmap'));
  $('#mapIn').addEventListener('click', () => pz?.zoomIn());
  $('#mapOut').addEventListener('click', () => pz?.zoomOut());
  $('#mapReset').addEventListener('click', () => pz?.reset());
  $('#mapSugg').addEventListener('change', renderMap);

  // ===================== GLOSARIO =====================
  const gl = { fav: false };
  function famOptions(all) { return `<option value="">${all ? 'Todas las disciplinas' : 'Disciplina (opcional)'}</option>${Object.entries(MV.FAMILIES).map(([k, f]) => `<option value="${k}">${esc(f.name)}</option>`).join('')}`; }
  function renderGlossary() {
    if (!$('#wFam').options.length) { $('#wFam').innerHTML = famOptions(false); $('#glFam').innerHTML = famOptions(true); }
    const all = store.get().glossary;
    const q = MV.evaluator.normalize($('#glSearch').value); const fam = $('#glFam').value;
    let items = all.filter((g) => (!q || MV.evaluator.normalize(`${g.term} ${g.definition} ${g.example}`).includes(q)) && (!fam || g.family === fam) && (!gl.fav || g.fav));
    items = [...items].sort((a, b) => $('#glSort').value === 'new' ? b.created - a.created : a.term.localeCompare(b.term, 'es'));
    $('#glFav').setAttribute('aria-pressed', String(gl.fav));
    const sessions = store.get().sessions;
    // Términos relacionados: aparecen en la definición o el ejemplo, o vienen de la misma ficha
    const norm = MV.evaluator.normalize;
    let letter = '';
    $('#glossaryList').innerHTML = items.map((g) => {
      const s = g.sessionId ? sessions.find((x) => x.id === g.sessionId) : sessions.find((x) => x.title === g.topic);
      const related = all.filter((o) => o.id !== g.id && ((s && (o.sessionId === s.id || o.topic === s.title)) || norm(`${g.definition} ${g.example}`).includes(norm(o.term)) || norm(`${o.definition} ${o.example}`).includes(norm(g.term)))).slice(0, 5);
      const also = sessions.filter((x) => x.id !== s?.id && MV.evaluator.mentions(norm(`${x.title} ${x.notes || ''} ${x.transcript || ''}`), g.term)).slice(0, 3);
      const L = $('#glSort').value === 'az' ? (norm(g.term)[0] || '#').toUpperCase() : '';
      const head = L && L !== letter ? `<h2 class="gl-letter">${esc((letter = L))}</h2>` : '';
      return `${head}<article class="entry" style="--c:${MV.fam(g.family).color}" id="w-${g.id}">
        <div class="entry-top"><h3>${esc(g.term)}</h3>
          <button class="fav ${g.fav ? 'on' : ''}" data-wfav="${g.id}" aria-pressed="${Boolean(g.fav)}" aria-label="${g.fav ? 'Quitar de favoritas' : 'Marcar como favorita'}">★</button></div>
        <p>${esc(g.definition || 'Sin definición todavía.')}</p>
        ${g.example ? `<p class="entry-ex"><span>Ejemplo:</span> ${esc(g.example)}</p>` : ''}
        ${g.source ? `<p class="muted small">Fuente: ${g.sourceUrl ? `<a href="${esc(g.sourceUrl)}" target="_blank" rel="noopener">${esc(g.source)}</a>` : esc(g.source)}</p>` : ''}
        ${related.length ? `<div class="chips"><span class="muted small">Relacionadas:</span>${related.map((o) => `<a class="chip small" href="#w-${o.id}">${esc(o.term)}</a>`).join('')}</div>` : ''}
        ${also.length ? `<p class="small muted">También aparece en: ${also.map((x) => `<button class="link" data-open-session="${x.id}">${esc(x.title)}</button>`).join(', ')}</p>` : ''}
        <div class="entry-meta">${g.family ? `<span class="dot"></span><span>${esc(shortName(g.family))}</span>` : ''}<span>${fmtDate(g.created)}</span>
          ${s ? `<button class="link" data-open-session="${s.id}">Ver ficha: ${esc(s.title)}</button>` : g.topic ? `<span>De: ${esc(g.topic)}</span>` : ''}
          <button class="link" data-wedit="${g.id}">Editar</button><button class="link danger-text" data-del-word="${g.id}">Eliminar</button></div>
      </article>`;
    }).join('') || (all.length ? emptyState('search', 'Ninguna palabra coincide.') : emptyState('words', 'Guarda palabras desde tus notas (selecciónalas y pulsa «Guardar palabra») o añádelas aquí.'));
  }
  $('#wordForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const id = $('#wordForm').dataset.edit;
    const data = { term: $('#wTerm').value.trim(), definition: $('#wDef').value.trim(), example: $('#wEx').value.trim(), family: $('#wFam').value };
    if (id) { store.updateWord(id, data); delete $('#wordForm').dataset.edit; } else store.addWord(data);
    $('#wordForm').reset(); $('#wordAdd').open = false; renderGlossary(); toast('Palabra guardada');
  });
  $('#wLookup').addEventListener('click', async () => {
    const term = $('#wTerm').value.trim(); if (!term) { toast('Escribe primero la palabra.'); return; }
    const btn = $('#wLookup'); btn.disabled = true;
    const def = await svc.define(term);
    btn.disabled = false;
    if (def) $('#wDef').value = `${def.text} (${def.source})`;
    else toast(svc.online() ? 'No encontré una definición. Escríbela con tus palabras.' : 'Sin conexión: escribe la definición con tus palabras.');
  });
  ['#glSearch', '#glFam', '#glSort'].forEach((s) => $(s).addEventListener('input', renderGlossary));
  $('#glFav').addEventListener('click', () => { gl.fav = !gl.fav; renderGlossary(); });
  $('#glossaryList').addEventListener('click', async (e) => {
    const f = e.target.closest('[data-wfav]'); if (f) { const g = store.get().glossary.find((x) => x.id === f.dataset.wfav); store.updateWord(g.id, { fav: !g.fav }); renderGlossary(); return; }
    const ed = e.target.closest('[data-wedit]');
    if (ed) {
      const g = store.get().glossary.find((x) => x.id === ed.dataset.wedit);
      $('#wTerm').value = g.term; $('#wDef').value = g.definition || ''; $('#wEx').value = g.example || ''; $('#wFam').value = g.family || '';
      $('#wordForm').dataset.edit = g.id; $('#wordAdd').open = true; $('#wordAdd').scrollIntoView({ block: 'start' }); $('#wDef').focus(); return;
    }
    const d = e.target.closest('[data-del-word]');
    if (d && await askConfirm('¿Eliminar esta palabra del glosario?', 'Eliminar', true)) { store.deleteWord(d.dataset.delWord); renderGlossary(); }
  });

  // ===================== PROGRESO =====================
  let period = 'weeks';
  let calMonth = new Date(); calMonth.setDate(1);
  function renderProgress() {
    const s = store.get(); const st = K.stats(); const fams = store.byFamily();
    const explored = Object.keys(MV.FAMILIES).filter((f) => fams[f]).length;
    $('#progMsg').textContent = K.pickMessage();
    const stat = (b, label, small = '') => `<div class="stat"><b>${b}${small ? `<small>${small}</small>` : ''}</b><span>${label}</span></div>`;
    renderLifeOs();
    const unlocked = MV.daily.unlockedIds().size;
    $('#progStats').innerHTML = stat(unlocked, 'temas descubiertos') + stat(s.sessions.length, 'sesiones completadas')
      + stat(store.totalMinutes(), 'minutos en total', ` · ${store.researchMinutes()} investigando, ${store.speakMinutes()} explicando`)
      + stat(explored, 'disciplinas', '/19') + stat(st.concepts, 'conceptos guardados')
      + stat(st.avg ?? '–', 'índice heurístico medio') + stat(K.edges().length, 'conexiones') + stat(K.routes().filter((r) => r.complete).length, 'rutas completadas');
    const buckets = st[period];
    const label = period === 'weeks'
      ? (b, short) => short ? fmtDate(b.start, { day: 'numeric', month: 'short' }).replace('.', '') : `Semana del ${fmtDate(b.start, { day: 'numeric', month: 'long' })}`
      : (b, short) => fmtDate(b.start, short ? { month: 'short' } : { month: 'long', year: 'numeric' }).replace('.', '');
    $('#timeChart').innerHTML = buckets.some((b) => b.n) ? MV.viz.columns(buckets, label) : emptyState('chart', 'Aún no hay sesiones en este periodo.');
    $$('[data-period]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.period === period)));
    $('#scoreChart').innerHTML = st.scores.length >= 2 ? MV.viz.line(st.scores.slice(-20)) : emptyState('chart', 'Necesitas al menos dos sesiones evaluadas para ver la evolución.');
    const max = Math.max(1, ...Object.values(fams));
    const list = [...Object.entries(MV.FAMILIES), ...(fams.ser ? [['ser', MV.SERENDIPIA]] : [])].filter(([k]) => fams[k]).sort((a, b) => fams[b[0]] - fams[a[0]]);
    $('#famBars').innerHTML = list.map(([k, f]) => `<div class="bar-row" style="--c:${f.color}"><span>${esc(f.name)}</span><span class="track"><i style="width:${(fams[k] / max) * 100}%"></i></span><b>${fams[k]}</b></div>`).join('') || emptyState('chart', 'Tu primera ficha aparecerá aquí.');
    const pending = Object.entries(MV.FAMILIES).filter(([k]) => !fams[k]);
    $('#pendingFams').innerHTML = pending.length ? `<div class="chips">${pending.map(([k, f]) => `<button class="chip" data-pending="${k}" style="--c:${f.color}"><i></i>${esc(f.name)}</button>`).join('')}</div><p class="muted small">Toca una para ver su constelación.</p>` : '<p>Exploraste las 19 disciplinas.</p>';
    const ach = K.achievements();
    $('#achCount').textContent = `${ach.filter((a) => a.done).length} de ${ach.length}`;
    $('#achGrid').innerHTML = ach.map(achCard).join('');
    $('#progRoutes').innerHTML = routeCards(K.routes().filter((r) => r.unlocked), true);
    renderCalendar();
  }
  // LifeOS: lo que importa esta semana, sin castigar los días sin estudio
  function renderLifeOs() {
    const s = store.get(); const goal = s.settings.weeklyGoal || 3;
    const days = [...new Set(s.sessions.map((x) => store.dayKey(x.date)))].sort();
    let best = 0, run = 0, prev = null;
    for (const d of days) { run = prev && MV.daily.diffDays(prev, d) === 1 ? run + 1 : 1; best = Math.max(best, run); prev = d; }
    const now = new Date(); now.setHours(0, 0, 0, 0); const monday = new Date(now); monday.setDate(now.getDate() - ((now.getDay() + 6) % 7));
    const week = s.sessions.filter((x) => x.date >= monday.getTime()).length;
    const toStudy = MV.daily.calendar().filter((x) => x.topic && ['today', 'discovered'].includes(MV.daily.stateOf(x.id))).length;
    const T = MV.daily.today(); const f = Math.min(1, week / goal); const C = 2 * Math.PI * 34;
    $('#lifeOs').innerHTML = `
      <div class="lo-goal"><svg viewBox="0 0 80 80" aria-hidden="true"><circle class="ring-bg" cx="40" cy="40" r="34"/><circle class="ring-fg lo-ring" cx="40" cy="40" r="34" stroke-dasharray="${C}" stroke-dashoffset="${C * (1 - f)}"/></svg>
        <div><b>${week}<small>/${goal}</small></b><span>sesiones esta semana</span>
        <label class="lo-set">Meta semanal <select id="goalSel">${[1, 2, 3, 4, 5, 6, 7].map((n) => `<option ${n === goal ? 'selected' : ''}>${n}</option>`).join('')}</select></label></div></div>
      <div class="lo-item"><b>Día ${T.n}</b><span>en Mindverse</span></div>
      <div class="lo-item"><b>${days.length}</b><span>${days.length === 1 ? 'día de aprendizaje' : 'días de aprendizaje'}</span></div>
      <div class="lo-item"><b>${store.streak()}</b><span>días seguidos ahora · mejor racha: ${best}</span></div>
      <div class="lo-item"><b>${toStudy}</b><span>${toStudy === 1 ? 'tema descubierto espera' : 'temas descubiertos esperan'} tu sesión</span></div>
      <p class="muted small lo-note">Las rachas solo cuentan lo que hiciste: un día sin estudiar no borra nada y los temas de esos días siguen esperándote.</p>`;
  }
  document.addEventListener('change', (e) => { if (e.target.id === 'goalSel') { store.setSettings({ weeklyGoal: Number(e.target.value) }); renderLifeOs(); } });
  function renderCalendar() {
    const s = store.get();
    const y = calMonth.getFullYear(), m = calMonth.getMonth();
    $('#calTitle').textContent = calMonth.toLocaleDateString('es-PE', { month: 'long', year: 'numeric' }).replace(/^./, (c) => c.toUpperCase());
    const perDay = {};
    for (const x of s.sessions) { const k = store.dayKey(x.date); perDay[k] = (perDay[k] || 0) + 1; }
    const offset = (new Date(y, m, 1).getDay() + 6) % 7;
    const days = new Date(y, m + 1, 0).getDate(); const todayK = store.dayKey();
    let html = ['L', 'M', 'X', 'J', 'V', 'S', 'D'].map((d) => `<span class="dow" aria-hidden="true">${d}</span>`).join('') + '<span></span>'.repeat(offset);
    for (let d = 1; d <= days; d++) {
      const k = store.dayKey(new Date(y, m, d)); const n = perDay[k] || 0;
      html += `<span class="day ${n >= 2 ? 'l2' : n ? 'l1' : ''} ${k === todayK ? 'today' : ''}" title="${plural(n, 'sesión', 'sesiones')}" aria-label="${d}: ${plural(n, 'sesión', 'sesiones')}">${d}</span>`;
    }
    $('#calendar').innerHTML = html;
  }
  $('#calPrev').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() - 1); renderCalendar(); });
  $('#calNext').addEventListener('click', () => { calMonth.setMonth(calMonth.getMonth() + 1); renderCalendar(); });
  $('#view-progress').addEventListener('click', (e) => {
    const p = e.target.closest('[data-period]'); if (p) { period = p.dataset.period; renderProgress(); return; }
    const f = e.target.closest('[data-pending]'); if (f) { MV.app.show('explore'); setTimeout(() => enterWorld(f.dataset.pending, true), 60); }
  });

  // ===================== AJUSTES =====================
  async function renderSettings() {
    const st = store.get().settings;
    $('#setName').value = st.name; $('#setTheme').value = st.theme;
    $('#setReminder').value = st.reminderTime; $('#setReminderOn').checked = st.reminderOn;
    $('#setTranscribe').checked = st.transcribe;
    const di = MV.daily.info();
    $('#topicsLeft').textContent = `Hoy es tu día ${di.n} (empezaste el ${fmtDate(di.start + 'T12:00', { day: 'numeric', month: 'long', year: 'numeric' })}). Descubriste ${di.total - di.remaining} de ${di.total} temas. Fecha ${di.verified ? 'confirmada con Wikipedia en esta visita' : 'sin confirmar todavía (sin conexión)'}${di.verified && Math.abs(di.skew) > 10 * 60_000 ? `; el reloj de este dispositivo está desfasado unos ${Math.round(Math.abs(di.skew) / 60_000)} minutos` : ''}.`;
    const line = (on, text) => `<span class="${on ? 'on' : 'off'}">${on ? '●' : '○'} ${text}</span>`;
    $('#serviceStatus').innerHTML = line(MV.recorder.supported, `Grabación de audio: ${MV.recorder.supported ? 'disponible' : 'no disponible en este navegador'}`)
      + line(MV.speech.isSupported(), `Transcripción: ${MV.speech.isSupported() ? 'disponible (servicio de voz del navegador)' : 'no disponible (usa Chrome, Edge o Safari, o escribe)'}`)
      + line(svc.online(), `Wikipedia: ${svc.online() ? 'con conexión' : 'sin conexión ahora'}`)
      + line(MV.audioDb.supported, `Almacén local de audio: ${MV.audioDb.supported ? 'disponible' : 'no disponible'}`);
    const u = await MV.audioDb.usage(); const n = (await MV.audioDb.keys()).length;
    $('#storageInfo').textContent = `${plural(n, 'grabación guardada', 'grabaciones guardadas')}${u ? ` · espacio usado por Mindverse en este navegador: ${(u.used / 1e6).toFixed(1)} MB` : ''}.`;
  }
  $('#setName').addEventListener('change', (e) => store.setSettings({ name: e.target.value.trim() }));
  $('#setTheme').addEventListener('change', (e) => { store.setSettings({ theme: e.target.value }); MV.app.applyTheme(); });
  $('#setReminder').addEventListener('change', (e) => store.setSettings({ reminderTime: e.target.value }));
  $('#setTranscribe').addEventListener('change', (e) => store.setSettings({ transcribe: e.target.checked }));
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
      'RRULE:FREQ=DAILY', 'SUMMARY:Mindverse: un tema nuevo', 'DESCRIPTION:Descubre\\, investiga y explica un tema.',
      'BEGIN:VALARM', 'TRIGGER:PT0M', 'ACTION:DISPLAY', 'DESCRIPTION:Hora de Mindverse', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
    svc.saveFile('mindverse-recordatorio.ics', ics, 'text/calendar');
  });
  $('#exportBtn').addEventListener('click', () => svc.saveFile(`mindverse-copia-${store.dayKey()}.json`, store.exportJson(), 'application/json'));
  $('#importInput').addEventListener('change', async (e) => {
    const f = e.target.files[0]; if (!f) return;
    try {
      if (!(await askConfirm('Importar reemplaza las fichas, el glosario y los ajustes de este navegador por los del archivo. ¿Continuar?', 'Importar'))) return;
      store.importJson(await f.text()); MV.daily.init(); toast('Copia importada'); MV.app.applyTheme(); renderSettings();
    } catch (err) { toast(`No se pudo importar: ${err.message}`); }
    finally { e.target.value = ''; }
  });
  $('#clearAudioBtn').addEventListener('click', async () => {
    if (!(await askConfirm('¿Borrar todas las grabaciones de audio de este navegador? Las fichas y sus transcripciones se conservan.', 'Borrar grabaciones', true))) return;
    await MV.audioDb.clear(); store.get().sessions.forEach((s) => { if (s.hasAudio) store.updateSession(s.id, { hasAudio: false }); });
    toast('Grabaciones borradas'); renderSettings();
  });
  $('#resetBtn').addEventListener('click', async () => {
    if (!(await askConfirm('Esto borra todas tus fichas, glosario, grabaciones y ajustes de este navegador. ¿Continuar?', 'Borrar todo', true))) return;
    store.reset(); MV.daily.init(); S().clearDraft(); await MV.audioDb.clear(); MV.app.applyTheme(); toast('Datos borrados'); MV.app.show('home');
  });

  // Vuelve a dibujar la pantalla visible tras un cambio
  function refreshActive() {
    const v = $('.view.active')?.id.replace('view-', '');
    ({ home: renderHome, library: renderLibrary, map: renderMap, glossary: renderGlossary, progress: renderProgress, explore: renderExplore })[v]?.();
  }

  return {
    render: { home: renderHome, explore: renderExplore, library: renderLibrary, map: renderMap, glossary: renderGlossary, progress: renderProgress, settings: renderSettings },
    openSession, refreshActive, burst: (c) => sphere?.burst(c),
  };
})();
