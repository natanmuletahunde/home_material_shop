import { existsSync, readdirSync } from 'node:fs';
import { MongoMemoryReplSet } from 'mongodb-memory-server-core';
import type { TestProject } from 'vitest/node';

declare module 'vitest' {
  export interface ProvidedContext {
    mongoUri: string;
  }
}

/** Uses the MongoDB program already installed on this computer. Set MONGOD if it is somewhere else. */
export function installedMongod(): { systemBinary: string; version: string } | undefined {
  if (process.env.MONGOD) return { systemBinary: process.env.MONGOD, version: '8.0.0' };
  const base = 'C:/Program Files/MongoDB/Server';
  if (!existsSync(base)) return undefined;
  const newest = readdirSync(base).sort((a, b) => Number(b) - Number(a))[0];
  return { systemBinary: `${base}/${newest}/bin/mongod.exe`, version: `${newest}.0` };
}

/** A temporary replica set with its own data and port. It is removed when the tests end. */
export default async function setup(project: TestProject) {
  process.env.MONGOMS_SYSTEM_BINARY_VERSION_CHECK = 'false';
  const binary = installedMongod();
  const mongo = await MongoMemoryReplSet.create({
    replSet: { count: 1, storageEngine: 'wiredTiger', args: ['--wiredTigerCacheSizeGB', '0.25'] },
    ...(binary ? { binary } : {}),
  });
  project.provide('mongoUri', mongo.getUri());
  return () => mongo.stop();
}
