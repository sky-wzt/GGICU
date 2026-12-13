const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");

// Pure-Node 256x256 Komoot Alpine Moss rounded icon -> PNG-in-ICO
const SIZE = 256;
const raw = Buffer.alloc((SIZE * 4 + 1) * SIZE);

function setPixel(x, y, r, g, b, a = 255) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE) return;
  const rowStart = y * (SIZE * 4 + 1);
  const idx = rowStart + 1 + x * 4;
  raw[idx] = r;
  raw[idx + 1] = g;
  raw[idx + 2] = b;
  raw[idx + 3] = a;
}

function blendPixel(x, y, r, g, b, alpha) {
  if (x < 0 || y < 0 || x >= SIZE || y >= SIZE || alpha <= 0) return;
  const rowStart = y * (SIZE * 4 + 1);
  const idx = rowStart + 1 + x * 4;
  const a = Math.min(1, Math.max(0, alpha));
  const inv = 1 - a;
  raw[idx] = Math.round(raw[idx] * inv + r * a);
  raw[idx + 1] = Math.round(raw[idx + 1] * inv + g * a);
  raw[idx + 2] = Math.round(raw[idx + 2] * inv + b * a);
  raw[idx + 3] = Math.min(255, Math.round(raw[idx + 3] + (255 - raw[idx + 3]) * a));
}

function distToSegment(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  let t = lenSq > 0 ? ((px - x1) * dx + (py - y1) * dy) / lenSq : 0;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

// 1. Draw rounded square background with Komoot Moss gradient
const margin = 14;
const radius = 54;
for (let y = 0; y < SIZE; y++) {
  raw[y * (SIZE * 4 + 1)] = 0; // PNG filter type 0
  for (let x = 0; x < SIZE; x++) {
    const cx = Math.max(margin + radius, Math.min(SIZE - margin - radius, x));
    const cy = Math.max(margin + radius, Math.min(SIZE - margin - radius, y));
    const d = Math.hypot(x - cx, y - cy);
    const cov = Math.max(0, Math.min(1, radius - d + 0.5));
    if (cov > 0) {
      const t = (x + y) / (SIZE * 2);
      const r = Math.round(98 * (1 - t) + 52 * t);
      const g = Math.round(160 * (1 - t) + 96 * t);
      const b = Math.round(22 * (1 - t) + 10 * t);
      setPixel(x, y, r, g, b, Math.round(cov * 255));
    }
  }
}

// 2. Subtle inner ring
for (let y = 0; y < SIZE; y++) {
  for (let x = 0; x < SIZE; x++) {
    const d = Math.abs(Math.hypot(x - 128, y - 128) - 82);
    if (d < 2.2) {
      blendPixel(x, y, 244, 243, 238, (1 - d / 2.2) * 0.25);
    }
  }
}

// 3. Draw crisp white cycling elevation/pulse polyline
const pts = [
  [52, 152],
  [84, 152],
  [108, 102],
  [132, 166],
  [162, 86],
  [184, 134],
  [206, 134],
];
const strokeR = 9.5;
for (let y = 50; y < 210; y++) {
  for (let x = 36; x < 224; x++) {
    let minD = Infinity;
    for (let i = 0; i < pts.length - 1; i++) {
      const d = distToSegment(x, y, pts[i][0], pts[i][1], pts[i + 1][0], pts[i + 1][1]);
      if (d < minD) minD = d;
    }
    const cov = Math.max(0, Math.min(1, strokeR - minD + 0.8));
    if (cov > 0) {
      blendPixel(x, y, 255, 255, 255, cov);
    }
  }
}

// 4. Warm amber highlight dot on peak
for (let y = 66; y < 108; y++) {
  for (let x = 142; x < 184; x++) {
    const d = Math.hypot(x - 162, y - 86);
    const cov = Math.max(0, Math.min(1, 13 - d + 0.5));
    if (cov > 0) {
      blendPixel(x, y, 245, 158, 11, cov);
    }
  }
}

// Encode PNG
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function pngChunk(type, data) {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length, 0);
  const typeBuf = Buffer.from(type, "ascii");
  const crcBuf = Buffer.alloc(4);
  crcBuf.writeUInt32BE(crc32(Buffer.concat([typeBuf, data])), 0);
  return Buffer.concat([len, typeBuf, data, crcBuf]);
}

const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(SIZE, 0);
ihdr.writeUInt32BE(SIZE, 4);
ihdr[8] = 8; // bit depth
ihdr[9] = 6; // RGBA
ihdr[10] = 0;
ihdr[11] = 0;
ihdr[12] = 0;

const idat = zlib.deflateSync(raw, { level: 9 });
const png = Buffer.concat([
  Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  pngChunk("IHDR", ihdr),
  pngChunk("IDAT", idat),
  pngChunk("IEND", Buffer.alloc(0)),
]);

// Wrap PNG inside standard Windows .ico container
const icoHeader = Buffer.alloc(6);
icoHeader.writeUInt16LE(0, 0); // reserved
icoHeader.writeUInt16LE(1, 2); // type: ICO
icoHeader.writeUInt16LE(1, 4); // count: 1 image

const dirEntry = Buffer.alloc(16);
dirEntry[0] = 0; // 0 means 256px
dirEntry[1] = 0; // 0 means 256px
dirEntry[2] = 0;
dirEntry[3] = 0;
dirEntry.writeUInt16LE(1, 4); // color planes
dirEntry.writeUInt16LE(32, 6); // bpp
dirEntry.writeUInt32LE(png.length, 8);
dirEntry.writeUInt32LE(22, 12); // offset = 6 + 16

const ico = Buffer.concat([icoHeader, dirEntry, png]);
const outPath = path.join(__dirname, "..", "electron", "icon.ico");
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, ico);
console.log(`Generated ${outPath} (${ico.length} bytes)`);
