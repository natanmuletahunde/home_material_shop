import { randomUUID } from 'node:crypto';
import { MAX_UPLOAD_BYTES, type UploadTicket, type UploadType, type uploadRequestSchema } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import type { z } from 'zod';
import { AppError } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { countUse, type Limit } from '../../platform/rate-limit';
import { detectType } from '../../platform/storage';
import { Upload } from './upload.model';

export const LINK_MS = 5 * 60_000;
const ATTACH_MS = 24 * 60 * 60_000;
const PER_USER: Limit = { name: 'upload', max: 60, windowSeconds: 3600 };

export async function createUpload(
  deps: Deps,
  actor: Actor,
  input: z.output<typeof uploadRequestSchema>,
): Promise<UploadTicket> {
  const now = deps.now().getTime();
  await countUse(PER_USER, actor.userId, now);
  const storageKey = `${input.purpose.toLowerCase()}/${randomUUID()}`;
  const upload = await Upload.create({
    ownerId: actor.userId,
    purpose: input.purpose,
    contentType: input.contentType,
    storageKey,
    attachBefore: new Date(now + ATTACH_MS),
  });
  const expiresAt = new Date(now + LINK_MS);
  return {
    uploadId: upload.id,
    url: await deps.storage.uploadLink(storageKey, input.contentType, input.sizeBytes, expiresAt),
    expiresAt: expiresAt.toISOString(),
  };
}

export interface StoredFile {
  storageKey: string;
  contentType: UploadType;
}

/** Checks the real content before the file is attached to anything. */
export async function checkUpload(
  deps: Deps,
  actor: Actor,
  uploadId: string,
  purpose: string,
): Promise<StoredFile> {
  const upload = await Upload.findOne({
    _id: uploadId,
    ownerId: actor.userId,
    purpose,
    usedAt: null,
    attachBefore: { $gt: deps.now() },
  });
  const file = upload && (await deps.storage.inspect(upload.storageKey));
  if (!file || file.sizeBytes > MAX_UPLOAD_BYTES || detectType(file.head) !== upload.contentType) {
    throw new AppError('UPLOAD_INVALID');
  }
  return { storageKey: upload.storageKey, contentType: upload.contentType };
}

/** Part of the transaction that attaches the file, so one upload cannot be used twice. */
export async function markUploadUsed(deps: Deps, uploadId: string, session: ClientSession): Promise<void> {
  const used = await Upload.updateOne(
    { _id: uploadId, usedAt: null },
    { $set: { usedAt: deps.now() } },
    { session },
  );
  if (used.modifiedCount !== 1) throw new AppError('UPLOAD_INVALID');
}

/** Job: removes files that were sent but never attached. */
export async function removeUnusedUploads(deps: Deps): Promise<number> {
  const unused = await Upload.find({ usedAt: null, attachBefore: { $lt: deps.now() } }).limit(500);
  for (const upload of unused) {
    await deps.storage.remove(upload.storageKey);
    await Upload.deleteOne({ _id: upload._id, usedAt: null });
  }
  return unused.length;
}
