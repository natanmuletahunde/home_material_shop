import { SETTINGS, type TruckRuleView } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const settingSchema = new Schema(
  {
    key: { type: String, enum: Object.keys(SETTINGS), required: true },
    value: { type: Number, required: true },
    updatedBy: { type: Types.ObjectId, required: true },
  },
  { ...STRICT, collection: 'settings', timestamps: true },
);
settingSchema.index({ key: 1 }, { unique: true });
export const Setting = model('Setting', settingSchema);

const number = { type: Number, required: true } as const;
const truckRuleSchema = new Schema(
  {
    city: { type: String, required: true },
    minKg: number,
    maxKg: number,
    weekdays: { type: [Number], required: true },
    blockedFrom: number,
    blockedTo: number,
    /** Where the rule was published, so that it can be checked again. */
    source: { type: String, required: true },
    verifiedAt: { type: String, required: true },
  },
  { ...STRICT, collection: 'truckRules', timestamps: true },
);
truckRuleSchema.index({ city: 1 });
type TruckRuleDocument = HydratedDocument<InferSchemaType<typeof truckRuleSchema>>;
export const TruckRule = model('TruckRule', truckRuleSchema);

export function truckRuleView(rule: TruckRuleDocument): TruckRuleView {
  const { city, minKg, maxKg, weekdays, blockedFrom, blockedTo, source, verifiedAt } = rule;
  return {
    id: rule.id,
    rule: { city, minKg, maxKg, weekdays: [...weekdays], blockedFrom, blockedTo, source, verifiedAt },
  };
}
