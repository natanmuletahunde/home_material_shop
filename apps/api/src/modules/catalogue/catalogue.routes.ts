import { categoryInputSchema, PRODUCT_STATUSES, productDecisionSchema, productInputSchema } from '@hm/shared';
import { z } from 'zod';
import { route } from '../../platform/http';
import { idField, pagingFields } from '../../platform/paging';
import { createCategory, listCategories, retireCategory, updateCategory } from './category.service';
import {
  adminListProducts,
  createProduct,
  decideProduct,
  getProduct,
  proposeProduct,
  retireProduct,
  searchCatalogue,
  updateProduct,
} from './product.service';

const ADMIN = ['admin'] as const;
const OWNER_AND_STAFF = ['supplier_owner', 'supplier_staff'] as const;
const search = {
  q: z.string().min(1).max(100).optional(),
  categoryId: idField.optional(),
  ...pagingFields,
};

const categoryRoutes = [
  route({
    id: 'listCategories',
    method: 'get',
    path: '/categories',
    access: 'public',
    handle: () => listCategories({ active: true }),
  }),
  route({
    id: 'adminListCategories',
    method: 'get',
    path: '/admin/categories',
    access: ADMIN,
    handle: () => listCategories(),
  }),
  route({
    id: 'createCategory',
    method: 'post',
    path: '/admin/categories',
    access: ADMIN,
    status: 201,
    body: categoryInputSchema,
    handle: ({ deps, actor, body }) => createCategory(deps, actor, body),
  }),
  route({
    id: 'updateCategory',
    method: 'put',
    path: '/admin/categories/:categoryId',
    access: ADMIN,
    body: categoryInputSchema,
    handle: ({ deps, actor, body, id }) => updateCategory(deps, actor, id('categoryId'), body),
  }),
  route({
    id: 'retireCategory',
    method: 'delete',
    path: '/admin/categories/:categoryId',
    access: ADMIN,
    handle: ({ deps, actor, id }) => retireCategory(deps, actor, id('categoryId')),
  }),
];

const productRoutes = [
  route({
    id: 'getProduct',
    method: 'get',
    path: '/products/:productId',
    access: 'public',
    handle: ({ deps, id }) => getProduct(deps, id('productId')),
  }),
  route({
    id: 'searchCatalogue',
    method: 'get',
    path: '/supplier/products',
    access: OWNER_AND_STAFF,
    query: z.strictObject({ ...search, mine: z.literal('true').optional() }),
    handle: ({ deps, actor, query }) => searchCatalogue(deps, actor, query),
  }),
  route({
    id: 'proposeProduct',
    method: 'post',
    path: '/supplier/products/proposals',
    access: OWNER_AND_STAFF,
    status: 201,
    body: productInputSchema,
    handle: ({ deps, actor, body }) => proposeProduct(deps, actor, body),
  }),
  route({
    id: 'adminListProducts',
    method: 'get',
    path: '/admin/products',
    access: ADMIN,
    query: z.strictObject({ ...search, status: z.enum(PRODUCT_STATUSES).optional() }),
    handle: ({ deps, query }) => adminListProducts(deps, query),
  }),
  route({
    id: 'createProduct',
    method: 'post',
    path: '/admin/products',
    access: ADMIN,
    status: 201,
    body: productInputSchema,
    handle: ({ deps, actor, body }) => createProduct(deps, actor, body),
  }),
  route({
    id: 'updateProduct',
    method: 'put',
    path: '/admin/products/:productId',
    access: ADMIN,
    body: productInputSchema,
    handle: ({ deps, actor, body, id }) => updateProduct(deps, actor, id('productId'), body),
  }),
  route({
    id: 'retireProduct',
    method: 'delete',
    path: '/admin/products/:productId',
    access: ADMIN,
    handle: ({ deps, actor, id }) => retireProduct(deps, actor, id('productId')),
  }),
  route({
    id: 'decideProduct',
    method: 'post',
    path: '/admin/products/:productId/decision',
    access: ADMIN,
    body: productDecisionSchema,
    handle: ({ deps, actor, body, id }) => decideProduct(deps, actor, id('productId'), body),
  }),
];

export const catalogueRoutes = [...categoryRoutes, ...productRoutes];
