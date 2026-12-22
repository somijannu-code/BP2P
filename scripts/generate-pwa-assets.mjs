// Generates pixel-crisp Bankscart "Open Ledger" PNG icons & iOS splash screens
// using pure Node (zero external image dependencies).
// Brand colors match src/styles/tokens.css:
//   - Deep navy background: #0A2239
//   - Gradient start:       #0D5E82
//   - Gradient end:         #0A7380
//   - Accent bar:           #99DCE6

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';

const root = process.cwd();
const iconsDir = path.join(root, 'public', 'icons');
const splashDir = path.join(root, 'public', 'splash');
fs.mkdirSync(iconsDir, { recursive: true });
fs.mkdirSync(splashDir, { recursive: true });

// CRC32 table for valid PNG chunks
const crcTable = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  crcTable[i] = c >>> 0;
}
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
function pngChunk(type, data) {
  const typeBuf = Buffer.from(type, 'ascii');
  const lenBuf = Buffer.alloc(4);
  lenBuf.writeUInt32BE(data.length, 0);
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([lenBuf, typeBuf, data, crcBuf]);
}
function encodePng(width, height, rgba) {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  ihdr[10] = 0;
  ihdr[11] = 0;
  ihdr[12] = 0;

  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    raw[y * (stride + 1)] = 0; // filter: none
    rgba.copy(raw, y * (stride + 1) + 1, y * stride, (y + 1) * stride);
  }
  const idat = zlib.deflateSync(raw, { level: 9 });
  const sig = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
  return Buffer.concat([
    sig,
    pngChunk('IHDR', ihdr),
    pngChunk('IDAT', idat),
    pngChunk('IEND', Buffer.alloc(0)),
  ]);
}

// Signed distance to a rounded rectangle centered at (cx, cy)
function sdRoundedBox(x, y, rx, ry, rw, rh, r) {
  const cx = rx + rw / 2;
  const cy = ry + rh / 2;
  const bx = rw / 2 - r;
  const by = rh / 2 - r;
  const dx = Math.abs(x - cx) - bx;
  const dy = Math.abs(y - cy) - by;
  const outside = Math.hypot(Math.max(dx, 0), Math.max(dy, 0));
  const inside = Math.min(Math.max(dx, dy), 0);
  return outside + inside - r;
}

function mix(a, b, t) {
  return a + (b - a) * t;
}

const GRAD_START = [0x0d, 0x5e, 0x82];
const GRAD_END = [0x0a, 0x73, 0x80];
const NAVY = [0x0a, 0x22, 0x39];
const WHITE = [0xff, 0xff, 0xff];
const ACCENT = [0x99, 0xdc, 0xe6];

// Render Bankscart "Open Ledger" mark in [0..32] coordinates onto an RGBA buffer
function sampleMark(u, v, aa = 0.2) {
  // Background rounded square [0..32] rx=9
  const dBg = sdRoundedBox(u, v, 0, 0, 32, 32, 9);
  if (dBg > aa) return null;
  const t = Math.max(0, Math.min(1, (u + v) / 64));
  let rgb = [
    mix(GRAD_START[0], GRAD_END[0], t),
    mix(GRAD_START[1], GRAD_END[1], t),
    mix(GRAD_START[2], GRAD_END[2], t),
  ];
  const bgAlpha = Math.max(0, Math.min(1, 0.5 - dBg / (aa * 2)));

  // Left bar: x=8 y=8 w=6.5 h=16 rx=2 (#FFFFFF)
  const dL = sdRoundedBox(u, v, 8, 8, 6.5, 16, 2);
  if (dL < aa) {
    const a = Math.max(0, Math.min(1, 0.5 - dL / (aa * 2)));
    rgb = [mix(rgb[0], WHITE[0], a), mix(rgb[1], WHITE[1], a), mix(rgb[2], WHITE[2], a)];
  }
  // Top-right bar: x=17.5 y=8 w=6.5 h=9.5 rx=2 (#99DCE6)
  const dTR = sdRoundedBox(u, v, 17.5, 8, 6.5, 9.5, 2);
  if (dTR < aa) {
    const a = Math.max(0, Math.min(1, 0.5 - dTR / (aa * 2)));
    rgb = [mix(rgb[0], ACCENT[0], a), mix(rgb[1], ACCENT[1], a), mix(rgb[2], ACCENT[2], a)];
  }
  // Bottom-right bar: x=17.5 y=19.5 w=6.5 h=4.5 rx=2 (#FFFFFF)
  const dBR = sdRoundedBox(u, v, 17.5, 19.5, 6.5, 4.5, 2);
  if (dBR < aa) {
    const a = Math.max(0, Math.min(1, 0.5 - dBR / (aa * 2)));
    rgb = [mix(rgb[0], WHITE[0], a), mix(rgb[1], WHITE[1], a), mix(rgb[2], WHITE[2], a)];
  }
  return [rgb[0], rgb[1], rgb[2], bgAlpha];
}

function renderIcon(size, { maskable = false } = {}) {
  const buf = Buffer.alloc(size * size * 4);
  const scale = maskable ? 0.62 : 1.0; // safe-zone padding for maskable icons
  const markPx = size * scale;
  const offset = (size - markPx) / 2;

  // 2x2 supersampling for crisp edges
  const samples = [
    [0.25, 0.25],
    [0.75, 0.25],
    [0.25, 0.75],
    [0.75, 0.75],
  ];

  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      let rSum = 0, gSum = 0, bSum = 0, aSum = 0;
      for (const [sx, sy] of samples) {
        const px = x + sx;
        const py = y + sy;
        const u = ((px - offset) / markPx) * 32;
        const v = ((py - offset) / markPx) * 32;
        const m = u >= -0.5 && u <= 32.5 && v >= -0.5 && v <= 32.5 ? sampleMark(u, v, 16 / markPx) : null;
        if (maskable) {
          if (m) {
            rSum += mix(NAVY[0], m[0], m[3]);
            gSum += mix(NAVY[1], m[1], m[3]);
            bSum += mix(NAVY[2], m[2], m[3]);
          } else {
            rSum += NAVY[0];
            gSum += NAVY[1];
            bSum += NAVY[2];
          }
          aSum += 1;
        } else if (m) {
          rSum += m[0] * m[3];
          gSum += m[1] * m[3];
          bSum += m[2] * m[3];
          aSum += m[3];
        }
      }
      const idx = (y * size + x) * 4;
      const a = aSum / 4;
      if (a > 0) {
        buf[idx] = Math.round(rSum / aSum);
        buf[idx + 1] = Math.round(gSum / aSum);
        buf[idx + 2] = Math.round(bSum / aSum);
        buf[idx + 3] = Math.round(a * 255);
      } else {
        buf[idx] = 0; buf[idx + 1] = 0; buf[idx + 2] = 0; buf[idx + 3] = 0;
      }
    }
  }
  return encodePng(size, size, buf);
}

function renderSplash(width, height) {
  const buf = Buffer.alloc(width * height * 4);
  const markPx = Math.round(Math.min(width, height) * 0.24);
  const ox = Math.floor((width - markPx) / 2);
  const oy = Math.floor((height - markPx) / 2);

  // Fill background with deep navy #0A2239 -> subtle circular glow near center
  const maxDim = Math.max(width, height) * 0.5;
  for (let y = 0; y < height; y++) {
    const dy = (y - height / 2) / maxDim;
    for (let x = 0; x < width; x++) {
      const dx = (x - width / 2) / maxDim;
      const dist = Math.hypot(dx, dy);
      const glow = Math.max(0, 1 - dist * 1.45);
      const r = Math.min(255, Math.round(NAVY[0] + glow * 8));
      const g = Math.min(255, Math.round(NAVY[1] + glow * 32));
      const b = Math.min(255, Math.round(NAVY[2] + glow * 44));
      const idx = (y * width + x) * 4;
      buf[idx] = r;
      buf[idx + 1] = g;
      buf[idx + 2] = b;
      buf[idx + 3] = 255;
    }
  }

  // Stamp centered crisp Open Ledger mark
  const aa = 16 / markPx;
  for (let y = oy; y < oy + markPx; y++) {
    if (y < 0 || y >= height) continue;
    for (let x = ox; x < ox + markPx; x++) {
      if (x < 0 || x >= width) continue;
      const u = ((x - ox + 0.5) / markPx) * 32;
      const v = ((y - oy + 0.5) / markPx) * 32;
      const m = sampleMark(u, v, aa);
      if (m) {
        const idx = (y * width + x) * 4;
        buf[idx] = Math.round(mix(buf[idx], m[0], m[3]));
        buf[idx + 1] = Math.round(mix(buf[idx + 1], m[1], m[3]));
        buf[idx + 2] = Math.round(mix(buf[idx + 2], m[2], m[3]));
        buf[idx + 3] = 255;
      }
    }
  }

  return encodePng(width, height, buf);
}

const iconSizes = [72, 96, 128, 144, 152, 180, 192, 384, 512];
for (const s of iconSizes) {
  const file = path.join(iconsDir, `icon-${s}x${s}.png`);
  fs.writeFileSync(file, renderIcon(s));
  console.log('Generated', path.relative(root, file));
}
for (const s of [192, 512]) {
  const file = path.join(iconsDir, `icon-maskable-${s}x${s}.png`);
  fs.writeFileSync(file, renderIcon(s, { maskable: true }));
  console.log('Generated', path.relative(root, file));
}

const splashes = [
  [750, 1334],
  [1170, 2532],
  [1179, 2556],
  [1290, 2796],
  [1668, 2388],
];
for (const [w, h] of splashes) {
  const file = path.join(splashDir, `splash-${w}x${h}.png`);
  fs.writeFileSync(file, renderSplash(w, h));
  console.log('Generated', path.relative(root, file));
}
