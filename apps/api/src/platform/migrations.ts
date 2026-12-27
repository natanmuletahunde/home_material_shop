import { model, Schema } from 'mongoose';
import { STRICT } from './schema';

const schema = new Schema(
  { _id: { type: String, required: true }, appliedAt: { type: Date, required: true } },
  { ...STRICT, collection: 'migrations', versionKey: false },
);
export const MigrationRecord = model('MigrationRecord', schema);

export interface Migration {
  /** Date and short name, for example "2027-02-10-split-names". Never change it after release. */
  id: string;
  /** Must be safe to run again, because a crash can happen before it is recorded as done. */
  run(): Promise<void>;
}

/** Changes to existing data, oldest first. Collections, rules and indexes are handled by setupDatabase. */
export const MIGRATIONS: readonly Migration[] = [];

/** Runs each migration once and stops at the first failure. Returns the ones that ran now. */
export async function runMigrations(migrations: readonly Migration[]): Promise<string[]> {
  const ran: string[] = [];
  for (const migration of migrations) {
    if (await MigrationRecord.exists({ _id: migration.id })) continue;
    await migration.run();
    await MigrationRecord.create({ _id: migration.id, appliedAt: new Date() });
    ran.push(migration.id);
  }
  return ran;
}
