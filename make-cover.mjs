// Erzeugt docs/cover.png (1400x1400, weiß auf schwarz, Pixelschrift). Nur einmal nötig.
import { writeFileSync, mkdirSync } from "node:fs";
import { deflateSync } from "node:zlib";

const W = 1400, H = 1400;
const px = new Uint8Array(W * H); // 0 = schwarz

const G = {
  J: ["00111","00010","00010","00010","00010","10010","01100"],
  A: ["01110","10001","10001","11111","10001","10001","10001"],
  N: ["10001","11001","10101","10011","10001","10001","10001"],
  T: ["11111","00100","00100","00100","00100","00100","00100"],
  R: ["11110","10001","10001","11110","10100","10010","10001"],
  U: ["10001","10001","10001","10001","10001","10001","01110"],
  E: ["11111","10000","10000","11110","10000","10000","11111"],
  C: ["01110","10001","10000","10000","10000","10001","01110"],
  I: ["01110","00100","00100","00100","00100","00100","01110"],
  M: ["10001","11011","10101","10101","10001","10001","10001"],
  " ": ["00000","00000","00000","00000","00000","00000","00000"],
};
const rect = (x, y, w, h, v = 255) => {
  for (let j = y; j < y + h; j++) for (let i = x; i < x + w; i++) px[j * W + i] = v;
};
const text = (s, scale, y) => {
  const cw = 5 * scale, gap = scale;
  const total = s.length * cw + (s.length - 1) * gap;
  let x = Math.round((W - total) / 2);
  for (const ch of s) {
    G[ch].forEach((row, r) =>
      [...row].forEach((b, c) => b === "1" && rect(x + c * scale, y + r * scale, scale, scale)));
    x += cw + gap;
  }
};

rect(70, 70, W - 140, 24); rect(70, H - 94, W - 140, 24);
rect(70, 70, 24, H - 140); rect(W - 94, 70, 24, H - 140);
text("JAN", 64, 300);
rect(250, 800, W - 500, 16);
text("TRUE CRIME", 20, 920);

// PNG schreiben (Graustufen, 8 Bit)
const crcTable = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (buf) => {
  let c = 0xffffffff;
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
const chunk = (type, data) => {
  const len = Buffer.alloc(4); len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type), data]);
  const c = Buffer.alloc(4); c.writeUInt32BE(crc(td));
  return Buffer.concat([len, td, c]);
};
const ihdr = Buffer.alloc(13);
ihdr.writeUInt32BE(W, 0); ihdr.writeUInt32BE(H, 4);
ihdr[8] = 8; ihdr[9] = 0; ihdr[10] = 0; ihdr[11] = 0; ihdr[12] = 0;
const raw = Buffer.alloc((W + 1) * H);
for (let y = 0; y < H; y++) {
  raw[y * (W + 1)] = 0;
  Buffer.from(px.buffer, y * W, W).copy(raw, y * (W + 1) + 1);
}
const png = Buffer.concat([
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
  chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw, { level: 9 })), chunk("IEND", Buffer.alloc(0)),
]);
mkdirSync("docs", { recursive: true });
writeFileSync("docs/cover.png", png);
console.log(`docs/cover.png geschrieben (${png.length} Bytes)`);
