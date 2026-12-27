import { STOCK_CHANGES, type StockCount } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const count = { type: Number, required: true, min: 0 } as const;

/**
 * One record per offer. Change the counts only through stock.service, which also writes the history.
 */
const inventorySchema = new Schema(
  {
    offerId: { type: Types.ObjectId, required: true },
    onHandMilli: count,
    reservedMilli: count,
    lowStockMilli: count,
  },
  { ...STRICT, collection: 'inventory', timestamps: true },
);
inventorySchema.index({ offerId: 1 }, { unique: true });
export type InventoryDocument = HydratedDocument<InferSchemaType<typeof inventorySchema>>;
export const Inventory = model('Inventory', inventorySchema);

/** MongoDB itself refuses negative stock and more reserved than there is, whatever the code does. */
export const INVENTORY_RULE = {
  $expr: {
    $and: [{ $gte: ['$reservedMilli', 0] }, { $gte: ['$onHandMilli', '$reservedMilli'] }],
  },
};

export function countView(stock: InventoryDocument): StockCount {
  return {
    onHand: stock.onHandMilli,
    reserved: stock.reservedMilli,
    available: stock.onHandMilli - stock.reservedMilli,
    lowStock: stock.lowStockMilli,
  };
}

/** Entries are only ever added (BR-INV-06). */
const transactionSchema = new Schema(
  {
    offerId: { type: Types.ObjectId, required: true },
    type: { type: String, enum: [...STOCK_CHANGES], required: true },
    onHandDeltaMilli: { type: Number, required: true },
    reservedDeltaMilli: { type: Number, required: true },
    supplierOrderId: { type: Types.ObjectId },
    /** Missing when the system acted, for example after a deadline. */
    actorId: { type: Types.ObjectId },
    reason: { type: String },
    /** Makes it impossible to record the same operation twice. */
    operationKey: { type: String, required: true },
    createdAt: { type: Date, required: true },
  },
  { ...STRICT, collection: 'inventoryTransactions', versionKey: false },
);
transactionSchema.index({ operationKey: 1 }, { unique: true });
transactionSchema.index({ offerId: 1, _id: -1 });
transactionSchema.index({ supplierOrderId: 1, offerId: 1 }, { sparse: true });
export const InventoryTransaction = model('InventoryTransaction', transactionSchema);
