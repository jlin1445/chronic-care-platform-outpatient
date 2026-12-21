import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunkSize = 0x8000;
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, offset + chunkSize),
    );
  }
  return btoa(binary);
}

function safeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '-');
}

/**
 * Browser: trigger a normal download.
 * Android/iOS Capacitor: write to cache and open the native share/save sheet.
 */
export async function saveOrShareBlob(
  blob: Blob,
  filename: string,
): Promise<void> {
  const safeName = safeFilename(filename);
  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = safeName;
    link.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
    return;
  }

  const result = await Filesystem.writeFile({
    path: `downloads/${safeName}`,
    data: await blobToBase64(blob),
    directory: Directory.Cache,
    recursive: true,
  });
  await Share.share({
    title: safeName,
    text: '顺心健康导出文件',
    url: result.uri,
    dialogTitle: '保存或分享文件',
  });
}
