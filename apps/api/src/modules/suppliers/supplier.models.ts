import {
  DECISIONS,
  DOCUMENT_TYPES,
  type LocationView,
  MEMBER_ROLES,
  SUPPLIER_STATUSES,
  type SupplierView,
  UPLOAD_TYPES,
  VEHICLE_CLASSES,
  type VehicleView,
} from '@hm/shared';
import { type HydratedDocument, type InferSchemaType, model, Schema, Types } from 'mongoose';
import { STRICT } from '../../platform/schema';

const PART = { ...STRICT, _id: false } as const;
const text = { type: String, required: true } as const;
const number = { type: Number, required: true } as const;

const documentSchema = new Schema(
  {
    type: { type: String, enum: [...DOCUMENT_TYPES], required: true },
    storageKey: text,
    contentType: { type: String, enum: [...UPLOAD_TYPES], required: true },
    uploadedAt: { type: Date, required: true },
  },
  STRICT,
);
const checksSchema = new Schema(
  {
    licenceValid: { type: Boolean, required: true },
    tinValid: { type: Boolean, required: true },
    categoryMatches: { type: Boolean, required: true },
    phoneConfirmed: { type: Boolean, required: true },
    locationConfirmed: { type: Boolean, required: true },
    evidence: text,
  },
  PART,
);
const reviewSchema = new Schema(
  {
    decision: { type: String, enum: [...DECISIONS], required: true },
    reason: { type: String },
    checks: { type: checksSchema },
    /** Missing when the system decided, for example after a licence expired. */
    adminId: { type: Types.ObjectId },
    at: { type: Date, required: true },
  },
  PART,
);

/** While a business holds one of these, nobody else can use its tax number. */
const HOLDS_TIN = ['SUBMITTED', 'UNDER_REVIEW', 'CHANGES_NEEDED', 'APPROVED', 'SUSPENDED'];

const supplierSchema = new Schema(
  {
    ownerUserId: { type: Types.ObjectId, required: true },
    legalName: text,
    tradeName: text,
    tin: text,
    vatRegistered: { type: Boolean, required: true },
    licence: {
      type: new Schema(
        { number: text, categories: { type: [String], required: true }, expiresAt: text },
        PART,
      ),
      required: true,
    },
    paymentAccounts: {
      type: [
        new Schema(
          {
            method: { type: String, enum: ['BANK_TRANSFER', 'TELEBIRR'], required: true },
            provider: text,
            accountName: text,
            accountNumber: text,
          },
          PART,
        ),
      ],
      required: true,
    },
    status: { type: String, enum: [...SUPPLIER_STATUSES], required: true, default: 'DRAFT' },
    documents: { type: [documentSchema], required: true },
    reviews: { type: [reviewSchema], required: true },
    lastReason: { type: String },
    approvedAt: { type: Date },
    /** Visible reviews only, kept here so that lists need no extra query. */
    ratingSum: { type: Number, required: true, default: 0 },
    ratingCount: { type: Number, required: true, default: 0 },
    /** Days before expiry for which a reminder was already sent. */
    licenceReminders: { type: [Number], required: true },
  },
  { ...STRICT, collection: 'supplierProfiles', timestamps: true },
);
supplierSchema.index({ ownerUserId: 1 }, { unique: true });
supplierSchema.index({ tin: 1 }, { unique: true, partialFilterExpression: { status: { $in: HOLDS_TIN } } });
supplierSchema.index({ status: 1, _id: -1 });
supplierSchema.index({ 'licence.expiresAt': 1 });
export type SupplierDocument = HydratedDocument<InferSchemaType<typeof supplierSchema>>;
export const Supplier = model('Supplier', supplierSchema);

export function supplierView(supplier: SupplierDocument): SupplierView {
  const { licence } = supplier;
  return {
    id: supplier.id,
    status: supplier.status,
    profile: {
      legalName: supplier.legalName,
      tradeName: supplier.tradeName,
      tin: supplier.tin,
      vatRegistered: supplier.vatRegistered,
      licence: { number: licence.number, categories: [...licence.categories], expiresAt: licence.expiresAt },
      paymentAccounts: supplier.paymentAccounts.map((account) => ({
        method: account.method,
        provider: account.provider,
        accountName: account.accountName,
        accountNumber: account.accountNumber,
      })),
    },
    documents: supplier.documents.map((document) => ({
      id: String(document._id),
      type: document.type,
      uploadedAt: document.uploadedAt.toISOString(),
    })),
    ...(supplier.lastReason ? { lastReason: supplier.lastReason } : {}),
  };
}

const locationSchema = new Schema(
  {
    supplierId: { type: Types.ObjectId, required: true },
    name: text,
    phone: text,
    address: {
      type: new Schema(
        {
          city: text,
          landmark: text,
          subCity: { type: String },
          woreda: { type: String },
          directions: { type: String },
        },
        PART,
      ),
      required: true,
    },
    pin: {
      type: new Schema(
        {
          type: { type: String, enum: ['Point'], required: true },
          /** Longitude first, as MongoDB requires. */
          coordinates: { type: [Number], required: true },
        },
        PART,
      ),
      required: true,
    },
    pinVerifiedAt: { type: Date },
    hours: { type: [new Schema({ weekday: number, from: number, to: number }, PART)], required: true },
    delivery: {
      type: new Schema(
        {
          enabled: { type: Boolean, required: true },
          maxKm: number,
          classes: {
            type: [
              new Schema(
                {
                  vehicleClass: { type: String, enum: [...VEHICLE_CLASSES], required: true },
                  baseSantim: number,
                  perKmSantim: number,
                  unloadingSantim: number,
                  capacityKg: number,
                  capacityLitres: number,
                },
                PART,
              ),
            ],
            required: true,
          },
        },
        PART,
      ),
      required: true,
    },
    active: { type: Boolean, required: true, default: true },
    /** True only for an active branch with a confirmed pin of an approved supplier. */
    visible: { type: Boolean, required: true, default: false },
  },
  { ...STRICT, collection: 'supplierLocations', timestamps: true },
);
locationSchema.index({ pin: '2dsphere' });
locationSchema.index({ supplierId: 1, active: 1 });
export type LocationDocument = HydratedDocument<InferSchemaType<typeof locationSchema>>;
export const SupplierLocation = model('SupplierLocation', locationSchema);

export function locationView(branch: LocationDocument): LocationView {
  const [lng = 0, lat = 0] = branch.pin.coordinates;
  const { city, landmark, subCity, woreda, directions } = branch.address;
  return {
    id: branch.id,
    pinVerified: Boolean(branch.pinVerifiedAt),
    active: branch.active,
    location: {
      name: branch.name,
      phone: branch.phone,
      address: {
        city,
        landmark,
        ...(subCity ? { subCity } : {}),
        ...(woreda ? { woreda } : {}),
        ...(directions ? { directions } : {}),
      },
      pin: { lat, lng },
      hours: branch.hours.map(({ weekday, from, to }) => ({ weekday, from, to })),
      deliveryEnabled: branch.delivery.enabled,
      maxKm: branch.delivery.maxKm,
      feeClasses: branch.delivery.classes.map((fee) => ({
        vehicleClass: fee.vehicleClass,
        base: fee.baseSantim,
        perKm: fee.perKmSantim,
        unloading: fee.unloadingSantim,
        capacityKg: fee.capacityKg,
        capacityLitres: fee.capacityLitres,
      })),
    },
  };
}

const vehicleSchema = new Schema(
  {
    supplierId: { type: Types.ObjectId, required: true },
    plate: text,
    vehicleClass: { type: String, enum: [...VEHICLE_CLASSES], required: true },
    capacityKg: number,
    capacityLitres: number,
    active: { type: Boolean, required: true, default: true },
  },
  { ...STRICT, collection: 'vehicles', timestamps: true },
);
// A truck that was sold can be added again by its new owner.
vehicleSchema.index({ plate: 1 }, { unique: true, partialFilterExpression: { active: true } });
vehicleSchema.index({ supplierId: 1, active: 1 });
export type VehicleDocument = HydratedDocument<InferSchemaType<typeof vehicleSchema>>;
export const Vehicle = model('Vehicle', vehicleSchema);

export function vehicleView(vehicle: VehicleDocument): VehicleView {
  const { plate, vehicleClass, capacityKg, capacityLitres, active } = vehicle;
  return { id: vehicle.id, vehicle: { plate, vehicleClass, capacityKg, capacityLitres }, active };
}

/** A person gets the role only after accepting, so nobody is added against their will. */
const invitationSchema = new Schema(
  {
    supplierId: { type: Types.ObjectId, required: true },
    phone: text,
    role: { type: String, enum: [...MEMBER_ROLES], required: true },
    locationIds: { type: [Types.ObjectId], required: true },
    expiresAt: { type: Date, required: true },
  },
  { ...STRICT, collection: 'invitations', timestamps: true },
);
invitationSchema.index({ supplierId: 1, phone: 1, role: 1 }, { unique: true });
invitationSchema.index({ phone: 1 });
invitationSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
export const Invitation = model('Invitation', invitationSchema);
