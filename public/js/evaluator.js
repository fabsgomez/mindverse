// Evaluación heurística local (sin IA).
// Es transparente sobre sus límites: mide cobertura de conceptos clave y de preguntas orientadoras,
// estructura del discurso, conectores lógicos, ejemplos y fluidez. NO puede verificar si lo que
// dijiste es correcto: la precisión conceptual queda siempre como «no verificable».
window.MV = window.MV || {};

MV.evaluator = (() => {
  const normalize = (s) => String(s || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '');

  // Coincidencia flexible: compara raíces de 5 letras de cada palabra del concepto
  function mentions(text, concept) {
    const words = normalize(concept).split(/[\s-]+/).filter((w) => w.length > 2);
    if (!words.length) return false;
    return words.every((w) => text.includes(w.length > 6 ? w.slice(0, 6) : w));
  }

  const CAUSAL = ['porque', 'por lo tanto', 'por eso', 'debido a', 'ya que', 'en consecuencia', 'esto implica', 'lo que provoca', 'causa', 'genera', 'permite', 'significa que', 'esto explica', 'como resultado'];
  const CONTRAST = ['sin embargo', 'pero', 'aunque', 'en cambio', 'a diferencia', 'no obstante', 'por otro lado', 'mientras que'];
  const EXAMPLE = ['por ejemplo', 'como cuando', 'imagina', 'es como', 'un caso', 'un ejemplo', 'pensemos en', 'analogia'];
  const STRUCTURE = ['primero', 'en primer lugar', 'segundo', 'luego', 'despues', 'finalmente', 'en resumen', 'en conclusion', 'para empezar', 'por ultimo'];
  const HEDGE = ['se cree', 'hipotesis', 'no se sabe', 'debate', 'evidencia', 'se discute', 'estudios', 'segun'];
  const APPLY = ['se usa', 'se utiliza', 'sirve para', 'se aplica', 'aplicacion', 'aplicaciones', 'en la practica', 'en la vida diaria', 'en la vida real', 'hoy en dia', 'se emplea', 'util para', 'en la medicina', 'en las empresas'];
  const FILLERS = ['eh', 'em', 'este', 'o sea', 'osea', 'tipo', 'bueno', 'pues', 'digamos', 'nada'];

  const count = (text, list) => list.reduce((a, p) => a + (text.match(new RegExp(`\\b${p}\\b`, 'g')) || []).length, 0);
  const clamp = (n) => Math.max(0, Math.min(10, Math.round(n * 10) / 10));

  // ¿Cuánto de cada pregunta orientadora aparece en la explicación? (palabras significativas compartidas)
  function guideCoverage(text, guides) {
    return guides.map((g) => {
      const key = [...new Set(normalize(g).match(/[a-z]{6,}/g) || [])];
      const hit = key.filter((w) => text.includes(w.slice(0, 5))).length;
      return { guide: g, covered: key.length ? hit / key.length >= 0.4 || hit >= 2 : false };
    });
  }

  // Coherencia temática: proporción de frases (de 5 palabras o más) que nombran el tema o uno de
  // sus conceptos. Mide si la explicación se mantiene en el tema, NO si es correcta.
  function topicCoherence(text, topic, keyConcepts) {
    // Raíces de 5 letras de las palabras del tema y de sus conceptos («anclaje» también cuenta «anclar»)
    const roots = [...new Set(normalize(`${topic} ${keyConcepts.join(' ')}`).match(/[a-zñ]{5,}/g) || [])].map((w) => w.slice(0, 5));
    const sentences = text.split(/[.!?;\n]+/).map((x) => x.trim()).filter((x) => (x.match(/[a-zñ]+/g) || []).length >= 5);
    if (!sentences.length) return null;
    return Math.round((sentences.filter((x) => roots.some((r) => x.includes(r))).length / sentences.length) * 100);
  }

  function heuristic({ targetWords = 220, topic = '', transcript, keyConcepts = [], guides = [], speakSeconds = 180, notes = '', approx = false, spoken = true }) {
    const text = normalize(transcript);
    const words = text.match(/[a-zñ]+/g) || [];
    const n = words.length;
    const minutes = Math.max(speakSeconds, 1) / 60;
    const wpm = n / minutes;

    if (n < 25) {
      return {
        scores: { comprension: 0, precision: null, claridad: 0, relacion: 0, profundidad: 0 }, overall: n ? 5 : 0,
        summary: n ? `Solo se registraron ${n} palabras. No hay suficiente material para evaluar tu comprensión.` : 'No se registró ninguna explicación.',
        correct: [], partial: [], errors: [],
        omissions: keyConcepts.map((k) => `No mencionaste «${k}».`),
        reinvestigate: guides, complement: '', newConcepts: [], style: [],
        metrics: { words: n, wpm: spoken ? Math.round(wpm) : null, keyHit: 0, keyTotal: keyConcepts.length, guidesHit: 0, guidesTotal: guides.length },
        noText: !n,
      };
    }

    const hit = keyConcepts.filter((k) => mentions(text, k));
    const miss = keyConcepts.filter((k) => !mentions(text, k));
    const coverage = keyConcepts.length ? hit.length / keyConcepts.length : 0.5;

    const causal = count(text, CAUSAL), contrast = count(text, CONTRAST), examples = count(text, EXAMPLE);
    const structure = count(text, STRUCTURE), hedges = count(text, HEDGE), fillers = count(text, FILLERS);
    const applications = count(text, APPLY), coherence = topicCoherence(text, topic, keyConcepts);
    const per100 = (x) => (x / n) * 100;
    const unique = new Set(words.filter((w) => w.length > 3)).size / Math.max(1, words.filter((w) => w.length > 3).length);

    // Repeticiones de frases de 3 palabras (síntoma de explicación circular)
    const tri = {}; let repeats = 0;
    for (let i = 0; i < words.length - 2; i++) { const k = words.slice(i, i + 3).join(' '); tri[k] = (tri[k] || 0) + 1; if (tri[k] === 2) repeats++; }

    const lengthFactor = Math.min(1, n / targetWords); // la extensión esperada depende de la duración del tema
    const comprension = clamp(10 * (0.7 * coverage + 0.3 * lengthFactor));
    const fillerRate = per100(fillers);
    // El ritmo solo tiene sentido si se habló; en un texto escrito no se mide
    const paceOk = !spoken ? 1 : wpm >= 90 && wpm <= 190 ? 1 : wpm < 90 ? wpm / 90 : 190 / wpm;
    const claridad = clamp(10 * (0.35 * paceOk + 0.25 * Math.max(0, 1 - fillerRate / 6) + 0.2 * Math.min(1, structure / 2) + 0.2 * Math.max(0, 1 - repeats / 8)));
    const depthFactor = 0.4 + 0.6 * lengthFactor; // una explicación muy corta no puede ser profunda
    const relacion = clamp(depthFactor * 10 * (0.6 * Math.min(1, per100(causal + contrast) / 2.5) + 0.4 * Math.min(1, hit.length / 4)));
    const profundidad = clamp(depthFactor * 10 * (0.35 * Math.min(1, per100(causal) / 1.5) + 0.25 * Math.min(1, examples / 2) + 0.2 * Math.min(1, hedges / 2) + 0.2 * Math.min(1, unique / 0.6) * lengthFactor));
    const gc = guideCoverage(text, guides);
    const guidesHit = gc.filter((g) => g.covered).length;
    const overall = Math.round((comprension * 0.35 + claridad * 0.2 + relacion * 0.25 + profundidad * 0.2) * 10);

    const correct = hit.map((k) => `Incorporaste el concepto «${k}».`);
    if (examples) correct.push(`Usaste ${examples} ejemplo(s) o analogía(s), lo que ayuda a enseñar.`);
    if (causal >= 3) correct.push('Explicaste relaciones de causa y efecto, no solo definiciones.');
    if (hedges && contrast) correct.push('Distinguiste lo comprobado de lo que sigue en debate.');
    if (guidesHit === guides.length && guides.length) correct.push('Tocaste las tres preguntas orientadoras.');
    if (applications) correct.push('Mencionaste para qué sirve o dónde se aplica la idea.');

    const partial = [];
    if (hit.length && !causal) partial.push('Mencionas conceptos, pero casi no explicas por qué ocurren ni cómo se relacionan.');
    if (coverage > 0 && coverage < 0.5) partial.push('Cubriste menos de la mitad de los conceptos clave del tema.');
    if (!hedges) partial.push('No distinguiste qué está comprobado y qué es hipótesis o debate.');
    if (!applications) partial.push('No dijiste para qué sirve ni dónde se aplica: conecta la idea con un uso real.');
    if (coherence != null && coherence < 40) partial.push(`Solo ${coherence} % de tus frases nombra el tema o sus conceptos: revisa si te desviaste.`);

    const style = [];
    if (fillerRate > 4) style.push(`Muletillas frecuentes (${fillers} en total): resta claridad.`);
    if (spoken && wpm > 190) style.push(`Hablaste rápido (≈${Math.round(wpm)} palabras/min).`);
    if (spoken && wpm < 90) style.push(`Ritmo lento o con pausas largas (≈${Math.round(wpm)} palabras/min).`);
    if (repeats > 6) style.push('Repetiste varias frases: la explicación se vuelve circular.');
    if (!structure) style.push('Falta una estructura explícita (inicio, desarrollo, cierre).');

    const notesNorm = normalize(notes);
    const inNotesNotSaid = keyConcepts.filter((k) => mentions(notesNorm, k) && !mentions(text, k));

    return {
      scores: { comprension, precision: null, claridad, relacion, profundidad },
      overall,
      summary: `${approx ? 'Tema de serendipia: los conceptos clave se estimaron a partir del artículo, así que la cobertura es aproximada. ' : ''}Cubriste ${hit.length} de ${keyConcepts.length} conceptos clave y ${guidesHit} de ${guides.length} preguntas orientadoras, con ${causal + contrast} conectores lógicos en ${n} palabras. ` +
        (overall >= 70 ? 'La estructura es sólida; que lo dicho sea correcto tienes que comprobarlo con tus fuentes.' : overall >= 45 ? 'Explicación aceptable con vacíos importantes.' : 'Explicación todavía superficial o incompleta.'),
      correct, partial,
      errors: [], // un análisis de palabras no puede detectar errores conceptuales
      omissions: [...miss.map((k) => approx ? `No usaste «${k}», un término frecuente del artículo.` : `No mencionaste «${k}».`), ...inNotesNotSaid.map((k) => `«${k}» estaba en tus notas pero no lo explicaste.`)],
      reinvestigate: gc.filter((g) => !g.covered).map((g) => g.guide),
      style,
      complement: '',
      newConcepts: hit,
      metrics: { words: n, wpm: spoken ? Math.round(wpm) : null, fillers, causal, contrast, examples, hedges, structure, applications, coherence, keyHit: hit.length, keyTotal: keyConcepts.length, guidesHit, guidesTotal: guides.length },
    };
  }

  return { heuristic, normalize, mentions };
})();
