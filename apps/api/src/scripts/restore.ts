/** Puts a backup into a new, empty database: node dist/restore.js <folder> */
import path from 'node:path';
import mongoose from 'mongoose';
import { loadConfig } from '../config';
import { restoreBackup } from '../platform/backup';
import { connectDatabase } from '../platform/database';

const [folder] = process.argv.slice(2);
if (!folder) throw new Error('Name the folder of the backup.');
await connectDatabase(loadConfig(process.env).MONGODB_URI);
const { createdAt, collections } = await restoreBackup(path.resolve(folder));
const total = Object.values(collections).reduce((sum, { count }) => sum + count, 0);
console.log(`Restored ${total} records from ${createdAt}.`);
await mongoose.disconnect();
