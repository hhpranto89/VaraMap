import { calculateSimpleFareForRule } from './fareEngine';
import type {
  FaresConfig,
  GoogleTransitOption,
  GoogleTransitStep,
} from '../types/fares';

function extractPlainLatLng(
  pt:
    | google.maps.LatLng
    | google.maps.LatLngLiteral
    | google.maps.LatLngAltitude
    | google.maps.LatLngAltitudeLiteral
    | null
    | undefined
): { lat: number; lng: number } | null {
  if (!pt) return null;
  const candidate = pt as { lat?: number | (() => number); lng?: number | (() => number) };
  const latVal = typeof candidate.lat === 'function' ? candidate.lat() : candidate.lat;
  const lngVal = typeof candidate.lng === 'function' ? candidate.lng() : candidate.lng;
  if (typeof latVal !== 'number' || typeof lngVal !== 'number') return null;
  if (!Number.isFinite(latVal) || !Number.isFinite(lngVal)) return null;
  return { lat: latVal, lng: lngVal };
}

function toPlainPathFromAny(
  points:
    | Array<
        | google.maps.LatLng
        | google.maps.LatLngLiteral
        | google.maps.LatLngAltitude
        | google.maps.LatLngAltitudeLiteral
      >
    | undefined
): Array<{ lat: number; lng: number }> {
  if (!points || points.length === 0) return [];
  const out: Array<{ lat: number; lng: number }> = [];
  for (const pt of points) {
    const plain = extractPlainLatLng(pt);
    if (plain) out.push(plain);
  }
  return out;
}

function toPlainBounds(
  viewport: google.maps.LatLngBounds | null | undefined,
  fallbackPath: Array<{ lat: number; lng: number }>
): GoogleTransitOption['bounds'] {
  if (viewport) {
    const ne = viewport.getNorthEast();
    const sw = viewport.getSouthWest();
    return {
      north: ne.lat(),
      east: ne.lng(),
      south: sw.lat(),
      west: sw.lng(),
    };
  }
  if (fallbackPath.length === 0) return null;
  let north = -Infinity;
  let south = Infinity;
  let east = -Infinity;
  let west = Infinity;
  for (const p of fallbackPath) {
    if (p.lat > north) north = p.lat;
    if (p.lat < south) south = p.lat;
    if (p.lng > east) east = p.lng;
    if (p.lng < west) west = p.lng;
  }
  return { north, south, east, west };
}

function normalizeHexColor(color: string | null | undefined, fallback: string): string {
  if (!color) return fallback;
  const trimmed = color.trim();
  if (/^#[0-9a-fA-F]{3,8}$/.test(trimmed)) return trimmed;
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) return `#${trimmed}`;
  return fallback;
}

function isMetroVehicle(
  vehicleType: string | null | undefined,
  lineName: string,
  agencyName: string
): boolean {
  const vt = (vehicleType ?? '').toUpperCase();
  if (vt === 'SUBWAY' || vt === 'METRO_RAIL' || vt === 'HEAVY_RAIL' || vt === 'RAIL' || vt === 'MONORAIL') {
    return true;
  }
  const combined = `${lineName} ${agencyName}`.toLowerCase();
  return combined.includes('mrt') || combined.includes('metro') || combined.includes('dmtcl');
}

function estimateTransitStepFare(
  distanceKm: number,
  durationMin: number,
  isMetro: boolean,
  lineName: string,
  fares: FaresConfig
): number {
  if (isMetro) {
    const metro = fares.metroRail?.[0];
    const perKm = metro?.perKm ?? 5;
    const minFare = metro?.minFare ?? 20;
    const maxFare = metro?.maxFare ?? 100;
    const step = metro?.roundingStep ?? 10;
    const raw = Math.ceil((distanceKm * perKm) / step) * step;
    return Math.min(maxFare, Math.max(minFare, raw));
  }

  const lower = lineName.toLowerCase();
  const isAc = /\bac\b|air[- ]?con|metro express/i.test(lower);
  const preferredId = isAc ? 'bus_ac' : 'bus_non_ac';
  const rule =
    fares.vehicles.find((v) => v.id === preferredId) ??
    fares.vehicles.find((v) => v.category === 'bus') ??
    fares.vehicles[0];

  if (!rule) {
    return Math.max(10, Math.round(distanceKm * 2.7));
  }
  return calculateSimpleFareForRule(rule, distanceKm, durationMin).fare;
}

/**
 * Parses Google Maps Routes API TRANSIT results into plain in-memory objects
 * combined with VaraMap's official/reference BDT fare calculations.
 * Never persisted to localStorage, IndexedDB, or Cache Storage.
 */
export function parseGoogleTransitRoutes(
  routes: google.maps.routes.Route[],
  fares: FaresConfig
): GoogleTransitOption[] {
  const options: GoogleTransitOption[] = [];

  routes.forEach((route, rIdx) => {
    const steps: GoogleTransitStep[] = [];
    const legs = route.legs ?? [];

    for (const leg of legs) {
      const legSteps = leg.steps ?? [];
      for (const st of legSteps) {
        const mode = st.travelMode === 'TRANSIT' ? 'TRANSIT' : 'WALKING';
        const distKm = Math.max(0.05, Number(((st.distanceMeters ?? 0) / 1000).toFixed(2)));
        const durMin = Math.max(1, Math.round((st.staticDurationMillis ?? 60000) / 60000));
        const stepPath = toPlainPathFromAny(st.path);

        if (mode === 'TRANSIT' && st.transitDetails) {
          const td = st.transitDetails;
          const line = td.transitLine;
          const vehicle = line?.vehicle;
          const lineName = (line?.name ?? line?.shortName ?? vehicle?.name ?? 'Bus').trim();
          const lineShortName = line?.shortName?.trim() || undefined;
          const agencyName = line?.agencies?.[0]?.name?.trim() || undefined;
          const metro = isMetroVehicle(vehicle?.vehicleType, lineName, agencyName ?? '');
          const defaultColor = metro ? '#008060' : '#0D6B53';
          const color = normalizeHexColor(line?.color, defaultColor);
          const textColor = normalizeHexColor(line?.textColor, '#FFFFFF');
          const headwayMin =
            typeof td.headwayMillis === 'number' && Number.isFinite(td.headwayMillis) && td.headwayMillis > 0
              ? Math.max(1, Math.round(td.headwayMillis / 60000))
              : undefined;

          const fare = estimateTransitStepFare(distKm, durMin, metro, lineName, fares);

          steps.push({
            travelMode: 'TRANSIT',
            lineName,
            lineShortName,
            vehicleType: vehicle?.vehicleType ?? undefined,
            vehicleLabel: vehicle?.name ?? (metro ? 'Metro' : 'Bus'),
            color,
            textColor,
            agencyName,
            departureStop: td.departureStop?.name?.trim() || undefined,
            arrivalStop: td.arrivalStop?.name?.trim() || undefined,
            departureStopLocation: extractPlainLatLng(td.departureStop?.location),
            arrivalStopLocation: extractPlainLatLng(td.arrivalStop?.location),
            departureTimeIso: td.departureTime ? td.departureTime.toISOString() : undefined,
            arrivalTimeIso: td.arrivalTime ? td.arrivalTime.toISOString() : undefined,
            stopCount: Math.max(0, td.stopCount ?? 0),
            headsign: td.headsign?.trim() || undefined,
            headwayMin,
            distanceKm: distKm,
            durationMin: durMin,
            fare,
            isMetro: metro,
            path: stepPath,
          });
        } else {
          // Collapse tiny consecutive walks (< 40m) to avoid cluttering transfer cards
          const prev = steps[steps.length - 1];
          if (prev && prev.travelMode === 'WALKING') {
            prev.distanceKm = Number((prev.distanceKm + distKm).toFixed(2));
            prev.durationMin += durMin;
            prev.path = [...prev.path, ...stepPath];
          } else {
            steps.push({
              travelMode: 'WALKING',
              color: '#5F6368',
              textColor: '#FFFFFF',
              stopCount: 0,
              distanceKm: distKm,
              durationMin: durMin,
              fare: 0,
              isMetro: false,
              path: stepPath,
            });
          }
        }
      }
    }

    const transitSteps = steps.filter((s) => s.travelMode === 'TRANSIT');
    if (transitSteps.length === 0) return;

    const fullPath = toPlainPathFromAny(route.path);
    const totalDistanceKm = Number(
      ((route.distanceMeters ?? steps.reduce((acc, s) => acc + s.distanceKm * 1000, 0)) / 1000).toFixed(1)
    );
    const totalDurationMin = Math.max(
      1,
      Math.round(
        (route.durationMillis ?? steps.reduce((acc, s) => acc + s.durationMin * 60000, 0)) / 60000
      )
    );
    const totalFare = transitSteps.reduce((acc, s) => acc + s.fare, 0);
    const firstTransit = transitSteps[0];
    const lastTransit = transitSteps[transitSteps.length - 1];
    const summaryLabel = transitSteps
      .map((s) => s.lineShortName ?? s.lineName ?? (s.isMetro ? 'MRT' : 'Bus'))
      .join(' → ');

    options.push({
      id: `gtransit-${rIdx}-${summaryLabel.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}`,
      summaryLabel,
      steps,
      transitStepsCount: transitSteps.length,
      totalDistanceKm,
      totalDurationMin,
      totalFare,
      departureTimeIso: firstTransit.departureTimeIso,
      arrivalTimeIso: lastTransit.arrivalTimeIso,
      path: fullPath,
      bounds: toPlainBounds(route.viewport, fullPath),
      transfers: Math.max(0, transitSteps.length - 1),
    });
  });

  // Deduplicate identical transit sequences keeping the fastest/shortest option first
  const seen = new Map<string, GoogleTransitOption>();
  for (const opt of options) {
    const key = opt.steps
      .filter((s) => s.travelMode === 'TRANSIT')
      .map((s) => `${s.lineName ?? ''}|${s.departureStop ?? ''}|${s.arrivalStop ?? ''}`)
      .join('>>');
    const existing = seen.get(key);
    if (!existing || opt.totalDurationMin < existing.totalDurationMin) {
      seen.set(key, opt);
    }
  }

  return Array.from(seen.values()).sort((a, b) => a.totalDurationMin - b.totalDurationMin);
}
