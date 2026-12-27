import type { LocationInput, LocationView, VehicleInput, VehicleView } from '@hm/shared';
import { inTransaction } from '../../platform/database';
import { AppError, isDuplicateKey } from '../../platform/errors';
import type { Actor } from '../../platform/http';
import { deactivateBranchOffers } from '../offers/offer.effects';
import { refuseWithOpenDeliveries, refuseWithOpenOrders } from '../orders/in-use';
import { locationView, SupplierLocation, Vehicle, vehicleView } from './supplier.models';
import { lockForEdit, ownSupplierId } from './supplier.service';

const MAX_BRANCHES = 50;

function toRecord(input: LocationInput) {
  return {
    name: input.name,
    phone: input.phone,
    address: input.address,
    pin: { type: 'Point' as const, coordinates: [input.pin.lng, input.pin.lat] },
    hours: input.hours,
    delivery: {
      enabled: input.deliveryEnabled,
      maxKm: input.maxKm,
      classes: input.feeClasses.map((fee) => ({
        vehicleClass: fee.vehicleClass,
        baseSantim: fee.base,
        perKmSantim: fee.perKm,
        unloadingSantim: fee.unloading,
        capacityKg: fee.capacityKg,
        capacityLitres: fee.capacityLitres,
      })),
    },
  };
}

/** Shop staff see only the branches they work at. */
export async function listLocations(actor: Actor): Promise<LocationView[]> {
  const mine = actor.role.role === 'supplier_staff' ? { _id: { $in: actor.role.locationIds ?? [] } } : {};
  const branches = await SupplierLocation.find({
    supplierId: ownSupplierId(actor),
    active: true,
    ...mine,
  }).sort({
    _id: 1,
  });
  return branches.map(locationView);
}

export async function createLocation(actor: Actor, input: LocationInput): Promise<LocationView> {
  const supplierId = ownSupplierId(actor);
  return inTransaction(async (session) => {
    await lockForEdit(supplierId, session);
    const count = await SupplierLocation.countDocuments({ supplierId, active: true }).session(session);
    if (count >= MAX_BRANCHES) throw new AppError('INVALID_STATUS');
    const [branch] = await SupplierLocation.create([{ supplierId, ...toRecord(input) }], { session });
    if (!branch) throw new Error('Branch was not created');
    return locationView(branch);
  });
}

export async function updateLocation(actor: Actor, id: string, input: LocationInput): Promise<LocationView> {
  const supplierId = ownSupplierId(actor);
  return inTransaction(async (session) => {
    await lockForEdit(supplierId, session);
    const branch = await SupplierLocation.findOne({ _id: id, supplierId, active: true }).session(session);
    if (!branch) throw new AppError('NOT_FOUND');
    const [lng, lat] = branch.pin.coordinates;
    if (lng !== input.pin.lng || lat !== input.pin.lat) {
      branch.set({ pinVerifiedAt: undefined, visible: false });
    }
    branch.set(toRecord(input));
    await branch.save({ session });
    return locationView(branch);
  });
}

export async function removeLocation(actor: Actor, id: string): Promise<void> {
  const supplierId = ownSupplierId(actor);
  await inTransaction(async (session) => {
    await lockForEdit(supplierId, session);
    await refuseWithOpenOrders({ locationId: id }, session);
    const removed = await SupplierLocation.updateOne(
      { _id: id, supplierId, active: true },
      { $set: { active: false, visible: false } },
      { session },
    );
    if (removed.modifiedCount !== 1) throw new AppError('NOT_FOUND');
    await deactivateBranchOffers(id, session);
  });
}

async function reportTakenPlate<T>(work: Promise<T>): Promise<T> {
  return work.catch((error: unknown) => {
    throw isDuplicateKey(error, 'plate') ? new AppError('ALREADY_EXISTS') : error;
  });
}

export async function listVehicles(actor: Actor): Promise<VehicleView[]> {
  return (await Vehicle.find({ supplierId: ownSupplierId(actor), active: true }).sort({ _id: 1 })).map(
    vehicleView,
  );
}

export async function createVehicle(actor: Actor, input: VehicleInput): Promise<VehicleView> {
  return vehicleView(await reportTakenPlate(Vehicle.create({ supplierId: ownSupplierId(actor), ...input })));
}

export async function updateVehicle(actor: Actor, id: string, input: VehicleInput): Promise<VehicleView> {
  const vehicle = await reportTakenPlate(
    Vehicle.findOneAndUpdate(
      { _id: id, supplierId: ownSupplierId(actor), active: true },
      { $set: input },
      { returnDocument: 'after', runValidators: true },
    ).exec(),
  );
  if (!vehicle) throw new AppError('NOT_FOUND');
  return vehicleView(vehicle);
}

export async function removeVehicle(actor: Actor, id: string): Promise<void> {
  await refuseWithOpenDeliveries({ vehicleId: id });
  const removed = await Vehicle.updateOne(
    { _id: id, supplierId: ownSupplierId(actor), active: true },
    { $set: { active: false } },
  );
  if (removed.modifiedCount !== 1) throw new AppError('NOT_FOUND');
}
