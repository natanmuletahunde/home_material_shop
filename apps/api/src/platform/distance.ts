import type { Pin } from '@hm/shared';

/** Road distance in kilometres, or null when it is not available right now. */
export type RoadDistance = (from: Pin, to: Pin) => Promise<number | null>;

export const noRoadDistance: RoadDistance = async () => null;

const place = ({ lat, lng }: Pin) => ({ location: { latLng: { latitude: lat, longitude: lng } } });

/**
 * Google Routes API. Only the distance is requested. Any problem gives null, and the caller falls
 * back to an estimate (BR-DEL-04).
 */
export function googleRoadDistance(apiKey: string, send: typeof fetch = fetch): RoadDistance {
  return async (from, to) => {
    try {
      const response = await send('https://routes.googleapis.com/directions/v2:computeRoutes', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Goog-Api-Key': apiKey,
          'X-Goog-FieldMask': 'routes.distanceMeters',
        },
        // Without live traffic the distance stays the same between the quote and the order.
        body: JSON.stringify({
          origin: place(from),
          destination: place(to),
          travelMode: 'DRIVE',
          routingPreference: 'TRAFFIC_UNAWARE',
        }),
        signal: AbortSignal.timeout(4000),
      });
      if (!response.ok) return null;
      const body = (await response.json()) as { routes?: Array<{ distanceMeters?: number }> };
      const metres = body.routes?.[0]?.distanceMeters;
      return typeof metres === 'number' && metres >= 0 ? metres / 1000 : null;
    } catch {
      return null;
    }
  };
}
