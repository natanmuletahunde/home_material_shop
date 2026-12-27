import { MAX_QTY, PRODUCT_SORTS, UNITS } from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { idField, pagingFields } from '../../platform/paging';
import { compareOffers, searchProducts, searchSuppliers } from './market.service';

const place = {
  lat: z.coerce.number().min(3).max(15).optional(),
  lng: z.coerce.number().min(32).max(48.5).optional(),
};
const city = z.string().min(1).max(80).optional();
const paging = { ...pagingFields, cursor: z.string().min(1).max(200).optional() };

export const marketRoutes = [
  route({
    id: 'searchProducts',
    method: 'get',
    path: '/products',
    access: 'public',
    query: z.strictObject({
      q: z.string().min(1).max(100).optional(),
      categoryId: idField.optional(),
      supplierId: idField.optional(),
      city,
      minRating: z.coerce.number().int().min(1).max(5).optional(),
      availableOnly: z.enum(['true', 'false']).optional(),
      sort: z.enum(PRODUCT_SORTS).optional(),
      ...place,
      ...paging,
    }),
    handle: ({ deps, query }) => searchProducts(deps, query),
  }),
  route({
    id: 'compareOffers',
    method: 'get',
    path: '/products/:productId/offers',
    access: 'public',
    query: z.strictObject({
      qty: z.coerce.number().int().min(1).max(MAX_QTY),
      unit: z.enum(UNITS),
      ...place,
      ...paging,
    }),
    handle: ({ deps, query, id }) => compareOffers(deps, id('productId'), query),
  }),
  route({
    id: 'searchSuppliers',
    method: 'get',
    path: '/suppliers',
    access: 'public',
    query: z.strictObject({
      ...place,
      radiusKm: z.coerce.number().int().min(1).max(100).optional(),
      categoryId: idField.optional(),
      city,
      ...paging,
    }),
    handle: ({ deps, query }) => searchSuppliers(deps, query),
  }),
];
