// Voz a texto. Dos motores según dónde corre la app:
//  · Local / servidor propio: Web Speech API del navegador (Chrome, Edge, Safari) + medidor de volumen.
//  · Link publicado en claude.ai: la capacidad «dictation» de la plataforma (el navegador bloquea
//    el micrófono dentro de la página publicada, así que la Web Speech API no sirve ahí).
// Si ninguno está disponible, la app ofrece escribir la explicación.
window.MV = window.MV || {};

MV.speech = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

  let rec = null, running = false, finalText = '', stream = null, audioCtx = null, raf = 0;
  let handlers = {}, dictationWired = false, engine = null;

  const dictation = () => MV.services?.runtime?.dictation || null;
  function mode() {
    if (dictation()) return 'dictation';
    if (SR && !MV.services?.status?.hosted) return 'webspeech';
    return 'none';
  }
  const isSupported = () => mode() !== 'none';

  // --- Motor 1: Web Speech API ---
  async function requestMic() {
    if (mode() === 'dictation') return true; // la plataforma pide el permiso al empezar
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite acceder al micrófono.');
    stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    // En móviles, mantener el stream abierto puede bloquear al reconocedor: lo liberamos
    if (isMobile) { stream.getTracks().forEach((t) => t.stop()); stream = null; }
    return true;
  }

  function startMeter(onLevel) {
    if (!stream) return;
    try {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const analyser = audioCtx.createAnalyser();
      analyser.fftSize = 256;
      audioCtx.createMediaStreamSource(stream).connect(analyser);
      const buf = new Uint8Array(analyser.frequencyBinCount);
      const loop = () => {
        analyser.getByteFrequencyData(buf);
        let sum = 0; for (const v of buf) sum += v;
        onLevel(Math.min(1, sum / buf.length / 90));
        raf = requestAnimationFrame(loop);
      };
      loop();
    } catch { /* el visualizador es opcional */ }
  }

  function startWebSpeech() {
    startMeter((lvl) => handlers.onLevel?.(lvl));
    rec = new SR();
    rec.lang = 'es-PE';
    rec.continuous = true;
    rec.interimResults = true;
    rec.onresult = (e) => {
      let interim = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        if (r.isFinal) finalText += (finalText ? ' ' : '') + r[0].transcript.trim();
        else interim += r[0].transcript;
      }
      handlers.onText?.(finalText, interim);
      if (!stream) handlers.onLevel?.(0.8); // sin medidor real (móvil): pulsamos con cada resultado
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'language-not-supported' && rec.lang !== 'es-ES') { rec.lang = 'es-ES'; return; }
      if (e.error === 'not-allowed') { handlers.onDenied?.('Permiso de micrófono denegado. Puedes escribir tu explicación.'); return; }
      handlers.onError?.(`Error de reconocimiento: ${e.error}`);
    };
    // Chrome corta tras unos segundos de silencio: si seguimos en sesión, reiniciamos
    rec.onend = () => { if (running) { try { rec.start(); } catch { /* ya iniciado */ } } };
    try { rec.start(); } catch (e) { handlers.onError?.(e.message); }
  }

  // --- Motor 2: dictado de la plataforma (link publicado) ---
  function startDictation() {
    const d = dictation();
    if (!dictationWired) {
      dictationWired = true;
      d.onPartial(({ text }) => { if (running) { handlers.onText?.(finalText, text); handlers.onLevel?.(0.8); } });
      d.onFinal(({ text }) => {
        if (!running && engine !== 'dictation') return;
        finalText += (finalText ? ' ' : '') + String(text).trim();
        handlers.onText?.(finalText, '');
        handlers.onLevel?.(0.8);
      });
    }
    // start() debe llamarse directo desde el clic, sin nada esperado antes
    d.start().catch((e) => {
      const code = e?.code;
      handlers.onDenied?.(code === 'not_granted'
        ? 'No se dio permiso para el dictado. Puedes escribir tu explicación.'
        : 'El dictado no está disponible ahora. Puedes escribir tu explicación.');
    });
  }

  function start(h) {
    handlers = h || {};
    finalText = '';
    running = true;
    engine = mode();
    if (engine === 'dictation') startDictation();
    else if (engine === 'webspeech') startWebSpeech();
  }

  // Detiene y espera a que llegue el último fragmento transcrito
  async function stop() {
    running = false;
    cancelAnimationFrame(raf);
    try { audioCtx?.close(); } catch { /* nada */ }
    stream?.getTracks().forEach((t) => t.stop());
    stream = null; audioCtx = null;
    if (engine === 'dictation') {
      try { await dictation()?.stop(); } catch { /* ya detenido */ }
      engine = null;
      return finalText;
    }
    engine = null;
    const r = rec; rec = null;
    if (!r) return finalText;
    return new Promise((resolve) => {
      const done = () => resolve(finalText);
      const timer = setTimeout(done, 1500);
      r.onend = () => { clearTimeout(timer); done(); };
      try { r.stop(); } catch { clearTimeout(timer); done(); }
    });
  }

  return { isSupported, mode, isMobile, requestMic, start, stop };
})();
