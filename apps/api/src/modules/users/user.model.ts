import { ETHIOPIAN_MOBILE, ROLES, type UserView } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const roleSchema = new Schema(
  {
    role: { type: String, enum: [...ROLES], required: true },
    supplierId: { type: Types.ObjectId },
    locationIds: { type: [Types.ObjectId], default: undefined },
  },
  { ...STRICT, _id: false },
);

const schema = new Schema(
  {
    phone: {
      type: String,
      required: true,
      // A deleted account keeps a placeholder, so the number can be registered again.
      validate: (value: string) => ETHIOPIAN_MOBILE.test(value) || /^deleted:[0-9a-f]{24}$/.test(value),
    },
    name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
    language: { type: String, enum: ['en', 'am'], required: true },
    calendar: { type: String, enum: ['ETHIOPIAN', 'GREGORIAN'], required: true, default: 'ETHIOPIAN' },
    roles: { type: [roleSchema], required: true },
    status: { type: String, enum: ['ACTIVE', 'BLOCKED', 'DELETED'], required: true, default: 'ACTIVE' },
    consentVersion: { type: String },
    consentAt: { type: Date },
    // Staff accounts only. Never selected unless asked for by name.
    passwordHash: { type: String, select: false },
    totpSecretEnc: { type: String, select: false },
    totpLastStep: { type: Number, select: false },
  },
  { ...STRICT, collection: 'users', timestamps: true },
);
schema.index({ phone: 1 }, { unique: true });
schema.index({ 'roles.supplierId': 1 });

export type UserDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export const User = model('User', schema);

export function userView(user: UserDocument): UserView {
  return {
    id: user.id,
    phone: user.phone,
    name: user.name,
    language: user.language,
    calendar: user.calendar,
    status: user.status,
    roles: user.roles.map((grant) => ({
      role: grant.role,
      ...(grant.supplierId ? { supplierId: String(grant.supplierId) } : {}),
      ...(grant.locationIds ? { locationIds: grant.locationIds.map(String) } : {}),
    })),
  };
}
