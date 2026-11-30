// Revisa el banco de temas: cuenta por disciplina y detecta títulos repetidos o campos incompletos.
// Uso: npm run check:topics
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const dir = new URL('../public/js/', import.meta.url);
const ctx = vm.createContext({});
ctx.window = ctx;
const files = readdirSync(dir).filter((f) => /^topics-bank.*\.js$/.test(f)).sort((a, b) => a.length - b.length || a.localeCompare(b));
for (const f of files) vm.runInContext(readFileSync(new URL(f, dir), 'utf8'), ctx, { filename: f });

const { BANK, FAMILIES } = ctx.MV;
const norm = (s) => s.toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^a-z0-9 ]/g, '').trim();
const seen = new Map();
const problems = [];
const perFamily = {};
for (const t of BANK) {
  perFamily[t.f] = (perFamily[t.f] || 0) + 1;
  const key = norm(t.t);
  if (seen.has(key)) problems.push(`Repetido: «${t.t}» (también «${seen.get(key)}»)`);
  seen.set(key, t.t);
  if (!FAMILIES[t.f]) problems.push(`Disciplina desconocida "${t.f}" en «${t.t}»`);
  if (!t.q || !Array.isArray(t.g) || t.g.length !== 3) problems.push(`Pregunta u orientadoras incompletas en «${t.t}»`);
  if (!Array.isArray(t.k) || t.k.length < 4) problems.push(`Pocos conceptos clave en «${t.t}»`);
  if (![1, 2, 3].includes(t.n)) problems.push(`Nivel inválido en «${t.t}»`);
}
console.log(`Archivos: ${files.join(', ')}`);
console.log(`Total de temas: ${BANK.length}`);
for (const [f, info] of Object.entries(FAMILIES)) console.log(`  ${String(perFamily[f] || 0).padStart(3)}  ${info.name}`);
if (problems.length) { console.log(`\n${problems.length} problema(s):`); problems.forEach((p) => console.log(`  - ${p}`)); process.exit(1); }
console.log('\nSin problemas.');
