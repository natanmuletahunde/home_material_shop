/**
 * Creates an administrator. Run on the server: pnpm --filter @hm/api admin:create
 * There is deliberately no API for the first administrator.
 */
import { createInterface } from 'node:readline';
import { normaliseMobile } from '@hm/shared';
import mongoose from 'mongoose';
import { loadConfig } from '../config';
import { createStaffAccount } from '../modules/auth/staff.service';
import { connectDatabase } from '../platform/database';

const config = loadConfig(process.env);
const input = createInterface({ input: process.stdin });
const lines = input[Symbol.asyncIterator]();
/** Reads line by line, so it works both when typing and when a script sends the answers. */
async function ask(question: string): Promise<string> {
  process.stdout.write(question);
  return (await lines.next()).value ?? '';
}
const phone = normaliseMobile(await ask('Mobile number: '));
const name = await ask('Name: ');
const password = await ask('Password, at least 12 characters (visible while typing): ');
input.close();
if (!phone) throw new Error('This is not an Ethiopian mobile number.');

await connectDatabase(config.MONGODB_URI);
const { otpauthUrl } = await createStaffAccount(config, { phone, name, password, role: 'admin' });
console.log('\nAdministrator created. Add this to an authenticator app now; it is not shown again:\n');
console.log(otpauthUrl);
await mongoose.disconnect();
