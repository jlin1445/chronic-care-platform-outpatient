import { copyFile, rm } from 'node:fs/promises';

await copyFile('dist-android/index.android.html', 'dist-android/index.html');
await rm('dist-android/index.android.html', { force: true });
