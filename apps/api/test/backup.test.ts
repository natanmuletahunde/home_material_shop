import { appendFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import mongoose from 'mongoose';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { Session } from '../src/modules/auth/auth.models';
import { restoreBackup, writeBackup } from '../src/platform/backup';
import { MODELS } from '../src/platform/database';
import { openShop } from './catalogue-helpers';
import { newPhone, startApi, stopApi, type TestApi } from './helpers';

let api: TestApi;
const folder = mkdtempSync(path.join(tmpdir(), 'hm-backup-'));
beforeAll(async () => {
  api = await startApi();
});
afterAll(async () => {
  rmSync(folder, { recursive: true, force: true });
  await stopApi();
});

/** Everything as MongoDB stores it, so that a changed number type would be noticed. */
async function contents() {
  const all: Record<string, unknown> = {};
  for (const { collection } of MODELS) {
    const name = collection.collectionName;
    const records = await mongoose.connection.db
      ?.collection(name)
      .find({}, { promoteValues: false })
      .sort({ _id: 1 })
      .toArray();
    all[name] = mongoose.mongo.BSON.EJSON.stringify(records, { relaxed: false });
  }
  return all;
}

it('brings everything back after the database is lost, and never overwrites data', async () => {
  await openShop(api);
  const before = await contents();
  const list = await writeBackup(folder, api.deps.now());
  expect(list.collections.supplierProfiles?.count).toBe(1);
  await expect(writeBackup(folder, api.deps.now())).rejects.toThrow(/not empty/);
  await expect(restoreBackup(folder)).rejects.toThrow(/not empty/);

  await mongoose.connection.dropDatabase();
  await restoreBackup(folder);
  const after = await contents();
  for (const [name, records] of Object.entries(before)) {
    if (list.collections[name]) expect(after[name], name).toBe(records);
  }
  // Logins are not part of a backup. The rules and indexes are there again.
  expect(await Session.countDocuments()).toBe(0);
  const phone = newPhone();
  await api.login(phone);
  await expect(mongoose.connection.db?.collection('users').insertOne({ phone })).rejects.toThrow();

  await mongoose.connection.dropDatabase();
  appendFileSync(path.join(folder, 'users.bson.gz'), 'x');
  await expect(restoreBackup(folder)).rejects.toThrow(/users is damaged/);
});
