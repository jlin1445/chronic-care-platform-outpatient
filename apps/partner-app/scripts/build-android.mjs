import { copyFile, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const out = resolve(root, 'dist-android');

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });

let html = await readFile(resolve(root, 'mobile/index.html'), 'utf8');
html = html.replaceAll('../', './');
html = html.replace(/\s*<link rel="manifest"[^>]*>/i, '');
html = html.replace(
  /\s*<script>\s*if \('serviceWorker'[\s\S]*?<\/script>/i,
  '',
);
html = html.replace(
  /<script src="\.\/app\.js[^"]*"><\/script>/i,
  '<script src="./capacitor.js"></script>\n    <script src="./native.js"></script>\n    <script src="./app.js?v=20261119"></script>',
);
await writeFile(resolve(out, 'index.html'), html, 'utf8');

for (const file of ['app.js', 'styles.css', 'brand-logo.png', 'native.js', 'wechat-login.html', 'wechat-login.js']) {
  await copyFile(resolve(root, file), resolve(out, file));
}
await copyFile(
  resolve(root, 'node_modules/@capacitor/core/dist/capacitor.js'),
  resolve(out, 'capacitor.js'),
);

console.log(`partner Android web assets: ${out}`);
