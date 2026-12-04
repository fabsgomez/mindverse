// Contenido local del universo: introducción, ícono, posición en el mapa y disciplinas vecinas
// de cada una de las 19 familias, más las rutas intelectuales. Todo es fijo y no usa IA.
window.MV = window.MV || {};

MV.UNIVERSE = (() => {
  // Introducciones breves y generales (sin datos dudosos)
  const intro = {
    fis: 'Estudia la materia, la energía, el espacio y el tiempo, desde las partículas subatómicas hasta las galaxias. Sus leyes se expresan con matemáticas y se ponen a prueba con experimentos y observaciones.',
    qui: 'Estudia de qué están hechas las sustancias y cómo se transforman. Explica desde la cocina y las baterías hasta los fármacos y los materiales nuevos.',
    bio: 'Estudia los seres vivos: cómo funcionan, cómo se heredan sus rasgos y cómo evolucionan. La genética explica la información que pasa de una generación a otra.',
    mat: 'Estudia estructuras, cantidades, formas y razonamientos rigurosos. La lógica define qué cuenta como una demostración válida.',
    est: 'Enseña a sacar conclusiones de datos incompletos y a medir la incertidumbre. Sirve para distinguir un patrón real de una coincidencia.',
    his: 'Reconstruye el pasado humano a partir de documentos, objetos y restos materiales. La arqueología recupera lo que no quedó escrito.',
    geo: 'Estudia la superficie de la Tierra y cómo se reparten en ella el clima, los ecosistemas y las personas. Une ciencias naturales y sociales.',
    fil: 'Examina las preguntas de fondo: qué podemos conocer, qué está bien y qué es real. Su herramienta principal es el argumento.',
    psi: 'Estudia la mente y la conducta; la neurociencia, el cerebro que las hace posibles. Explica cómo percibimos, recordamos y decidimos.',
    soc: 'Estudian cómo se organizan las sociedades y cómo las culturas dan sentido al mundo. Observan normas, instituciones y costumbres.',
    eco: 'Estudia cómo personas, empresas y países deciden usar recursos escasos. Las finanzas se ocupan del dinero, el riesgo y el tiempo.',
    neg: 'Estudia cómo se crean, financian y hacen crecer las organizaciones. Combina estrategia, marketing y operaciones.',
    der: 'Estudian las normas que rigen una sociedad y cómo se distribuye y controla el poder. Preguntan qué hace legítima a una autoridad.',
    tec: 'Estudia cómo las máquinas procesan información y cómo se diseñan sistemas que aprenden. Sus avances cambian el trabajo y la vida diaria.',
    med: 'Estudia cómo prevenir, diagnosticar y tratar enfermedades. Se apoya en la biología y en ensayos que comparan tratamientos.',
    arq: 'Diseñan y construyen objetos, edificios y sistemas que deben funcionar y resistir. Mezclan física, materiales y necesidades humanas.',
    lit: 'Estudian cómo las obras de palabra, imagen y forma crean sentido y emoción. Cada época inventa sus propias maneras de contar y de ver.',
    mus: 'Estudia cómo el sonido se organiza en ritmo, melodía y armonía. Tiene bases físicas y matemáticas, y raíces culturales profundas.',
    lin: 'Estudia cómo funcionan las lenguas y cómo cambian con el tiempo. La etimología rastrea la historia de cada palabra.',
  };

  // Íconos de línea (24×24) para cada disciplina
  const glyph = {
    fis: '<circle cx="12" cy="12" r="1.6"/><ellipse cx="12" cy="12" rx="10" ry="4"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(60 12 12)"/><ellipse cx="12" cy="12" rx="10" ry="4" transform="rotate(120 12 12)"/>',
    qui: '<path d="M9 3h6M10 3v6l-5 9a2 2 0 0 0 1.7 3h10.6a2 2 0 0 0 1.7-3l-5-9V3"/><path d="M7.5 15h9"/>',
    bio: '<path d="M7 3c0 6 10 6 10 12 0 3-2 5-3 6M17 3c0 6-10 6-10 12 0 3 2 5 3 6"/><path d="M8.5 7h7M8.5 17h7"/>',
    mat: '<path d="M18 4H6l6 8-6 8h12"/>',
    est: '<path d="M2 20h20"/><path d="M3 19c4 0 5-14 9-14s5 14 9 14"/>',
    his: '<path d="M3 21h18M5 18h14M6 18V9M10 18V9M14 18V9M18 18V9M3 9l9-5 9 5z"/>',
    geo: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>',
    fil: '<circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17v.5"/>',
    psi: '<path d="M12 5.5a3 3 0 0 0-5.5-1A3 3 0 0 0 4 8.5a3 3 0 0 0 .5 5A3 3 0 0 0 8 18a3 3 0 0 0 4 1.5zM12 5.5a3 3 0 0 1 5.5-1A3 3 0 0 1 20 8.5a3 3 0 0 1-.5 5A3 3 0 0 1 16 18a3 3 0 0 1-4 1.5z"/>',
    soc: '<circle cx="9" cy="8" r="3"/><circle cx="17" cy="9" r="2.5"/><path d="M3 20a6 6 0 0 1 12 0M15 20a4.5 4.5 0 0 1 6-4"/>',
    eco: '<circle cx="12" cy="12" r="9"/><path d="M15 9.5c-.4-1-1.6-1.8-3-1.8-1.7 0-3 .9-3 2.1s1.3 1.7 3 2c1.7.3 3 .9 3 2.1s-1.3 2.1-3 2.1c-1.4 0-2.6-.8-3-1.8M12 6v1.7M12 16.3V18"/>',
    neg: '<path d="M3 17l6-6 4 4 8-8M15 7h6v6"/>',
    der: '<path d="M12 3v18M7 21h10M4 7h16M6 7l-3 7a3 3 0 0 0 6 0zM18 7l-3 7a3 3 0 0 0 6 0z"/>',
    tec: '<rect x="6" y="6" width="12" height="12" rx="2"/><path d="M9 2v4M15 2v4M9 18v4M15 18v4M2 9h4M2 15h4M18 9h4M18 15h4"/>',
    med: '<path d="M3 12h4l2-5 4 10 2-5h6"/>',
    arq: '<path d="M3 21h18M5 21V9l7-6 7 6v12M9 21v-6h6v6"/>',
    lit: '<path d="M20 4C12 4 6 10 5 20M20 4c0 6-4 11-10 12M9 12l3 1"/>',
    mus: '<path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/>',
    lin: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9h8M8 12h5"/>',
    ser: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>',
  };

  // Posición de cada disciplina en el mapa del universo (lienzo de 1000 × 720)
  const pos = {
    tec: [250, 110], mat: [480, 70], est: [710, 120], arq: [880, 210],
    fis: [110, 250], fil: [480, 250], mus: [870, 380],
    geo: [270, 380], psi: [470, 430], der: [660, 330], lit: [720, 500],
    qui: [100, 500], his: [880, 560], lin: [580, 610],
    bio: [230, 620], med: [380, 640], soc: [800, 680], eco: [560, 470], neg: [690, 690],
  };

  // Disciplinas vecinas: relaciones temáticas generales, definidas a mano en Mindverse
  const pairs = 'fis-qui fis-mat fis-geo fis-tec fis-fil fis-mus qui-bio qui-med qui-arq bio-med bio-psi bio-geo mat-est mat-tec mat-fil mat-mus mat-arq est-eco est-med est-tec est-soc his-soc his-geo his-lit his-der his-arq his-lin geo-eco fil-psi fil-der fil-lit fil-tec psi-med psi-eco psi-soc psi-neg psi-lin psi-mus soc-eco soc-der soc-lin eco-neg eco-der neg-tec neg-arq tec-lin lit-lin lit-mus lit-arq'
    .split(' ').map((p) => p.split('-'));
  const neighbors = {};
  for (const [a, b] of pairs) { (neighbors[a] = neighbors[a] || []).push(b); (neighbors[b] = neighbors[b] || []).push(a); }

  // Rutas intelectuales: 5 temas reales del banco, en un orden que va construyendo la idea
  const routes = [
    { id: 'pensar', name: 'Entender cómo pensamos', goal: 'Al terminar podrás explicar por qué una mente sana se equivoca de forma predecible y cómo cambia con la experiencia.',
      desc: 'Del atajo mental a la decisión: cómo el cerebro procesa, recuerda y se equivoca.',
      steps: ['Sistema 1 y sistema 2', 'El sesgo de anclaje', 'La memoria de trabajo', 'El efecto dotación', 'La neuroplasticidad'] },
    { id: 'azar', name: 'Azar, datos y decisiones', goal: 'Al terminar podrás detectar cuándo un dato o una probabilidad engaña a la intuición.',
      desc: 'Por qué la intuición falla con las probabilidades y cómo corregirla.',
      steps: ['El problema de Monty Hall', 'El teorema de Bayes', 'La paradoja de Simpson', 'La regresión a la media', 'El sesgo de supervivencia'] },
    { id: 'peru', name: 'Perú, de Caral al quechua', goal: 'Al terminar podrás contar cómo la geografía andina y costeña moldeó ciencia, economía y lengua.',
      desc: 'Ciencia, sociedad y lengua en los Andes y la costa peruana.',
      steps: ['Caral, la ciudad más antigua de América', 'Los quipus incas', 'El ayni y la reciprocidad andina', 'La corriente de Humboldt', 'El quechua como lengua aglutinante'] },
    { id: 'saber', name: 'Cómo sabemos lo que sabemos', goal: 'Al terminar podrás distinguir una hipótesis, una teoría puesta a prueba y una simple correlación.',
      desc: 'Qué separa una creencia de un conocimiento comprobado.',
      steps: ['El problema de la inducción', 'La falsabilidad de Popper', 'Los paradigmas de Kuhn', 'El ensayo clínico aleatorizado', 'Correlación no implica causalidad'] },
    { id: 'cosmos', name: 'Del átomo al cosmos', goal: 'Al terminar podrás explicar por qué la física de lo muy pequeño y de lo muy grande desafía el sentido común.',
      desc: 'Lo más pequeño y lo más grande obedecen a leyes extrañas.',
      steps: ['El principio de incertidumbre', 'El experimento de la doble rendija', 'La entropía y la flecha del tiempo', 'La materia oscura', 'La radiación de fondo de microondas'] },
    { id: 'maquinas', name: 'Máquinas que aprenden', goal: 'Al terminar podrás explicar qué hace realmente un sistema de IA y dónde suele fallar.',
      desc: 'Qué hay detrás de la inteligencia artificial y dónde se equivoca.',
      steps: ['El test de Turing', 'Cómo aprende una red neuronal', 'Los transformers y la atención', 'Las alucinaciones de los modelos de lenguaje', 'El sesgo algorítmico'] },
    { id: 'cooperar', name: 'Cooperar o competir', goal: 'Al terminar podrás explicar por qué la cooperación es difícil y qué reglas la hacen posible.',
      desc: 'Por qué a veces lo mejor para cada uno es lo peor para todos.',
      steps: ['El dilema del prisionero', 'La tragedia de los comunes', 'Los bienes públicos', 'El contrato social', 'Los efectos de red'] },
    { id: 'vida', name: 'La vida que evoluciona', goal: 'Al terminar podrás explicar cómo se hereda y cambia la información de los seres vivos.',
      desc: 'De Darwin a la edición genética.',
      steps: ['La selección natural de Darwin y Wallace', 'Las leyes de Mendel', 'El gen egoísta', 'La epigenética', 'CRISPR-Cas9'] },
    { id: 'consumo', name: 'De la mente al mercado', goal: 'Al terminar podrás explicar cómo las necesidades y los sesgos de las personas se convierten en decisiones de compra y estrategias de marketing.',
      desc: 'Psicología → economía conductual → marketing → comportamiento del consumidor.',
      steps: ['La pirámide de Maslow', 'El efecto dotación', 'El efecto señuelo', 'Las 4P del marketing', 'Jobs to be done'] },
    { id: 'digital', name: 'Máquinas, automatización y empresas', goal: 'Al terminar podrás explicar cómo el avance de la computación y la automatización cambia la forma de producir y de competir.',
      desc: 'Tecnología → aprendizaje automático → automatización → transformación digital.',
      steps: ['La ley de Moore', 'El aprendizaje por refuerzo', 'El sistema de producción Toyota', 'Las plataformas de dos lados', 'La caída de Kodak'] },
    { id: 'rigor', name: 'Pensar con rigor', goal: 'Al terminar podrás reconocer un buen argumento, sus límites lógicos y los errores frecuentes al razonar.',
      desc: 'Filosofía → lógica → pensamiento crítico → argumentación.',
      steps: ['La navaja de Ockham', 'La paradoja del mentiroso', 'La demostración por inducción', 'El efecto Dunning-Kruger', 'La paradoja de la tolerancia'] },
  ];

  // Nivel de exploración según las fichas guardadas en la disciplina
  function level(count) {
    if (!count) return { name: 'Sin explorar', n: 0 };
    if (count < 3) return { name: 'Primeros pasos', n: 1 };
    if (count < 6) return { name: 'Exploradora', n: 2 };
    return { name: 'Territorio conocido', n: 3 };
  }

  // Moldes para construir una analogía propia (no son explicaciones inventadas)
  const analogyFrames = {
    cotidiana: (c) => [`Piensa en un objeto o situación de tu casa que funcione de forma parecida a «${c}».`, `Completa: «${c} es como ___ porque los dos ___».`, 'Después escribe en qué se diferencian: ahí es donde la analogía deja de funcionar.'],
    nino: (c) => ['Empieza con «Imagina que…» y usa solo palabras que un niño de 12 años conoce.', `Explica qué hace «${c}» antes de decir qué es.`, 'Termina con una pregunta que el niño podría hacerte, y respóndela.'],
    negocios: (c) => [`¿Dónde aparecería «${c}» en una empresa, un mercado o una bodega del barrio?`, '¿Quién gana y quién pierde por su causa?', '¿Qué decisión tomarías distinta si lo entendieras bien?'],
    rigor: (c) => [`1. Escribe la definición precisa de «${c}» (abajo tienes una fuente pública).`, '2. ¿Bajo qué condiciones se cumple? ¿Cuándo no?', '3. Busca un caso límite o un contraejemplo y explica por qué lo es.'],
  };

  return { intro, glyph, pos, neighbors, routes, level, analogyFrames };
})();
