/** Adds made-up people and goods for local development. Safe to run again. */
import type { Role } from '@hm/shared';
import mongoose from 'mongoose';
import { User } from '../modules/users/user.model';
import { startProcess } from '../start';
import { addTestGoods } from './test-goods';

const PEOPLE: ReadonlyArray<{ phone: string; name: string; roles: Role[] }> = [
  { phone: '+251900000101', name: 'Test Customer', roles: ['customer'] },
  { phone: '+251900000102', name: 'Test Supplier', roles: ['customer', 'supplier_owner'] },
  { phone: '+251900000103', name: 'Test Shop Staff', roles: ['customer', 'supplier_staff'] },
  { phone: '+251900000104', name: 'Test Driver', roles: ['customer', 'driver'] },
];

const { deps } = await startProcess();
if (deps.config.NODE_ENV !== 'development') throw new Error('Test data is for local development only.');

for (const { phone, name, roles } of PEOPLE) {
  await User.updateOne(
    { phone },
    { $setOnInsert: { name, language: 'en', roles: roles.map((role) => ({ role })) } },
    { upsert: true, setDefaultsOnInsert: true, runValidators: true },
  );
  console.log(`${phone}  ${name}`);
}
for (const name of (await addTestGoods(deps)).keys()) console.log(name);
await mongoose.disconnect();
