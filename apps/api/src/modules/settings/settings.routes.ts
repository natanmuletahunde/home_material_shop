import { settingInputSchema, truckRuleSchema } from '@hm/shared';
import { route } from '../../platform/http';
import {
  createTruckRule,
  deleteTruckRule,
  listSettings,
  listTruckRules,
  updateSetting,
} from './settings.service';

const ADMIN = ['admin'] as const;

export const settingsRoutes = [
  route({
    id: 'listSettings',
    method: 'get',
    path: '/admin/settings',
    access: ADMIN,
    handle: () => listSettings(),
  }),
  route({
    id: 'updateSetting',
    method: 'put',
    path: '/admin/settings/:key',
    access: ADMIN,
    body: settingInputSchema,
    handle: ({ deps, actor, body, req }) => updateSetting(deps, actor, String(req.params.key), body),
  }),
  route({
    id: 'listTruckRules',
    method: 'get',
    path: '/admin/truck-rules',
    access: ADMIN,
    handle: () => listTruckRules(),
  }),
  route({
    id: 'createTruckRule',
    method: 'post',
    path: '/admin/truck-rules',
    access: ADMIN,
    status: 201,
    body: truckRuleSchema,
    handle: ({ deps, actor, body }) => createTruckRule(deps, actor, body),
  }),
  route({
    id: 'deleteTruckRule',
    method: 'delete',
    path: '/admin/truck-rules/:ruleId',
    access: ADMIN,
    handle: ({ deps, actor, id }) => deleteTruckRule(deps, actor, id('ruleId')),
  }),
];
