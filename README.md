# MINDVERSE — Tu gimnasio intelectual

Un tema aleatorio de cualquier disciplina → 10 minutos de investigación guiada → 3 minutos explicándolo en voz alta → evaluación honesta → ficha guardada en tu biblioteca.

## Cómo ejecutarlo

Requisito: Node.js 18 o superior (no hay que instalar dependencias).

```bash
cd mindverse
npm start            # abre http://localhost:3000
```

También puedes abrir `public/index.html` con doble clic, sin servidor: funciona en modo demo.

Sin configurar nada funciona en **modo demo**. Para activar la IA:

```bash
cp .env.example .env   # en Windows: copy .env.example .env
# edita .env y pega tu ANTHROPIC_API_KEY
npm start
```

Abre la app en **Chrome, Edge o Safari** (Firefox no tiene reconocimiento de voz). El micrófono solo funciona en `localhost` o en un sitio con `https`.

## Arquitectura

```
Navegador (public/)                         Servidor (server/server.js)          Servicios externos
────────────────────                         ────────────────────────────         ──────────────────
app.js        → interfaz y flujo             /api/health                           
services.js   → decide IA o demo  ──fetch──▶ /api/topic     ──API key──▶  Anthropic API
variety.js    → sistema de variedad          /api/research  (env var)      (+ búsqueda web con fuentes)
speech.js     → Web Speech API               /api/hint
evaluator.js  → evaluación heurística        /api/explain
store.js      → localStorage                 /api/evaluate
topics-bank.js→ 114 temas, 19 disciplinas
        └──────────── fetch directo (sin clave) ─────────────────────────▶  Wikipedia (API pública)
```

- **La API key nunca llega al navegador.** Vive en `.env` y solo la usa el servidor.
- El servidor no tiene dependencias, sirve los archivos estáticos y limita peticiones por IP.

## Qué hace cada modo

| Función | Modo demo (sin clave) | Con IA |
|---|---|---|
| Temas | Banco de 304 temas que nunca se repiten + 10 % de artículos aleatorios de Wikipedia («serendipia») | Igual que el demo por defecto (no gasta uso). Al agotarse, una consulta agrega ~38 temas nuevos sin repetir. Opcional: generar cada tema con IA |
| Investigación | Búsqueda y resúmenes de Wikipedia + enlaces a Google Académico, SciELO, Britannica, PubMed, arXiv, SEP, SSRN | Respuesta con búsqueda web, separa hechos de hipótesis y lista las fuentes reales consultadas |
| Pista | Señala conceptos clave que aún no están en tus notas | Pista contextual graduada (3 niveles) |
| Explicar de otra manera | Muestra la definición de Wikipedia | Analogía en el estilo elegido + dónde falla la analogía |
| Evaluación | Heurística: cobertura de conceptos, conectores lógicos, ejemplos, muletillas, ritmo. **No verifica precisión** y lo dice | Evaluación completa en 5 criterios, errores, omisiones y explicación complementaria |

## Sistema de variedad

1. 19 familias de disciplinas con peso propio.
2. Las disciplinas de tus últimas 4 sesiones casi no pueden salir (peso ×0,02 la última).
3. Las que nunca exploraste o hace días que no ves pesan más.
4. Nunca se repite un tema ya mostrado: los títulos vistos quedan en un historial.
5. Cuando se acaban, con IA se agrega un lote de ~38 temas nuevos en una sola consulta; los temas usados se borran y solo queda su título.
6. «Explorar otro tema» en el inicio te lleva a una disciplina que aún no exploraste.

## Limitaciones conocidas

- **Reconocimiento de voz:** depende del navegador. En Chrome el audio se procesa en servidores de Google. Puede confundir palabras técnicas.
- **Recordatorio diario:** la notificación del navegador solo funciona con la app abierta. Para un aviso fiable usa el botón «Añadir a mi calendario (.ics)».
- **Datos:** se guardan solo en tu navegador (localStorage). Usa «Exportar copia» en Ajustes.
- **Modelo y herramienta de búsqueda:** `ANTHROPIC_MODEL` y `ANTHROPIC_WEB_SEARCH_TOOL` son configurables; verifica los valores vigentes en docs.claude.com. Si tu cuenta no tiene búsqueda web, pon `WEB_SEARCH=off`.
- **Costo:** cada sesión con IA hace entre 3 y 8 llamadas a la API (tema, búsquedas, evaluación).

## Versión para compartir por link (claude.ai)

`npm run build:single` genera `dist/mindverse.html`. Publicado como página en claude.ai, la app detecta el entorno (`window.claude`) y cambia de motor:

- **IA:** usa la capacidad `sample`, es decir, la cuenta de Claude de quien abre el link (se le pide permiso la primera vez). No necesita tu API key ni te cuesta a ti.
- **Voz:** usa la capacidad `dictation` (Chrome o app de escritorio de Claude; no disponible para cuentas fuera de la organización de quien publica). Si no está, se escribe la explicación.
- **Sin acceso a internet:** no hay Wikipedia ni búsqueda web. La investigación con IA responde con lo que sabe y dice dónde verificarlo.
- **Descargas:** solo la copia `.json` de tus datos; el `.ics` no está permitido ahí.

## Publicarlo en internet (opcional)

Cualquier servicio que ejecute Node sirve (Render, Railway, Fly.io). Configura `ANTHROPIC_API_KEY` como variable de entorno del servicio, nunca en el código.

`npm run build:single` genera `dist/mindverse.html`, una versión de un solo archivo que funciona en modo demo.
