// Costruisce la webapp in public/ (quella che va su Firebase Hosting).
import { build } from 'esbuild';
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';

const out = 'public';
const versione = Date.now().toString(36);
rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

await build({
  entryPoints: ['src/app.js'],
  bundle: true,
  format: 'esm',
  minify: true,
  target: ['es2020', 'safari15'],
  outfile: `${out}/app.js`,
  define: { __BUILD__: JSON.stringify(versione) },
  logLevel: 'info',
});

for (const f of ['index.html', 'sw.js']) {
  writeFileSync(`${out}/${f}`, readFileSync(`src/${f}`, 'utf8').replaceAll('__BUILD__', versione));
}
for (const f of ['style.css', 'manifest.webmanifest', 'icons', 'font', '.well-known']) {
  cpSync(`src/${f}`, `${out}/${f}`, { recursive: true });
}
writeFileSync(`${out}/versione.json`, JSON.stringify({ v: versione }));
console.log(`Build ${versione} pronta in ${out}/`);
