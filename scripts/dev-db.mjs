// Starts a private MongoDB replica set for development on port 27018, with data in .dev/db.
// It does not use or change a MongoDB service that is already installed.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const dbPath = path.join(root, '.dev', 'db');
const PORT = '27018';
const NAME = 'hm-dev';

function findMongod() {
  if (process.env.MONGOD) return process.env.MONGOD;
  const base = 'C:/Program Files/MongoDB/Server';
  if (existsSync(base)) {
    const newest = readdirSync(base).sort((a, b) => Number(b) - Number(a))[0];
    return `${base}/${newest}/bin/mongod.exe`;
  }
  return 'mongod';
}

mkdirSync(dbPath, { recursive: true });
const args = ['--dbpath', dbPath, '--port', PORT, '--bind_ip', '127.0.0.1', '--replSet', NAME];
const mongod = spawn(findMongod(), [...args, '--wiredTigerCacheSizeGB', '0.25', '--quiet'], {
  stdio: 'ignore',
});
mongod.on('exit', (code) => process.exit(code ?? 0));
mongod.on('error', (error) => {
  console.error(`MongoDB could not start: ${error.message}. Set MONGOD to the path of mongod.`);
  process.exit(1);
});
process.on('SIGINT', () => mongod.kill());
process.on('SIGTERM', () => mongod.kill());

const { MongoClient } = await import('mongodb');
const client = new MongoClient(`mongodb://127.0.0.1:${PORT}/?directConnection=true`);
await client.connect();
const admin = client.db('admin');
await admin
  .command({ replSetInitiate: { _id: NAME, members: [{ _id: 0, host: `127.0.0.1:${PORT}` }] } })
  .catch((error) => {
    if (error.codeName !== 'AlreadyInitialized') throw error;
  });
await client.close();
console.log(`Development database is running on port ${PORT}. Press Ctrl+C to stop.`);
