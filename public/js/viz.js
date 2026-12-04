// Visualizaciones sin librerías: esfera de partículas (Canvas 2D), universo de disciplinas y mapa
// del conocimiento (SVG con arrastre y zoom), forma de onda y gráficos.
// Se pausan cuando no están a la vista y respetan «reducir movimiento».
window.MV = window.MV || {};

MV.viz = (() => {
  const { esc, reduced } = MV.ui;
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

  // ===================== Esfera del conocimiento =====================
  // Una esfera armilar de cristal que contiene TODOS los temas del banco como puntos:
  //  - por descubrir: polvo tenue · descubiertos: anillos de su color · estudiados: luces encendidas
  //  - el tema de hoy late en cian; una línea fina une tus temas estudiados en el orden en que los aprendiste
  //  - el núcleo crece con lo estudiado; cada disciplina explorada suma una órbita con su planeta
  //  - los anillos armilares aparecen a medida que avanzas (1 → 4)
  // data: { points: [{id, f, state, score}], journey: [ids], fams: [f], done }
  function sphere(canvas, data) {
    const ctx = canvas.getContext('2d');
    const hash = (s) => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
    const golden = Math.PI * (3 - Math.sqrt(5));
    let D, P = [], idx = new Map();
    function build(d) {
      D = d;
      // Posiciones estables: el orden depende del id (no del estado), así un tema no «salta» al estudiarlo
      const list = [...d.points].sort((a, b) => hash(a.id) - hash(b.id));
      const N = list.length;
      P = list.map((p, i) => {
        const y = 1 - ((i + 0.5) / N) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
        return { ...p, x: Math.cos(th) * r, y, z: Math.sin(th) * r, rgb: hexRgb(MV.fam(p.f).color), tw: (hash(p.id) % 628) / 100 };
      });
      idx = new Map(P.map((p, i) => [p.id, i]));
    }
    build(data);
    let W = 0, H = 0, rotY = 0.6, rotX = -0.32, tX = -0.32, tY = 0, curY = 0, vel = 0, raf = 0, visible = true, last = 0, pulse = null, drag = null;
    const rings = () => 1 + (D.done >= 3) + (D.done >= 10) + (D.done >= 25);
    // Una órbita inclinada por disciplina explorada (inclinación fija según la disciplina)
    const orbitOf = (f, i) => ({ f, rgb: hexRgb(MV.fam(f).color), rad: 1.16 + i * 0.028, inc: 0.35 + (hash(f) % 100) / 100 * 0.9, node: (hash(f + 'n') % 628) / 100, speed: 0.00005 + (hash(f + 's') % 50) / 1e6, phase: (hash(f + 'p') % 628) / 100 });

    function resize() {
      const r = canvas.getBoundingClientRect(); const dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      draw(performance.now());
    }
    function draw(t) {
      const dt = last ? Math.min(50, t - last) : 16; last = t;
      if (!W) return;
      ctx.clearRect(0, 0, W, H);
      const light = document.documentElement.dataset.theme === 'light';
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.33;
      if (!reduced()) {
        if (!drag) { vel *= 0.94; rotY += 0.00012 * dt + vel; }
        rotX += (tX - rotX) * 0.05; curY += (tY - curY) * 0.05;
      }
      const ay = rotY + curY, sy = Math.sin(ay), cyy = Math.cos(ay), sx = Math.sin(rotX), cxx = Math.cos(rotX);
      const proj = (x, y, z) => {
        const x1 = x * cyy - z * sy, z1 = x * sy + z * cyy;
        const y2 = y * cxx - z1 * sx, z2 = y * sx + z1 * cxx;
        const k = 3 / (3 - z2);
        return { X: cx + x1 * R * k, Y: cy + y2 * R * k, z: z2, k };
      };
      const progress = Math.min(1, D.done / 40);
      const ink = light ? '40,44,90' : '200,212,255';

      // Halo ambiental: crece con lo aprendido
      const g = ctx.createRadialGradient(cx, cy, R * 0.3, cx, cy, Math.min(W, H) / 2);
      g.addColorStop(0, `rgba(110,90,255,${(light ? 0.10 : 0.16) + 0.1 * progress})`); g.addColorStop(0.55, `rgba(40,140,255,${light ? 0.04 : 0.06})`); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);

      // Órbitas de disciplinas (detrás y delante se dibujan con distinta opacidad)
      const orbits = (D.fams || []).map(orbitOf);
      const orbitPts = orbits.map((o) => {
        const pts = [];
        for (let i = 0; i <= 72; i++) {
          const a = (i / 72) * Math.PI * 2;
          let x = Math.cos(a) * o.rad, y = 0, z = Math.sin(a) * o.rad;
          const y1 = y * Math.cos(o.inc) - z * Math.sin(o.inc), z1 = y * Math.sin(o.inc) + z * Math.cos(o.inc);
          const x2 = x * Math.cos(o.node) - z1 * Math.sin(o.node), z2 = x * Math.sin(o.node) + z1 * Math.cos(o.node);
          pts.push(proj(x2, y1, z2));
        }
        return pts;
      });
      const strokeOrbits = (front) => orbits.forEach((o, n) => {
        const pts = orbitPts[n]; ctx.beginPath();
        for (let i = 1; i < pts.length; i++) { if ((pts[i].z > 0) !== front) continue; ctx.moveTo(pts[i - 1].X, pts[i - 1].Y); ctx.lineTo(pts[i].X, pts[i].Y); }
        ctx.strokeStyle = `rgba(${o.rgb.join(',')},${front ? 0.32 : 0.12})`; ctx.lineWidth = 0.8; ctx.stroke();
      });
      strokeOrbits(false);

      // Cuerpo de cristal
      const glass = ctx.createRadialGradient(cx - R * 0.35, cy - R * 0.4, R * 0.05, cx, cy, R * 1.05);
      glass.addColorStop(0, light ? 'rgba(255,255,255,0.55)' : 'rgba(170,185,255,0.10)');
      glass.addColorStop(0.6, light ? 'rgba(220,225,250,0.18)' : 'rgba(40,50,120,0.10)');
      glass.addColorStop(1, light ? 'rgba(120,130,200,0.16)' : 'rgba(10,12,40,0.35)');
      ctx.fillStyle = glass; ctx.beginPath(); ctx.arc(cx, cy, R * 1.02, 0, 6.29); ctx.fill();
      ctx.strokeStyle = `rgba(${ink},${light ? 0.25 : 0.18})`; ctx.lineWidth = 1; ctx.stroke();

      // Anillos armilares: ecuador, meridiano, eclíptica y un segundo meridiano
      const ringDefs = [[0, 0], [Math.PI / 2, 0], [0.41, 0.5], [Math.PI / 2, 1.1]].slice(0, rings());
      for (const [inc, node] of ringDefs) {
        const pts = [];
        for (let i = 0; i <= 96; i++) {
          const a = (i / 96) * Math.PI * 2; const x = Math.cos(a), z = Math.sin(a);
          const y1 = -z * Math.sin(inc), z1 = z * Math.cos(inc);
          pts.push(proj(x * Math.cos(node) - z1 * Math.sin(node), y1, x * Math.sin(node) + z1 * Math.cos(node)));
        }
        for (let i = 1; i < pts.length; i++) {
          const z = (pts[i].z + pts[i - 1].z) / 2;
          ctx.strokeStyle = `rgba(${ink},${0.05 + 0.22 * ((z + 1) / 2)})`; ctx.lineWidth = 0.9;
          ctx.beginPath(); ctx.moveTo(pts[i - 1].X, pts[i - 1].Y); ctx.lineTo(pts[i].X, pts[i].Y); ctx.stroke();
        }
      }

      // Núcleo luminoso: crece con lo estudiado
      const pulseK = reduced() ? 1 : 1 + 0.04 * Math.sin(t / 1400);
      const rc = R * (0.07 + 0.16 * progress) * pulseK;
      const core = ctx.createRadialGradient(cx, cy, 0, cx, cy, rc * 2.6);
      core.addColorStop(0, light ? 'rgba(255,255,255,0.95)' : 'rgba(240,248,255,0.95)'); core.addColorStop(0.25, 'rgba(120,220,255,0.55)'); core.addColorStop(0.6, 'rgba(120,90,255,0.18)'); core.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = core; ctx.beginPath(); ctx.arc(cx, cy, rc * 2.6, 0, 6.29); ctx.fill();

      // Puntos (temas), del fondo al frente
      const Q = P.map((p) => ({ p, ...proj(p.x, p.y, p.z) })).sort((a, b) => a.z - b.z);
      // Recorrido: une tus temas estudiados en orden cronológico
      const path = (D.journey || []).map((id) => idx.get(id)).filter((i) => i != null).map((i) => proj(P[i].x, P[i].y, P[i].z));
      for (let i = 1; i < path.length; i++) {
        const z = (path[i].z + path[i - 1].z) / 2;
        ctx.strokeStyle = `rgba(${light ? '70,60,200' : '190,200,255'},${0.08 + 0.3 * ((z + 1) / 2)})`; ctx.lineWidth = 1;
        ctx.beginPath(); ctx.moveTo(path[i - 1].X, path[i - 1].Y); ctx.lineTo(path[i].X, path[i].Y); ctx.stroke();
      }
      for (const q of Q) {
        const { p } = q; const depth = (q.z + 1) / 2; const [r, gg, b] = p.rgb;
        if (p.state === 'locked') {
          ctx.fillStyle = `rgba(${ink},${0.06 + 0.22 * depth})`; ctx.beginPath(); ctx.arc(q.X, q.Y, 0.9 * q.k, 0, 6.29); ctx.fill();
        } else if (p.state === 'discovered') {
          ctx.strokeStyle = `rgba(${r},${gg},${b},${0.25 + 0.6 * depth})`; ctx.lineWidth = 1.1;
          ctx.beginPath(); ctx.arc(q.X, q.Y, 2.3 * q.k, 0, 6.29); ctx.stroke();
        } else if (p.state === 'done') {
          const s = (2.4 + (p.score || 40) / 45) * q.k;
          const a = 0.45 + 0.55 * depth;
          if (depth > 0.4) { ctx.fillStyle = `rgba(${r},${gg},${b},${a * 0.2})`; ctx.beginPath(); ctx.arc(q.X, q.Y, s * 3, 0, 6.29); ctx.fill(); }
          ctx.fillStyle = `rgba(${r},${gg},${b},${a})`; ctx.beginPath(); ctx.arc(q.X, q.Y, s, 0, 6.29); ctx.fill();
        } else { // hoy
          const beat = reduced() ? 0.5 : 0.5 + 0.5 * Math.sin(t / 500);
          ctx.strokeStyle = `rgba(94,225,245,${0.5 + 0.4 * depth})`; ctx.lineWidth = 1.6;
          ctx.beginPath(); ctx.arc(q.X, q.Y, (4 + beat * 3) * q.k, 0, 6.29); ctx.stroke();
          ctx.fillStyle = 'rgba(94,225,245,0.95)'; ctx.beginPath(); ctx.arc(q.X, q.Y, 2.2 * q.k, 0, 6.29); ctx.fill();
        }
      }
      strokeOrbits(true);
      // Planetas: uno por disciplina explorada, sobre su órbita
      orbits.forEach((o, n) => {
        const pts = orbitPts[n]; const a = ((reduced() ? 0 : t * o.speed) + o.phase) % (Math.PI * 2);
        const q = pts[Math.floor((a / (Math.PI * 2)) * 72)];
        ctx.fillStyle = `rgba(${o.rgb.join(',')},${q.z > 0 ? 0.95 : 0.35})`; ctx.beginPath(); ctx.arc(q.X, q.Y, 2.6 * q.k, 0, 6.29); ctx.fill();
      });
      // Transformación sutil al guardar: una onda sale del punto recién estudiado (o del núcleo)
      if (pulse) {
        const k = (t - pulse.t0) / 1400;
        if (k >= 1) pulse = null;
        else {
          const src = pulse.id != null && idx.has(pulse.id) ? proj(P[idx.get(pulse.id)].x, P[idx.get(pulse.id)].y, P[idx.get(pulse.id)].z) : { X: cx, Y: cy };
          ctx.strokeStyle = `rgba(${pulse.rgb.join(',')},${0.7 * (1 - k)})`; ctx.lineWidth = 2;
          ctx.beginPath(); ctx.arc(src.X, src.Y, 6 + k * R * 0.9, 0, 6.29); ctx.stroke();
        }
      }
    }
    function loop(t) { if (visible && !document.hidden) draw(t); raf = requestAnimationFrame(loop); }
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(canvas);
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    // Ratón: inclinación sutil. Táctil o arrastre: girar con el dedo (el desplazamiento vertical sigue libre).
    const onMove = (e) => {
      if (reduced() || e.pointerType === 'touch' || drag) return;
      const r = canvas.getBoundingClientRect();
      tX = -0.32 + ((e.clientY - r.top) / r.height - 0.5) * 0.4;
      tY = ((e.clientX - r.left) / r.width - 0.5) * 0.5;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    canvas.addEventListener('pointerdown', (e) => { drag = { x: e.clientX }; canvas.setPointerCapture?.(e.pointerId); });
    canvas.addEventListener('pointermove', (e) => { if (!drag) return; const dx = e.clientX - drag.x; drag.x = e.clientX; rotY += dx * 0.008; vel = dx * 0.0006; if (reduced()) draw(performance.now()); });
    const up = () => { drag = null; }; canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    resize();
    if (!reduced()) raf = requestAnimationFrame(loop);
    return {
      setData(d) {
        const before = new Set(P.filter((p) => p.state === 'done').map((p) => p.id));
        build(d);
        const fresh = P.find((p) => p.state === 'done' && !before.has(p.id));
        if (fresh && !reduced()) pulse = { t0: performance.now(), rgb: fresh.rgb, id: fresh.id };
        draw(performance.now());
      },
      burst(color) { vel = 0.02; pulse = { t0: performance.now(), rgb: hexRgb(color || '#8B7BFF'), id: null }; },
      destroy() { cancelAnimationFrame(raf); io.disconnect(); ro.disconnect(); window.removeEventListener('pointermove', onMove); },
    };
  }

  // ===================== Arrastre y zoom para mapas SVG =====================
  function panZoom(svg, base) {
    let vb = { ...base }; const pointers = new Map(); let pinch = null, moved = false, start = null;
    const apply = () => svg.setAttribute('viewBox', `${vb.x} ${vb.y} ${vb.w} ${vb.h}`);
    const toSvg = (cx, cy) => { const r = svg.getBoundingClientRect(); return { x: vb.x + ((cx - r.left) / r.width) * vb.w, y: vb.y + ((cy - r.top) / r.height) * vb.h }; };
    function zoom(f, cx, cy) {
      const r = svg.getBoundingClientRect();
      const p = cx == null ? { x: vb.x + vb.w / 2, y: vb.y + vb.h / 2 } : toSvg(cx, cy);
      const w = Math.max(base.w / 5, Math.min(base.w * 1.6, vb.w * f)); const k = w / vb.w;
      vb = { x: p.x - (p.x - vb.x) * k, y: p.y - (p.y - vb.y) * k, w, h: vb.h * k }; apply(); void r;
    }
    svg.addEventListener('wheel', (e) => { e.preventDefault(); zoom(e.deltaY > 0 ? 1.12 : 0.89, e.clientX, e.clientY); }, { passive: false });
    svg.addEventListener('pointerdown', (e) => {
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY }); moved = false; start = { x: e.clientX, y: e.clientY, vb: { ...vb } };
      if (pointers.size === 2) { const [a, b] = [...pointers.values()]; pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), vb: { ...vb } }; }
    });
    svg.addEventListener('pointermove', (e) => {
      if (!pointers.has(e.pointerId)) return;
      pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
      const r = svg.getBoundingClientRect();
      if (pointers.size === 2 && pinch) {
        const [a, b] = [...pointers.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
        vb = { ...pinch.vb }; zoom(pinch.d / d, (a.x + b.x) / 2, (a.y + b.y) / 2); moved = true; return;
      }
      const dx = e.clientX - start.x, dy = e.clientY - start.y;
      if (!moved && Math.hypot(dx, dy) < 6) return;
      if (!moved) svg.setPointerCapture?.(e.pointerId);
      moved = true;
      vb = { ...vb, x: start.vb.x - (dx / r.width) * vb.w, y: start.vb.y - (dy / r.height) * vb.h }; apply();
    });
    const end = (e) => { pointers.delete(e.pointerId); if (pointers.size < 2) pinch = null; if (pointers.size === 1) { const p = [...pointers.values()][0]; start = { ...p, vb: { ...vb } }; } };
    svg.addEventListener('pointerup', end); svg.addEventListener('pointercancel', end);
    // Si hubo arrastre, el clic no debe abrir un nodo
    svg.addEventListener('click', (e) => { if (moved) { e.stopPropagation(); e.preventDefault(); moved = false; } }, true);
    apply();
    return { zoomIn: () => zoom(0.8), zoomOut: () => zoom(1.25), reset: () => { vb = { ...base }; apply(); }, fit(b) { base = { ...b }; vb = { ...b }; apply(); }, focus(x, y) { vb = { ...vb, x: x - vb.w / 2, y: y - vb.h / 2 }; apply(); } };
  }

  // ===================== Universo de disciplinas =====================
  function universe(svg, { counts, seen, totals, selected }) {
    const P = MV.UNIVERSE.pos, N = MV.UNIVERSE.neighbors;
    const done = new Set();
    let lines = '';
    for (const [a, list] of Object.entries(N)) for (const b of list) {
      const k = [a, b].sort().join('-'); if (done.has(k)) continue; done.add(k);
      const on = selected && (a === selected || b === selected);
      const lit = counts[a] && counts[b];
      lines += `<line class="u-link${on ? ' on' : ''}${lit ? ' lit' : ''}" x1="${P[a][0]}" y1="${P[a][1]}" x2="${P[b][0]}" y2="${P[b][1]}"/>`;
    }
    const nodes = Object.entries(MV.FAMILIES).map(([f, fam]) => {
      const [x, y] = P[f]; const c = counts[f] || 0; const r = 30 + Math.min(14, c * 3);
      const frac = totals[f] ? (seen[f] || 0) / totals[f] : 0; const circ = 2 * Math.PI * (r + 7);
      const lvl = MV.UNIVERSE.level(c);
      return `<g class="u-node${c ? ' explored' : ''}${selected === f ? ' sel' : ''}" data-fam="${f}" style="--c:${fam.color}" transform="translate(${x} ${y})" tabindex="0" role="button" aria-label="${esc(fam.name)}: ${c} ${c === 1 ? 'ficha' : 'fichas'}, ${lvl.name}">
        <circle class="u-halo" r="${r + 16}"/>
        <circle class="u-ring-bg" r="${r + 7}"/>
        <circle class="u-ring" r="${r + 7}" stroke-dasharray="${circ}" stroke-dashoffset="${circ * (1 - frac)}" transform="rotate(-90)"/>
        <circle class="u-core" r="${r}"/>
        <g class="u-glyph" transform="translate(-15 -15) scale(1.25)">${MV.UNIVERSE.glyph[f]}</g>
        <text class="u-label" y="${r + 32}">${esc(fam.name.split(/ y |, /)[0])}</text>
      </g>`;
    }).join('');
    svg.innerHTML = `<g class="u-links">${lines}</g><g class="u-nodes">${nodes}</g>`;
  }

  // ===================== Constelación de una disciplina =====================
  // topics: [{id, t, n, m, bank, state: 'done' | 'today' | 'discovered' | 'locked'}]. Los temas se ordenan
  // en espiral alrededor del centro; las líneas solo unen temas que comparten un concepto clave del banco.
  // Los temas bloqueados no muestran título ni concepto: son estrellas por descubrir.
  function constellation(svg, { fam, topics, selected }) {
    const F = MV.fam(fam); const cx = 500, cy = 380, n = topics.length;
    const pts = topics.map((t, i) => {
      const a = i * 2.39996 - Math.PI / 2, rr = 150 + 215 * Math.sqrt((i + 0.5) / n);
      return { ...t, x: cx + Math.cos(a) * rr * 1.18, y: cy + Math.sin(a) * rr * 0.8 };
    });
    let lines = '';
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const c = MV.knowledge.sharedConcept(pts[i].bank, pts[j].bank); if (!c) continue;
      const on = selected && (pts[i].id === selected || pts[j].id === selected);
      const lit = pts[i].state === 'done' && pts[j].state === 'done';
      const hidden = pts[i].state === 'locked' || pts[j].state === 'locked';
      lines += `<line class="w-link${on ? ' on' : ''}${lit ? ' lit' : ''}${hidden ? ' hidden' : ''}" x1="${pts[i].x.toFixed(1)}" y1="${pts[i].y.toFixed(1)}" x2="${pts[j].x.toFixed(1)}" y2="${pts[j].y.toFixed(1)}">${hidden ? '' : `<title>Comparten «${esc(c)}»</title>`}</line>`;
    }
    const spokes = pts.map((p) => `<line class="w-spoke" x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}"/>`).join('');
    const stateName = { done: 'estudiado', today: 'descubrimiento de hoy', discovered: 'descubierto, sin estudiar' };
    const nodes = pts.map((p, i) => {
      const locked = p.state === 'locked';
      const r = locked ? 5 : 7 + p.n * 2.5 + (p.state === 'done' ? 3 : 0);
      const label = p.t.length > 26 ? `${p.t.slice(0, 24)}…` : p.t;
      const below = p.y >= cy;
      return `<g class="w-node ${p.state}${selected === p.id ? ' sel' : ''}" data-topic="${p.id}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="--i:${i}" tabindex="0" role="button" aria-label="${locked ? 'Tema por descubrir' : `${esc(p.t)}: ${stateName[p.state]}, ${p.m} minutos`}">
        <circle class="w-hit" r="38"/><circle class="w-glow" r="${r + 12}"/><circle class="w-dot" r="${r}"/>${p.state === 'done' ? `<circle class="w-orbit" r="${r + 6}"/>` : ''}${p.state === 'today' ? `<circle class="w-today" r="${r + 7}"/>` : ''}
        ${locked ? '' : `<text class="w-label" y="${below ? r + 22 : -r - 12}">${esc(label)}</text>`}</g>`;
    }).join('');
    svg.innerHTML = `<g class="w-world" style="--c:${F.color}">
      <circle class="w-nebula" cx="${cx}" cy="${cy}" r="330"/>
      <g>${spokes}</g><g class="w-links">${lines}</g>
      <g class="w-hub" transform="translate(${cx} ${cy})"><circle class="w-hub-halo" r="70"/><circle class="w-hub-core" r="48"/><g class="u-glyph" transform="translate(-18 -18) scale(1.5)">${MV.UNIVERSE.glyph[fam]}</g></g>
      <g class="w-nodes">${nodes}</g></g>`;
  }

  // Anima el viewBox de un SVG (acercamiento o alejamiento); sin animación si se pide menos movimiento
  function zoomTo(svg, to, ms = 420) {
    return new Promise((done) => {
      const from = svg.getAttribute('viewBox').split(/\s+/).map(Number);
      if (reduced()) { svg.setAttribute('viewBox', to.join(' ')); done(); return; }
      const t0 = performance.now();
      const step = (t) => {
        const k = Math.min(1, (t - t0) / ms), e = 1 - (1 - k) ** 3;
        svg.setAttribute('viewBox', from.map((v, i) => (v + (to[i] - v) * e).toFixed(2)).join(' '));
        if (k < 1) requestAnimationFrame(step); else { svg.setAttribute('viewBox', to.join(' ')); done(); }
      };
      requestAnimationFrame(step);
    });
  }

  // ===================== Mapa del conocimiento =====================
  // nodes: [{id, fam, label, score}], links: [{a, b, strength}]. Devuelve posiciones estables.
  function layout(nodes, links) {
    const P = MV.UNIVERSE.pos;
    const hash = (s) => { let h = 0; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
    const pos = nodes.map((n) => {
      const [hx, hy] = P[n.fam] || [500, 360]; const h = hash(n.id);
      return { x: hx + ((h & 255) / 255 - 0.5) * 90, y: hy + (((h >> 8) & 255) / 255 - 0.5) * 90, vx: 0, vy: 0, hx, hy };
    });
    const idx = new Map(nodes.map((n, i) => [n.id, i]));
    for (let it = 0; it < 260; it++) {
      const cool = 1 - it / 260;
      for (let i = 0; i < pos.length; i++) for (let j = i + 1; j < pos.length; j++) {
        const a = pos[i], b = pos[j]; let dx = a.x - b.x, dy = a.y - b.y; const d2 = dx * dx + dy * dy + 0.01;
        if (d2 > 40000) continue;
        const f = 900 / d2; dx *= f; dy *= f; a.vx += dx; a.vy += dy; b.vx -= dx; b.vy -= dy;
      }
      for (const l of links) {
        const a = pos[idx.get(l.a)], b = pos[idx.get(l.b)]; if (!a || !b) continue;
        const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1, f = (d - 120) * 0.02 * Math.min(3, l.strength);
        a.vx += (dx / d) * f; a.vy += (dy / d) * f; b.vx -= (dx / d) * f; b.vy -= (dy / d) * f;
      }
      for (const p of pos) { p.vx += (p.hx - p.x) * 0.012; p.vy += (p.hy - p.y) * 0.012; p.x += p.vx * cool; p.y += p.vy * cool; p.vx *= 0.6; p.vy *= 0.6; }
    }
    return pos;
  }

  // pending: temas descubiertos sin estudiar [{id: 't:<topicId>', fam, label, today}]; locked: {fam: n} temas ocultos
  function knowledgeMap(svg, { sessions, edges, suggested = [], fresh, selected, pending = [], locked = {} }) {
    const nodes = [...sessions.map((s) => ({ id: s.id, fam: MV.FAMILIES[s.family] ? s.family : 'ser', label: s.title, score: s.evaluation?.overall, review: s.review })),
      ...pending.map((p) => ({ ...p, pending: true }))];
    const pos = layout(nodes, edges);
    const at = new Map(nodes.map((n, i) => [n.id, pos[i]]));
    const fams = [...new Set(nodes.map((n) => n.fam))].filter((f) => MV.UNIVERSE.pos[f]);
    const P = MV.UNIVERSE.pos;
    // Fondo: las 19 disciplinas como constelación tenue; las exploradas, encendidas
    const hubs = Object.entries(MV.FAMILIES).map(([f, fam]) => `<g class="m-hub${fams.includes(f) ? ' on' : ''}" style="--c:${fam.color}" transform="translate(${P[f][0]} ${P[f][1]})"><circle r="${fams.includes(f) ? 46 : 6}"/><text y="${fams.includes(f) ? 62 : 20}">${esc(fam.name.split(/ y |, /)[0])}</text></g>`).join('');
    const belong = nodes.filter((n) => P[n.fam]).map((n) => { const p = at.get(n.id); return `<line class="m-belong" style="--c:${MV.fam(n.fam).color}" x1="${P[n.fam][0]}" y1="${P[n.fam][1]}" x2="${p.x}" y2="${p.y}"/>`; }).join('');
    const links = edges.map((e) => {
      const a = at.get(e.a), b = at.get(e.b); if (!a || !b) return '';
      const isNew = fresh.has(e.a) || fresh.has(e.b);
      return `<line class="m-link${isNew ? ' new' : ''}${selected && (e.a === selected || e.b === selected) ? ' on' : ''}" stroke-width="${0.8 + Math.min(3, e.strength) * 0.7}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    }).join('');
    const many = nodes.length > 24;
    // Polvo por descubrir: un punto tenue por tema oculto, alrededor de su disciplina (sin título)
    const dust = Object.entries(locked).map(([f, n]) => {
      if (!P[f]) return '';
      let out = '';
      for (let i = 0; i < n; i++) { const a = i * 2.39996 + f.charCodeAt(0), rr = 58 + (i % 6) * 11; out += `<circle cx="${(P[f][0] + Math.cos(a) * rr).toFixed(1)}" cy="${(P[f][1] + Math.sin(a) * rr * 0.8).toFixed(1)}" r="2.2"/>`; }
      return `<g style="--c:${MV.fam(f).color}">${out}</g>`;
    }).join('');
    const dots = nodes.map((n) => {
      const p = at.get(n.id); const r = 9 + (typeof n.score === 'number' ? n.score / 25 : 1);
      const label = n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label;
      const cls = n.pending ? ` pending${n.today ? ' today' : ''}` : n.review ? ' review' : '';
      const what = n.pending ? (n.today ? 'descubrimiento de hoy, sin estudiar' : 'descubierto, sin estudiar') : n.review ? 'estudiado, para repasar' : 'estudiado';
      return `<g class="m-node${cls}${fresh.has(n.id) ? ' new' : ''}${selected === n.id ? ' sel' : ''}${many ? ' quiet' : ''}" data-id="${n.id}" style="--c:${MV.fam(n.fam).color}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" tabindex="0" role="button" aria-label="${esc(n.label)}: ${what}">
        <circle class="m-glow" r="${r + 10}"/><circle class="m-dot" r="${n.pending ? 8 : r}"/>${n.review ? `<circle class="m-review" r="${r + 5}"/>` : ''}<text y="${r + 16}">${esc(label)}</text></g>`;
    }).join('');
    const sugg = suggested.map((e) => {
      const a = at.get(e.a), b = at.get(e.b); if (!a || !b) return '';
      return `<line class="m-sugg${selected && (e.a === selected || e.b === selected) ? ' on' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    }).join('');
    svg.innerHTML = `<g class="m-hubs">${hubs}</g><g class="m-dust" aria-hidden="true">${dust}</g><g>${belong}</g><g class="m-suggs">${sugg}</g><g class="m-links">${links}</g><g class="m-nodes">${dots}</g>`;
    return at;
  }

  // ===================== Forma de onda =====================
  function wave(canvas, peaks, progress = 0, color = '#8B9CFF') {
    const ctx = canvas.getContext('2d'); const dpr = Math.min(2, devicePixelRatio || 1);
    const W = canvas.clientWidth, H = canvas.clientHeight; if (!W) return;
    if (canvas.width !== W * dpr) { canvas.width = W * dpr; canvas.height = H * dpr; }
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.clearRect(0, 0, W, H);
    const n = peaks.length, bw = W / n;
    const muted = getComputedStyle(canvas).getPropertyValue('--wave-muted').trim() || 'rgba(160,170,210,.35)';
    for (let i = 0; i < n; i++) {
      const h = Math.max(2, peaks[i] * (H - 4));
      ctx.fillStyle = i / n < progress ? color : muted;
      ctx.fillRect(i * bw + bw * 0.2, (H - h) / 2, Math.max(1, bw * 0.6), h);
    }
  }

  // ===================== Gráficos SVG =====================
  const CRIT = [['comprension', 'Comprensión'], ['precision', 'Precisión'], ['claridad', 'Claridad'], ['relacion', 'Relación'], ['profundidad', 'Profundidad']];
  function radar(scores) {
    const cx = 130, cy = 120, R = 82, n = CRIT.length;
    const pt = (i, v) => { const a = -Math.PI / 2 + (i * 2 * Math.PI) / n; return [cx + Math.cos(a) * R * v, cy + Math.sin(a) * R * v]; };
    const grid = [0.25, 0.5, 0.75, 1].map((k) => `<polygon class="r-grid" points="${CRIT.map((_, i) => pt(i, k).join(',')).join(' ')}"/>`).join('');
    const axes = CRIT.map(([k, label], i) => {
      const [x, y] = pt(i, 1); const [lx, ly] = pt(i, 1.24); const na = scores[k] == null;
      return `<line class="r-axis${na ? ' na' : ''}" x1="${cx}" y1="${cy}" x2="${x}" y2="${y}"/><text class="r-label${na ? ' na' : ''}" x="${lx}" y="${ly}" text-anchor="${Math.abs(lx - cx) < 8 ? 'middle' : lx > cx ? 'start' : 'end'}" dominant-baseline="middle">${label}${na ? ' ·  no verificable' : ''}</text>`;
    }).join('');
    const valid = CRIT.map(([k], i) => [i, scores[k]]).filter(([, v]) => v != null);
    const poly = valid.map(([i, v]) => pt(i, v / 10).join(',')).join(' ');
    const dots = valid.map(([i, v]) => { const [x, y] = pt(i, v / 10); return `<circle class="r-dot" cx="${x}" cy="${y}" r="3.5"/>`; }).join('');
    return `<svg class="radar" viewBox="-90 -10 440 250" role="img" aria-label="Gráfico de los criterios de evaluación">${grid}${axes}<polygon class="r-area" points="${poly}"/>${dots}</svg>`;
  }

  function columns(buckets, label) {
    const max = Math.max(1, ...buckets.map((b) => b.research + b.speak));
    const W = 320, H = 150, bw = W / buckets.length;
    const bars = buckets.map((b, i) => {
      const hr = (b.research / max) * (H - 30), hs = (b.speak / max) * (H - 30);
      const x = i * bw + bw * 0.22, w = bw * 0.56;
      return `<g><title>${esc(label(b))}: ${Math.round(b.research)} min investigando, ${Math.round(b.speak)} min explicando, ${b.n} ${b.n === 1 ? 'sesión' : 'sesiones'}</title>
        <rect class="c-research" x="${x}" y="${H - 20 - hr}" width="${w}" height="${hr}" rx="3"/>
        <rect class="c-speak" x="${x}" y="${H - 20 - hr - hs}" width="${w}" height="${hs}" rx="3"/>
        <text class="c-x" x="${x + w / 2}" y="${H - 5}" text-anchor="middle">${esc(label(b, true))}</text></g>`;
    }).join('');
    return `<svg class="columns" viewBox="0 0 ${W} ${H}" role="img" aria-label="Minutos por periodo">${bars}<line class="c-base" x1="0" x2="${W}" y1="${H - 20}" y2="${H - 20}"/></svg>`;
  }

  function line(points) {
    if (points.length < 2) return '';
    const W = 320, H = 120, pad = 12;
    const xy = points.map((p, i) => [pad + (i / (points.length - 1)) * (W - pad * 2), H - pad - (p.v / 100) * (H - pad * 2)]);
    const d = xy.map(([x, y], i) => `${i ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)}`).join(' ');
    const area = `${d} L${xy[xy.length - 1][0]} ${H - pad} L${xy[0][0]} ${H - pad} Z`;
    return `<svg class="linechart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Evolución del índice heurístico">
      <line class="l-grid" x1="${pad}" x2="${W - pad}" y1="${H / 2}" y2="${H / 2}"/>
      <path class="l-area" d="${area}"/><path class="l-path" d="${d}"/>
      ${xy.map(([x, y], i) => `<circle class="l-dot" cx="${x}" cy="${y}" r="3"><title>${esc(points[i].title)}: ${points[i].v}</title></circle>`).join('')}</svg>`;
  }

  return { sphere, panZoom, universe, constellation, zoomTo, knowledgeMap, wave, radar, columns, line, CRIT };
})();
