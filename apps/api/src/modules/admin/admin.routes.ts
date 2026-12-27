import {
  assistedOrderSchema,
  assistedQuoteSchema,
  assistedStartSchema,
  REPORTS,
  ROLES,
  staffAccountSchema,
  userAdminPatchSchema,
} from '@hm/shared';
import { z } from 'zod';
import { AppError } from '../../platform/errors';
import { idempotencyKey, route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import { ownSupplierId } from '../suppliers/supplier.service';
import {
  createStaff,
  dashboard,
  listUsers,
  placeAssistedOrder,
  quoteAssistedOrder,
  startAssistedOrder,
  updateUser,
} from './admin.service';
import { adminReport, salesReport } from './report.service';

const STAFF = ['admin', 'support'] as const;
const ADMIN = ['admin'] as const;
const period = { from: z.iso.date().optional(), to: z.iso.date().optional() };

export const adminRoutes = [
  route({
    id: 'adminDashboard',
    method: 'get',
    path: '/admin/dashboard',
    access: STAFF,
    handle: ({ deps }) => dashboard(deps),
  }),
  route({
    id: 'adminListUsers',
    method: 'get',
    path: '/admin/users',
    access: STAFF,
    query: z.strictObject({
      q: z.string().min(1).max(60).optional(),
      role: z.enum(ROLES).optional(),
      ...pagingFields,
    }),
    handle: ({ query }) => listUsers(query),
  }),
  route({
    id: 'adminUpdateUser',
    method: 'patch',
    path: '/admin/users/:userId',
    access: ADMIN,
    body: userAdminPatchSchema,
    handle: ({ deps, actor, id, body }) => updateUser(deps, actor, id('userId'), body),
  }),
  route({
    id: 'createStaff',
    method: 'post',
    path: '/admin/staff',
    access: ADMIN,
    status: 201,
    body: staffAccountSchema,
    handle: ({ deps, actor, body }) => createStaff(deps, actor, body),
  }),
  route({
    id: 'startAssistedOrder',
    method: 'post',
    path: '/admin/assisted-orders/otp',
    access: STAFF,
    status: 202,
    body: assistedStartSchema,
    handle: ({ deps, actor, body }) => startAssistedOrder(deps, actor, body.phone),
  }),
  route({
    id: 'quoteAssistedOrder',
    method: 'post',
    path: '/admin/assisted-orders/quote',
    access: STAFF,
    body: assistedQuoteSchema,
    handle: ({ deps, body }) => quoteAssistedOrder(deps, body),
  }),
  route({
    id: 'placeAssistedOrder',
    method: 'post',
    path: '/admin/assisted-orders',
    access: STAFF,
    status: 201,
    body: assistedOrderSchema,
    handle: ({ deps, actor, body, req }) => placeAssistedOrder(deps, actor, idempotencyKey(req), body),
  }),
  route({
    id: 'adminReport',
    method: 'get',
    path: '/admin/reports/:reportName',
    access: ADMIN,
    query: z.strictObject(period),
    handle: ({ deps, query, req }) => {
      const name = REPORTS.find((report) => report === req.params.reportName);
      if (!name) throw new AppError('NOT_FOUND');
      return adminReport(deps, name, query);
    },
  }),
  route({
    id: 'salesReport',
    method: 'get',
    path: '/supplier/reports/sales',
    access: ['supplier_owner'],
    query: z.strictObject({ ...period, groupBy: z.enum(['DAY', 'PRODUCT', 'LOCATION']).default('DAY') }),
    handle: ({ deps, actor, query }) => salesReport(deps, ownSupplierId(actor), query),
  }),
];
