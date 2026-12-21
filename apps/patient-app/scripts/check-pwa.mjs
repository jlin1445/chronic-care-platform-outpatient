import fs from 'node:fs';
import path from 'node:path';

const dist = path.resolve(process.cwd(), 'dist');
const required = [
  'index.html',
  'manifest.webmanifest',
  'sw.js',
  'icons/icon-192.png',
  'icons/icon-512.png',
];

const errors = [];
for (const file of required) {
  if (!fs.existsSync(path.join(dist, file))) errors.push(`missing ${file}`);
}

if (!errors.length) {
  const manifest = JSON.parse(
    fs.readFileSync(path.join(dist, 'manifest.webmanifest'), 'utf8'),
  );
  if (manifest.display !== 'standalone') errors.push('manifest display must be standalone');
  if (!manifest.icons?.some((icon) => icon.sizes === '192x192')) {
    errors.push('manifest missing 192x192 icon');
  }
  if (!manifest.icons?.some((icon) => icon.sizes === '512x512')) {
    errors.push('manifest missing 512x512 icon');
  }
  const index = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
  if (!index.includes('manifest.webmanifest')) errors.push('index missing manifest link');
  const sw = fs.readFileSync(path.join(dist, 'sw.js'), 'utf8');
  if (!sw.includes('precacheAndRoute')) errors.push('sw missing precacheAndRoute');
}

if (errors.length) {
  console.error('PWA CHECK FAILED');
  for (const error of errors) console.error('-', error);
  process.exit(1);
}

console.log('PWA CHECK PASSED: manifest, icons, service worker, app-shell precache.');
