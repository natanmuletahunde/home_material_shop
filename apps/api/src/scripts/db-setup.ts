import mongoose from 'mongoose';
import { loadConfig } from '../config';
import { connectDatabase, MODELS, setupDatabase } from '../platform/database';
import { MIGRATIONS, runMigrations } from '../platform/migrations';

await connectDatabase(loadConfig(process.env).MONGODB_URI);
await setupDatabase();
const ran = await runMigrations(MIGRATIONS);
console.log(
  `Database is ready: ${MODELS.length} collections with rules and indexes, ${ran.length} new migrations.`,
);
await mongoose.disconnect();
