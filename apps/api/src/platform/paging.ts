import { Types } from 'mongoose';
import { z } from 'zod';
import { invalidField } from './errors';

export const idField = z.string().regex(/^[0-9a-f]{24}$/);
export const pagingFields = {
  cursor: z.string().min(1).max(200).optional(),
  limit: z.coerce.number().int().min(1).max(50).default(20),
};

/** Lets typed text be part of a search pattern. */
export const escapeRegex = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Newest first. The cursor is the last ID seen, so new records do not shift the pages. */
export function beforeCursor(cursor: string | undefined): { _id?: { $lt: Types.ObjectId } } {
  if (!cursor) return {};
  if (!/^[0-9a-f]{24}$/.test(cursor)) {
    throw invalidField('cursor', 'is not valid');
  }
  return { _id: { $lt: new Types.ObjectId(cursor) } };
}

/** Expects one record more than the limit, which shows whether another page exists. */
export function toPage<T extends { id: string }, V>(
  records: T[],
  limit: number,
  view: (record: T) => V,
): { items: V[]; nextCursor?: string } {
  const items = records.slice(0, limit);
  const last = items.at(-1);
  return { items: items.map(view), ...(records.length > limit && last ? { nextCursor: last.id } : {}) };
}

/** For lists that are sorted in memory: the cursor is the position of the next record. */
export function pageOf<T>(all: readonly T[], cursor: string | undefined, limit: number) {
  if (cursor && !/^\d{1,6}$/.test(cursor)) throw invalidField('cursor', 'is not valid');
  const start = Number(cursor ?? 0);
  const next = start + limit;
  return { items: all.slice(start, next), ...(next < all.length ? { nextCursor: String(next) } : {}) };
}
