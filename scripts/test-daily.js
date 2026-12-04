// Pruebas de las reglas del descubrimiento diario (public/js/daily.js) con un reloj simulado.
// Uso: npm run test:daily
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../public/js/', import.meta.url);
const banks = readdirSync(dir).filter((f) => /^topics-bank.*\.js$/.test(f)).sort((a, b) => a.length - b.length || a.localeCompare(b));
const H = 3_600_000, D = 24 * H;
let fails = 0;
const ok = (name, cond, extra = '') => { console.log(`${cond ? 'OK   ' : 'FALLA'} ${name}${extra ? ' — ' + extra : ''}`); if (!cond) fails++; };

// Crea un «navegador» nuevo: banco + almacenamiento en memoria + daily.js con reloj controlable
function browser(saved = null) {
  const ctx = vm.createContext({ console, Date, Math, Number, Set, Map, Object, Array, JSON, String, navigator: { onLine: true }, performance: { now: () => 0 } });
  ctx.window = ctx;
  for (const f of banks) vm.runInContext(readFileSync(new URL(f, dir), 'utf8'), ctx);
  let state = saved ? JSON.parse(saved) : { sessions: [], daily: null };
  ctx.MV.store = { get: () => state, setList: (k, v) => { state[k] = v; } };
  vm.runInContext(readFileSync(new URL('daily.js', dir), 'utf8'), ctx);
  const clock = { device: Date.parse('2026-03-10T09:00:00'), server: null, mono: 0 };
  ctx.MV.daily._setDeps({ now: () => clock.device, mono: () => clock.mono, serverTime: async () => clock.server });
  return { MV: ctx.MV, clock, dump: () => JSON.stringify(state), state: () => state };
}
const ids = (b) => b.MV.daily.calendar().map((x) => x.id);

// 1. Usuario nuevo
let b = browser(); b.MV.daily.init();
let t = b.MV.daily.today();
ok('Usuario nuevo: día 1 con un tema', t.n === 1 && Boolean(t.topic), `${t.topic?.t} (${t.topic?.m} min)`);
ok('El tema de hoy está disponible', b.MV.daily.stateOf(t.id) === 'today');
const future = b.MV.daily.order()[5];
ok('Un tema futuro está bloqueado', b.MV.daily.stateOf(future) === 'locked' && !b.MV.daily.canAccess(future));

// 2. Orden determinista: dos personas reciben la misma secuencia
const b2 = browser(); b2.MV.daily.init();
ok('Orden determinista entre usuarios', JSON.stringify(b.MV.daily.order()) === JSON.stringify(b2.MV.daily.order()));
const ord = b.MV.daily.order();
ok('Sin duplicados en el orden', new Set(ord).size === ord.length && ord.length === b.MV.BANK.length, `${ord.length} temas`);
const famSeq = ord.map((id) => id.slice(0, 3));
ok('Nunca dos días seguidos de la misma disciplina', famSeq.every((f, i) => i === 0 || f !== famSeq[i - 1]));
ok('Los primeros 19 días recorren las 19 disciplinas', new Set(famSeq.slice(0, 19)).size === 19);
const mins = new Set(ord.slice(0, 20).map((id) => b.MV.daily.byId(id).m));
ok('Las primeras semanas mezclan duraciones', mins.size >= 3, [...mins].join(', '));

// 3. Cambio de día (con hora verificada)
b.clock.server = b.clock.device; await b.MV.daily.verify();
b.clock.mono += D; b.clock.device += D; // pasa un día real
const changed = b.MV.daily.sync();
t = b.MV.daily.today();
ok('Al cambiar de día se desbloquea uno nuevo', changed && t.n === 2 && ids(b).length === 2);
ok('El tema de ayer queda como descubierto', b.MV.daily.stateOf(ids(b)[0]) === 'discovered');
const durBefore = t.topic.m;

// 4. Persistencia: cerrar y volver a abrir el navegador
let saved = b.dump();
b = browser(saved); b.clock.device = Date.parse('2026-03-11T20:00:00'); b.MV.daily.init();
ok('Tras reabrir se conserva el día y el tema', b.MV.daily.today().n === 2 && ids(b).length === 2 && b.MV.daily.today().topic.m === durBefore);

// 5. Estudiar un tema: queda como completado; se puede volver a estudiar
b.state().sessions.push({ id: 's1', title: b.MV.daily.today().topic.t, topicId: b.MV.daily.today().id, family: b.MV.daily.today().topic.f });
ok('Tema estudiado = completado y accesible', b.MV.daily.stateOf(b.MV.daily.today().id) === 'done' && b.MV.daily.canAccess(b.MV.daily.today().id));

// 6. Usuario que no entra varios días (con internet): se desbloquean todos los días perdidos
b.clock.server = Date.parse('2026-03-16T10:00:00'); b.clock.device = b.clock.server; b.clock.mono = 0;
await b.MV.daily.verify();
ok('Cinco días sin entrar: se desbloquean los días perdidos', b.MV.daily.today().n === 7 && ids(b).length === 7);
ok('Ningún tema repetido en el calendario', new Set(ids(b)).size === ids(b).length);

// 7. Reloj adelantado SIN internet: como máximo un día más que la última fecha verificada
saved = b.dump();
b = browser(saved); b.clock.device = Date.parse('2026-04-30T10:00:00'); b.clock.server = null;
b.MV.daily.init(); await b.MV.daily.verify();
ok('Reloj adelantado sin conexión: solo +1 día', b.MV.daily.today().n === 8, `día ${b.MV.daily.today().n}`);
ok('Sin conexión y en el tope, no hay cuenta regresiva falsa', b.MV.daily.msToNext() === null);

// 8. Reloj adelantado CON internet: manda la hora de Wikipedia
b = browser(saved); b.clock.device = Date.parse('2026-04-30T10:00:00'); b.clock.server = Date.parse('2026-03-16T12:00:00');
b.MV.daily.init(); await b.MV.daily.verify();
ok('Reloj adelantado con conexión: no desbloquea de más', b.MV.daily.today().n <= 8, `día ${b.MV.daily.today().n}`);

// 9. Reloj atrasado: nada se vuelve a bloquear
b = browser(saved); b.clock.device = Date.parse('2026-01-01T10:00:00'); b.clock.server = null;
b.MV.daily.init();
ok('Reloj atrasado: se conserva lo desbloqueado', b.MV.daily.today().n === 7 && ids(b).length === 7);

// 10. Zona horaria: la misma hora UTC puede caer en otro día local (límite documentado de ±1 día)
const utc = Date.parse('2026-03-16T23:30:00Z');
const k = b.MV.daily.keyOf(utc);
ok('Las claves de día usan la hora local del dispositivo', /^\d{4}-\d{2}-\d{2}$/.test(k), `${k} (zona ${Intl.DateTimeFormat().resolvedOptions().timeZone})`);

// 11. Datos existentes: fichas anteriores (sin id) se migran y no se repiten en el calendario
const oldTitle = b.MV.BANK.find((x) => x.id === ord[0]).t;
const legacy = JSON.stringify({ sessions: [{ id: 'old', title: oldTitle, family: ord[0].slice(0, 3) }], daily: null });
b = browser(legacy); b.MV.daily.init();
ok('Ficha antigua recibe su id', b.state().sessions[0].topicId === ord[0]);
ok('Un tema ya estudiado no se vuelve a asignar', b.MV.daily.today().id !== ord[0] && b.MV.daily.stateOf(ord[0]) === 'done');

// 12. Restaurar una copia de seguridad: se conserva el calendario y el día alcanzado
b = browser(saved); b.MV.daily.init();
const backup = b.dump();
const restored = browser(backup); restored.clock.device = Date.parse('2026-03-16T15:00:00'); restored.MV.daily.init();
ok('Copia restaurada conserva calendario', JSON.stringify(ids(restored)) === JSON.stringify(ids(b)));

// 13. Un año entero: sin duplicados y el banco se agota de forma ordenada
b = browser(); b.clock.server = Date.parse('2026-01-01T10:00:00'); b.clock.device = b.clock.server; b.MV.daily.init(); await b.MV.daily.verify();
b.clock.mono = 400 * D; b.MV.daily.sync();
const year = ids(b).filter(Boolean);
ok('400 días: sin temas repetidos', new Set(year).size === year.length, `${year.length} temas asignados`);
ok('Al agotarse el banco, los días siguientes no inventan temas', b.MV.daily.calendar().at(-1).id === null && b.MV.daily.remaining() === 0);

console.log(fails ? `\n${fails} prueba(s) fallaron.` : '\nTodas las pruebas pasaron.');
process.exit(fails ? 1 : 0);
