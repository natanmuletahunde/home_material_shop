import { pushTokenSchema } from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import {
  listNotifications,
  readAllNotifications,
  readNotification,
  setPushToken,
} from './notification.service';

export const notificationRoutes = [
  route({
    id: 'setPushToken',
    method: 'put',
    path: '/me/push-token',
    access: 'any',
    body: pushTokenSchema,
    handle: ({ actor, body }) => setPushToken(actor, body),
  }),
  route({
    id: 'listNotifications',
    method: 'get',
    path: '/notifications',
    access: 'any',
    query: z.strictObject(pagingFields),
    handle: ({ deps, actor, query }) => listNotifications(deps, actor, query),
  }),
  route({
    id: 'readNotification',
    method: 'post',
    path: '/notifications/:notificationId/read',
    access: 'any',
    handle: ({ deps, actor, id }) => readNotification(deps, actor, id('notificationId')),
  }),
  route({
    id: 'readAllNotifications',
    method: 'post',
    path: '/notifications/read-all',
    access: 'any',
    handle: ({ deps, actor }) => readAllNotifications(deps, actor),
  }),
];
