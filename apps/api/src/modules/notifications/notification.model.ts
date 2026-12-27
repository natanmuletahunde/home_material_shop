import { model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const NINETY_DAYS = 90 * 24 * 60 * 60;

/**
 * Messages waiting to be sent, and the list each person sees in the app. They are written in the same
 * transaction as the change that causes them, so a crash cannot lose one. Login codes never come here,
 * because they must not be stored.
 */
const schema = new Schema(
  {
    userId: { type: Types.ObjectId },
    /** Only for people who may not have an account yet. */
    phone: { type: String },
    language: { type: String, enum: ['en', 'am'], required: true },
    /** APP entries are only shown in the app. They are never sent. */
    channel: { type: String, enum: ['SMS', 'PUSH', 'APP'], required: true },
    template: { type: String, required: true },
    params: { type: Schema.Types.Mixed },
    link: { type: String },
    /** Points to the order whose code belongs in the text. The code itself is not stored. */
    codeFor: { type: String },
    readAt: { type: Date },
    /** Prevents a repeated reminder. */
    onceKey: { type: String },
    status: { type: String, enum: ['PENDING', 'SENT', 'FAILED'], required: true, default: 'PENDING' },
    attempts: { type: Number, required: true, default: 0 },
    nextTryAt: { type: Date, required: true },
  },
  { ...STRICT, collection: 'notifications', timestamps: true, minimize: false },
);
schema.index({ status: 1, nextTryAt: 1 });
schema.index({ userId: 1, channel: 1, _id: -1 });
schema.index({ onceKey: 1 }, { sparse: true });
schema.index({ createdAt: 1 }, { expireAfterSeconds: NINETY_DAYS });
export const Notification = model('Notification', schema);

/** Phones that accept push messages. A token stops working when its session ends. */
const tokenSchema = new Schema(
  {
    userId: { type: Types.ObjectId, required: true },
    sessionId: { type: Types.ObjectId, required: true },
    token: { type: String, required: true },
    platform: { type: String, enum: ['ANDROID', 'IOS'], required: true },
  },
  { ...STRICT, collection: 'pushTokens', timestamps: true },
);
tokenSchema.index({ token: 1 }, { unique: true });
tokenSchema.index({ userId: 1 });
export const PushToken = model('PushToken', tokenSchema);
