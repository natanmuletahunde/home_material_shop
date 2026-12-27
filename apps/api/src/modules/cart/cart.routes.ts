import { cartItemSchema, cartQtySchema } from '@hm/shared';
import { route } from '../../platform/http';
import { addToCart, changeCartItem, getCart, removeCartItem } from './cart.service';

const CUSTOMER = ['customer'] as const;

export const cartRoutes = [
  route({
    id: 'getCart',
    method: 'get',
    path: '/cart',
    access: CUSTOMER,
    handle: ({ deps, actor }) => getCart(deps, actor.userId),
  }),
  route({
    id: 'addCartItem',
    method: 'post',
    path: '/cart/items',
    access: CUSTOMER,
    body: cartItemSchema,
    handle: ({ deps, actor, body }) => addToCart(deps, actor.userId, body),
  }),
  route({
    id: 'updateCartItem',
    method: 'patch',
    path: '/cart/items/:itemId',
    access: CUSTOMER,
    body: cartQtySchema,
    handle: ({ deps, actor, body, id }) => changeCartItem(deps, actor.userId, id('itemId'), body.qty),
  }),
  route({
    id: 'removeCartItem',
    method: 'delete',
    path: '/cart/items/:itemId',
    access: CUSTOMER,
    handle: ({ deps, actor, id }) => removeCartItem(deps, actor.userId, id('itemId')),
  }),
];
