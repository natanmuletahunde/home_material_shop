import { type AddressInput, type AddressView, ROAD_TYPES, VEHICLE_CLASSES } from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const text = { type: String, required: true } as const;
const optional = { type: String } as const;
const number = { type: Number, required: true } as const;

/** Orders keep a full copy, so later changes do not alter past orders. */
export const addressSchema = new Schema(
  {
    label: text,
    city: text,
    landmark: text,
    phone: text,
    pin: { type: new Schema({ lat: number, lng: number }, PART), required: true },
    region: optional,
    subCity: optional,
    woreda: optional,
    kebele: optional,
    street: optional,
    houseNo: optional,
    directions: optional,
    access: {
      type: new Schema(
        {
          roadType: { type: String, enum: [...ROAD_TYPES], required: true },
          maxVehicleClass: { type: String, enum: [...VEHICLE_CLASSES], required: true },
          unloadingHelp: { type: Boolean, required: true },
        },
        PART,
      ),
    },
  },
  PART,
);

const EXTRAS = ['region', 'subCity', 'woreda', 'kebele', 'street', 'houseNo', 'directions'] as const;

export function plainAddress(stored: InferSchemaType<typeof addressSchema>): AddressInput {
  const { label, city, landmark, phone, pin, access } = stored;
  return {
    label,
    city,
    landmark,
    phone,
    pin: { lat: pin.lat, lng: pin.lng },
    ...Object.fromEntries(EXTRAS.flatMap((key) => (stored[key] ? [[key, stored[key]]] : []))),
    ...(access
      ? {
          access: {
            roadType: access.roadType,
            maxVehicleClass: access.maxVehicleClass,
            unloadingHelp: access.unloadingHelp,
          },
        }
      : {}),
  };
}

const schema = new Schema(
  { userId: { type: Types.ObjectId, required: true }, address: { type: addressSchema, required: true } },
  { ...STRICT, collection: 'addresses', timestamps: true },
);
schema.index({ userId: 1 });
type AddressDocument = HydratedDocument<InferSchemaType<typeof schema>>;
export const Address = model('Address', schema);

export const addressView = (record: AddressDocument): AddressView => ({
  id: record.id,
  address: plainAddress(record.address),
});
