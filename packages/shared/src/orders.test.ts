import { describe, expect, it } from 'vitest';
import {
  addressInputSchema,
  cheapestTruck,
  customerDeadline,
  deliveryCompleteSchema,
  type FeeClass,
  fitsRoad,
  isWindowAllowed,
  loadOf,
  mainStatus,
  type OpenHours,
  paymentInputSchema,
  quoteRequestSchema,
  returnInputSchema,
  straightKm,
  supplierDeadline,
  truckMayDrive,
  windowChoices,
} from './index';

/** Times below are Addis Ababa time. 28 December 2026 is a Monday. */
const at = (day: number, clock: string) => new Date(`2026-12-${day}T${clock}:00+03:00`);
const week: OpenHours[] = [1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, from: 480, to: 1080 }));

describe('delivery fee', () => {
  const light: FeeClass = {
    vehicleClass: 'LIGHT',
    base: 80_000,
    perKm: 6000,
    unloading: 0,
    capacityKg: 3500,
    capacityLitres: 12_000,
  };
  const medium: FeeClass = { ...light, vehicleClass: 'MEDIUM', base: 150_000, perKm: 9000, capacityKg: 7000 };
  const load = loadOf([{ qty: 60_000, weightGramsPerUnit: 100_000, volumeLitresPerUnit: 70 }]);

  it('matches the worked example in the design', () => {
    expect(load).toEqual({ weightGrams: 6_000_000, volumeLitres: 4200 });
    expect(cheapestTruck(load, 12, [light])).toEqual({ vehicleClass: 'LIGHT', trips: 2, fee: 304_000 });
    expect(cheapestTruck(load, 12, [light, medium])).toEqual({
      vehicleClass: 'MEDIUM',
      trips: 1,
      fee: 258_000,
    });
  });
  it('leaves out trucks that may not go there and counts volume too', () => {
    expect(
      cheapestTruck(load, 12, [light, medium], (fee) => fitsRoad(fee.vehicleClass, 'LIGHT'))?.vehicleClass,
    ).toBe('LIGHT');
    expect(cheapestTruck(load, 12, [medium], () => false)).toBeNull();
    expect(cheapestTruck({ weightGrams: 1, volumeLitres: 24_001 }, 0, [light])?.trips).toBe(3);
    expect(cheapestTruck({ weightGrams: 351_000_000, volumeLitres: 0 }, 0, [light])).toBeNull();
  });
  it('measures distances', () => {
    expect(straightKm({ lat: 9, lng: 38.7 }, { lat: 9, lng: 38.7 })).toBe(0);
    expect(straightKm({ lat: 9, lng: 38.7 }, { lat: 9.1, lng: 38.7 })).toBeCloseTo(11.1, 1);
  });
});

describe('deadlines', () => {
  it('counts a shop’s time only while it is open', () => {
    expect(supplierDeadline(week, at(28, '10:00'), 30)).toEqual(at(28, '10:30'));
    expect(supplierDeadline(week, at(28, '17:45'), 30)).toEqual(at(29, '08:15'));
    expect(supplierDeadline(week, at(28, '05:00'), 30)).toEqual(at(28, '08:30'));
    // 26 December is a Saturday, and the shop is closed on Sunday.
    expect(supplierDeadline(week, at(26, '20:00'), 30)).toEqual(at(28, '08:30'));
    expect(supplierDeadline([], at(28, '10:00'), 30)).toEqual(at(28, '10:30'));
  });
  it('never makes a customer answer at night', () => {
    expect(customerDeadline(at(28, '10:00'), 60)).toEqual(at(28, '11:00'));
    expect(customerDeadline(at(28, '20:00'), 60)).toEqual(at(28, '21:00'));
    expect(customerDeadline(at(28, '20:30'), 60)).toEqual(at(29, '08:00'));
    expect(customerDeadline(at(28, '03:00'), 60)).toEqual(at(28, '08:00'));
  });
});

describe('delivery times', () => {
  it('offers mornings and afternoons that lie at least two hours ahead', () => {
    const choices = windowChoices(week, at(28, '09:00'), 2);
    expect(choices).toEqual([
      { start: at(28, '12:00'), end: at(28, '18:00') },
      { start: at(29, '08:00'), end: at(29, '12:00') },
      { start: at(29, '12:00'), end: at(29, '18:00') },
    ]);
    for (const choice of choices) expect(isWindowAllowed(week, choice, at(28, '09:00'))).toBe(true);
  });
  it('refuses times in the past, on closed days, outside opening hours or far away', () => {
    const now = at(28, '09:00');
    const allowed = (start: Date, end: Date) => isWindowAllowed(week, { start, end }, now);
    expect(allowed(at(28, '08:00'), at(28, '12:00'))).toBe(false);
    expect(allowed(at(29, '07:00'), at(29, '12:00'))).toBe(false);
    expect(allowed(at(29, '16:00'), at(29, '19:00'))).toBe(false);
    expect(allowed(at(29, '10:00'), at(29, '10:30'))).toBe(false);
    expect(allowed(at(29, '10:00'), at(30, '10:00'))).toBe(false);
    expect(allowed(new Date('2027-01-03T10:00:00+03:00'), new Date('2027-01-03T12:00:00+03:00'))).toBe(false);
    expect(allowed(new Date('2027-01-20T10:00:00+03:00'), new Date('2027-01-20T12:00:00+03:00'))).toBe(false);
  });
  it('respects truck hours, also over midnight', () => {
    const rule = { minKg: 3000, maxKg: 60_000, weekdays: [1], blockedFrom: 390, blockedTo: 570 };
    const morning = { start: at(28, '08:00'), end: at(28, '10:00') };
    expect(truckMayDrive([rule], 3500, morning)).toBe(false);
    expect(truckMayDrive([rule], 2000, morning)).toBe(true);
    expect(truckMayDrive([rule], 3500, { ...morning, end: at(28, '10:30') })).toBe(true);
    const night = { ...rule, blockedFrom: 1320, blockedTo: 360 };
    expect(truckMayDrive([night], 3500, { start: at(29, '04:00'), end: at(29, '06:00') })).toBe(false);
    expect(truckMayDrive([night], 3500, { start: at(28, '04:00'), end: at(28, '06:00') })).toBe(true);
  });
});

it('calculates the status of the whole order from its parts', () => {
  expect(mainStatus(['REJECTED', 'EXPIRED', 'CANCELLED'])).toBe('CANCELLED');
  expect(mainStatus(['COMPLETED', 'REJECTED'])).toBe('COMPLETED');
  expect(mainStatus(['DELIVERED'])).toBe('PARTLY_DELIVERED');
  expect(mainStatus(['COMPLETED', 'PENDING_SUPPLIER'])).toBe('PARTLY_DELIVERED');
  expect(mainStatus(['REVISED', 'ACCEPTED'])).toBe('AWAITING_CONFIRMATION');
  expect(mainStatus(['READY', 'CANCELLED'])).toBe('IN_PROGRESS');
  expect(mainStatus(['DELIVERY_FAILED'])).toBe('IN_PROGRESS');
});

describe('input checks', () => {
  const id = 'a'.repeat(24);
  const uuid = '0b0e9e0e-6f0e-4b53-9f0b-0e2f0c1a2b3c';
  it('writes payment references in one spelling', () => {
    expect(
      paymentInputSchema.parse({ amount: 1, method: 'TELEBIRR', reference: ' ab 12-c ' }).reference,
    ).toBe('AB12-C');
  });
  it('refuses the same branch twice in one checkout', () => {
    const group = {
      locationId: id,
      method: 'PICKUP',
      windowStart: '2026-12-28T06:00:00Z',
      windowEnd: '2026-12-28T09:00:00Z',
      paymentMethod: 'CASH',
    };
    expect(quoteRequestSchema.safeParse({ groups: [group] }).success).toBe(true);
    expect(quoteRequestSchema.safeParse({ groups: [group, group] }).success).toBe(false);
  });
  it('accepts a delivery only with a code or full evidence', () => {
    const base = {
      clientEventId: uuid,
      happenedAt: '2026-12-28T06:00:00Z',
      capturedOffline: false,
      items: [{ offerId: id, deliveredQty: 1000 }],
    };
    expect(deliveryCompleteSchema.safeParse(base).success).toBe(false);
    expect(deliveryCompleteSchema.safeParse({ ...base, code: '123456' }).success).toBe(true);
    expect(deliveryCompleteSchema.safeParse({ ...base, photoUploadIds: [id] }).success).toBe(false);
    const evidence = { photoUploadIds: [id], recipientName: 'Test', fallbackReason: 'Phone is off' };
    expect(deliveryCompleteSchema.safeParse({ ...base, ...evidence }).success).toBe(true);
  });
  it('needs a new time before a second delivery', () => {
    const back = { version: 1, items: [{ offerId: id, goodQty: 0 }] };
    expect(returnInputSchema.safeParse({ ...back, action: 'CANCEL' }).success).toBe(true);
    expect(returnInputSchema.safeParse({ ...back, action: 'RETRY' }).success).toBe(false);
  });
  it('refuses a pin with swapped numbers', () => {
    const address = {
      label: 'Site',
      city: 'Addis Ababa',
      landmark: 'Test square',
      phone: '+251911000000',
      pin: { lat: 9, lng: 38.7 },
    };
    expect(addressInputSchema.safeParse(address).success).toBe(true);
    expect(addressInputSchema.safeParse({ ...address, pin: { lat: 38.7, lng: 9 } }).success).toBe(false);
  });
});
