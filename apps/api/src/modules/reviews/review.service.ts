/** Only customers whose order is completed can write a review, once for each order (FR-REV-01). */
import type { Page, ReviewInput, ReviewView } from '@hm/shared';
import type { ClientSession } from 'mongoose';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor, Deps } from '../../platform/http';
import { beforeCursor, toPage } from '../../platform/paging';
import { writeAudit } from '../audit/audit.model';
import { findPart, requireStatus, savePart } from '../orders/lifecycle';
import { Supplier } from '../suppliers/supplier.models';
import { ownSupplierId } from '../suppliers/supplier.service';
import { User } from '../users/user.model';
import { Review, type ReviewDocument } from './review.model';

/** The public sees only the first name of a customer. */
async function views(reviews: readonly ReviewDocument[], forAdmin: boolean): Promise<ReviewView[]> {
  const authors = await User.find({ _id: { $in: reviews.map((review) => review.customerId) } });
  const suppliers = forAdmin
    ? await Supplier.find({ _id: { $in: reviews.map((review) => review.supplierId) } })
    : [];
  return reviews.map((review) => {
    const author = authors.find((user) => user._id.equals(review.customerId));
    const supplier = suppliers.find((item) => item._id.equals(review.supplierId));
    return {
      id: review.id,
      review: { rating: review.rating, ...(review.text ? { text: review.text } : {}) },
      authorName: author?.status === 'ACTIVE' ? (author.name.split(' ')[0] ?? '-') : '-',
      ...(review.reply ? { reply: review.reply } : {}),
      ...(forAdmin ? { hidden: review.hidden } : {}),
      ...(supplier ? { supplierName: supplier.tradeName } : {}),
      at: review.createdAt.toISOString(),
    };
  });
}
async function view(review: ReviewDocument, forAdmin = false): Promise<ReviewView> {
  const [result] = await views([review], forAdmin);
  if (!result) throw new Error('Review was not found');
  return result;
}

const count = (review: ReviewDocument, sign: 1 | -1, session: ClientSession) =>
  Supplier.updateOne(
    { _id: review.supplierId },
    { $inc: { ratingSum: sign * review.rating, ratingCount: sign } },
    { session },
  );

export async function createReview(
  actor: Actor,
  supplierOrderId: string,
  input: ReviewInput,
): Promise<ReviewView> {
  const review = await inTransaction(async (session) => {
    const part = await findPart(actor, supplierOrderId, session);
    requireStatus(part, 'COMPLETED');
    const [created] = await Review.create(
      [{ supplierOrderId, supplierId: part.supplierId, customerId: actor.userId, ...input }],
      { session },
    );
    if (!created) throw new Error('Review was not created');
    await count(created, 1, session);
    part.reviewed = true;
    await savePart(part, session);
    return created;
  }).catch((error: unknown) => {
    throw isDuplicateKey(error) ? new AppError('ALREADY_EXISTS') : error;
  });
  return view(review);
}

export async function listReviews(
  filter: Record<string, unknown>,
  { cursor, limit }: { cursor?: string; limit: number },
  forAdmin = false,
): Promise<Page<ReviewView>> {
  const reviews = await Review.find({ ...filter, ...beforeCursor(cursor) })
    .sort({ _id: -1 })
    .limit(limit + 1);
  const page = toPage(reviews, limit, (review) => review);
  return { ...page, items: await views(page.items, forAdmin) };
}

export async function replyReview(actor: Actor, reviewId: string, text: string): Promise<ReviewView> {
  const review = await Review.findOneAndUpdate(
    { _id: reviewId, supplierId: ownSupplierId(actor), hidden: false },
    { $set: { reply: text } },
    { returnDocument: 'after' },
  );
  if (!review) throw new AppError('NOT_FOUND');
  return view(review);
}

export async function hideReview(
  deps: Deps,
  actor: Actor,
  reviewId: string,
  { hidden, reason }: { hidden: boolean; reason: string },
): Promise<ReviewView> {
  const review = await inTransaction(async (session) => {
    const found = await Review.findById(reviewId).session(session);
    if (!found) throw new AppError('NOT_FOUND');
    if (found.hidden === hidden) return found;
    found.hidden = hidden;
    await found.save({ session });
    await count(found, hidden ? -1 : 1, session);
    const target = { type: 'review', id: reviewId };
    await writeAudit(deps, actor, 'REVIEW_VISIBILITY', target, { after: { hidden, reason } }, session);
    return found;
  });
  return view(review, true);
}
