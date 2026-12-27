import {
  COMPLAINT_STATUSES,
  complaintDecisionSchema,
  complaintInputSchema,
  messageInputSchema,
} from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import {
  addComplaintMessage,
  createComplaint,
  decideComplaint,
  getComplaint,
  listComplaints,
} from './complaint.service';

const INVOLVED = ['customer', 'supplier_owner', 'supplier_staff', 'support', 'admin'] as const;

export const complaintRoutes = [
  route({
    id: 'listComplaints',
    method: 'get',
    path: '/complaints',
    access: INVOLVED,
    query: z.strictObject({ status: z.enum(COMPLAINT_STATUSES).optional(), ...pagingFields }),
    handle: ({ deps, actor, query }) => listComplaints(deps, actor, query),
  }),
  route({
    id: 'createComplaint',
    method: 'post',
    path: '/complaints',
    access: ['customer'],
    status: 201,
    body: complaintInputSchema,
    handle: ({ deps, actor, body }) => createComplaint(deps, actor, body),
  }),
  route({
    id: 'getComplaint',
    method: 'get',
    path: '/complaints/:complaintId',
    access: INVOLVED,
    handle: ({ deps, actor, id }) => getComplaint(deps, actor, id('complaintId')),
  }),
  route({
    id: 'addComplaintMessage',
    method: 'post',
    path: '/complaints/:complaintId/messages',
    access: INVOLVED,
    body: messageInputSchema,
    handle: ({ deps, actor, id, body }) => addComplaintMessage(deps, actor, id('complaintId'), body),
  }),
  route({
    id: 'decideComplaint',
    method: 'post',
    path: '/complaints/:complaintId/decision',
    access: ['admin'],
    body: complaintDecisionSchema,
    handle: ({ deps, actor, id, body }) => decideComplaint(deps, actor, id('complaintId'), body),
  }),
];
