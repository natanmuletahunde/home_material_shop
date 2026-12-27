import path from 'node:path';
import type { Logger } from 'pino';
import { type Config, loadConfig } from './config';
import { assertDatabaseIsSetUp, connectDatabase } from './platform/database';
import { googleRoadDistance, noRoadDistance } from './platform/distance';
import type { Deps } from './platform/http';
import { createLogger } from './platform/logger';
import { ExpoPushSender, noPush } from './platform/push';
import { FileSmsSender, noSms } from './platform/sms';
import { DatabaseFileStorage, LocalFileStorage, type SignedFileStorage } from './platform/storage';

const LOCAL_FOLDER = path.resolve('../../.dev');

function chooseStorage(config: Config, now: () => Date): SignedFileStorage {
  const links = [config.PUBLIC_URL, config.JWT_SECRET, now] as const;
  if (config.STORAGE_PROVIDER === 'database') return new DatabaseFileStorage(...links);
  return new LocalFileStorage(path.join(LOCAL_FOLDER, 'files'), ...links);
}

/** What the API and the worker have in common. The settings decide which providers are used. */
export async function startProcess(): Promise<{ deps: Deps; logger: Logger; files: SignedFileStorage }> {
  const config = loadConfig(process.env);
  const logger = createLogger(config.LOG_LEVEL);
  await connectDatabase(config.MONGODB_URI);
  await assertDatabaseIsSetUp();
  const now = () => new Date();
  const files = chooseStorage(config, now);
  const deps: Deps = {
    config,
    now,
    storage: files,
    sms: config.SMS_PROVIDER === 'demo' ? noSms : new FileSmsSender(path.join(LOCAL_FOLDER, 'sms.log')),
    push: config.PUSH_PROVIDER === 'expo' ? new ExpoPushSender() : noPush,
    roads: config.GOOGLE_MAPS_API_KEY ? googleRoadDistance(config.GOOGLE_MAPS_API_KEY) : noRoadDistance,
  };
  return { deps, logger, files };
}
