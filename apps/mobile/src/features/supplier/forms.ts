import {
  type LocationView,
  locationInputSchema,
  normaliseMobile,
  parseBirr,
  paymentAccountSchema,
  type SupplierInput,
  staffInviteSchema,
  supplierInputSchema,
  VEHICLE_CLASSES,
  vehicleInputSchema,
} from '@hm/shared';
import { z } from 'zod';

/**
 * Forms hold what the person typed. Each schema turns that into the input of the API and then applies
 * the shared rules, so the app and the server always agree. Field paths are the same in both.
 */
const typed = z.string().trim();
/** Accepts 09… as well as +251…; anything that is not a mobile number stays as typed and is refused. */
const mobile = typed.transform((value) => normaliseMobile(value) ?? value);
/** Digits only; anything else becomes NaN, which the shared rules refuse. */
const whole = typed.transform((value) => (/^\d+$/.test(value) ? Number(value) : Number.NaN));
const decimal = typed.transform((value) => (value ? Number(value) : Number.NaN));

export const businessForm = z
  .object({
    legalName: typed,
    tradeName: typed,
    tin: typed,
    vatRegistered: z.boolean(),
    licence: z.object({
      number: typed,
      categories: typed.transform((value) =>
        value
          .split(/[,፣]/)
          .map((part) => part.trim())
          .filter(Boolean),
      ),
      expiresAt: typed,
    }),
  })
  .pipe(supplierInputSchema);
export const businessValues = (profile?: SupplierInput): z.input<typeof businessForm> => ({
  legalName: profile?.legalName ?? '',
  tradeName: profile?.tradeName ?? '',
  tin: profile?.tin ?? '',
  vatRegistered: profile?.vatRegistered ?? false,
  licence: {
    number: profile?.licence.number ?? '',
    categories: profile?.licence.categories.join(', ') ?? '',
    expiresAt: profile?.licence.expiresAt ?? '',
  },
});

export const accountForm = z
  .object({
    method: z.enum(['BANK_TRANSFER', 'TELEBIRR']),
    provider: typed,
    accountName: typed,
    accountNumber: typed,
  })
  .transform((value) => (value.method === 'TELEBIRR' ? { ...value, provider: 'telebirr' } : value))
  .pipe(paymentAccountSchema);
export const accountValues: z.input<typeof accountForm> = {
  method: 'BANK_TRANSFER',
  provider: '',
  accountName: '',
  accountNumber: '',
};

export const vehicleForm = z
  .object({
    plate: typed,
    vehicleClass: z.enum(VEHICLE_CLASSES),
    capacityKg: whole,
    capacityLitres: whole,
  })
  .pipe(vehicleInputSchema);
export const vehicleValues: z.input<typeof vehicleForm> = {
  plate: '',
  vehicleClass: 'LIGHT',
  capacityKg: '',
  capacityLitres: '',
};

export const inviteForm = z
  .object({ phone: mobile, role: z.enum(['supplier_staff', 'driver']), locationIds: z.array(z.string()) })
  .transform(({ locationIds, ...rest }) => (rest.role === 'supplier_staff' ? { ...rest, locationIds } : rest))
  .pipe(staffInviteSchema);
export const inviteValues: z.input<typeof inviteForm> = { phone: '', role: 'driver', locationIds: [] };

const FEE_FIELDS = ['base', 'perKm', 'unloading', 'capacityKg', 'capacityLitres'] as const;
const MONEY_FIELDS: readonly string[] = ['base', 'perKm', 'unloading'];
const readFee = (field: string, value: string) => {
  if (MONEY_FIELDS.includes(field)) return parseBirr(value || '0') ?? Number.NaN;
  return /^[1-9]\d*$/.test(value) ? Number(value) : Number.NaN;
};
/** All four truck sizes are always on the form; only the ticked ones are sent. */
const feeRow = z
  .object({
    vehicleClass: z.enum(VEHICLE_CLASSES),
    offered: z.boolean(),
    base: typed,
    perKm: typed,
    unloading: typed,
    capacityKg: typed,
    capacityLitres: typed,
  })
  .superRefine((row, context) => {
    if (!row.offered) return;
    for (const field of FEE_FIELDS) {
      if (Number.isNaN(readFee(field, row[field]))) {
        context.addIssue({ code: 'custom', path: [field], message: 'is not a valid number' });
      }
    }
  });

export const branchForm = z
  .object({
    name: typed,
    phone: typed,
    address: z
      .object({ city: typed, landmark: typed, subCity: typed, woreda: typed, directions: typed })
      // The API does not accept empty entries.
      .transform(({ city, landmark, subCity, woreda, directions }) => ({
        city,
        landmark,
        ...(subCity ? { subCity } : {}),
        ...(woreda ? { woreda } : {}),
        ...(directions ? { directions } : {}),
      })),
    pin: z.object({ lat: decimal, lng: decimal }),
    days: z.array(z.number()).min(1),
    opens: z.number(),
    closes: z.number(),
    deliveryEnabled: z.boolean(),
    maxKm: typed,
    feeClasses: z.array(feeRow),
  })
  .refine((form) => form.opens < form.closes, { path: ['closes'] })
  .refine((form) => !form.deliveryEnabled || /^[1-9]\d*$/.test(form.maxKm), { path: ['maxKm'] })
  .refine((form) => !form.deliveryEnabled || form.feeClasses.some((row) => row.offered), {
    path: ['deliveryEnabled'],
  })
  .transform(({ days, opens, closes, maxKm, feeClasses, ...form }) => ({
    ...form,
    maxKm: form.deliveryEnabled ? Number(maxKm) : 0,
    hours: [...days].sort((a, b) => a - b).map((weekday) => ({ weekday, from: opens, to: closes })),
    feeClasses: form.deliveryEnabled
      ? feeClasses
          .filter((row) => row.offered)
          .map((row) => ({
            vehicleClass: row.vehicleClass,
            base: readFee('base', row.base),
            perKm: readFee('perKm', row.perKm),
            unloading: readFee('unloading', row.unloading),
            capacityKg: readFee('capacityKg', row.capacityKg),
            capacityLitres: readFee('capacityLitres', row.capacityLitres),
          }))
      : [],
  }))
  .pipe(locationInputSchema);

const birr = (santim: number) => String(santim / 100);

export function branchValues(branch?: LocationView['location']): z.input<typeof branchForm> {
  return {
    name: branch?.name ?? '',
    phone: branch?.phone ?? '',
    address: {
      city: branch?.address.city ?? '',
      landmark: branch?.address.landmark ?? '',
      subCity: branch?.address.subCity ?? '',
      woreda: branch?.address.woreda ?? '',
      directions: branch?.address.directions ?? '',
    },
    pin: { lat: String(branch?.pin.lat ?? ''), lng: String(branch?.pin.lng ?? '') },
    days: branch ? [...new Set(branch.hours.map((open) => open.weekday))] : [1, 2, 3, 4, 5, 6],
    opens: branch ? Math.min(...branch.hours.map((open) => open.from)) : 480,
    closes: branch ? Math.max(...branch.hours.map((open) => open.to)) : 1080,
    deliveryEnabled: branch?.deliveryEnabled ?? false,
    maxKm: branch?.maxKm ? String(branch.maxKm) : '',
    feeClasses: VEHICLE_CLASSES.map((vehicleClass) => {
      const fee = branch?.feeClasses.find((item) => item.vehicleClass === vehicleClass);
      return {
        vehicleClass,
        offered: Boolean(fee),
        base: fee ? birr(fee.base) : '',
        perKm: fee ? birr(fee.perKm) : '',
        unloading: fee ? birr(fee.unloading) : '',
        capacityKg: fee ? String(fee.capacityKg) : '',
        capacityLitres: fee ? String(fee.capacityLitres) : '',
      };
    }),
  };
}
