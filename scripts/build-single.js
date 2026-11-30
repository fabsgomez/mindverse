// Genera dist/mindverse.html: un único archivo autocontenido (modo demo) para compartir o previsualizar.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const pub = new URL('../public/', import.meta.url);
let html = readFileSync(new URL('index.html', pub), 'utf8');
html = html.replace(/<link rel="stylesheet" href="([^"]+)">/, (_, p) => `<style>\n${readFileSync(new URL(p, pub), 'utf8')}\n</style>`);
html = html.replace(/<script src="([^"]+)"><\/script>/g, (_, p) => `<script>\n${readFileSync(new URL(p, pub), 'utf8').replace(/<\/script/gi, '<\\/script')}\n</script>`);
mkdirSync(new URL('../dist/', import.meta.url), { recursive: true });
writeFileSync(new URL('../dist/mindverse.html', import.meta.url), html);
console.log('dist/mindverse.html generado');
