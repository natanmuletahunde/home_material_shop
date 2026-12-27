import {
  assignSchema,
  DELIVERY_STATUSES,
  deliveryAnswerSchema,
  deliveryCompleteSchema,
  deliveryEventSchema,
  deliveryFailSchema,
} from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import { ownSupplierId } from '../suppliers/supplier.service';
import {
  addDeliveryEvent,
  answerDelivery,
  assignDelivery,
  completeDelivery,
  failDelivery,
  getDelivery,
  listDeliveries,
  listDrivers,
} from './delivery.service';

const SHOP = ['supplier_owner', 'supplier_staff'] as const;
const CARRIER = ['driver', 'supplier_owner', 'supplier_staff'] as const;

export const deliveryRoutes = [
  route({
    id: 'listDrivers',
    method: 'get',
    path: '/supplier/drivers',
    access: SHOP,
    handle: ({ actor }) => listDrivers(actor),
  }),
  route({
    id: 'assignDelivery',
    method: 'post',
    path: '/supplier-orders/:supplierOrderId/delivery',
    access: SHOP,
    body: assignSchema,
    handle: ({ deps, actor, id, body }) => assignDelivery(deps, actor, id('supplierOrderId'), body),
  }),
  route({
    id: 'listDeliveries',
    method: 'get',
    path: '/deliveries',
    access: ['driver'],
    query: z.strictObject({ state: z.enum(['OPEN', 'DONE']).optional(), ...pagingFields }),
    handle: ({ deps, actor, query }) =>
      listDeliveries(deps, { driverId: actor.userId, supplierId: ownSupplierId(actor) }, query),
  }),
  route({
    id: 'getDelivery',
    method: 'get',
    path: '/deliveries/:deliveryId',
    access: ['driver', 'supplier_owner', 'supplier_staff', 'support', 'admin'],
    handle: ({ deps, actor, id }) => getDelivery(deps, actor, id('deliveryId')),
  }),
  route({
    id: 'addDeliveryEvent',
    method: 'post',
    path: '/deliveries/:deliveryId/events',
    access: CARRIER,
    body: deliveryEventSchema,
    handle: ({ deps, actor, id, body }) => addDeliveryEvent(deps, actor, id('deliveryId'), body),
  }),
  route({
    id: 'completeDelivery',
    method: 'post',
    path: '/deliveries/:deliveryId/complete',
    access: CARRIER,
    body: deliveryCompleteSchema,
    handle: ({ deps, actor, id, body }) => completeDelivery(deps, actor, id('deliveryId'), body),
  }),
  route({
    id: 'failDelivery',
    method: 'post',
    path: '/deliveries/:deliveryId/fail',
    access: CARRIER,
    body: deliveryFailSchema,
    handle: ({ deps, actor, id, body }) => failDelivery(deps, actor, id('deliveryId'), body),
  }),
  route({
    id: 'answerDelivery',
    method: 'post',
    path: '/deliveries/:deliveryId/customer-answer',
    access: ['customer'],
    body: deliveryAnswerSchema,
    handle: ({ deps, actor, id, body }) => answerDelivery(deps, actor, id('deliveryId'), body),
  }),
  route({
    id: 'adminListDeliveries',
    method: 'get',
    path: '/admin/deliveries',
    access: ['admin', 'support'],
    query: z.strictObject({ status: z.enum(DELIVERY_STATUSES).optional(), ...pagingFields }),
    handle: ({ deps, query }) => listDeliveries(deps, {}, query),
  }),
];
