import {
  documentInputSchema,
  evidenceSchema,
  invitationAnswerSchema,
  locationInputSchema,
  SUPPLIER_STATUSES,
  staffInviteSchema,
  supplierDecisionSchema,
  supplierInputSchema,
  vehicleInputSchema,
} from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { pagingFields } from '../../platform/paging';
import {
  createLocation,
  createVehicle,
  listLocations,
  listVehicles,
  removeLocation,
  removeVehicle,
  updateLocation,
  updateVehicle,
} from './branch.service';
import { answerInvitation, inviteMember, listInvitations, listMembers, removeMember } from './member.service';
import {
  addDocument,
  createSupplier,
  documentLink,
  getOwnSupplier,
  getPublicSupplier,
  ownSupplierId,
  submitSupplier,
  updateSupplier,
} from './supplier.service';
import {
  confirmLocation,
  decideSupplier,
  getSupplierFile,
  listSuppliers,
  openDocument,
} from './verification.service';

const OWNER = ['supplier_owner'] as const;
const OWNER_AND_STAFF = ['supplier_owner', 'supplier_staff'] as const;

const publicRoutes = [
  route({
    id: 'getSupplier',
    method: 'get',
    path: '/suppliers/:supplierId',
    access: 'public',
    handle: ({ deps, id }) => getPublicSupplier(deps, id('supplierId')),
  }),
];

const businessRoutes = [
  route({
    id: 'createSupplier',
    method: 'post',
    path: '/supplier/profile',
    access: 'any',
    status: 201,
    body: supplierInputSchema,
    handle: ({ deps, actor, body }) => createSupplier(deps, actor, body),
  }),
  route({
    id: 'getOwnSupplier',
    method: 'get',
    path: '/supplier/profile',
    access: OWNER,
    handle: ({ actor }) => getOwnSupplier(actor),
  }),
  route({
    id: 'updateSupplier',
    method: 'put',
    path: '/supplier/profile',
    access: OWNER,
    body: supplierInputSchema,
    handle: ({ deps, actor, body }) => updateSupplier(deps, actor, body),
  }),
  route({
    id: 'addDocument',
    method: 'post',
    path: '/supplier/documents',
    access: OWNER,
    status: 201,
    body: documentInputSchema,
    handle: ({ deps, actor, body }) => addDocument(deps, actor, body),
  }),
  route({
    id: 'openOwnDocument',
    method: 'get',
    path: '/supplier/documents/:documentId',
    access: OWNER,
    handle: ({ deps, actor, id }) => documentLink(deps, ownSupplierId(actor), id('documentId')),
  }),
  route({
    id: 'submitSupplier',
    method: 'post',
    path: '/supplier/submit',
    access: OWNER,
    handle: ({ deps, actor }) => submitSupplier(deps, actor),
  }),
];

const branchRoutes = [
  route({
    id: 'listLocations',
    method: 'get',
    path: '/supplier/locations',
    access: OWNER_AND_STAFF,
    handle: ({ actor }) => listLocations(actor),
  }),
  route({
    id: 'createLocation',
    method: 'post',
    path: '/supplier/locations',
    access: OWNER,
    status: 201,
    body: locationInputSchema,
    handle: ({ actor, body }) => createLocation(actor, body),
  }),
  route({
    id: 'updateLocation',
    method: 'put',
    path: '/supplier/locations/:locationId',
    access: OWNER,
    body: locationInputSchema,
    handle: ({ actor, body, id }) => updateLocation(actor, id('locationId'), body),
  }),
  route({
    id: 'removeLocation',
    method: 'delete',
    path: '/supplier/locations/:locationId',
    access: OWNER,
    handle: ({ actor, id }) => removeLocation(actor, id('locationId')),
  }),
  route({
    id: 'listVehicles',
    method: 'get',
    path: '/supplier/vehicles',
    access: OWNER_AND_STAFF,
    handle: ({ actor }) => listVehicles(actor),
  }),
  route({
    id: 'createVehicle',
    method: 'post',
    path: '/supplier/vehicles',
    access: OWNER,
    status: 201,
    body: vehicleInputSchema,
    handle: ({ actor, body }) => createVehicle(actor, body),
  }),
  route({
    id: 'updateVehicle',
    method: 'put',
    path: '/supplier/vehicles/:vehicleId',
    access: OWNER,
    body: vehicleInputSchema,
    handle: ({ actor, body, id }) => updateVehicle(actor, id('vehicleId'), body),
  }),
  route({
    id: 'removeVehicle',
    method: 'delete',
    path: '/supplier/vehicles/:vehicleId',
    access: OWNER,
    handle: ({ actor, id }) => removeVehicle(actor, id('vehicleId')),
  }),
];

const memberRoutes = [
  route({
    id: 'listMembers',
    method: 'get',
    path: '/supplier/members',
    access: OWNER,
    handle: ({ deps, actor }) => listMembers(deps, actor),
  }),
  route({
    id: 'inviteMember',
    method: 'post',
    path: '/supplier/members',
    access: OWNER,
    status: 201,
    body: staffInviteSchema,
    handle: ({ deps, actor, body }) => inviteMember(deps, actor, body),
  }),
  route({
    id: 'removeMember',
    method: 'delete',
    path: '/supplier/members/:memberId',
    access: OWNER,
    handle: ({ deps, actor, id }) => removeMember(deps, actor, id('memberId')),
  }),
  route({
    id: 'listInvitations',
    method: 'get',
    path: '/me/invitations',
    access: 'any',
    handle: ({ deps, actor }) => listInvitations(deps, actor),
  }),
  route({
    id: 'answerInvitation',
    method: 'post',
    path: '/me/invitations/:invitationId',
    access: 'any',
    body: invitationAnswerSchema,
    handle: ({ deps, actor, body, id }) => answerInvitation(deps, actor, id('invitationId'), body.accept),
  }),
];

const adminRoutes = [
  route({
    id: 'adminListSuppliers',
    method: 'get',
    path: '/admin/suppliers',
    access: ['admin', 'support'],
    query: z.strictObject({
      status: z.enum(SUPPLIER_STATUSES).optional(),
      q: z.string().min(1).max(100).optional(),
      locationCheck: z.literal('NEEDED').optional(),
      ...pagingFields,
    }),
    handle: ({ actor, query }) => listSuppliers(actor, query),
  }),
  route({
    id: 'adminGetSupplier',
    method: 'get',
    path: '/admin/suppliers/:supplierId',
    access: ['admin', 'support'],
    handle: ({ actor, id }) => getSupplierFile(actor, id('supplierId')),
  }),
  route({
    id: 'openDocument',
    method: 'get',
    path: '/admin/suppliers/:supplierId/documents/:documentId',
    access: ['admin'],
    handle: ({ deps, actor, id }) => openDocument(deps, actor, id('supplierId'), id('documentId')),
  }),
  route({
    id: 'decideSupplier',
    method: 'post',
    path: '/admin/suppliers/:supplierId/decision',
    access: ['admin'],
    body: supplierDecisionSchema,
    handle: ({ deps, actor, body, id }) => decideSupplier(deps, actor, id('supplierId'), body),
  }),
  route({
    id: 'confirmLocation',
    method: 'post',
    path: '/admin/suppliers/:supplierId/locations/:locationId/confirm',
    access: ['admin'],
    body: evidenceSchema,
    handle: ({ deps, actor, body, id }) =>
      confirmLocation(deps, actor, id('supplierId'), id('locationId'), body.evidence),
  }),
];

export const supplierRoutes = [
  ...publicRoutes,
  ...businessRoutes,
  ...branchRoutes,
  ...memberRoutes,
  ...adminRoutes,
];
