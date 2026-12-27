import { model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

/** One record per signed-in device. The refresh token itself is never stored, only its keyed hash. */
const sessionSchema = new Schema(
  {
    userId: { type: Types.ObjectId, required: true },
    kind: { type: String, enum: ['USER', 'STAFF'], required: true },
    device: { type: String, default: '' },
    tokenHash: { type: String, required: true },
    previousTokenHash: { type: String },
    rotatedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date },
  },
  { ...STRICT, collection: 'sessions', timestamps: true },
);
sessionSchema.index({ userId: 1, revokedAt: 1 });
sessionSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Session = model('Session', sessionSchema);

/** At most one open code per phone and purpose; a new request replaces the old code. */
const otpSchema = new Schema(
  {
    phone: { type: String, required: true },
    purpose: { type: String, enum: ['LOGIN', 'ASSISTED_ORDER'], required: true },
    codeHash: { type: String, required: true },
    attempts: { type: Number, required: true, default: 0 },
    expiresAt: { type: Date, required: true },
  },
  { ...STRICT, collection: 'otpChallenges', timestamps: true },
);
otpSchema.index({ phone: 1, purpose: 1 }, { unique: true });
otpSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const OtpChallenge = model('OtpChallenge', otpSchema);
