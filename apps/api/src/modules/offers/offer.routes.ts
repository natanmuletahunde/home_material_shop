import {
  confirmPricesSchema,
  hideInputSchema,
  OFFER_STATES,
  offerInputSchema,
  offerPatchSchema,
} from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { idField, pagingFields } from '../../platform/paging';
import { confirmPrices, createOffer, getOffer, hideOffer, listOffers, updateOffer } from './offer.service';

const OWNER_AND_STAFF = ['supplier_owner', 'supplier_staff'] as const;

export const offerRoutes = [
  route({
    id: 'listOffers',
    method: 'get',
    path: '/supplier/offers',
    access: OWNER_AND_STAFF,
    query: z.strictObject({
      locationId: idField.optional(),
      state: z.enum(OFFER_STATES).optional(),
      ...pagingFields,
    }),
    handle: ({ deps, actor, query }) => listOffers(deps, actor, query),
  }),
  route({
    id: 'createOffer',
    method: 'post',
    path: '/supplier/offers',
    access: OWNER_AND_STAFF,
    status: 201,
    body: offerInputSchema,
    handle: ({ deps, actor, body }) => createOffer(deps, actor, body),
  }),
  route({
    id: 'getOffer',
    method: 'get',
    path: '/supplier/offers/:offerId',
    access: OWNER_AND_STAFF,
    handle: ({ actor, id }) => getOffer(actor, id('offerId')),
  }),
  route({
    id: 'updateOffer',
    method: 'patch',
    path: '/supplier/offers/:offerId',
    access: OWNER_AND_STAFF,
    body: offerPatchSchema,
    handle: ({ deps, actor, body, id }) => updateOffer(deps, actor, id('offerId'), body),
  }),
  route({
    id: 'confirmPrices',
    method: 'post',
    path: '/supplier/offers/confirm-prices',
    access: OWNER_AND_STAFF,
    body: confirmPricesSchema,
    handle: ({ deps, actor, body }) => confirmPrices(deps, actor, body),
  }),
  route({
    id: 'hideOffer',
    method: 'post',
    path: '/admin/offers/:offerId/visibility',
    access: ['admin'],
    body: hideInputSchema,
    handle: ({ deps, actor, body, id }) => hideOffer(deps, actor, id('offerId'), body),
  }),
];
