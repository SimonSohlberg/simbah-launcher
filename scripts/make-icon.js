// Draws assets/icon.png (256x256) and assets/icon.ico without image libraries.
const fs = require('fs'), zlib = require('zlib'), path = require('path');
const S = 256, px = Buffer.alloc(S * S * 4);
const inRound = (x, y, r) => { const cx = Math.min(Math.max(x, r), S - 1 - r), cy = Math.min(Math.max(y, r), S - 1 - r); return (x - cx) ** 2 + (y - cy) ** 2 <= r * r; };
const inTri = (x, y) => x >= 96 && x <= 182 && Math.abs(y - 128) <= (182 - x) * 0.62;
for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
  const i = (y * S + x) * 4, t = (x + y) / (2 * S);
  if (!inRound(x, y, 52)) continue;
  const white = inTri(x, y);
  px[i] = white ? 255 : Math.round(255 + (181 - 255) * t); px[i + 1] = white ? 255 : Math.round(75 + (18 - 75) * t);
  px[i + 2] = white ? 255 : Math.round(75 + (27 - 75) * t); px[i + 3] = 255;
}
const crcT = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc = b => { let c = ~0; for (const v of b) c = crcT[(c ^ v) & 255] ^ (c >>> 8); return ~c >>> 0; };
const chunk = (t, d) => { const l = Buffer.alloc(4); l.writeUInt32BE(d.length); const td = Buffer.concat([Buffer.from(t), d]); const c = Buffer.alloc(4); c.writeUInt32BE(crc(td)); return Buffer.concat([l, td, c]); };
const raw = Buffer.concat(Array.from({ length: S }, (_, y) => Buffer.concat([Buffer.from([0]), px.subarray(y * S * 4, (y + 1) * S * 4)])));
const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(S, 0); ihdr.writeUInt32BE(S, 4); ihdr[8] = 8; ihdr[9] = 6;
const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
const dir = path.join(__dirname, '..', 'assets');
fs.writeFileSync(path.join(dir, 'icon.png'), png);
const ico = Buffer.alloc(22); ico.writeUInt16LE(1, 2); ico.writeUInt16LE(1, 4); ico.writeUInt16LE(1, 10); ico.writeUInt16LE(32, 12); ico.writeUInt32LE(png.length, 14); ico.writeUInt32LE(22, 18);
fs.writeFileSync(path.join(dir, 'icon.ico'), Buffer.concat([ico, png])); // PNG-in-ICO (Windows Vista+)
