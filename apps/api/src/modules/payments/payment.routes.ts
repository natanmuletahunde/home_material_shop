import {
  decisionSchema,
  PAYMENT_STATUSES,
  paymentAnswerSchema,
  paymentDecisionSchema,
  paymentInputSchema,
  REFUND_STATUSES,
  refundInputSchema,
  refundProofSchema,
} from '@hm/shared';
import { z } from 'zod';
import { idempotencyKey, route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import { ownSupplierId } from '../suppliers/supplier.service';
import {
  adminListPayments,
  confirmPayment,
  decidePayment,
  listOrderPayments,
  recordPayment,
} from './payment.service';
import { confirmRefund, createRefund, decideRefund, listRefunds, proveRefund } from './refund.service';

const STAFF = ['admin', 'support'] as const;
const OWNER = ['supplier_owner'] as const;
const paging = z.strictObject(pagingFields);

export const paymentRoutes = [
  route({
    id: 'listOrderPayments',
    method: 'get',
    path: '/supplier-orders/:supplierOrderId/payments',
    access: ['customer', 'supplier_owner', 'supplier_staff', 'support', 'admin'],
    handle: ({ actor, id }) => listOrderPayments(actor, id('supplierOrderId')),
  }),
  route({
    id: 'recordPayment',
    method: 'post',
    path: '/supplier-orders/:supplierOrderId/payments',
    access: ['customer', 'supplier_owner', 'supplier_staff', 'driver'],
    status: 201,
    body: paymentInputSchema,
    handle: ({ deps, actor, id, body, req }) =>
      recordPayment(deps, actor, id('supplierOrderId'), idempotencyKey(req), body),
  }),
  route({
    id: 'confirmPayment',
    method: 'post',
    path: '/payments/:paymentId/confirmation',
    access: ['supplier_owner', 'supplier_staff'],
    body: paymentAnswerSchema,
    handle: ({ deps, actor, id, body }) => confirmPayment(deps, actor, id('paymentId'), body),
  }),
  route({
    id: 'adminListPayments',
    method: 'get',
    path: '/admin/payments',
    access: STAFF,
    query: z.strictObject({
      status: z.enum(PAYMENT_STATUSES).optional(),
      flag: z.literal('OVER_CASH_LIMIT').optional(),
      ...pagingFields,
    }),
    handle: ({ query }) => adminListPayments(query),
  }),
  route({
    id: 'decidePayment',
    method: 'post',
    path: '/admin/payments/:paymentId/decision',
    access: ['admin'],
    body: paymentDecisionSchema,
    handle: ({ deps, actor, id, body }) => decidePayment(deps, actor, id('paymentId'), body),
  }),
  route({
    id: 'listOwnRefunds',
    method: 'get',
    path: '/supplier/refunds',
    access: OWNER,
    query: paging,
    handle: ({ deps, actor, query }) => listRefunds(deps, { supplierId: ownSupplierId(actor) }, query),
  }),
  route({
    id: 'listMyRefunds',
    method: 'get',
    path: '/refunds',
    access: ['customer'],
    query: paging,
    handle: ({ deps, actor, query }) => listRefunds(deps, { customerId: actor.userId }, query),
  }),
  route({
    id: 'proveRefund',
    method: 'post',
    path: '/refunds/:refundId/proof',
    access: OWNER,
    body: refundProofSchema,
    handle: ({ deps, actor, id, body }) => proveRefund(deps, actor, id('refundId'), body),
  }),
  route({
    id: 'confirmRefund',
    method: 'post',
    path: '/refunds/:refundId/confirmation',
    access: ['customer'],
    body: paymentAnswerSchema,
    handle: ({ deps, actor, id, body }) => confirmRefund(deps, actor, id('refundId'), body),
  }),
  route({
    id: 'adminListRefunds',
    method: 'get',
    path: '/admin/refunds',
    access: STAFF,
    query: z.strictObject({ status: z.enum(REFUND_STATUSES).optional(), ...pagingFields }),
    handle: ({ deps, query }) => listRefunds(deps, {}, query),
  }),
  route({
    id: 'createRefund',
    method: 'post',
    path: '/admin/refunds',
    access: STAFF,
    status: 201,
    body: refundInputSchema,
    handle: ({ deps, actor, body, req }) => createRefund(deps, actor, idempotencyKey(req), body),
  }),
  route({
    id: 'decideRefund',
    method: 'post',
    path: '/admin/refunds/:refundId/decision',
    access: ['admin'],
    body: decisionSchema,
    handle: ({ deps, actor, id, body }) => decideRefund(deps, actor, id('refundId'), body),
  }),
];
