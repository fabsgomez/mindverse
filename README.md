# MINDVERSE — Tu mente tiene un universo por descubrir

Un tema de cualquiera de 19 disciplinas → investigación guiada (5, 10, 15 o 20 min) → una breve reflexión → explicación con tu voz (grabada), por escrito o dictada → evaluación honesta → ficha en tu biblioteca, conectada con lo que ya aprendiste.

**Publicado en:** https://fabsgomez.github.io/mindverse/

## Sin IA y sin costo

Mindverse no usa inteligencia artificial, claves de API ni servidor propio. Todo corre en el navegador de cada persona:

- Las fichas, el glosario y los ajustes se guardan en `localStorage`; las grabaciones de audio, en IndexedDB. Nada sale del navegador.
- Las únicas conexiones externas son a la API pública de **Wikipedia en español** (introducciones, búsquedas y definiciones) y a los buscadores académicos que la persona decide abrir (Google Académico, SciELO, PubMed, arXiv, Stanford Encyclopedia of Philosophy, SSRN).
- La transcripción por voz usa el reconocimiento del propio navegador. En Chrome y Edge ese servicio procesa el audio en servidores de Google o Microsoft; la app lo avisa. La grabación (MediaRecorder) nunca se envía.
- Sin conexión, la versión publicada sigue funcionando gracias a un service worker: banco de temas, notas, biblioteca, mapa y evaluación local.

## Cómo verlo en tu computadora

- Doble clic en `public/index.html` (funciona sin servidor).
- O bien `npm start` y abre http://localhost:3000 (Node 18+, sin dependencias). Este servidor solo sirve archivos.

Usa Chrome, Edge o Safari para el micrófono y el dictado (Firefox no tiene reconocimiento de voz, pero sí puede grabar y escribir).

## Estructura

```
public/
  index.html            todas las pantallas
  css/styles.css        sistema visual «Universo» (tema oscuro y claro)
  css/fonts.css, fonts/ Inter, Newsreader y Unbounded incluidas (licencia OFL)
  sw.js                 caché para usar la app sin conexión
  js/
    topics-bank*.js     19 disciplinas y 304 temas
    universe.js         introducciones, íconos, disciplinas vecinas y rutas intelectuales
    store.js            fichas, glosario y ajustes (localStorage)
    audio-db.js         grabaciones (IndexedDB)
    variety.js          elige disciplina y tema sin repetir
    evaluator.js        evaluación heurística local (declara lo que no puede verificar)
    services.js         Wikipedia, pistas, moldes de analogías y enlaces académicos
    speech.js           transcripción (Web Speech API)
    recorder.js         grabación con pausa, reanudación y reproducción
    ui.js               utilidades de interfaz
    knowledge.js        conexiones entre fichas (con motivo), sugerencias rotuladas, logros, rutas y estadísticas
    viz.js              esfera, universo de disciplinas, constelación de cada disciplina, mapa del conocimiento y gráficos
    session.js          flujo de la sesión
    views.js            inicio, explorar, biblioteca, mapa, glosario, progreso y ajustes
    app.js              navegación, tema y arranque
server/server.js        servidor local mínimo (solo archivos)
scripts/check-topics.js revisa el banco de temas y las rutas
```

## Comandos

- `npm run check:topics` — cuenta temas por disciplina, detecta repetidos y comprueba que las rutas usen temas del banco.
- `npm run build:single` — genera `dist/mindverse.html`, un solo archivo para usar sin servidor.

## Publicación

Cada push a `main` publica `public/` en GitHub Pages con `.github/workflows/pages.yml`, que además agrega `?v=<commit>` a los CSS y JS para evitar versiones viejas en caché.
