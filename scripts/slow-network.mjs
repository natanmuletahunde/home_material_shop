/**
 * Shows any local address as a phone on slow 3G sees it (TST-11): 400 kbit/s and 400 ms delay.
 * Use: node scripts/slow-network.mjs [port of the server, default 4100], then open http://localhost:4200
 */
import http from 'node:http';
import { setTimeout as wait } from 'node:timers/promises';

const target = Number(process.argv[2] ?? 4100);
const PORT = 4200;
const DELAY_MS = 400;
const BYTES_PER_SECOND = 400_000 / 8;
const PART = 4096;

/** All connections share one line, as on a real phone. */
let lineFreeAt = 0;
async function useLine(bytes) {
  const start = Math.max(Date.now(), lineFreeAt);
  lineFreeAt = start + (bytes / BYTES_PER_SECOND) * 1000;
  await wait(lineFreeAt - Date.now());
}

http
  .createServer((req, res) => {
    const forward = http.request(
      { port: target, method: req.method, path: req.url, headers: req.headers },
      async (answer) => {
        try {
          await wait(DELAY_MS);
          res.writeHead(answer.statusCode ?? 502, answer.headers);
          for await (const chunk of answer) {
            for (let from = 0; from < chunk.length; from += PART) {
              const part = chunk.subarray(from, from + PART);
              await useLine(part.length);
              res.write(part);
            }
          }
          res.end();
        } catch {
          res.destroy();
        }
      },
    );
    forward.on('error', () => res.writeHead(502).end());
    req.pipe(forward);
  })
  .listen(PORT, '127.0.0.1', () => console.log(`Slow 3G to port ${target}: http://localhost:${PORT}`));
