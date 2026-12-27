import { type AddressInput, addressInputSchema } from '@hm/shared';
import { AppError, invalidField } from '../../platform/errors';
import { route } from '../../platform/http';
import { Address, addressView } from './address.model';

const CUSTOMER = ['customer'] as const;
const MAX_ADDRESSES = 20;

export async function ownAddress(userId: string, id: string): Promise<AddressInput> {
  const found = await Address.findOne({ _id: id, userId });
  if (!found) throw invalidField('addressId', 'is not one of your addresses');
  return addressView(found).address;
}

export const addressRoutes = [
  route({
    id: 'listAddresses',
    method: 'get',
    path: '/me/addresses',
    access: CUSTOMER,
    handle: async ({ actor }) =>
      (await Address.find({ userId: actor.userId }).sort({ _id: -1 })).map(addressView),
  }),
  route({
    id: 'createAddress',
    method: 'post',
    path: '/me/addresses',
    access: CUSTOMER,
    status: 201,
    body: addressInputSchema,
    handle: async ({ actor, body }) => {
      if ((await Address.countDocuments({ userId: actor.userId })) >= MAX_ADDRESSES) {
        throw invalidField('label', 'too many addresses');
      }
      return addressView(await Address.create({ userId: actor.userId, address: body }));
    },
  }),
  route({
    id: 'updateAddress',
    method: 'put',
    path: '/me/addresses/:addressId',
    access: CUSTOMER,
    body: addressInputSchema,
    handle: async ({ actor, body, id }) => {
      const updated = await Address.findOneAndUpdate(
        { _id: id('addressId'), userId: actor.userId },
        { $set: { address: body } },
        { returnDocument: 'after', runValidators: true },
      );
      if (!updated) throw new AppError('NOT_FOUND');
      return addressView(updated);
    },
  }),
  route({
    id: 'deleteAddress',
    method: 'delete',
    path: '/me/addresses/:addressId',
    access: CUSTOMER,
    handle: async ({ actor, id }) => {
      const removed = await Address.deleteOne({ _id: id('addressId'), userId: actor.userId });
      if (removed.deletedCount !== 1) throw new AppError('NOT_FOUND');
    },
  }),
];
