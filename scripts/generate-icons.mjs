import { writeFile, mkdir } from "node:fs/promises";
import { deflateSync } from "node:zlib";

function crc32(buf) {
  let crc = ~0;
  for (const byte of buf) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function chunk(type, data) {
  const body = Buffer.concat([Buffer.from(type), data]);
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(body));
  return Buffer.concat([len, body, crc]);
}

function png(size) {
  const raw = Buffer.alloc((size * 4 + 1) * size);
  for (let y = 0; y < size; y++) {
    raw[y * (size * 4 + 1)] = 0;
    for (let x = 0; x < size; x++) {
      const i = y * (size * 4 + 1) + 1 + x * 4;
      const edge = x < size * 0.12 || y < size * 0.12 || x > size * 0.88 || y > size * 0.88;
      raw[i] = edge ? 18 : 28;
      raw[i + 1] = edge ? 20 : 36;
      raw[i + 2] = edge ? 24 : 42;
      raw[i + 3] = 255;
      if (x > size * 0.28 && x < size * 0.72 && y > size * 0.42 && y < size * 0.58) {
        raw[i] = 61;
        raw[i + 1] = 190;
        raw[i + 2] = 140;
      }
    }
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(size, 0);
  ihdr.writeUInt32BE(size, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
    chunk("IHDR", ihdr),
    chunk("IDAT", deflateSync(raw)),
    chunk("IEND", Buffer.alloc(0)),
  ]);
}

await mkdir("desktop/build", { recursive: true });
await mkdir("public/icons", { recursive: true });
await mkdir("extensions/chromium/icons", { recursive: true });
const image = png(512);
await writeFile("desktop/build/icon.png", image);
await writeFile("public/icons/icon-512.png", image);
for (const size of [16, 32, 48, 128]) {
  await writeFile(`extensions/chromium/icons/icon-${size}.png`, png(size));
}
console.log("icons written");
