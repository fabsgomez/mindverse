// Visualizaciones sin librerías: esfera de partículas (Canvas 2D), universo de disciplinas y mapa
// del conocimiento (SVG con arrastre y zoom), forma de onda y gráficos.
// Se pausan cuando no están a la vista y respetan «reducir movimiento».
window.MV = window.MV || {};

MV.viz = (() => {
  const { esc, reduced } = MV.ui;
  const hexRgb = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };

  // ===================== Esfera del conocimiento =====================
  function sphere(canvas, { lit = new Set() } = {}) {
    const ctx = canvas.getContext('2d');
    const fams = Object.keys(MV.FAMILIES);
    const small = matchMedia('(max-width: 760px)').matches;
    const N = small ? 150 : 240;
    const pts = [];
    const golden = Math.PI * (3 - Math.sqrt(5));
    for (let i = 0; i < N; i++) {
      const y = 1 - (i / (N - 1)) * 2, r = Math.sqrt(1 - y * y), th = golden * i;
      const f = fams[(i * 7) % fams.length];
      pts.push({ x: Math.cos(th) * r, y, z: Math.sin(th) * r, f, rgb: hexRgb(MV.FAMILIES[f].color), tw: Math.random() * 6.28 });
    }
    // Cada punto se une a sus 2 vecinos más cercanos: forma una red estable
    const links = [];
    for (let i = 0; i < N; i++) {
      const d = pts.map((p, j) => [j, (p.x - pts[i].x) ** 2 + (p.y - pts[i].y) ** 2 + (p.z - pts[i].z) ** 2]).filter(([j]) => j > i).sort((a, b) => a[1] - b[1]).slice(0, 2);
      for (const [j] of d) links.push([i, j]);
    }
    const dust = Array.from({ length: small ? 28 : 55 }, () => ({ x: Math.random(), y: Math.random(), s: Math.random() * 1.4 + 0.3, v: Math.random() * 0.00006 + 0.00002, tw: Math.random() * 6.28 }));
    let W = 0, H = 0, dpr = 1, rotY = 0, rotX = -0.25, tX = -0.25, tY = 0, curY = 0, spin = 1, raf = 0, visible = true, last = 0, pulse = null;

    function resize() {
      const r = canvas.getBoundingClientRect(); dpr = Math.min(2, devicePixelRatio || 1);
      W = r.width; H = r.height; canvas.width = W * dpr; canvas.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (reduced()) draw(0);
    }
    function draw(t) {
      const dt = last ? Math.min(50, t - last) : 16; last = t;
      ctx.clearRect(0, 0, W, H);
      const cx = W / 2, cy = H / 2, R = Math.min(W, H) * 0.36;
      // Halo ambiental
      const g = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, Math.min(W, H) / 2);
      g.addColorStop(0, 'rgba(110,90,255,0.22)'); g.addColorStop(0.5, 'rgba(40,120,255,0.08)'); g.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      // Polvo flotante
      for (const d of dust) {
        d.y -= d.v * dt; if (d.y < 0) d.y = 1;
        const a = 0.25 + 0.25 * Math.sin(t / 900 + d.tw);
        ctx.fillStyle = `rgba(200,215,255,${a})`; ctx.beginPath(); ctx.arc(d.x * W, d.y * H, d.s, 0, 6.29); ctx.fill();
      }
      if (!reduced()) { spin += (1 - spin) * 0.02; rotY += 0.00018 * dt * spin; rotX += (tX - rotX) * 0.05; curY += (tY - curY) * 0.05; }
      const sy = Math.sin(rotY + curY), cyy = Math.cos(rotY + curY), sx = Math.sin(rotX), cx2 = Math.cos(rotX);
      const P = pts.map((p) => {
        const x = p.x * cyy - p.z * sy, z0 = p.x * sy + p.z * cyy;
        const y = p.y * cx2 - z0 * sx, z = p.y * sx + z0 * cx2;
        const k = 2.6 / (2.6 - z);
        return { X: cx + x * R * k, Y: cy + y * R * k, z, k };
      });
      // Conexiones agrupadas por profundidad (pocas llamadas de dibujo)
      for (let b = 0; b < 3; b++) {
        ctx.beginPath();
        for (const [i, j] of links) {
          const z = (P[i].z + P[j].z) / 2; const bucket = z < -0.33 ? 0 : z < 0.33 ? 1 : 2;
          if (bucket !== b) continue;
          ctx.moveTo(P[i].X, P[i].Y); ctx.lineTo(P[j].X, P[j].Y);
        }
        ctx.strokeStyle = `rgba(150,170,255,${[0.05, 0.11, 0.2][b]})`; ctx.lineWidth = 0.8; ctx.stroke();
      }
      // Puntos: las disciplinas exploradas brillan
      const order = P.map((p, i) => i).sort((a, b) => P[a].z - P[b].z);
      for (const i of order) {
        const p = P[i], src = pts[i], on = lit.has(src.f);
        const depth = (p.z + 1) / 2;
        const a = (on ? 0.55 + 0.45 * depth : 0.12 + 0.3 * depth) * (0.85 + 0.15 * Math.sin(t / 700 + src.tw));
        const s = (on ? 2.4 : 1.4) * p.k;
        const [r, gg, bb] = src.rgb;
        if (on && depth > 0.5) { ctx.fillStyle = `rgba(${r},${gg},${bb},${a * 0.18})`; ctx.beginPath(); ctx.arc(p.X, p.Y, s * 3.2, 0, 6.29); ctx.fill(); }
        ctx.fillStyle = `rgba(${r},${gg},${bb},${a})`; ctx.beginPath(); ctx.arc(p.X, p.Y, s, 0, 6.29); ctx.fill();
      }
      // Onda al elegir un tema
      if (pulse) {
        const k = (t - pulse.t0) / 1200;
        if (k >= 1) pulse = null;
        else { ctx.strokeStyle = `rgba(${pulse.rgb.join(',')},${0.6 * (1 - k)})`; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(cx, cy, R * (0.8 + k * 0.9), 0, 6.29); ctx.stroke(); }
      }
    }
    function loop(t) { if (visible && !document.hidden) draw(t); raf = requestAnimationFrame(loop); }
    const io = new IntersectionObserver(([e]) => { visible = e.isIntersecting; }); io.observe(canvas);
    const ro = new ResizeObserver(resize); ro.observe(canvas);
    const onMove = (e) => {
      if (reduced()) return;
      const r = canvas.getBoundingClientRect();
      tX = -0.25 + ((e.clientY - r.top) / r.height - 0.5) * 0.5;
      tY = ((e.clientX - r.left) / r.width - 0.5) * 0.6;
    };
    window.addEventListener('pointermove', onMove, { passive: true });
    resize();
    if (!reduced()) raf = requestAnimationFrame(loop); else draw(0);
    return {
      setLit(s) { lit = s; if (reduced()) draw(0); },
      burst(color) { spin = 9; pulse = { t0: performance.now(), rgb: hexRgb(color || '#8B7BFF') }; },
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
  // topics: [{t, n, state: 'done' | 'seen' | 'new'}]. Los temas se ordenan en espiral alrededor del
  // centro; las líneas solo unen temas que comparten un concepto clave del banco.
  function constellation(svg, { fam, topics, selected }) {
    const F = MV.fam(fam); const cx = 500, cy = 380, n = topics.length;
    const pts = topics.map((t, i) => {
      const a = i * 2.39996 - Math.PI / 2, rr = 150 + 215 * Math.sqrt((i + 0.5) / n);
      return { ...t, x: cx + Math.cos(a) * rr * 1.18, y: cy + Math.sin(a) * rr * 0.8 };
    });
    let lines = '';
    for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
      const c = MV.knowledge.sharedConcept(pts[i].bank, pts[j].bank); if (!c) continue;
      const on = selected && (pts[i].t === selected || pts[j].t === selected);
      const lit = pts[i].state === 'done' && pts[j].state === 'done';
      lines += `<line class="w-link${on ? ' on' : ''}${lit ? ' lit' : ''}" x1="${pts[i].x.toFixed(1)}" y1="${pts[i].y.toFixed(1)}" x2="${pts[j].x.toFixed(1)}" y2="${pts[j].y.toFixed(1)}"><title>Comparten «${esc(c)}»</title></line>`;
    }
    const spokes = pts.map((p) => `<line class="w-spoke" x1="${cx}" y1="${cy}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}"/>`).join('');
    const stateName = { done: 'completado', seen: 'visto, sin ficha', new: 'por descubrir' };
    const nodes = pts.map((p, i) => {
      const r = 7 + p.n * 2.5 + (p.state === 'done' ? 3 : 0);
      const label = p.t.length > 26 ? `${p.t.slice(0, 24)}…` : p.t;
      const below = p.y >= cy;
      return `<g class="w-node ${p.state}${selected === p.t ? ' sel' : ''}" data-topic="${esc(p.t)}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" style="--i:${i}" tabindex="0" role="button" aria-label="${esc(p.t)}: ${stateName[p.state]}, nivel ${p.n}">
        <circle class="w-hit" r="38"/><circle class="w-glow" r="${r + 12}"/><circle class="w-dot" r="${r}"/>${p.state === 'done' ? `<circle class="w-orbit" r="${r + 6}"/>` : ''}
        <text class="w-label" y="${below ? r + 22 : -r - 12}">${esc(label)}</text></g>`;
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

  function knowledgeMap(svg, { sessions, edges, suggested = [], fresh, selected }) {
    const nodes = sessions.map((s) => ({ id: s.id, fam: MV.FAMILIES[s.family] ? s.family : 'ser', label: s.title, score: s.evaluation?.overall }));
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
    const dots = nodes.map((n) => {
      const p = at.get(n.id); const r = 9 + (typeof n.score === 'number' ? n.score / 25 : 1);
      const label = n.label.length > 28 ? `${n.label.slice(0, 26)}…` : n.label;
      return `<g class="m-node${fresh.has(n.id) ? ' new' : ''}${selected === n.id ? ' sel' : ''}${many ? ' quiet' : ''}" data-id="${n.id}" style="--c:${MV.fam(n.fam).color}" transform="translate(${p.x.toFixed(1)} ${p.y.toFixed(1)})" tabindex="0" role="button" aria-label="${esc(n.label)}">
        <circle class="m-glow" r="${r + 10}"/><circle class="m-dot" r="${r}"/><text y="${r + 16}">${esc(label)}</text></g>`;
    }).join('');
    const sugg = suggested.map((e) => {
      const a = at.get(e.a), b = at.get(e.b); if (!a || !b) return '';
      return `<line class="m-sugg${selected && (e.a === selected || e.b === selected) ? ' on' : ''}" x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}"/>`;
    }).join('');
    svg.innerHTML = `<g class="m-hubs">${hubs}</g><g>${belong}</g><g class="m-suggs">${sugg}</g><g class="m-links">${links}</g><g class="m-nodes">${dots}</g>`;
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
