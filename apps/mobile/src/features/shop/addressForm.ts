import { type AddressInput, addressInputSchema, ROAD_TYPES, VEHICLE_CLASSES } from '@hm/shared';
import { z } from 'zod';

const optional = z
  .string()
  .trim()
  .transform((value) => value || undefined);
const coordinate = z
  .string()
  .trim()
  .regex(/^\d{1,2}(\.\d+)?$/)
  .transform(Number);

/** What is typed. The result is checked by the same rules as on the server. */
export const addressForm = z
  .object({
    label: z.string(),
    city: z.string(),
    subCity: optional,
    woreda: optional,
    landmark: z.string(),
    houseNo: optional,
    directions: optional,
    phone: z.string(),
    pin: z.object({ lat: coordinate, lng: coordinate }),
    knowsRoad: z.boolean(),
    access: z.object({
      roadType: z.enum(ROAD_TYPES),
      maxVehicleClass: z.enum(VEHICLE_CLASSES),
      unloadingHelp: z.boolean(),
    }),
  })
  .transform(
    ({ knowsRoad, access, ...rest }): z.input<typeof addressInputSchema> => ({
      ...rest,
      ...(knowsRoad ? { access } : {}),
    }),
  )
  .pipe(addressInputSchema);

export const addressValues = (address?: AddressInput, phone = '') => ({
  label: address?.label ?? '',
  city: address?.city ?? 'Addis Ababa',
  subCity: address?.subCity ?? '',
  woreda: address?.woreda ?? '',
  landmark: address?.landmark ?? '',
  houseNo: address?.houseNo ?? '',
  directions: address?.directions ?? '',
  phone: address?.phone ?? phone,
  pin: { lat: address ? String(address.pin.lat) : '', lng: address ? String(address.pin.lng) : '' },
  knowsRoad: Boolean(address?.access),
  access: address?.access ?? {
    roadType: 'ASPHALT' as const,
    maxVehicleClass: 'HEAVY' as const,
    unloadingHelp: false,
  },
});
