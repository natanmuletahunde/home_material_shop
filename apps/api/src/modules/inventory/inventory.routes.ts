import { stockAdjustSchema } from '@hm/shared';
import { z } from 'zod';
import { idempotencyKey, route } from '../../platform/http';
import { idField, pagingFields } from '../../platform/paging';
import { adjustStock, listStock, stockHistory } from './inventory.service';

const OWNER_AND_STAFF = ['supplier_owner', 'supplier_staff'] as const;

export const inventoryRoutes = [
  route({
    id: 'listStock',
    method: 'get',
    path: '/supplier/inventory',
    access: OWNER_AND_STAFF,
    query: z.strictObject({
      locationId: idField.optional(),
      lowOnly: z.enum(['true', 'false']).optional(),
      ...pagingFields,
    }),
    handle: ({ actor, query }) => listStock(actor, query),
  }),
  route({
    id: 'adjustStock',
    method: 'post',
    path: '/supplier/inventory/:offerId/adjustments',
    access: OWNER_AND_STAFF,
    body: stockAdjustSchema,
    handle: ({ deps, actor, body, id, req }) =>
      adjustStock(deps, actor, id('offerId'), body, idempotencyKey(req)),
  }),
  route({
    id: 'stockHistory',
    method: 'get',
    path: '/supplier/inventory/:offerId/history',
    access: OWNER_AND_STAFF,
    query: z.strictObject(pagingFields),
    handle: ({ actor, query, id }) => stockHistory(actor, id('offerId'), query),
  }),
];
