import { hideInputSchema, replySchema, reviewInputSchema } from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import { createReview, hideReview, listReviews, replyReview } from './review.service';

const paging = z.strictObject(pagingFields);

export const reviewRoutes = [
  route({
    id: 'listReviews',
    method: 'get',
    path: '/suppliers/:supplierId/reviews',
    access: 'public',
    query: paging,
    handle: ({ id, query }) => listReviews({ supplierId: id('supplierId'), hidden: false }, query),
  }),
  route({
    id: 'createReview',
    method: 'post',
    path: '/supplier-orders/:supplierOrderId/review',
    access: ['customer'],
    status: 201,
    body: reviewInputSchema,
    handle: ({ actor, id, body }) => createReview(actor, id('supplierOrderId'), body),
  }),
  route({
    id: 'replyReview',
    method: 'put',
    path: '/supplier/reviews/:reviewId/reply',
    access: ['supplier_owner'],
    body: replySchema,
    handle: ({ actor, id, body }) => replyReview(actor, id('reviewId'), body.text),
  }),
  route({
    id: 'adminListReviews',
    method: 'get',
    path: '/admin/reviews',
    access: ['admin'],
    query: paging,
    handle: ({ query }) => listReviews({}, query, true),
  }),
  route({
    id: 'hideReview',
    method: 'post',
    path: '/admin/reviews/:reviewId/visibility',
    access: ['admin'],
    body: hideInputSchema,
    handle: ({ deps, actor, id, body }) => hideReview(deps, actor, id('reviewId'), body),
  }),
];
