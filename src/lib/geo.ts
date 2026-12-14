export interface GeoPoint {
  latitude: number;
  longitude: number;
}

const EARTH_RADIUS_KM = 6371;

function toRadians(degrees: number): number {
  return (degrees * Math.PI) / 180;
}

/**
 * Checks whether a coordinate pair is finite and within valid geographic bounds.
 */
export function hasValidCoordinates(
  latitude?: number | null,
  longitude?: number | null
): boolean {
  if (
    typeof latitude !== 'number' ||
    typeof longitude !== 'number' ||
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude)
  ) {
    return false;
  }

  if (latitude === 0 && longitude === 0) {
    return false;
  }

  return Math.abs(latitude) <= 90 && Math.abs(longitude) <= 180;
}

/**
 * Computes great-circle distance in kilometers between two coordinates using
 * the Haversine formula.
 */
export function haversineDistanceKm(a: GeoPoint, b: GeoPoint): number {
  const dLat = toRadians(b.latitude - a.latitude);
  const dLon = toRadians(b.longitude - a.longitude);
  const lat1 = toRadians(a.latitude);
  const lat2 = toRadians(b.latitude);

  const sinHalfLat = Math.sin(dLat / 2);
  const sinHalfLon = Math.sin(dLon / 2);

  const h =
    sinHalfLat * sinHalfLat +
    Math.cos(lat1) * Math.cos(lat2) * sinHalfLon * sinHalfLon;
  const c = 2 * Math.atan2(Math.sqrt(h), Math.sqrt(Math.max(0, 1 - h)));
  return EARTH_RADIUS_KM * c;
}

/**
 * Sums great-circle Haversine distances along an ordered sequence of coordinates.
 */
export function calculateSequentialRouteDistanceKm(
  points: readonly GeoPoint[]
): number {
  if (points.length < 2) return 0;

  let totalKm = 0;
  for (let i = 1; i < points.length; i += 1) {
    totalKm += haversineDistanceKm(points[i - 1], points[i]);
  }
  return totalKm;
}

/**
 * Formats a distance in kilometers concisely for badges and zine stats.
 */
export function formatDistanceKm(distanceKm: number): string {
  if (!Number.isFinite(distanceKm) || distanceKm <= 0) {
    return '0.0 km';
  }
  return `${distanceKm.toFixed(1)} km`;
}
