import { buildStraightLineFallback } from './fareEngine';
import type { LocationPoint, RouteGeometryData, RoutingGroup } from '../types/fares';

interface OsrmRoute {
  distance: number;
  duration: number;
  geometry?: {
    type: string;
    coordinates: Array<[number, number]>;
  };
}

interface OsrmResponse {
  code?: string;
  routes?: OsrmRoute[];
}

function buildBoundsFromPath(
  path: Array<{ lat: number; lng: number }>
): RouteGeometryData['bounds'] {
  if (path.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const p of path) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return { north, south, east, west };
}

async function fetchOsrmRoutes(
  baseUrl: string,
  origin: LocationPoint,
  destination: LocationPoint,
  group: RoutingGroup,
  travelModeUsed: string,
  timeoutMs = 8000
): Promise<RouteGeometryData> {
  const coords = `${origin.lng.toFixed(6)},${origin.lat.toFixed(6)};${destination.lng.toFixed(6)},${destination.lat.toFixed(6)}`;
  const url = `${baseUrl}/${coords}?overview=full&geometries=geojson&alternatives=true`;

  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);

  try {
    const res = await fetch(url, { signal: controller.signal });
    if (!res.ok) {
      throw new Error(`OSRM HTTP ${res.status}`);
    }
    const json = (await res.json()) as OsrmResponse;
    if (json.code !== 'Ok' || !json.routes || json.routes.length === 0) {
      throw new Error('No OSRM route found');
    }

    // ALWAYS sort ascending by road distance and pick the shortest/closest route
    const sorted = [...json.routes].sort((a, b) => a.distance - b.distance);
    const closest = sorted[0];

    const toLatLngPath = (r: OsrmRoute) =>
      (r.geometry?.coordinates ?? []).map(([lng, lat]) => ({ lat, lng }));

    const mainPath = toLatLngPath(closest);
    const alternatives = sorted.slice(1).map((alt) => ({
      distanceMeters: alt.distance,
      durationMillis: Math.round(alt.duration * 1000),
      path: toLatLngPath(alt),
    }));

    return {
      routingGroup: group,
      travelModeUsed,
      distanceMeters: Math.round(closest.distance),
      durationMillis: Math.round(closest.duration * 1000),
      path: mainPath,
      bounds: buildBoundsFromPath(mainPath),
      isEstimatedFallback: false,
      alternatives,
      isClosestSelected: true,
    };
  } finally {
    window.clearTimeout(timer);
  }
}

/**
 * Computes real road-snapped routes for DRIVING, TWO_WHEELER, and LOCAL
 * using 100% free, open-source OSRM servers (OpenStreetMap data).
 * No API key, no billing required.
 * Always picks the shortest/closest route from alternatives.
 */
export async function computeAllOsmRoutes(
  origin: LocationPoint,
  destination: LocationPoint
): Promise<Record<RoutingGroup, RouteGeometryData>> {
  let driveRoute: RouteGeometryData;
  try {
    driveRoute = await fetchOsrmRoutes(
      'https://router.project-osrm.org/route/v1/driving',
      origin,
      destination,
      'DRIVING',
      'OSRM_DRIVING'
    );
  } catch {
    try {
      driveRoute = await fetchOsrmRoutes(
        'https://routing.openstreetmap.de/routed-car/route/v1/driving',
        origin,
        destination,
        'DRIVING',
        'OSM_CAR'
      );
    } catch {
      driveRoute = buildStraightLineFallback(origin, destination, 'DRIVING');
    }
  }

  // Two-wheeler typically weaves ~18% faster than cars in Dhaka traffic along same corridors
  const twoWheelerRoute: RouteGeometryData = {
    ...driveRoute,
    routingGroup: 'TWO_WHEELER',
    travelModeUsed: driveRoute.isEstimatedFallback
      ? 'ESTIMATED_ROAD'
      : 'OSM_TWO_WHEELER',
    durationMillis: Math.max(60_000, Math.round(driveRoute.durationMillis * 0.82)),
  };

  // Local / rickshaw / alley route via OSM bike server, falling back to driving path scaled
  let localRoute: RouteGeometryData;
  try {
    localRoute = await fetchOsrmRoutes(
      'https://routing.openstreetmap.de/routed-bike/route/v1/driving',
      origin,
      destination,
      'LOCAL',
      'OSM_BIKE_LOCAL',
      6500
    );
    // Rickshaw average speed in Dhaka alleys is ~9-11 km/h (~1.25x bike duration)
    localRoute = {
      ...localRoute,
      durationMillis: Math.max(60_000, Math.round(localRoute.durationMillis * 1.25)),
    };
  } catch {
    localRoute = {
      ...driveRoute,
      routingGroup: 'LOCAL',
      travelModeUsed: driveRoute.isEstimatedFallback
        ? 'ESTIMATED_ROAD'
        : 'OSM_LOCAL_REF',
      durationMillis: Math.max(
        60_000,
        Math.round((driveRoute.distanceMeters / 1000 / 10) * 3600_000)
      ),
    };
  }

  return {
    DRIVING: driveRoute,
    TWO_WHEELER: twoWheelerRoute,
    LOCAL: localRoute,
  };
}
