/** Calculations around delivery: distance, truck choice, fee, time windows and answer deadlines. */
import type { FeeClass, OpenHours, Pin, VehicleClass } from './supplier';
import { VEHICLE_CLASSES } from './supplier';

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const ADDIS_OFFSET = 3 * 60 * MINUTE;

/** Midnight in Addis Ababa at the start of the day that contains this moment. */
const startOfAddisDay = (date: Date): number =>
  Math.floor((date.getTime() + ADDIS_OFFSET) / DAY) * DAY - ADDIS_OFFSET;
const weekdayOf = (addisMidnight: number): number => new Date(addisMidnight + ADDIS_OFFSET).getUTCDay();

/** Straight-line distance in kilometres. */
export function straightKm(a: Pin, b: Pin): number {
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const half =
    Math.sin(rad(b.lat - a.lat) / 2) ** 2 +
    Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(rad(b.lng - a.lng) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.min(1, Math.sqrt(half)));
}

export interface Load {
  weightGrams: number;
  volumeLitres: number;
}
export function loadOf(
  lines: ReadonlyArray<{ qty: number; weightGramsPerUnit: number; volumeLitresPerUnit: number }>,
): Load {
  const sum = (each: (line: (typeof lines)[number]) => number) =>
    Math.ceil(lines.reduce((total, line) => total + (line.qty * each(line)) / 1000, 0));
  return {
    weightGrams: sum((line) => line.weightGramsPerUnit),
    volumeLitres: sum((line) => line.volumeLitresPerUnit),
  };
}

const MAX_TRIPS = 100;
export function tripsFor(load: Load, fee: Pick<FeeClass, 'capacityKg' | 'capacityLitres'>): number {
  const byWeight = Math.ceil(load.weightGrams / (fee.capacityKg * 1000));
  const byVolume = Math.ceil(load.volumeLitres / fee.capacityLitres);
  return Math.max(1, byWeight, byVolume);
}

export interface TruckChoice {
  vehicleClass: VehicleClass;
  trips: number;
  fee: number;
}
/** The cheapest truck size that may go there. Null when none is left. */
export function cheapestTruck(
  load: Load,
  km: number,
  classes: readonly FeeClass[],
  allowed: (fee: FeeClass) => boolean = () => true,
): TruckChoice | null {
  let best: TruckChoice | null = null;
  for (const entry of classes) {
    if (!allowed(entry)) continue;
    const trips = tripsFor(load, entry);
    if (trips > MAX_TRIPS) continue;
    const fee = trips * (entry.base + km * entry.perKm) + entry.unloading;
    if (!best || fee < best.fee) best = { vehicleClass: entry.vehicleClass, trips, fee };
  }
  return best;
}

export const fitsRoad = (vehicleClass: VehicleClass, widest: VehicleClass): boolean =>
  VEHICLE_CLASSES.indexOf(vehicleClass) <= VEHICLE_CLASSES.indexOf(widest);

export interface TimeWindow {
  start: Date;
  end: Date;
}

/** Opening periods from this moment on, clipped to it. */
function* openPeriods(hours: readonly OpenHours[], from: Date, days: number): Generator<TimeWindow> {
  const first = startOfAddisDay(from);
  for (let day = 0; day < days; day++) {
    const midnight = first + day * DAY;
    const today = hours
      .filter((open) => open.weekday === weekdayOf(midnight))
      .sort((a, b) => a.from - b.from);
    for (const open of today) {
      const start = Math.max(from.getTime(), midnight + open.from * MINUTE);
      const end = midnight + open.to * MINUTE;
      if (end > start) yield { start: new Date(start), end: new Date(end) };
    }
  }
}

/** A shop's time to answer runs only while it is open (business logic, section 6). */
export function supplierDeadline(hours: readonly OpenHours[], from: Date, minutes: number): Date {
  let left = minutes * MINUTE;
  for (const { start, end } of openPeriods(hours, from, 15)) {
    const available = end.getTime() - start.getTime();
    if (left <= available) return new Date(start.getTime() + left);
    left -= available;
  }
  return new Date(from.getTime() + minutes * MINUTE);
}

/** A customer never has to answer at night: a deadline between 9 pm and 7 am starts again at 7 am. */
export function customerDeadline(from: Date, minutes: number): Date {
  const deadline = from.getTime() + minutes * MINUTE;
  const midnight = startOfAddisDay(new Date(deadline));
  const minuteOfDay = (deadline - midnight) / MINUTE;
  if (minuteOfDay >= 7 * 60 && minuteOfDay <= 21 * 60) return new Date(deadline);
  const morning = minuteOfDay < 7 * 60 ? midnight : midnight + DAY;
  return new Date(morning + (7 * 60 + minutes) * MINUTE);
}

const NOON = 12 * 60;
const LEAD_MS = 2 * 60 * MINUTE;
const SHORTEST_MS = 60 * MINUTE;
export const WINDOW_DAYS = 14;

/** Mornings and afternoons in which the shop is open, for the customer to choose from. */
export function windowChoices(hours: readonly OpenHours[], now: Date, days = 7): TimeWindow[] {
  const earliest = now.getTime() + LEAD_MS;
  return [...openPeriods(hours, now, days)].flatMap(({ start, end }) => {
    const noon = new Date(startOfAddisDay(start) + NOON * MINUTE);
    const parts =
      start < noon && noon < end
        ? [
            { start, end: noon },
            { start: noon, end },
          ]
        : [{ start, end }];
    return parts.filter(
      (part) => part.start.getTime() >= earliest && part.end.getTime() - part.start.getTime() >= SHORTEST_MS,
    );
  });
}

/** Every window a customer sends must lie in the opening hours of the branch. */
export function isWindowAllowed(hours: readonly OpenHours[], { start, end }: TimeWindow, now: Date): boolean {
  const from = start.getTime();
  const to = end.getTime();
  if (from <= now.getTime() || to - from < SHORTEST_MS || from > now.getTime() + WINDOW_DAYS * DAY)
    return false;
  const midnight = startOfAddisDay(start);
  return hours.some(
    (open) =>
      open.weekday === weekdayOf(midnight) &&
      midnight + open.from * MINUTE <= from &&
      to <= midnight + open.to * MINUTE,
  );
}

export interface TruckHours {
  minKg: number;
  maxKg: number;
  weekdays: readonly number[];
  /** Minutes after midnight. When the end is before the start, the ban goes over midnight. */
  blockedFrom: number;
  blockedTo: number;
}
/** True when at least an hour of the window is left in which this truck may drive. */
export function truckMayDrive(
  rules: readonly TruckHours[],
  truckKg: number,
  { start, end }: TimeWindow,
): boolean {
  const mine = rules.filter((rule) => rule.minKg <= truckKg && truckKg <= rule.maxKg);
  if (mine.length === 0) return true;
  let free = 0;
  for (let time = start.getTime(); time < end.getTime(); time += MINUTE) {
    const midnight = startOfAddisDay(new Date(time));
    const minute = (time - midnight) / MINUTE;
    const weekday = weekdayOf(midnight);
    const blocked = mine.some((rule) => {
      const overnight = rule.blockedTo <= rule.blockedFrom;
      if (
        rule.weekdays.includes(weekday) &&
        minute >= rule.blockedFrom &&
        (overnight || minute < rule.blockedTo)
      )
        return true;
      return overnight && minute < rule.blockedTo && rule.weekdays.includes((weekday + 6) % 7);
    });
    if (!blocked) free += 1;
  }
  return free >= 60;
}
