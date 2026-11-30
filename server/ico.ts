import zlib from 'zlib';

export interface IconStyleOptions {
  letter?: string;
  backgroundHex?: string;
  accentHex?: string;
  foregroundHex?: string;
  shape?: 'rounded' | 'square';
}

function parseHexColor(hex: string, fallback: [number, number, number]): [number, number, number] {
  const cleaned = (hex || '').replace('#', '').trim();
  if (/^[0-9a-fA-F]{6}$/.test(cleaned)) {
    return [
      parseInt(cleaned.slice(0, 2), 16),
      parseInt(cleaned.slice(2, 4), 16),
      parseInt(cleaned.slice(4, 6), 16),
    ];
  }
  return fallback;
}

// 5x7 crisp bitmap font for capital letters and digits A-Z, 0-9
const GLYPHS: Record<string, string[]> = {
  A: ['01110', '10001', '10001', '11111', '10001', '10001', '10001'],
  B: ['11110', '10001', '10001', '11110', '10001', '10001', '11110'],
  C: ['01111', '10000', '10000', '10000', '10000', '10000', '01111'],
  D: ['11110', '10001', '10001', '10001', '10001', '10001', '11110'],
  E: ['11111', '10000', '10000', '11110', '10000', '10000', '11111'],
  F: ['11111', '10000', '10000', '11110', '10000', '10000', '10000'],
  G: ['01111', '10000', '10000', '10111', '10001', '10001', '01111'],
  H: ['10001', '10001', '10001', '11111', '10001', '10001', '10001'],
  I: ['01110', '00100', '00100', '00100', '00100', '00100', '01110'],
  J: ['00111', '00010', '00010', '00010', '10010', '10010', '01100'],
  K: ['10001', '10010', '10100', '11000', '10100', '10010', '10001'],
  L: ['10000', '10000', '10000', '10000', '10000', '10000', '11111'],
  M: ['10001', '11011', '10101', '10101', '10001', '10001', '10001'],
  N: ['10001', '11001', '10101', '10011', '10001', '10001', '10001'],
  O: ['01110', '10001', '10001', '10001', '10001', '10001', '01110'],
  P: ['11110', '10001', '10001', '11110', '10000', '10000', '10000'],
  Q: ['01110', '10001', '10001', '10001', '10101', '10010', '01101'],
  R: ['11110', '10001', '10001', '11110', '10100', '10010', '10001'],
  S: ['01111', '10000', '10000', '01110', '00001', '00001', '11110'],
  T: ['11111', '00100', '00100', '00100', '00100', '00100', '00100'],
  U: ['10001', '10001', '10001', '10001', '10001', '10001', '01110'],
  V: ['10001', '10001', '10001', '10001', '10001', '01010', '00100'],
  W: ['10001', '10001', '10001', '10101', '10101', '11011', '10001'],
  X: ['10001', '10001', '01010', '00100', '01010', '10001', '10001'],
  Y: ['10001', '10001', '01010', '00100', '00100', '00100', '00100'],
  Z: ['11111', '00001', '00010', '00100', '01000', '10000', '11111'],
  '0': ['01110', '10011', '10101', '10101', '11001', '10001', '01110'],
  '1': ['00100', '01100', '00100', '00100', '00100', '00100', '01110'],
  '2': ['01110', '10001', '00001', '00110', '01000', '10000', '11111'],
  '3': ['11110', '00001', '00001', '01110', '00001', '00001', '11110'],
  '4': ['00010', '00110', '01010', '10010', '11111', '00010', '00010'],
  '5': ['11111', '10000', '11110', '00001', '00001', '10001', '01110'],
  '6': ['01110', '10000', '11110', '10001', '10001', '10001', '01110'],
  '7': ['11111', '00001', '00010', '00100', '01000', '01000', '01000'],
  '8': ['01110', '10001', '10001', '01110', '10001', '10001', '01110'],
  '9': ['01110', '10001', '10001', '01111', '00001', '00001', '01110'],
};

function renderIconRGBA(size: number, options: IconStyleOptions = {}): Buffer {
  const bg = parseHexColor(options.backgroundHex || '#0F172A', [15, 23, 42]);
  const accent = parseHexColor(options.accentHex || '#2563EB', [37, 99, 235]);
  const fg = parseHexColor(options.foregroundHex || '#FFFFFF', [255, 255, 255]);
  const letter = (options.letter || 'M').trim().toUpperCase().slice(0, 1) || 'M';
  const glyph = GLYPHS[letter] || GLYPHS.M;
  const rounded = options.shape !== 'square';

  const rgba = Buffer.alloc(size * size * 4);
  const radius = rounded ? size * 0.22 : size * 0.08;
  const pad = size * 0.04;
  const innerMin = pad + radius;
  const innerMax = size - pad - radius;

  // Glyph placement box centered inside icon
  const glyphW = size * 0.48;
  const glyphH = size * 0.56;
  const glyphX0 = (size - glyphW) / 2;
  const glyphY0 = (size - glyphH) / 2;

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;

      // Signed distance to rounded rectangle for clean anti-aliased edges
      const cx = Math.max(innerMin, Math.min(innerMax, x + 0.5));
      const cy = Math.max(innerMin, Math.min(innerMax, y + 0.5));
      const dx = x + 0.5 - cx;
      const dy = y + 0.5 - cy;
      const dist = Math.hypot(dx, dy) - radius;

      if (dist > 0.75) {
        rgba[idx] = 0;
        rgba[idx + 1] = 0;
        rgba[idx + 2] = 0;
        rgba[idx + 3] = 0;
        continue;
      }

      const edgeAlpha = dist < -0.75 ? 1 : Math.max(0, Math.min(1, 0.5 - dist / 1.5));

      // Subtle diagonal architectural gradient from bg to accent
      const t = Math.max(0, Math.min(1, (x / size) * 0.55 + (y / size) * 0.45));
      let r = Math.round(bg[0] * (1 - t * 0.55) + accent[0] * (t * 0.55));
      let g = Math.round(bg[1] * (1 - t * 0.55) + accent[1] * (t * 0.55));
      let b = Math.round(bg[2] * (1 - t * 0.55) + accent[2] * (t * 0.55));

      // Subtle top inner highlight line
      if (dist > -size * 0.045 && dist <= -size * 0.015) {
        r = Math.min(255, r + 28);
        g = Math.min(255, g + 34);
        b = Math.min(255, b + 44);
      }

      // Crisp geometric lettermark
      if (x >= glyphX0 && x < glyphX0 + glyphW && y >= glyphY0 && y < glyphY0 + glyphH) {
        const gx = Math.floor(((x - glyphX0) / glyphW) * 5);
        const gy = Math.floor(((y - glyphY0) / glyphH) * 7);
        if (glyph[gy] && glyph[gy][gx] === '1') {
          r = fg[0];
          g = fg[1];
          b = fg[2];
        }
      }

      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = Math.round(edgeAlpha * 255);
    }
  }

  return rgba;
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(buf: Buffer): number {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type: string, data: Buffer): Buffer {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcInput = Buffer.concat([typeBuf, data]);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(crcInput), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}

export function encodeRGBAtoPNG(size: number, rgba: Buffer): Buffer {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = size * 4 + 1;
  const raw = Buffer.alloc(stride * size);
  for (let y = 0; y < size; y++) {
    raw[y * stride] = 0; // filter none
    rgba.copy(raw, y * stride + 1, y * size * 4, (y + 1) * size * 4);
  }
  const compressed = zlib.deflateSync(raw, { level: 9 });

  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', compressed),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

function encodeRGBAtoDIB(size: number, rgba: Buffer): Buffer {
  const header = Buffer.alloc(40);
  const xorSize = size * size * 4;
  const andRowBytes = Math.ceil(size / 32) * 4;
  const andSize = andRowBytes * size;

  header.writeUInt32LE(40, 0); // biSize
  header.writeInt32LE(size, 4); // biWidth
  header.writeInt32LE(size * 2, 8); // biHeight (XOR + AND)
  header.writeUInt16LE(1, 12); // biPlanes
  header.writeUInt16LE(32, 14); // biBitCount
  header.writeUInt32LE(0, 16); // BI_RGB
  header.writeUInt32LE(xorSize + andSize, 20); // biSizeImage

  const xorBuf = Buffer.alloc(xorSize);
  const andBuf = Buffer.alloc(andSize);

  for (let y = 0; y < size; y++) {
    const srcRow = size - 1 - y; // Bottom-up DIB
    for (let x = 0; x < size; x++) {
      const srcIdx = (srcRow * size + x) * 4;
      const dstIdx = (y * size + x) * 4;
      const r = rgba[srcIdx];
      const g = rgba[srcIdx + 1];
      const b = rgba[srcIdx + 2];
      const a = rgba[srcIdx + 3];

      xorBuf[dstIdx] = b;
      xorBuf[dstIdx + 1] = g;
      xorBuf[dstIdx + 2] = r;
      xorBuf[dstIdx + 3] = a;

      if (a < 128) {
        const byteIndex = y * andRowBytes + (x >> 3);
        andBuf[byteIndex] |= 0x80 >> (x & 7);
      }
    }
  }

  return Buffer.concat([header, xorBuf, andBuf]);
}

function packICOEntries(entries: Array<{ size: number; data: Buffer }>): Buffer {
  const header = Buffer.alloc(6);
  header.writeUInt16LE(0, 0); // reserved
  header.writeUInt16LE(1, 2); // type 1 = ICO
  header.writeUInt16LE(entries.length, 4);

  const dirEntries = Buffer.alloc(entries.length * 16);
  let offset = 6 + dirEntries.length;

  entries.forEach((entry, i) => {
    const base = i * 16;
    dirEntries[base] = entry.size >= 256 ? 0 : entry.size;
    dirEntries[base + 1] = entry.size >= 256 ? 0 : entry.size;
    dirEntries[base + 2] = 0; // palette count
    dirEntries[base + 3] = 0; // reserved
    dirEntries.writeUInt16LE(1, base + 4); // color planes
    dirEntries.writeUInt16LE(32, base + 6); // bpp
    dirEntries.writeUInt32LE(entry.data.length, base + 8);
    dirEntries.writeUInt32LE(offset, base + 12);
    offset += entry.data.length;
  });

  return Buffer.concat([header, dirEntries, ...entries.map((e) => e.data)]);
}

/**
 * Generates a genuine multi-resolution Windows .ico file (16, 32, 48 DIB + 256 PNG)
 * and a 256x256 PNG preview buffer. Compatible with NSIS 3.x and Windows 10/11.
 */
export function generateWindowsIcon(options: IconStyleOptions = {}): {
  icoBuffer: Buffer;
  previewPngBuffer: Buffer;
  sizes: number[];
} {
  const dibSizes = [16, 32, 48];
  const entries: Array<{ size: number; data: Buffer }> = dibSizes.map((size) => {
    const rgba = renderIconRGBA(size, options);
    return { size, data: encodeRGBAtoDIB(size, rgba) };
  });

  const rgba256 = renderIconRGBA(256, options);
  const png256 = encodeRGBAtoPNG(256, rgba256);
  entries.push({ size: 256, data: png256 });

  return {
    icoBuffer: packICOEntries(entries),
    previewPngBuffer: png256,
    sizes: [16, 32, 48, 256],
  };
}

/**
 * Wraps an uploaded PNG buffer (e.g. 256x256) into a valid Windows .ico container.
 */
export function wrapPngBufferAsIco(pngBuffer: Buffer): Buffer {
  // Validate PNG signature
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (pngBuffer.length < 24 || !pngBuffer.subarray(0, 8).equals(pngSig)) {
    throw new Error('Uploaded icon must be a valid PNG image.');
  }
  const width = pngBuffer.readUInt32BE(16);
  const height = pngBuffer.readUInt32BE(20);
  const size = Math.min(256, Math.max(16, Math.min(width, height)));
  return packICOEntries([{ size, data: pngBuffer }]);
}
