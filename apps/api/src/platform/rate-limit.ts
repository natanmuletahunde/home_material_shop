import type { ErrorCode } from '@hm/shared';
import { model, Schema } from 'mongoose';
import { AppError } from './errors';
import { STRICT } from './schema';

const schema = new Schema(
  {
    _id: { type: String, required: true },
    count: { type: Number, required: true },
    expiresAt: { type: Date, required: true },
  },
  { ...STRICT, collection: 'rateCounters', versionKey: false },
);
schema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const RateCounter = model('RateCounter', schema);

export interface Limit {
  name: string;
  max: number;
  windowSeconds: number;
  error?: ErrorCode;
}

/** Counts one use in a fixed time window. Stored in MongoDB, so all API processes share the count. */
export async function countUse(limit: Limit, who: string, now = Date.now()): Promise<void> {
  const windowMs = limit.windowSeconds * 1000;
  const window = Math.floor(now / windowMs);
  const id = `${limit.name}:${who}:${window}`;
  const update = { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((window + 1) * windowMs) } };
  const options = { upsert: true, returnDocument: 'after' } as const;
  // Two first uses at the same moment can collide on the new _id; the second try then finds it.
  const counter = await RateCounter.findOneAndUpdate({ _id: id }, update, options).catch(() =>
    RateCounter.findOneAndUpdate({ _id: id }, update, options),
  );
  if (counter && counter.count > limit.max) {
    const retryAfterSeconds = Math.ceil(((window + 1) * windowMs - now) / 1000);
    throw new AppError(limit.error ?? 'RATE_LIMITED', { details: { retryAfterSeconds } });
  }
}
