/** Saves the whole database in a new folder: node dist/backup.js [folder] */
import path from 'node:path';
import mongoose from 'mongoose';
import { loadConfig } from '../config';
import { writeBackup } from '../platform/backup';
import { connectDatabase } from '../platform/database';

const now = new Date();
const name = now.toISOString().slice(0, 19).replaceAll(':', '-');
const folder = path.resolve(process.argv[2] ?? path.join('backups', name));
await connectDatabase(loadConfig(process.env).MONGODB_URI);
const { collections } = await writeBackup(folder, now);
const total = Object.values(collections).reduce((sum, { count }) => sum + count, 0);
console.log(`Saved ${total} records in ${folder}`);
console.log('It holds personal data. Keep it in a safe place, away from the server.');
await mongoose.disconnect();
