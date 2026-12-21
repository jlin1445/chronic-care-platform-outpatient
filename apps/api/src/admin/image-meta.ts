export interface ImageMeta {
  width: number;
  height: number;
}

function pngSize(buffer: Buffer): ImageMeta | undefined {
  if (
    buffer.length < 24 ||
    buffer[0] !== 0x89 ||
    buffer[1] !== 0x50 ||
    buffer[2] !== 0x4e ||
    buffer[3] !== 0x47
  ) {
    return undefined;
  }
  return {
    width: buffer.readUInt32BE(16),
    height: buffer.readUInt32BE(20),
  };
}

function jpegSize(buffer: Buffer): ImageMeta | undefined {
  if (buffer.length < 4 || buffer[0] !== 0xff || buffer[1] !== 0xd8) {
    return undefined;
  }
  let offset = 2;
  while (offset + 9 < buffer.length) {
    if (buffer[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    const marker = buffer[offset + 1];
    const length = buffer.readUInt16BE(offset + 2);
    if (length < 2) return undefined;
    if (
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf)
    ) {
      return {
        height: buffer.readUInt16BE(offset + 5),
        width: buffer.readUInt16BE(offset + 7),
      };
    }
    offset += 2 + length;
  }
  return undefined;
}

function svgSize(buffer: Buffer): ImageMeta | undefined {
  const text = buffer.toString('utf8');
  const tag = /<svg\b[^>]*>/i.exec(text)?.[0] ?? '';
  const number = (value?: string) => {
    if (!value) return undefined;
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : undefined;
  };
  const widthAttr = number(/\bwidth=["']([^"']+)["']/i.exec(tag)?.[1]);
  const heightAttr = number(/\bheight=["']([^"']+)["']/i.exec(tag)?.[1]);
  if (widthAttr && heightAttr) {
    return { width: widthAttr, height: heightAttr };
  }
  const viewBox = /\bviewBox=["']([^"']+)["']/i.exec(tag)?.[1];
  if (viewBox) {
    const parts = viewBox
      .trim()
      .split(/[\s,]+/)
      .map((part) => Number.parseFloat(part));
    if (
      parts.length === 4 &&
      parts.every((part) => Number.isFinite(part)) &&
      parts[2] > 0 &&
      parts[3] > 0
    ) {
      return { width: parts[2], height: parts[3] };
    }
  }
  return undefined;
}

export function imageMeta(
  buffer: Buffer,
  mimeType: string,
): ImageMeta | undefined {
  if (mimeType === 'image/png') return pngSize(buffer);
  if (mimeType === 'image/jpeg') return jpegSize(buffer);
  if (mimeType === 'image/svg+xml') return svgSize(buffer);
  return undefined;
}
