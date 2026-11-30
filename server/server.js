// MINDVERSE — servidor ligero (Node 18+, sin dependencias)
// Responsabilidades:
//  1. Servir el frontend estático (carpeta /public).
//  2. Actuar como proxy seguro hacia la API de Anthropic: la API key vive SOLO aquí,
//     en una variable de entorno, nunca en el navegador.
//  3. Exponer endpoints JSON pequeños y específicos: tema, investigación, pista,
//     explicación alternativa y evaluación de la explicación oral.

import http from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');

// Las instrucciones para la IA viven en public/js/prompts.js (las comparte la versión publicada como link)
const promptCtx = vm.createContext({});
promptCtx.window = promptCtx; // en el navegador, window es el objeto global
vm.runInContext(readFileSync(path.join(PUBLIC_DIR, 'js', 'prompts.js'), 'utf8'), promptCtx);
const P = promptCtx.MV.prompts;

// --- Carga mínima de .env (sin librerías) ---
const envFile = path.join(ROOT, '.env');
if (existsSync(envFile)) {
  for (const line of readFileSync(envFile, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/);
    if (m && !process.env[m[1]]) process.env[m[1]] = m[2].replace(/^["']|["']$/g, '');
  }
}

const PORT = Number(process.env.PORT || 3000);
const API_KEY = process.env.ANTHROPIC_API_KEY || '';
const MODEL = process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5';
// La versión de la herramienta de búsqueda web puede cambiar; se deja configurable.
const WEB_SEARCH_TOOL = process.env.ANTHROPIC_WEB_SEARCH_TOOL || 'web_search_20250305';
const WEB_SEARCH_ENABLED = process.env.WEB_SEARCH !== 'off';

const MIME = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8', '.json': 'application/json',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json',
};

// --- Límite de peticiones muy simple por IP (protege tu saldo de API) ---
const hits = new Map();
function rateLimited(ip, limit = 40, windowMs = 60_000) {
  const now = Date.now();
  const arr = (hits.get(ip) || []).filter((t) => now - t < windowMs);
  arr.push(now);
  hits.set(ip, arr);
  return arr.length > limit;
}

function send(res, status, body, headers = {}) {
  const isObj = typeof body === 'object' && !Buffer.isBuffer(body);
  res.writeHead(status, {
    'Content-Type': isObj ? 'application/json; charset=utf-8' : 'text/plain; charset=utf-8',
    'X-Content-Type-Options': 'nosniff',
    ...headers,
  });
  res.end(isObj ? JSON.stringify(body) : body);
}

async function readJson(req, maxBytes = 600_000) {
  let size = 0; const chunks = [];
  for await (const c of req) {
    size += c.length;
    if (size > maxBytes) throw Object.assign(new Error('Cuerpo demasiado grande'), { status: 413 });
    chunks.push(c);
  }
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'); }
  catch { throw Object.assign(new Error('JSON inválido'), { status: 400 }); }
}

// --- Llamada a la API de Anthropic ---
async function callClaude({ system, user, maxTokens = 1800, webSearch = false }) {
  if (!API_KEY) throw Object.assign(new Error('Falta ANTHROPIC_API_KEY en el servidor'), { status: 503 });
  const body = {
    model: MODEL,
    max_tokens: maxTokens,
    system,
    messages: [{ role: 'user', content: user }],
  };
  if (webSearch && WEB_SEARCH_ENABLED) {
    body.tools = [{ type: WEB_SEARCH_TOOL, name: 'web_search', max_uses: 5 }];
  }
  const r = await fetch('https://api.anthropic.com/v1/messages', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-api-key': API_KEY,
      'anthropic-version': '2023-06-01',
    },
    body: JSON.stringify(body),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = data?.error?.message || `Error ${r.status} de la API`;
    throw Object.assign(new Error(msg), { status: 502 });
  }
  // Texto final + fuentes reales devueltas por la herramienta de búsqueda
  let text = '';
  const sources = new Map();
  for (const block of data.content || []) {
    if (block.type === 'text') {
      text += block.text;
      for (const c of block.citations || []) {
        if (c.url) sources.set(c.url, { url: c.url, title: c.title || c.url });
      }
    }
    if (block.type === 'web_search_tool_result' && Array.isArray(block.content)) {
      for (const s of block.content) {
        if (s.url && !sources.has(s.url)) sources.set(s.url, { url: s.url, title: s.title || s.url, searched: true });
      }
    }
  }
  return { text, sources: [...sources.values()] };
}

// Extrae el primer objeto JSON del texto del modelo
function parseJson(text) {
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const raw = fenced ? fenced[1] : text;
  const start = raw.indexOf('{'); const end = raw.lastIndexOf('}');
  if (start === -1 || end === -1) throw Object.assign(new Error('La IA no devolvió JSON'), { status: 502 });
  return JSON.parse(raw.slice(start, end + 1));
}

const SYS_BASE = P.system;


// --- Endpoints ---
const routes = {
  'GET /api/health': async () => ({
    ok: true, ai: Boolean(API_KEY), model: API_KEY ? MODEL : null,
    webSearch: Boolean(API_KEY) && WEB_SEARCH_ENABLED,
  }),

  // Genera un tema dentro de la disciplina que elige el sistema de variedad del cliente
  'POST /api/topic': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.topic(b), maxTokens: 900 });
    return parseJson(text);
  },

  // Investigación con búsqueda web y fuentes reales
  'POST /api/topics-batch': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.topicBatch(b), maxTokens: 9000 });
    const raw = text.slice(text.indexOf('['), text.lastIndexOf(']') + 1);
    try { return { topics: JSON.parse(raw) }; }
    catch { throw Object.assign(new Error('La IA no devolvió una lista válida'), { status: 502 }); }
  },

  'POST /api/research': async (b) => {
    const withWeb = WEB_SEARCH_ENABLED;
    const { text, sources } = await callClaude({ system: SYS_BASE, user: P.research(b, withWeb), maxTokens: 2200, webSearch: withWeb });
    const out = parseJson(text);
    out.sources = sources.slice(0, 8);
    out.web = withWeb;
    return out;
  },

  'POST /api/hint': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.hint(b), maxTokens: 400 });
    return parseJson(text);
  },

  'POST /api/explain': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.explain(b), maxTokens: 700 });
    return parseJson(text);
  },

  'POST /api/define': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.define(b), maxTokens: 300 });
    return parseJson(text);
  },

  // Evaluación honesta de la explicación oral
  'POST /api/evaluate': async (b) => {
    const { text } = await callClaude({ system: SYS_BASE, user: P.evaluate(b), maxTokens: 2000 });
    return parseJson(text);
  },
};

// --- Estáticos ---
async function serveStatic(req, res) {
  const urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname);
  let file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  if (!file.startsWith(PUBLIC_DIR)) return send(res, 403, 'Prohibido');
  try {
    const s = await stat(file);
    if (s.isDirectory()) file = path.join(file, 'index.html');
    const data = await readFile(file);
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache',
    });
    res.end(data);
  } catch {
    send(res, 404, 'No encontrado');
  }
}

const server = http.createServer(async (req, res) => {
  const key = `${req.method} ${new URL(req.url, 'http://x').pathname}`;
  const handler = routes[key];
  if (!handler) return serveStatic(req, res);
  const ip = req.socket.remoteAddress || 'x';
  if (key !== 'GET /api/health' && rateLimited(ip)) return send(res, 429, { error: 'Demasiadas peticiones, espera un minuto.' });
  try {
    const body = req.method === 'POST' ? await readJson(req) : {};
    send(res, 200, await handler(body));
  } catch (e) {
    console.error(`[${key}]`, e.message);
    send(res, e.status || 500, { error: e.message || 'Error interno' });
  }
});

server.listen(PORT, () => {
  console.log(`MINDVERSE listo en http://localhost:${PORT}`);
  console.log(API_KEY ? `IA activa (${MODEL}, búsqueda web: ${WEB_SEARCH_ENABLED ? 'sí' : 'no'})` : 'Sin ANTHROPIC_API_KEY: la app funcionará en modo demo.');
});
