// Runs every check side by side and prints full output only for those that fail.
import { spawn } from 'node:child_process';

const TASKS = {
  lint: 'pnpm run lint',
  'types: shared': 'pnpm --filter @hm/shared run typecheck',
  'types: api': 'pnpm --filter @hm/api run typecheck',
  'types: mobile': 'pnpm --filter @hm/mobile run typecheck',
  'types: admin': 'pnpm --filter @hm/admin run typecheck',
  'tests: admin': 'pnpm --filter @hm/admin run test',
  'tests: shared': 'pnpm --filter @hm/shared run test',
  'tests: api': 'pnpm --filter @hm/api run test',
  'tests: mobile': 'pnpm --filter @hm/mobile run test',
};
/** Kept low on purpose: this project is developed on a computer with 8 GB of memory. */
const AT_ONCE = 3;

function run([name, command]) {
  const started = Date.now();
  return new Promise((resolve) => {
    let output = '';
    const child = spawn(command, { shell: true, env: { ...process.env, CI: '1' } });
    child.stdout.on('data', (data) => (output += data));
    child.stderr.on('data', (data) => (output += data));
    child.on('close', (code) => {
      const seconds = ((Date.now() - started) / 1000).toFixed(1);
      console.log(`${code === 0 ? 'PASS' : 'FAIL'}  ${name} (${seconds} s)`);
      resolve({ name, code, output });
    });
  });
}

const queue = Object.entries(TASKS);
const results = [];
await Promise.all(
  Array.from({ length: AT_ONCE }, async () => {
    for (let task = queue.shift(); task; task = queue.shift()) results.push(await run(task));
  }),
);
const failed = results.filter((result) => result.code !== 0);
for (const { name, output } of failed) console.log(`\n===== ${name} =====\n${output}`);
console.log(failed.length ? `\n${failed.length} checks failed.` : '\nAll checks passed.');
process.exit(failed.length ? 1 : 0);
