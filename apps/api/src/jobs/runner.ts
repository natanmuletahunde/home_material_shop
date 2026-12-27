import { model, Schema } from 'mongoose';
import type { Logger } from 'pino';
import { isDuplicateKey } from '../platform/errors';
import type { Deps } from '../platform/http';
import { STRICT } from '../platform/schema';

const schema = new Schema(
  { _id: { type: String, required: true }, lockedUntil: { type: Date, required: true } },
  { ...STRICT, collection: 'jobLocks', versionKey: false },
);
export const JobLock = model('JobLock', schema);

export interface Job {
  name: string;
  everySeconds: number;
  run(deps: Deps): Promise<unknown>;
}

/** True for exactly one worker per interval, however many are running. */
export async function claimJob(job: Pick<Job, 'name' | 'everySeconds'>, now: Date): Promise<boolean> {
  try {
    await JobLock.findOneAndUpdate(
      { _id: job.name, lockedUntil: { $lte: now } },
      { $set: { lockedUntil: new Date(now.getTime() + job.everySeconds * 1000) } },
      { upsert: true },
    );
    return true;
  } catch (error) {
    // The lock exists and is still held, so the attempt to insert it again fails.
    if (isDuplicateKey(error)) return false;
    throw error;
  }
}

/** The first job runs every few seconds, so its lock shows whether a worker is alive. */
export async function workerIsRunning(now: Date): Promise<boolean> {
  const alive = { _id: 'send-messages', lockedUntil: { $gt: new Date(now.getTime() - 2 * 60_000) } };
  return Boolean(await JobLock.exists(alive));
}

const TICK_MS = 2000;

/** Repeats until `stop` is called. The returned promise ends when the current round is finished. */
export function startWorker(jobs: readonly Job[], deps: Deps, logger: Logger) {
  let stopping = false;
  const finished = (async () => {
    while (!stopping) {
      await runDueJobs(jobs, deps, logger);
      await new Promise((resolve) => setTimeout(resolve, TICK_MS));
    }
  })();
  return {
    stop: () => {
      stopping = true;
      return finished;
    },
  };
}

/** Runs every job that is due. One failing job does not stop the others. */
export async function runDueJobs(jobs: readonly Job[], deps: Deps, logger: Logger): Promise<void> {
  for (const job of jobs) {
    try {
      if (!(await claimJob(job, deps.now()))) continue;
      const result = await job.run(deps);
      logger.debug({ job: job.name, result }, 'Job finished');
    } catch (error) {
      logger.error({ job: job.name, err: error }, 'Job failed');
    }
  }
}
