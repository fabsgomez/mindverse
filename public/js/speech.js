// Transcripción (voz a texto) con la Web Speech API del navegador. Es independiente de la grabación.
// Importante para la privacidad: en Chrome y Edge el reconocimiento lo hace el servicio de voz
// del propio navegador (Google o Microsoft), no Mindverse. La interfaz lo avisa antes de usarlo.
// Si el navegador no tiene reconocimiento (Firefox, por ejemplo), la app ofrece escribir.
window.MV = window.MV || {};

MV.speech = (() => {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);
  let rec = null, running = false, finalText = '', handlers = {};

  const isSupported = () => Boolean(SR);

  // Pide el permiso del micrófono antes de empezar (da un mensaje claro si se niega)
  async function requestMic() {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error('Este navegador no permite acceder al micrófono.');
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach((t) => t.stop());
  }

  function start(h, initial = '') {
    handlers = h || {};
    finalText = initial;
    running = true;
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
    };
    rec.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'language-not-supported' && rec.lang !== 'es-ES') { rec.lang = 'es-ES'; return; }
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { running = false; handlers.onDenied?.('El navegador no permitió la transcripción. Puedes escribir tu explicación.'); return; }
      if (e.error === 'network') { running = false; handlers.onDenied?.('La transcripción necesita conexión a internet en este navegador. Puedes escribir tu explicación.'); return; }
      handlers.onError?.(`Error de transcripción: ${e.error}`);
    };
    // Chrome corta tras unos segundos de silencio: si seguimos activos, reiniciamos
    rec.onend = () => { if (running) { try { rec.start(); } catch { /* ya iniciado */ } } };
    try { rec.start(); } catch (e) { handlers.onError?.(e.message); }
  }

  function setText(t) { finalText = t; }

  // Detiene y espera el último fragmento transcrito
  function stop() {
    running = false;
    const r = rec; rec = null;
    if (!r) return Promise.resolve(finalText);
    return new Promise((resolve) => {
      const done = () => resolve(finalText);
      const timer = setTimeout(done, 1500);
      r.onend = () => { clearTimeout(timer); done(); };
      try { r.stop(); } catch { clearTimeout(timer); done(); }
    });
  }

  return { isSupported, isMobile, requestMic, start, stop, setText, get running() { return running; } };
})();
