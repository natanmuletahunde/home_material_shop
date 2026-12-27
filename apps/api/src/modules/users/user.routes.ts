import { userPatchSchema } from '@hm/shared';
import { route } from '../../platform/http';
import { endAllSessions, listSessions } from '../auth/session.service';
import { deleteMe, updateMe } from './user.service';

export const userRoutes = [
  route({
    id: 'getMe',
    method: 'get',
    path: '/me',
    access: 'any',
    handle: async ({ actor }) => actor.user,
  }),
  route({
    id: 'updateMe',
    method: 'patch',
    path: '/me',
    access: 'any',
    body: userPatchSchema,
    handle: ({ actor, body }) => updateMe(actor, body),
  }),
  route({
    id: 'deleteMe',
    method: 'delete',
    path: '/me',
    access: 'any',
    status: 202,
    handle: ({ actor, deps }) => deleteMe(deps, actor),
  }),
  route({
    id: 'listSessions',
    method: 'get',
    path: '/me/sessions',
    access: 'any',
    handle: ({ actor, deps }) => listSessions(deps, actor),
  }),
  route({
    id: 'logoutEverywhere',
    method: 'delete',
    path: '/me/sessions',
    access: 'any',
    handle: ({ actor, deps }) => endAllSessions(deps, actor.userId),
  }),
];
