import { checkoutRequestSchema, type QuoteRequest, quoteRequestSchema } from '@hm/shared';
import { type Actor, idempotencyKey, route } from '../../platform/http';
import { ownAddress } from '../addresses/address.routes';
import { wantedItems } from '../cart/cart.service';
import { placeOrder } from './checkout.service';
import { buildQuote, findDistances } from './quote';

const CUSTOMER = ['customer'] as const;

async function readRequest(actor: Actor, { addressId, groups }: QuoteRequest) {
  return {
    customerId: actor.userId,
    wanted: await wantedItems(actor.userId),
    ...(addressId ? { address: await ownAddress(actor.userId, addressId) } : {}),
    groups,
  };
}

export const checkoutRoutes = [
  route({
    id: 'quoteCheckout',
    method: 'post',
    path: '/checkout/quote',
    access: CUSTOMER,
    body: quoteRequestSchema,
    handle: async ({ deps, actor, body }) => {
      const input = await readRequest(actor, body);
      return (await buildQuote(deps, input, await findDistances(deps, input))).view;
    },
  }),
  route({
    id: 'placeOrder',
    method: 'post',
    path: '/checkout',
    access: CUSTOMER,
    status: 201,
    body: checkoutRequestSchema,
    handle: async ({ deps, actor, body, req }) => {
      const key = idempotencyKey(req);
      const { quoteHash } = body;
      return placeOrder(deps, actor, { ...(await readRequest(actor, body.request)), key, quoteHash });
    },
  }),
];
