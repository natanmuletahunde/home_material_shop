import mongoose, { type ClientSession, type Model } from 'mongoose';
import { JobLock } from '../jobs/runner';
import { Address } from '../modules/addresses/address.model';
import { AuditLog } from '../modules/audit/audit.model';
import { OtpChallenge, Session } from '../modules/auth/auth.models';
import { Cart } from '../modules/cart/cart.model';
import { Category, Product } from '../modules/catalogue/catalogue.models';
import { Complaint } from '../modules/complaints/complaint.model';
import { Delivery } from '../modules/deliveries/delivery.model';
import { INVENTORY_RULE, Inventory, InventoryTransaction } from '../modules/inventory/inventory.models';
import { Notification, PushToken } from '../modules/notifications/notification.model';
import { Offer, PriceHistory } from '../modules/offers/offer.models';
import { CashDailyTotal, Counter, Order, SupplierOrder } from '../modules/orders/order.models';
import { Payment, Refund } from '../modules/payments/payment.models';
import { Review } from '../modules/reviews/review.model';
import { Setting, TruckRule } from '../modules/settings/settings.models';
import { Invitation, Supplier, SupplierLocation, Vehicle } from '../modules/suppliers/supplier.models';
import { Upload } from '../modules/uploads/upload.model';
import { User } from '../modules/users/user.model';
import { MigrationRecord } from './migrations';
import { RateCounter } from './rate-limit';
import { StoredFileRecord } from './storage';

/** Every collection the application owns. New modules add their models here. */
// biome-ignore lint/suspicious/noExplicitAny: a list of models with different fields has no shared type
export const MODELS: ReadonlyArray<Model<any>> = [
  User,
  Session,
  OtpChallenge,
  Supplier,
  SupplierLocation,
  Vehicle,
  Invitation,
  Category,
  Product,
  Offer,
  PriceHistory,
  Inventory,
  InventoryTransaction,
  Address,
  Cart,
  Order,
  SupplierOrder,
  CashDailyTotal,
  Counter,
  Delivery,
  Payment,
  Refund,
  Complaint,
  Review,
  Setting,
  TruckRule,
  Upload,
  StoredFileRecord,
  Notification,
  PushToken,
  AuditLog,
  RateCounter,
  JobLock,
  MigrationRecord,
];

/** Rules that compare fields, which a schema cannot express. */
const EXTRA_RULES: Record<string, object> = { [Inventory.collection.collectionName]: INVENTORY_RULE };

export async function connectDatabase(uri: string): Promise<void> {
  await mongoose.connect(uri, { autoIndex: false, autoCreate: false, serverSelectionTimeoutMS: 10_000 });
  const hello = await mongoose.connection.db?.admin().command({ hello: 1 });
  if (!hello?.setName) {
    await mongoose.disconnect();
    throw new Error('MongoDB must run as a replica set, because orders use transactions.');
  }
}

/** Creates collections, applies the schema rules inside MongoDB, and builds indexes. Safe to run again. */
export async function setupDatabase(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('Not connected');
  const existing = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((c) => c.name));
  for (const model of MODELS) {
    const name = model.collection.collectionName;
    const validator = { $jsonSchema: model.schema.toJSONSchema({ useBsonType: true }), ...EXTRA_RULES[name] };
    if (existing.has(name)) await db.command({ collMod: name, validator, validationLevel: 'strict' });
    else await db.createCollection(name, { validator });
    await model.createIndexes();
  }
}

/** Without the unique indexes, one phone number could get two accounts, so the server must not start. */
export async function assertDatabaseIsSetUp(): Promise<void> {
  const found = (await mongoose.connection.db?.listCollections({}, { nameOnly: true }).toArray()) ?? [];
  const names = new Set(found.map((collection) => collection.name));
  const missing = MODELS.map((model) => model.collection.collectionName).filter((name) => !names.has(name));
  if (missing.length > 0) throw new Error(`Run "pnpm db:setup" first. Missing: ${missing.join(', ')}`);
}

/**
 * Runs the work in one transaction. MongoDB runs it again after a temporary conflict, so the work
 * must load every record it changes itself, inside the transaction.
 *
 * Mongoose's own `connection.transaction` is not used: before a repeat it resets the documents of
 * the previous attempt, which fails for embedded documents when schemas are strict.
 */
export async function inTransaction<T>(work: (session: ClientSession) => Promise<T>): Promise<T> {
  const session = await mongoose.connection.startSession();
  try {
    return await session.withTransaction(() => work(session));
  } finally {
    await session.endSession();
  }
}

export function databaseIsReady(): boolean {
  return mongoose.connection.readyState === 1;
}
