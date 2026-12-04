// Grabación de audio con MediaRecorder (no es reconocimiento de voz: solo guarda el sonido).
// El audio se queda en este navegador. El permiso del micrófono se pide solo al pulsar «Grabar».
window.MV = window.MV || {};

MV.recorder = (() => {
  const supported = Boolean(window.MediaRecorder && navigator.mediaDevices?.getUserMedia);
  const MAX_MS = 10 * 60_000; // tope de 10 minutos por grabación, para cuidar la memoria del dispositivo
  const MIME = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus']
    .find((m) => supported && MediaRecorder.isTypeSupported?.(m)) || '';

  let stream = null, rec = null, chunks = [], ctx = null, raf = 0;
  let state = 'idle', accMs = 0, runStart = 0, handlers = {};

  const elapsed = () => accMs + (state === 'recording' ? Date.now() - runStart : 0);

  function meter() {
    try {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      const an = ctx.createAnalyser(); an.fftSize = 512;
      ctx.createMediaStreamSource(stream).connect(an);
      const buf = new Uint8Array(an.fftSize);
      const loop = () => {
        an.getByteTimeDomainData(buf);
        let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
        const lvl = state === 'recording' ? Math.min(1, Math.sqrt(sum / buf.length) * 4) : 0;
        handlers.onLevel?.(lvl);
        handlers.onTick?.(elapsed());
        if (elapsed() >= MAX_MS && state === 'recording') handlers.onLimit?.();
        raf = requestAnimationFrame(loop);
      };
      loop();
    } catch {
      // Sin medidor de volumen: seguimos actualizando el reloj
      const loop = () => { handlers.onTick?.(elapsed()); raf = requestAnimationFrame(loop); }; loop();
    }
  }

  async function start(h = {}) {
    if (!supported) throw new Error('Este navegador no permite grabar audio.');
    handlers = h;
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    chunks = []; accMs = 0;
    rec = new MediaRecorder(stream, MIME ? { mimeType: MIME } : undefined);
    rec.ondataavailable = (e) => { if (e.data?.size) { chunks.push(e.data); handlers.onData?.(); } };
    rec.start(1000); // un fragmento por segundo: así el borrador se puede guardar mientras grabas
    state = 'recording'; runStart = Date.now();
    meter();
  }
  function pause() {
    if (state !== 'recording') return;
    rec.pause(); accMs += Date.now() - runStart; state = 'paused';
  }
  function resume() {
    if (state !== 'paused') return;
    rec.resume(); runStart = Date.now(); state = 'recording';
  }
  // Lo grabado hasta ahora (para guardar el borrador sin detener la grabación)
  const partial = () => (chunks.length ? { blob: new Blob(chunks, { type: rec?.mimeType || MIME }), ms: elapsed(), mime: rec?.mimeType || MIME } : null);

  function release() {
    cancelAnimationFrame(raf);
    try { ctx?.close(); } catch { /* nada */ }
    stream?.getTracks().forEach((t) => t.stop());
    stream = null; ctx = null;
  }
  function stop() {
    return new Promise((resolve) => {
      if (!rec || state === 'idle') { release(); resolve(null); return; }
      const ms = elapsed();
      if (state === 'recording') accMs = ms;
      rec.onstop = () => {
        release();
        const blob = new Blob(chunks, { type: rec.mimeType || MIME });
        state = 'idle'; rec = null;
        resolve(blob.size ? { blob, ms, mime: blob.type } : null);
      };
      try { rec.stop(); } catch { release(); state = 'idle'; resolve(null); }
    });
  }
  // Cancela sin devolver nada (al salir de la pantalla)
  function abort() { try { if (rec && state !== 'idle') { rec.onstop = null; rec.stop(); } } catch { /* nada */ } state = 'idle'; rec = null; chunks = []; release(); }

  // --- Reproducción: se decodifica a una sola pista mono para poder adelantar y dibujar la onda ---
  async function decode(segments) {
    const OAC = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    const parts = [];
    for (const s of segments) {
      const ab = await s.blob.arrayBuffer();
      const buf = await new OAC(1, 16000, 16000).decodeAudioData(ab);
      parts.push(buf.getChannelData(0));
    }
    const length = parts.reduce((a, p) => a + p.length, 0);
    const data = new Float32Array(length);
    let off = 0; for (const p of parts) { data.set(p, off); off += p.length; }
    return { data, rate: 16000, duration: length / 16000 };
  }
  function peaks(data, n) {
    const out = new Array(n).fill(0); const step = Math.max(1, Math.floor(data.length / n));
    for (let i = 0; i < n; i++) {
      let m = 0; const end = Math.min(data.length, (i + 1) * step);
      for (let j = i * step; j < end; j += 4) { const v = Math.abs(data[j]); if (v > m) m = v; }
      out[i] = m;
    }
    const max = Math.max(0.05, ...out);
    return out.map((v) => v / max);
  }

  class Player {
    constructor(track, { onTime, onEnd } = {}) {
      Object.assign(this, { track, onTime, onEnd, offset: 0, playing: false });
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.buffer = this.ctx.createBuffer(1, track.data.length, track.rate);
      this.buffer.getChannelData(0).set(track.data);
    }
    get duration() { return this.track.duration; }
    get time() { return this.playing ? Math.min(this.duration, this.offset + this.ctx.currentTime - this.t0) : this.offset; }
    play() {
      if (this.playing) return;
      if (this.offset >= this.duration - 0.05) this.offset = 0;
      this.ctx.resume?.();
      this.src = this.ctx.createBufferSource(); this.src.buffer = this.buffer; this.src.connect(this.ctx.destination);
      this.src.onended = () => { if (!this.playing) return; this.playing = false; this.offset = this.duration; cancelAnimationFrame(this.raf); this.onTime?.(this.duration); this.onEnd?.(); };
      this.t0 = this.ctx.currentTime; this.src.start(0, this.offset); this.playing = true;
      const loop = () => { this.onTime?.(this.time); this.raf = requestAnimationFrame(loop); }; loop();
    }
    pause() {
      if (!this.playing) return;
      this.offset = this.time; this.playing = false; cancelAnimationFrame(this.raf);
      try { this.src.onended = null; this.src.stop(); } catch { /* nada */ }
      this.onTime?.(this.offset);
    }
    seek(sec) { const was = this.playing; this.pause(); this.offset = Math.max(0, Math.min(this.duration, sec)); this.onTime?.(this.offset); if (was) this.play(); }
    destroy() { this.pause(); try { this.ctx.close(); } catch { /* nada */ } }
  }

  return { supported, MAX_MS, start, pause, resume, stop, abort, partial, decode, peaks, Player, get state() { return state; }, elapsed };
})();
