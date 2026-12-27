import {
  decisionSchema,
  pickupDoneSchema,
  returnInputSchema,
  revisionAnswerSchema,
  revisionInputSchema,
  SUPPLIER_ORDER_STATUSES,
  versionReasonSchema,
  versionSchema,
} from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { idField, pagingFields } from '../../platform/paging';
import { acceptOrder, answerRevision, rejectOrder, reviseOrder } from './answers';
import { answerCancellation, cancelOrder } from './cancel';
import { completePickup, handleReturn, markReady, startPreparing } from './fulfil';
import { getSupplierOrder } from './lifecycle';
import { adminListOrders, getOrder, listOrders, listSupplierOrders, reorder } from './order.service';

const CUSTOMER = ['customer'] as const;
const SHOP = ['supplier_owner', 'supplier_staff'] as const;
const part = (action: string) => `/supplier-orders/:supplierOrderId/${action}`;

const customerRoutes = [
  route({
    id: 'listOrders',
    method: 'get',
    path: '/orders',
    access: CUSTOMER,
    query: z.strictObject({ status: z.enum(['OPEN', 'COMPLETED', 'CANCELLED']).optional(), ...pagingFields }),
    handle: ({ deps, actor, query }) => listOrders(deps, actor, query),
  }),
  route({
    id: 'getOrder',
    method: 'get',
    path: '/orders/:orderId',
    access: ['customer', 'support', 'admin'],
    handle: ({ deps, actor, id }) => getOrder(deps, actor, id('orderId')),
  }),
  route({
    id: 'reorder',
    method: 'post',
    path: '/orders/:orderId/reorder',
    access: CUSTOMER,
    handle: ({ deps, actor, id }) => reorder(deps, actor, id('orderId')),
  }),
  route({
    id: 'adminListOrders',
    method: 'get',
    path: '/admin/orders',
    access: ['admin', 'support'],
    query: z.strictObject({
      status: z.string().min(1).max(40).optional(),
      q: z.string().min(1).max(60).optional(),
      from: z.iso.date().optional(),
      to: z.iso.date().optional(),
      ...pagingFields,
    }),
    handle: ({ deps, query }) => adminListOrders(deps, query),
  }),
];

const partRoutes = [
  route({
    id: 'listSupplierOrders',
    method: 'get',
    path: '/supplier-orders',
    access: SHOP,
    query: z.strictObject({
      locationId: idField.optional(),
      status: z.enum(SUPPLIER_ORDER_STATUSES).optional(),
      state: z.enum(['NEW', 'OPEN', 'DONE']).optional(),
      ...pagingFields,
    }),
    handle: ({ deps, actor, query }) => listSupplierOrders(deps, actor, query),
  }),
  route({
    id: 'getSupplierOrder',
    method: 'get',
    path: '/supplier-orders/:supplierOrderId',
    access: ['customer', 'supplier_owner', 'supplier_staff', 'support', 'admin'],
    handle: ({ deps, actor, id }) => getSupplierOrder(deps, actor, id('supplierOrderId')),
  }),
  route({
    id: 'acceptOrder',
    method: 'post',
    path: part('accept'),
    access: SHOP,
    body: versionSchema,
    handle: ({ deps, actor, id, body }) => acceptOrder(deps, actor, id('supplierOrderId'), body.version),
  }),
  route({
    id: 'rejectOrder',
    method: 'post',
    path: part('reject'),
    access: SHOP,
    body: versionReasonSchema,
    handle: ({ deps, actor, id, body }) =>
      rejectOrder(deps, actor, id('supplierOrderId'), body.version, body.reason),
  }),
  route({
    id: 'reviseOrder',
    method: 'post',
    path: part('revise'),
    access: SHOP,
    body: revisionInputSchema,
    handle: ({ deps, actor, id, body }) => reviseOrder(deps, actor, id('supplierOrderId'), body),
  }),
  route({
    id: 'answerRevision',
    method: 'post',
    path: part('revision-answer'),
    access: CUSTOMER,
    body: revisionAnswerSchema,
    handle: ({ deps, actor, id, body }) =>
      answerRevision(deps, actor, id('supplierOrderId'), body.version, body.accept),
  }),
  route({
    id: 'startPreparing',
    method: 'post',
    path: part('prepare'),
    access: SHOP,
    body: versionSchema,
    handle: ({ deps, actor, id, body }) => startPreparing(deps, actor, id('supplierOrderId'), body.version),
  }),
  route({
    id: 'markReady',
    method: 'post',
    path: part('ready'),
    access: SHOP,
    body: versionSchema,
    handle: ({ deps, actor, id, body }) => markReady(deps, actor, id('supplierOrderId'), body.version),
  }),
  route({
    id: 'cancelOrder',
    method: 'post',
    path: part('cancel'),
    access: ['customer', 'admin'],
    body: versionReasonSchema,
    handle: ({ deps, actor, id, body }) =>
      cancelOrder(deps, actor, id('supplierOrderId'), body.version, body.reason),
  }),
  route({
    id: 'answerCancellation',
    method: 'post',
    path: part('cancel-answer'),
    access: SHOP,
    body: decisionSchema,
    handle: ({ deps, actor, id, body }) =>
      answerCancellation(deps, actor, id('supplierOrderId'), body.approve, body.reason),
  }),
  route({
    id: 'completePickup',
    method: 'post',
    path: part('pickup'),
    access: SHOP,
    body: pickupDoneSchema,
    handle: ({ deps, actor, id, body }) => completePickup(deps, actor, id('supplierOrderId'), body),
  }),
  route({
    id: 'handleReturn',
    method: 'post',
    path: part('return'),
    access: SHOP,
    body: returnInputSchema,
    handle: ({ deps, actor, id, body }) => handleReturn(deps, actor, id('supplierOrderId'), body),
  }),
];

export const orderRoutes = [...customerRoutes, ...partRoutes];
