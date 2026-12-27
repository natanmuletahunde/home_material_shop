// Builds everything and starts one server for a demonstration with made-up data: pnpm demo
// Needs "pnpm db:dev" in another window. Phones in the same Wi-Fi can open the printed address.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const settings = path.join(root, '.dev', 'demo.env');
const PORT = '4100';

if (!existsSync(settings)) {
  const secret = () => randomBytes(32).toString('hex');
  mkdirSync(path.dirname(settings), { recursive: true });
  writeFileSync(
    settings,
    `${[
      'NODE_ENV=staging',
      'LOG_LEVEL=warn',
      'MONGODB_URI=mongodb://127.0.0.1:27018/home_materials_demo?replicaSet=hm-dev',
      `JWT_SECRET=${secret()}`,
      `OTP_PEPPER=${secret()}`,
      `FIELD_ENCRYPTION_KEY=${secret()}`,
      'SMS_PROVIDER=demo',
      'DEMO_CODE=123456',
      `DEMO_ADMIN_PASSWORD=${randomBytes(12).toString('base64url')}`,
      'STORAGE_PROVIDER=database',
      'RUN_JOBS=true',
    ].join('\n')}\n`,
  );
}

function run(command, args, options = {}) {
  const { status } = spawnSync(command, args, { cwd: root, stdio: 'inherit', ...options });
  if (status !== 0) process.exit(status ?? 1);
}
if (!process.argv.includes('--no-build')) run('pnpm run build', [], { shell: true });

process.loadEnvFile(settings);
// Private home and office networks. Other addresses of a computer are often virtual ones.
const address = Object.values(networkInterfaces())
  .flat()
  .find((entry) => entry?.family === 'IPv4' && !entry.internal && /^(192\.168|10)\./.test(entry.address));
const env = {
  ...process.env,
  PORT,
  PUBLIC_URL: `http://${address?.address ?? 'localhost'}:${PORT}`,
  WEB_FOLDER: path.join(root, 'dist', 'web'),
};
const api = path.join(root, 'apps', 'api');
run(process.execPath, ['dist/demo-data.js'], { cwd: api, env });
const password = /^DEMO_ADMIN_PASSWORD=(.*)$/m.exec(readFileSync(settings, 'utf8'))?.[1];
console.log(`
App:             ${env.PUBLIC_URL}
Administration:  ${env.PUBLIC_URL}/admin   (0900000009, password ${password}, code ${env.DEMO_CODE})
Login code for every made-up number: ${env.DEMO_CODE}
  0900000001 customer, 0900000002 shop, 0900000022 driver of that shop
Everything here is made-up test data. Press Ctrl+C to stop.
`);
run(process.execPath, ['dist/server.js'], { cwd: api, env });
