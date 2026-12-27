import { MongoMemoryServer } from 'mongodb-memory-server-core';
import mongoose from 'mongoose';
import { expect, it } from 'vitest';
import { connectDatabase } from '../src/platform/database';
import { installedMongod } from './global-setup';

it('refuses a MongoDB that is not a replica set, and closes the connection', async () => {
  const binary = installedMongod();
  const single = await MongoMemoryServer.create({
    ...(binary ? { binary } : {}),
    // A busy computer needs longer than the standard ten seconds.
    instance: { launchTimeout: 60_000 },
  });
  try {
    await expect(connectDatabase(single.getUri())).rejects.toThrow(/replica set/);
    expect(mongoose.connection.readyState).toBe(0);
  } finally {
    await mongoose.disconnect();
    await single.stop();
  }
}, 90_000);
