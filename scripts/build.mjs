// Builds the server into apps/api/dist, and the app and the administration website into dist/web.
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const web = path.join(root, 'dist', 'web');

function run(name, command, env = {}) {
  return new Promise((resolve, reject) => {
    let output = '';
    const child = spawn(command, { cwd: root, shell: true, env: { ...process.env, ...env } });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      console.log(`${code === 0 ? 'Built' : 'FAILED'}: ${name}`);
      if (code === 0) resolve();
      else reject(new Error(output));
    });
  });
}

const demo = process.env.EXPO_PUBLIC_DEMO ?? 'true';
await Promise.all([
  run('server', 'pnpm --filter @hm/api run build'),
  run(
    'app',
    `pnpm --filter @hm/mobile exec expo export --platform web --output-dir "${path.join(web, 'app')}"`,
    {
      EXPO_PUBLIC_DEMO: demo,
      CI: '1',
    },
  ),
  run('administration website', 'pnpm --filter @hm/admin run build'),
]).catch((error) => {
  console.error(error.message);
  process.exit(1);
});

// On a slow connection the app needs several seconds. Until then the page says so in both languages.
// The other lines let a phone keep the app on its home screen with its own icon.
const page = path.join(web, 'app', 'index.html');
const html = readFileSync(page, 'utf8');
const placeholder = '<div id="root"></div>';
if (!html.includes(placeholder)) throw new Error('The page of the app has changed: no empty root element.');
writeFileSync(
  page,
  html
    .replace(
      placeholder,
      `<div id="root"><p style="margin:auto;font:600 18px system-ui;color:#0F6B4F;text-align:center">Home Materials<br />በመክፈት ላይ… Opening…</p></div>`,
    )
    .replace(
      '</head>',
      '<link rel="manifest" href="/manifest.webmanifest"><link rel="icon" href="/icon-192.png"><link rel="apple-touch-icon" href="/icon-192.png"><meta name="theme-color" content="#0F6B4F"></head>',
    ),
);
