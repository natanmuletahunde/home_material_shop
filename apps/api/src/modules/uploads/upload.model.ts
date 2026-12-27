import { UPLOAD_TYPES } from '@hm/shared';
import { model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const schema = new Schema(
  {
    ownerId: { type: Types.ObjectId, required: true },
    purpose: { type: String, required: true },
    contentType: { type: String, enum: [...UPLOAD_TYPES], required: true },
    storageKey: { type: String, required: true },
    /** Until then it can be attached to something. Unused files are removed later by a job. */
    attachBefore: { type: Date, required: true },
    usedAt: { type: Date },
  },
  { ...STRICT, collection: 'uploads', timestamps: true },
);
schema.index({ usedAt: 1, attachBefore: 1 });
export const Upload = model('Upload', schema);
