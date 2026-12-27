import { createHash } from 'node:crypto';
import { createReadStream, createWriteStream, existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { createGunzip, createGzip } from 'node:zlib';
import mongoose from 'mongoose';
import { JobLock } from '../jobs/runner';
import { OtpChallenge, Session } from '../modules/auth/auth.models';
import { MODELS, setupDatabase } from './database';
import { RateCounter } from './rate-limit';

const { BSON } = mongoose.mongo;
const LIST = 'backup.json';
const BATCH_BYTES = 8_000_000;
const BATCH_COUNT = 500;

/** Logins and counters are not kept. After a restore everybody logs in again. */
const TEMPORARY: readonly unknown[] = [Session, OtpChallenge, RateCounter, JobLock];
const NAMES = MODELS.filter((model) => !TEMPORARY.includes(model)).map(
  (model) => model.collection.collectionName,
);

interface BackupList {
  createdAt: string;
  collections: Record<string, { count: number; sha256: string }>;
}
const fileOf = (folder: string, name: string) => path.join(folder, `${name}.bson.gz`);

async function fingerprint(file: string): Promise<string> {
  const hash = createHash('sha256');
  for await (const part of createReadStream(file)) hash.update(part);
  return hash.digest('hex');
}
function database() {
  const { db } = mongoose.connection;
  if (!db) throw new Error('Not connected');
  return db;
}

/**
 * Writes every collection into a folder, all from the same moment. The files have the format of
 * "mongodump --gzip", so the official MongoDB tools can read them too.
 */
export async function writeBackup(folder: string, now: Date): Promise<BackupList> {
  await mkdir(folder, { recursive: true });
  if ((await readdir(folder)).length > 0) throw new Error(`The folder ${folder} is not empty.`);
  const db = database();
  const session = mongoose.connection.getClient().startSession({ snapshot: true });
  const list: BackupList = { createdAt: now.toISOString(), collections: {} };
  try {
    for (const name of NAMES) {
      let count = 0;
      const records = async function* () {
        for await (const record of db.collection(name).find({}, { session, promoteValues: false })) {
          count += 1;
          yield Buffer.from(BSON.serialize(record));
        }
      };
      const file = fileOf(folder, name);
      await pipeline(Readable.from(records()), createGzip(), createWriteStream(file, { mode: 0o600 }));
      list.collections[name] = { count, sha256: await fingerprint(file) };
    }
  } finally {
    await session.endSession();
  }
  // Written last: a folder without this list is an unfinished backup.
  await writeFile(path.join(folder, LIST), JSON.stringify(list, null, 2));
  return list;
}

/** Each record begins with its own length. */
async function* readRecords(file: string): AsyncGenerator<Buffer> {
  let rest = Buffer.alloc(0);
  for await (const part of createReadStream(file).pipe(createGunzip())) {
    rest = Buffer.concat([rest, part]);
    let start = 0;
    while (rest.length - start >= 4) {
      const length = rest.readInt32LE(start);
      if (rest.length - start < length) break;
      yield rest.subarray(start, start + length);
      start += length;
    }
    rest = rest.subarray(start);
  }
  if (rest.length > 0) throw new Error(`${file} ends in the middle of a record.`);
}

/** Puts a backup into an empty database. Existing data is never overwritten. */
export async function restoreBackup(folder: string): Promise<BackupList> {
  const listFile = path.join(folder, LIST);
  if (!existsSync(listFile)) throw new Error(`${folder} holds no complete backup.`);
  const list = JSON.parse(await readFile(listFile, 'utf8')) as BackupList;
  for (const [name, { sha256 }] of Object.entries(list.collections)) {
    if (!NAMES.includes(name)) throw new Error(`Unknown collection ${name}.`);
    if ((await fingerprint(fileOf(folder, name))) !== sha256) throw new Error(`${name} is damaged.`);
  }
  const db = database();
  await setupDatabase();
  for (const name of NAMES) {
    if (await db.collection(name).findOne({}, { projection: { _id: 1 } })) {
      throw new Error(`The database is not empty (${name}). Restore into a new, empty database.`);
    }
  }
  for (const [name, { count }] of Object.entries(list.collections)) {
    let batch: Record<string, unknown>[] = [];
    let bytes = 0;
    let restored = 0;
    const flush = async () => {
      if (batch.length > 0) await db.collection(name).insertMany(batch);
      restored += batch.length;
      batch = [];
      bytes = 0;
    };
    for await (const record of readRecords(fileOf(folder, name))) {
      batch.push(BSON.deserialize(record, { promoteValues: false }));
      bytes += record.length;
      if (bytes >= BATCH_BYTES || batch.length >= BATCH_COUNT) await flush();
    }
    await flush();
    if (restored !== count) throw new Error(`${name}: ${restored} of ${count} records.`);
  }
  return list;
}
