// Draws the icons of the app: a white house on green. Use: node scripts/icons.mjs
// A placeholder until the app has its final name and logo.
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { crc32, deflateSync } from 'node:zlib';

const mobile = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../apps/mobile');
const GREEN = [15, 107, 79];
const WHITE = [255, 255, 255];

/** All sizes are parts of the picture. The house stays in the middle, because phones cut the edges off. */
function isHouse(x, y) {
  const fromMiddle = Math.abs(x - 0.5);
  const roof = y >= 0.27 && y <= 0.49 && fromMiddle <= ((y - 0.27) / 0.22) * 0.25;
  const walls = y > 0.49 && y <= 0.72 && fromMiddle <= 0.18;
  const door = y > 0.56 && fromMiddle <= 0.055;
  return roof || (walls && !door);
}

function png(size, transparent) {
  const rows = Buffer.alloc(size * (size * 4 + 1));
  const STEPS = 4;
  for (let row = 0; row < size; row++) {
    for (let column = 0; column < size; column++) {
      let inside = 0;
      for (let i = 0; i < STEPS * STEPS; i++) {
        const x = (column + ((i % STEPS) + 0.5) / STEPS) / size;
        const y = (row + (Math.floor(i / STEPS) + 0.5) / STEPS) / size;
        if (isHouse(x, y)) inside++;
      }
      const share = inside / (STEPS * STEPS);
      const color = transparent
        ? WHITE
        : GREEN.map((value, i) => Math.round(value + (WHITE[i] - value) * share));
      rows.set(
        [...color, transparent ? Math.round(share * 255) : 255],
        row * (size * 4 + 1) + 1 + column * 4,
      );
    }
  }
  const chunk = (type, data) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const length = Buffer.alloc(4);
    length.writeUInt32BE(data.length);
    const check = Buffer.alloc(4);
    check.writeUInt32BE(crc32(body));
    return Buffer.concat([length, body, check]);
  };
  const header = Buffer.alloc(13);
  header.writeUInt32BE(size, 0);
  header.writeUInt32BE(size, 4);
  header.set([8, 6, 0, 0, 0], 8);
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([
    signature,
    chunk('IHDR', header),
    chunk('IDAT', deflateSync(rows, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

for (const folder of ['assets', 'public']) mkdirSync(path.join(mobile, folder), { recursive: true });
writeFileSync(path.join(mobile, 'assets', 'icon.png'), png(1024, false));
writeFileSync(path.join(mobile, 'assets', 'icon-front.png'), png(1024, true));
writeFileSync(path.join(mobile, 'public', 'icon-192.png'), png(192, false));
writeFileSync(path.join(mobile, 'public', 'icon-512.png'), png(512, false));
console.log('Icons are drawn.');
