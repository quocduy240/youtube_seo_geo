import type { SvgTemplateId } from '../../core/geoTypes';

interface RgbColor {
  r: number;
  g: number;
  b: number;
}

const TEMPLATE_PALETTES: Record<
  SvgTemplateId,
  { bg: RgbColor; panel: RgbColor; primary: RgbColor; secondary: RgbColor }
> = {
  yin_yang_balance: {
    bg: { r: 11, g: 18, b: 32 },
    panel: { r: 22, g: 34, b: 58 },
    primary: { r: 245, g: 158, b: 11 },
    secondary: { r: 56, g: 189, b: 248 },
  },
  habit_loop: {
    bg: { r: 11, g: 18, b: 32 },
    panel: { r: 22, g: 34, b: 58 },
    primary: { r: 16, g: 185, b: 129 },
    secondary: { r: 167, g: 139, b: 250 },
  },
  remedy_protocol: {
    bg: { r: 11, g: 18, b: 32 },
    panel: { r: 18, g: 36, b: 46 },
    primary: { r: 16, g: 185, b: 129 },
    secondary: { r: 52, g: 211, b: 153 },
  },
  comparison_matrix: {
    bg: { r: 11, g: 18, b: 32 },
    panel: { r: 24, g: 35, b: 56 },
    primary: { r: 52, g: 211, b: 153 },
    secondary: { r: 251, g: 191, b: 36 },
  },
};

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) {
      c = (c & 1) !== 0 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i += 1) {
    c = CRC_TABLE[(c ^ data[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function uint32Be(value: number): Uint8Array {
  return new Uint8Array([
    (value >>> 24) & 0xff,
    (value >>> 16) & 0xff,
    (value >>> 8) & 0xff,
    value & 0xff,
  ]);
}

function makePngChunk(type: string, data: Uint8Array): Uint8Array {
  const typeBytes = new TextEncoder().encode(type);
  const crcInput = new Uint8Array(typeBytes.length + data.length);
  crcInput.set(typeBytes, 0);
  crcInput.set(data, typeBytes.length);

  const out = new Uint8Array(4 + 4 + data.length + 4);
  out.set(uint32Be(data.length), 0);
  out.set(typeBytes, 4);
  out.set(data, 8);
  out.set(uint32Be(crc32(crcInput)), 8 + data.length);
  return out;
}

async function zlibDeflate(raw: Uint8Array): Promise<Uint8Array> {
  const copy = new Uint8Array(raw.byteLength);
  copy.set(raw);
  const stream = new Blob([copy.buffer]).stream().pipeThrough(new CompressionStream('deflate'));
  const buffer = await new Response(stream).arrayBuffer();
  return new Uint8Array(buffer);
}

function paintRect(
  rgba: Uint8Array,
  width: number,
  height: number,
  x0: number,
  y0: number,
  w: number,
  h: number,
  color: RgbColor,
): void {
  const startX = Math.max(0, Math.floor(x0));
  const startY = Math.max(0, Math.floor(y0));
  const endX = Math.min(width, Math.floor(x0 + w));
  const endY = Math.min(height, Math.floor(y0 + h));

  for (let y = startY; y < endY; y += 1) {
    let offset = (y * width + startX) * 4;
    for (let x = startX; x < endX; x += 1) {
      rgba[offset] = color.r;
      rgba[offset + 1] = color.g;
      rgba[offset + 2] = color.b;
      rgba[offset + 3] = 255;
      offset += 4;
    }
  }
}

/**
 * Deterministically renders a spec-compliant `1200x630` OpenGraph PNG card
 * for any of the 4 infographic templates using pure Web Standard APIs (Zero Node built-ins).
 */
export async function renderDeterministicOgPng(
  templateId: SvgTemplateId,
  seedText = '',
): Promise<Uint8Array> {
  const width = 1200;
  const height = 630;
  const palette = TEMPLATE_PALETTES[templateId] ?? TEMPLATE_PALETTES.yin_yang_balance;
  const rgba = new Uint8Array(width * height * 4);

  paintRect(rgba, width, height, 0, 0, width, height, palette.bg);
  paintRect(rgba, width, height, 32, 32, width - 64, height - 64, palette.panel);
  paintRect(rgba, width, height, 32, 32, width - 64, 10, palette.primary);
  paintRect(rgba, width, height, 72, 82, 260, 28, palette.primary);
  paintRect(rgba, width, height, 72, 134, 720, 22, { r: 248, g: 250, b: 252 });
  paintRect(rgba, width, height, 72, 174, 540, 14, { r: 148, g: 163, b: 184 });

  if (templateId === 'yin_yang_balance') {
    paintRect(rgba, width, height, 72, 232, 420, 290, palette.bg);
    paintRect(rgba, width, height, 72, 232, 420, 8, palette.primary);
    paintRect(rgba, width, height, 536, 310, 128, 128, palette.primary);
    paintRect(rgba, width, height, 600, 310, 64, 128, palette.secondary);
    paintRect(rgba, width, height, 708, 232, 420, 290, palette.bg);
    paintRect(rgba, width, height, 708, 232, 420, 8, palette.secondary);
  } else if (templateId === 'habit_loop') {
    paintRect(rgba, width, height, 72, 230, 500, 130, palette.bg);
    paintRect(rgba, width, height, 628, 230, 500, 130, palette.bg);
    paintRect(rgba, width, height, 72, 392, 500, 130, palette.bg);
    paintRect(rgba, width, height, 628, 392, 500, 130, palette.bg);
    paintRect(rgba, width, height, 72, 230, 10, 130, palette.secondary);
    paintRect(rgba, width, height, 628, 230, 10, 130, palette.primary);
  } else if (templateId === 'comparison_matrix') {
    paintRect(rgba, width, height, 72, 228, 1056, 48, { r: 30, g: 41, b: 59 });
    for (let row = 0; row < 4; row += 1) {
      paintRect(rgba, width, height, 72, 290 + row * 60, 1056, 48, palette.bg);
      paintRect(rgba, width, height, 72, 290 + row * 60, 8, 48, row % 2 === 0 ? palette.primary : palette.secondary);
    }
  } else {
    for (let step = 0; step < 4; step += 1) {
      const x = 72 + step * 270;
      paintRect(rgba, width, height, x, 232, 246, 290, palette.bg);
      paintRect(rgba, width, height, x, 232, 246, 8, palette.primary);
    }
  }

  const seedBarWidth = 120 + ((seedText.length * 17) % 280);
  paintRect(rgba, width, height, 72, 558, seedBarWidth, 6, palette.secondary);

  const stride = width * 4 + 1;
  const rawScanlines = new Uint8Array(stride * height);
  for (let y = 0; y < height; y += 1) {
    rawScanlines[y * stride] = 0;
    rawScanlines.set(rgba.subarray(y * width * 4, (y + 1) * width * 4), y * stride + 1);
  }

  const ihdr = new Uint8Array(13);
  ihdr.set(uint32Be(width), 0);
  ihdr.set(uint32Be(height), 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const compressedIdat = await zlibDeflate(rawScanlines);
  const signature = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
  const ihdrChunk = makePngChunk('IHDR', ihdr);
  const idatChunk = makePngChunk('IDAT', compressedIdat);
  const iendChunk = makePngChunk('IEND', new Uint8Array(0));

  const png = new Uint8Array(
    signature.length + ihdrChunk.length + idatChunk.length + iendChunk.length,
  );
  let offset = 0;
  png.set(signature, offset);
  offset += signature.length;
  png.set(ihdrChunk, offset);
  offset += ihdrChunk.length;
  png.set(idatChunk, offset);
  offset += idatChunk.length;
  png.set(iendChunk, offset);
  return png;
}
