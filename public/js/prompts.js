// Instrucciones para la IA, en un solo lugar.
// Las usan dos caminos: el servidor (server.js las carga desde aquí) y la versión publicada
// como link, que le pregunta a Claude directamente desde la página.
window.MV = window.MV || {};

MV.prompts = (() => {
  const str = (v, n = 600) => String(v ?? '').slice(0, n);

  const system = `Eres el motor pedagógico de MINDVERSE, un gimnasio intelectual en español.
Reglas: no inventes datos, cifras, autores ni referencias. Si algo es incierto, dilo.
Distingue hechos comprobados de hipótesis o interpretaciones. Escribe en español neutro, claro y riguroso.
Responde SOLO con el JSON pedido, sin texto adicional.`;

  const topic = (b) => {
    const recent = (Array.isArray(b.recent) ? b.recent : []).slice(0, 40).map((t) => str(t, 120));
    return `Genera UN tema de aprendizaje sorprendente.
Disciplina obligatoria: ${str(b.discipline, 80)}.
Tipo de tema sugerido: ${str(b.facet, 80)} (concepto, teoría, descubrimiento, personaje, invento, paradoja, evento, palabra rara...).
Evita estos temas recientes y sus variantes cercanas: ${recent.join('; ') || 'ninguno'}.
Evita los temas más trillados de la disciplina; busca algo que una estudiante universitaria curiosa no buscaría por iniciativa propia, pero que sea real y verificable.
Devuelve JSON:
{"title": "...", "discipline": "${str(b.discipline, 80)}", "level": "Básico|Intermedio|Avanzado",
 "hook": "introducción de 2-3 frases que despierte curiosidad, sin exagerar",
 "question": "pregunta intrigante",
 "guides": ["pregunta orientadora 1", "2", "3"],
 "learn": "qué podré aprender en 10 minutos (1-2 frases)",
 "keyConcepts": ["5 a 8 conceptos clave que una buena explicación debería mencionar"],
 "wikiQuery": "título probable del artículo en Wikipedia en español"}`;
  };

  // withWeb = true: el modelo tiene herramienta de búsqueda (solo vía servidor)
  const research = (b, withWeb) => `Tema de estudio: "${str(b.topic, 200)}" (${str(b.discipline, 80)}).
Pregunta de la estudiante: "${str(b.query, 400)}".
${withWeb
    ? 'Investiga con la herramienta de búsqueda priorizando universidades, revistas científicas, instituciones oficiales y enciclopedias académicas (p. ej. Stanford Encyclopedia of Philosophy, Britannica, sitios .edu/.gob, PubMed, arXiv). Evita blogs y contenido sin autor.'
    : 'No tienes acceso a internet: responde con lo que sabes, marca como incierto lo que no tengas claro y NO inventes referencias, URLs ni títulos de artículos.'}
Devuelve JSON:
{"answer": "explicación sustantiva de 150-260 palabras, sin superficialidad",
 "facts": ["hechos ampliamente establecidos, cada uno breve"],
 "hypotheses": ["interpretaciones, debates o hipótesis abiertas"],
 "concepts": ["conceptos clave mencionados"],
 "verifyIn": ["2-4 tipos de fuente o instituciones concretas donde verificar esto (sin URLs)"]}
No incluyas URLs dentro del JSON.`;

  const hint = (b) => `Tema: "${str(b.topic, 200)}". Preguntas orientadoras: ${JSON.stringify((b.guides || []).slice(0, 3))}.
Notas actuales de la estudiante: "${str(b.notes, 1500)}".
Pista número ${Number(b.level) || 1} (1 = sutil, 3 = casi la respuesta). No resuelvas todo: orienta hacia lo que aún no exploró.
Devuelve JSON: {"hint": "1-3 frases"}`;

  const explain = (b) => `Explica el concepto "${str(b.concept, 200)}" (en el contexto del tema "${str(b.topic, 200)}") de otra manera.
Estilo pedido: ${str(b.style, 60) || 'analogía cotidiana'}.
Devuelve JSON: {"explanation": "120-200 palabras", "analogy": "una analogía concreta", "caveat": "dónde falla la analogía"}`;

  const define = (b) => `Define el término "${str(b.term, 120)}" en una o dos frases, en español, para un glosario personal${b.topic ? ` (contexto: ${str(b.topic, 200)})` : ''}. Si el término es ambiguo, usa el sentido del contexto.
Devuelve JSON: {"definition": "..."}`;

  const evaluate = (b) => `Evalúa la explicación oral (transcrita automáticamente, puede tener errores de reconocimiento y poca puntuación) de una estudiante universitaria.
Tema: "${str(b.topic, 200)}" (${str(b.discipline, 80)}).
Preguntas orientadoras: ${JSON.stringify((b.guides || []).slice(0, 3))}.
Sus notas de investigación: "${str(b.notes, 2500)}".
Transcripción: "${str(b.transcript, 6000)}".
Sé honesto y exigente: NO felicites por defecto, no infles notas. Si la explicación es muy corta o vacía, puntúa bajo y dilo.
Puntúa de 0 a 10 cada criterio: comprension, precision, claridad, relacion, profundidad.
Devuelve JSON:
{"scores": {"comprension": n, "precision": n, "claridad": n, "relacion": n, "profundidad": n},
 "overall": n (0-100, orientativo),
 "summary": "diagnóstico en 2-3 frases",
 "correct": ["lo que explicó correctamente"],
 "partial": ["lo que entendió parcialmente"],
 "errors": ["errores conceptuales concretos, citando lo que dijo"],
 "omissions": ["información importante que omitió"],
 "reinvestigate": ["qué investigar de nuevo"],
 "complement": "explicación complementaria de lo que no comprendió (120-220 palabras)",
 "newConcepts": ["conceptos que sí incorporó"]}`;

  // Lote de temas nuevos (una sola consulta rinde para semanas)
  const topicBatch = (b) => `Genera ${Number(b.count) || 38} temas de aprendizaje NUEVOS para una app de aprendizaje diario en español.
Reparte los temas en estas disciplinas (código: nombre), unos ${Math.max(1, Math.round((Number(b.count) || 38) / (b.families || []).length))} por disciplina:
${(b.families || []).map((f) => `${str(f.code, 4)}: ${str(f.name, 60)}`).join('\n')}
Variedad: mezcla conceptos, teorías, descubrimientos, personajes, inventos, paradojas, eventos históricos y palabras raras. Incluye algunos temas vinculados al Perú y a América Latina.
Cada tema debe ser real y verificable. NO repitas ni hagas variantes cercanas de ninguno de estos títulos ya usados:
${(b.exclude || []).map((t) => str(t, 100)).join(' | ')}
Devuelve SOLO un JSON array. Cada elemento:
{"t": "título breve", "f": "código de disciplina", "n": 1|2|3 (básico, intermedio, avanzado), "q": "pregunta intrigante",
 "g": ["pregunta orientadora 1", "2", "3"], "k": ["5 a 7 conceptos clave"], "w": "título probable del artículo en Wikipedia en español"}`;

  return { system, topic, topicBatch, research, hint, explain, define, evaluate };
})();
