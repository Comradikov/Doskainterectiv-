import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';

await mkdir('dist/pdf-support', { recursive: true });
for (const dir of ['cmaps', 'iccs', 'standard_fonts', 'wasm']) {
  await cp('node_modules/pdfjs-dist/' + dir, 'dist/pdf-support/' + dir, { recursive: true });
}
const files = (await readdir('dist', { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && entry.name !== 'sw.js' && !entry.name.endsWith('.map'))
  .map((entry) => entry.parentPath.replace(/^dist/, '') + '/' + entry.name)
  .sort();
const digest = createHash('sha256');
for (const file of files) digest.update(await readFile('dist' + file));
const template = await readFile('scripts/sw.template.js', 'utf8');
const cache = 'doska-shell-' + digest.update(template).digest('hex').slice(0, 14);
await writeFile(
  'dist/sw.js',
  template
    .replace('__CACHE__', JSON.stringify(cache))
    .replace('__PRECACHE__', JSON.stringify(files.map((file) => (file === '/index.html' ? '/' : file)))),
);
