import { copyFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const out = join(process.cwd(), 'dist-mobile');
const source = join(out, 'index.mobile.html');
const target = join(out, 'index.html');
if (!existsSync(source)) {
  throw new Error('dist-mobile/index.mobile.html not found');
}
copyFileSync(source, target);
console.log('mobile index copied to dist-mobile/index.html');