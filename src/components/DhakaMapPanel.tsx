import { useEffect, useRef } from 'react';
import {
  AdvancedMarker,
  Map as GoogleMap,
  Pin,
  useMap,
  useMapsLibrary,
} from '@vis.gl/react-google-maps';
import type { MapMouseEvent } from '@vis.gl/react-google-maps';
import {
  DHAKA_BOUNDS,
  DHAKA_CENTER,
  buildStraightLineFallback,
  isInsideDhakaBounds,
} from '../lib/fareEngine';
import { reportIfGmpQuotaError } from '../lib/gmpQuota';
import {
  buildTripKey,
  getCachedRouteGeometry,
  setCachedRouteGeometry,
} from '../lib/routeCache';
import { parseGoogleTransitRoutes } from '../lib/googleTransit';
import { UI_COPY } from '../lib/i18n';
import type {
  BusRoute,
  ConnectedJourney,
  FaresConfig,
  GoogleTransitOption,
  Language,
  LocationPoint,
  RouteGeometryData,
  RoutingGroup,
  TrackedPoint,
} from '../types/fares';

export type PinMode = 'none' | 'origin' | 'destination';

interface DhakaMapPanelProps {
  origin: LocationPoint | null;
  destination: LocationPoint | null;
  userLocation: { lat: number; lng: number } | null;
  droppedPin: { lat: number; lng: number } | null;
  pinMode: PinMode;
  activeRoutingGroup: RoutingGroup;
  matchedBusRoute: BusRoute | null;
  activeConnectedJourney: ConnectedJourney | null;
  activeGoogleTransitOption: GoogleTransitOption | null;
  transitDepartureTime: Date | null;
  faresConfig: FaresConfig | null;
  routesByGroup: Partial<Record<RoutingGroup, RouteGeometryData>>;
  trackedPath: TrackedPoint[];
  isTracking: boolean;
  followUser: boolean;
  recenterNonce: number;
  lang: Language;
  isLoadingRoutes: boolean;
  onPinDrop: (lat: number, lng: number, target: 'origin' | 'destination') => void;
  onMapTapDrop: (lat: number, lng: number) => void;
  onOutOfBounds: () => void;
  onRoutesLoaded: (tripKey: string, routes: Record<RoutingGroup, RouteGeometryData>) => void;
  onRoutesLoadingChange: (loading: boolean) => void;
  onRouteError: (msg: string | null) => void;
  onGoogleTransitLoaded: (tripKey: string, options: GoogleTransitOption[]) => void;
  onGoogleTransitLoadingChange: (loading: boolean) => void;
  onUserDragMap: () => void;
  retryNonce: number;
}

const ROUTE_COLORS: Record<RoutingGroup, string> = {
  DRIVING: '#1A73E8',
  TWO_WHEELER: '#EA580C',
  LOCAL: '#0D6B53',
};

function toPlainPath(
  path: Array<google.maps.LatLng | google.maps.LatLngLiteral | google.maps.LatLngAltitudeLiteral> | undefined
): Array<{ lat: number; lng: number }> {
  if (!path) return [];
  return path.map((pt) => {
    if ('lat' in pt && typeof pt.lat === 'function') {
      return { lat: pt.lat(), lng: (pt as google.maps.LatLng).lng() };
    }
    const lit = pt as google.maps.LatLngLiteral;
    return { lat: Number(lit.lat), lng: Number(lit.lng) };
  });
}

function toPlainBounds(
  viewport: google.maps.LatLngBounds | null | undefined
): RouteGeometryData['bounds'] {
  if (!viewport) return null;
  const ne = viewport.getNorthEast();
  const sw = viewport.getSouthWest();
  return {
    north: ne.lat(),
    east: ne.lng(),
    south: sw.lat(),
    west: sw.lng(),
  };
}

/**
 * Fetches DRIVING, TWO_WHEELER, and LOCAL routes using modern Route.computeRoutes().
 * Requests alternative routes and ALWAYS selects the shortest/closest distance route.
 * Stores active route geometry strictly in session memory.
 */
function RouteEngineLayer({
  origin,
  destination,
  activeRoutingGroup,
  activeConnectedJourney,
  activeGoogleTransitOption,
  transitDepartureTime,
  faresConfig,
  routesByGroup,
  trackedPath,
  isTracking,
  followUser,
  recenterNonce,
  retryNonce,
  onRoutesLoaded,
  onRoutesLoadingChange,
  onRouteError,
  onGoogleTransitLoaded,
  onGoogleTransitLoadingChange,
  onUserDragMap,
}: Pick<
  DhakaMapPanelProps,
  | 'origin'
  | 'destination'
  | 'activeRoutingGroup'
  | 'activeConnectedJourney'
  | 'activeGoogleTransitOption'
  | 'transitDepartureTime'
  | 'faresConfig'
  | 'routesByGroup'
  | 'trackedPath'
  | 'isTracking'
  | 'followUser'
  | 'recenterNonce'
  | 'retryNonce'
  | 'onRoutesLoaded'
  | 'onRoutesLoadingChange'
  | 'onRouteError'
  | 'onGoogleTransitLoaded'
  | 'onGoogleTransitLoadingChange'
  | 'onUserDragMap'
>) {
  const map = useMap();
  const routesLib = useMapsLibrary('routes');

  const polylinesRef = useRef<google.maps.Polyline[]>([]);
  const trackedPolylineRef = useRef<google.maps.Polyline | null>(null);
  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightRef = useRef<{
    key: string;
    promise: Promise<Record<RoutingGroup, RouteGeometryData>>;
  } | null>(null);

  const lastTransitKeyRef = useRef<string | null>(null);
  const transitInFlightKeyRef = useRef<string | null>(null);

  const onRoutesLoadedRef = useRef(onRoutesLoaded);
  const onRoutesLoadingChangeRef = useRef(onRoutesLoadingChange);
  const onRouteErrorRef = useRef(onRouteError);
  const onGoogleTransitLoadedRef = useRef(onGoogleTransitLoaded);
  const onGoogleTransitLoadingChangeRef = useRef(onGoogleTransitLoadingChange);
  const onUserDragMapRef = useRef(onUserDragMap);
  const faresConfigRef = useRef(faresConfig);

  useEffect(() => {
    onRoutesLoadedRef.current = onRoutesLoaded;
    onRoutesLoadingChangeRef.current = onRoutesLoadingChange;
    onRouteErrorRef.current = onRouteError;
    onGoogleTransitLoadedRef.current = onGoogleTransitLoaded;
    onGoogleTransitLoadingChangeRef.current = onGoogleTransitLoadingChange;
    onUserDragMapRef.current = onUserDragMap;
    faresConfigRef.current = faresConfig;
  });

  // Detect user drag to release auto-follow camera
  useEffect(() => {
    if (!map) return;
    const listener = map.addListener('dragstart', () => {
      onUserDragMapRef.current();
    });
    return () => {
      listener.remove();
    };
  }, [map]);

  const oLat = origin?.lat ?? null;
  const oLng = origin?.lng ?? null;
  const dLat = destination?.lat ?? null;
  const dLng = destination?.lng ?? null;

  // Fetch routes once per unique origin-destination pair
  useEffect(() => {
    if (oLat === null || oLng === null || dLat === null || dLng === null) {
      polylinesRef.current.forEach((p) => p.setMap(null));
      polylinesRef.current = [];
      lastFetchedKeyRef.current = null;
      inFlightRef.current = null;
      onRoutesLoadingChangeRef.current(false);
      onRouteErrorRef.current(null);
      return;
    }

    const originPt: LocationPoint = { lat: oLat, lng: oLng, label: '', source: 'pin' };
    const destPt: LocationPoint = { lat: dLat, lng: dLng, label: '', source: 'pin' };
    const tripKey = buildTripKey(originPt, destPt);
    const requestKey = `${tripKey}::r${retryNonce}`;

    // Check strictly in-memory session cache first
    const cachedDrive = getCachedRouteGeometry(tripKey, 'DRIVING');
    const cachedTwo = getCachedRouteGeometry(tripKey, 'TWO_WHEELER');
    const cachedLocal = getCachedRouteGeometry(tripKey, 'LOCAL');

    if (cachedDrive && cachedTwo && cachedLocal && retryNonce === 0) {
      lastFetchedKeyRef.current = requestKey;
      onRoutesLoadingChangeRef.current(false);
      onRouteErrorRef.current(null);
      onRoutesLoadedRef.current(tripKey, {
        DRIVING: cachedDrive,
        TWO_WHEELER: cachedTwo,
        LOCAL: cachedLocal,
      });
      return;
    }

    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    if (!routesLib) {
      return;
    }

    let cancelled = false;

    const computeClosestRoute = async (
      travelMode: google.maps.TravelModeString,
      group: RoutingGroup,
      withAlternatives: boolean
    ): Promise<RouteGeometryData> => {
      const request: google.maps.routes.ComputeRoutesRequest = {
        origin: { lat: oLat, lng: oLng },
        destination: { lat: dLat, lng: dLng },
        travelMode,
        computeAlternativeRoutes: withAlternatives,
        fields: ['path', 'distanceMeters', 'durationMillis', 'viewport'],
      };
      const { routes } = await routesLib.Route.computeRoutes(request);
      if (!routes || routes.length === 0) {
        throw new Error(`No ${travelMode} route found`);
      }

      // ALWAYS sort ascending by distanceMeters and pick the closest/shortest route
      const sorted = [...routes].sort(
        (a, b) => (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity)
      );
      const closest = sorted[0];
      const alternatives = sorted.slice(1).map((alt) => ({
        distanceMeters: alt.distanceMeters ?? 0,
        durationMillis: alt.durationMillis ?? 0,
        path: toPlainPath(alt.path as Array<google.maps.LatLng> | undefined),
      }));

      return {
        routingGroup: group,
        travelModeUsed: travelMode,
        distanceMeters: closest.distanceMeters ?? 0,
        durationMillis: closest.durationMillis ?? 0,
        path: toPlainPath(closest.path as Array<google.maps.LatLng> | undefined),
        bounds: toPlainBounds(closest.viewport),
        isEstimatedFallback: false,
        alternatives,
        isClosestSelected: true,
      };
    };

    const fetchAllModeGroups = async (): Promise<Record<RoutingGroup, RouteGeometryData>> => {
      let driveRoute: RouteGeometryData;
      let hitQuota = false;
      try {
        driveRoute = await computeClosestRoute('DRIVING', 'DRIVING', true);
      } catch (err) {
        if (reportIfGmpQuotaError(err)) {
          hitQuota = true;
        }
        driveRoute = buildStraightLineFallback(originPt, destPt, 'DRIVING');
      }

      let twoWheelerRoute: RouteGeometryData;
      if (hitQuota) {
        twoWheelerRoute = buildStraightLineFallback(originPt, destPt, 'TWO_WHEELER');
      } else {
        try {
          twoWheelerRoute = await computeClosestRoute('TWO_WHEELER', 'TWO_WHEELER', true);
        } catch (err) {
          if (reportIfGmpQuotaError(err)) {
            hitQuota = true;
            twoWheelerRoute = buildStraightLineFallback(originPt, destPt, 'TWO_WHEELER');
          } else {
            twoWheelerRoute = {
              ...driveRoute,
              routingGroup: 'TWO_WHEELER',
              travelModeUsed: driveRoute.isEstimatedFallback
                ? 'ESTIMATED_ROAD'
                : 'DRIVING (two-wheeler ref)',
              durationMillis: Math.round(driveRoute.durationMillis * 0.82),
            };
          }
        }
      }

      let localRoute: RouteGeometryData;
      if (hitQuota) {
        localRoute = buildStraightLineFallback(originPt, destPt, 'LOCAL');
      } else {
        try {
          localRoute = await computeClosestRoute('BICYCLING', 'LOCAL', true);
        } catch (errBike) {
          if (reportIfGmpQuotaError(errBike)) {
            localRoute = buildStraightLineFallback(originPt, destPt, 'LOCAL');
          } else {
            try {
              const walk = await computeClosestRoute('WALKING', 'LOCAL', true);
              localRoute = {
                ...walk,
                routingGroup: 'LOCAL',
                travelModeUsed: 'WALKING (local-street ref)',
                durationMillis: Math.round(walk.durationMillis / 2.2),
              };
            } catch (errWalk) {
              reportIfGmpQuotaError(errWalk);
              localRoute = buildStraightLineFallback(originPt, destPt, 'LOCAL');
            }
          }
        }
      }

      setCachedRouteGeometry(tripKey, 'DRIVING', driveRoute);
      setCachedRouteGeometry(tripKey, 'TWO_WHEELER', twoWheelerRoute);
      setCachedRouteGeometry(tripKey, 'LOCAL', localRoute);

      return {
        DRIVING: driveRoute,
        TWO_WHEELER: twoWheelerRoute,
        LOCAL: localRoute,
      };
    };

    let activePromise: Promise<Record<RoutingGroup, RouteGeometryData>>;
    if (inFlightRef.current?.key === requestKey) {
      activePromise = inFlightRef.current.promise;
    } else {
      activePromise = fetchAllModeGroups();
      inFlightRef.current = { key: requestKey, promise: activePromise };
    }

    onRoutesLoadingChangeRef.current(true);
    onRouteErrorRef.current(null);

    activePromise
      .then((results) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        onRoutesLoadingChangeRef.current(false);
        onRoutesLoadedRef.current(tripKey, results);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        if (inFlightRef.current?.key === requestKey) {
          inFlightRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        reportIfGmpQuotaError(err);
        onRoutesLoadingChangeRef.current(false);
        onRouteErrorRef.current(err instanceof Error ? err.message : 'Unable to compute route.');
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, oLat, oLng, dLat, dLng, retryNonce]);

  // Bucket timestamp to 5-minute increments so React re-renders never spam TRANSIT API
  const departureBucket = transitDepartureTime
    ? Math.floor(transitDepartureTime.getTime() / (5 * 60 * 1000))
    : 0;

  // Fetch live Google Maps TRANSIT routes (bus/metro line names, stops, times) strictly in memory
  useEffect(() => {
    if (oLat === null || oLng === null || dLat === null || dLng === null) {
      lastTransitKeyRef.current = null;
      transitInFlightKeyRef.current = null;
      onGoogleTransitLoadingChangeRef.current(false);
      onGoogleTransitLoadedRef.current('', []);
      return;
    }

    const activeFares = faresConfigRef.current;
    if (!routesLib || !activeFares) {
      return;
    }

    const tripKey = buildTripKey(
      { lat: oLat, lng: oLng, label: '', source: 'pin' },
      { lat: dLat, lng: dLng, label: '', source: 'pin' }
    );
    const transitKey = `${tripKey}::t${departureBucket}::r${retryNonce}`;

    if (lastTransitKeyRef.current === transitKey || transitInFlightKeyRef.current === transitKey) {
      return;
    }

    let cancelled = false;
    transitInFlightKeyRef.current = transitKey;
    onGoogleTransitLoadingChangeRef.current(true);

    const request: google.maps.routes.ComputeRoutesRequest = {
      origin: { lat: oLat, lng: oLng },
      destination: { lat: dLat, lng: dLng },
      travelMode: 'TRANSIT',
      computeAlternativeRoutes: true,
      fields: ['path', 'distanceMeters', 'durationMillis', 'viewport', 'legs'],
    };

    if (transitDepartureTime) {
      const nowMs = Date.now();
      const targetMs = transitDepartureTime.getTime();
      // Google TRANSIT accepts up to 7 days past or 100 days future
      if (targetMs >= nowMs - 6 * 24 * 3600 * 1000 && targetMs <= nowMs + 95 * 24 * 3600 * 1000) {
        request.departureTime = transitDepartureTime;
      }
    }

    routesLib.Route.computeRoutes(request)
      .then(({ routes }) => {
        if (transitInFlightKeyRef.current === transitKey) {
          transitInFlightKeyRef.current = null;
        }
        lastTransitKeyRef.current = transitKey;
        if (cancelled) return;
        const parsed = parseGoogleTransitRoutes(routes ?? [], activeFares);
        onGoogleTransitLoadingChangeRef.current(false);
        onGoogleTransitLoadedRef.current(tripKey, parsed);
      })
      .catch((err: unknown) => {
        if (transitInFlightKeyRef.current === transitKey) {
          transitInFlightKeyRef.current = null;
        }
        lastTransitKeyRef.current = transitKey;
        reportIfGmpQuotaError(err);
        if (cancelled) return;
        // Silently degrade to local VMdata.json charts when Google Transit feed is unavailable
        onGoogleTransitLoadingChangeRef.current(false);
        onGoogleTransitLoadedRef.current(tripKey, []);
      });

    return () => {
      cancelled = true;
    };
  }, [routesLib, oLat, oLng, dLat, dLng, departureBucket, retryNonce, faresConfig]);

  // Draw polylines for either the selected Connected Journey or the closest direct route
  useEffect(() => {
    polylinesRef.current.forEach((p) => p.setMap(null));
    polylinesRef.current = [];
    if (!map) return;

    const created: google.maps.Polyline[] = [];

    if (activeGoogleTransitOption) {
      const refRoad = routesByGroup.DRIVING;
      if (refRoad && refRoad.path.length >= 2) {
        created.push(
          new google.maps.Polyline({
            path: refRoad.path,
            geodesic: true,
            strokeColor: '#94A3B8',
            strokeOpacity: 0.3,
            strokeWeight: 3,
            zIndex: 2,
            map,
          })
        );
      }

      for (const step of activeGoogleTransitOption.steps) {
        if (step.path.length < 2) continue;
        const isWalk = step.travelMode === 'WALKING';
        if (!isWalk) {
          created.push(
            new google.maps.Polyline({
              path: step.path,
              geodesic: true,
              strokeColor: '#FFFFFF',
              strokeOpacity: 0.9,
              strokeWeight: 10,
              zIndex: 16,
              map,
            })
          );
        }
        created.push(
          new google.maps.Polyline({
            path: step.path,
            geodesic: true,
            strokeColor: step.color,
            strokeOpacity: isWalk ? 0 : 0.96,
            strokeWeight: isWalk ? 0 : 6,
            icons: isWalk
              ? [
                  {
                    icon: {
                      path: 'M 0,-1 0,1',
                      strokeOpacity: 0.9,
                      strokeColor: '#4B5563',
                      scale: 3,
                    },
                    offset: '0',
                    repeat: '12px',
                  },
                ]
              : undefined,
            zIndex: isWalk ? 12 : 20,
            map,
          })
        );
      }

      if (activeGoogleTransitOption.bounds && !isTracking) {
        map.fitBounds(activeGoogleTransitOption.bounds, {
          top: 150,
          bottom: 240,
          left: 48,
          right: 48,
        });
      }
    } else if (activeConnectedJourney) {
      // Subtle muted road reference underneath
      const refRoad = routesByGroup.DRIVING;
      if (refRoad && refRoad.path.length >= 2) {
        created.push(
          new google.maps.Polyline({
            path: refRoad.path,
            geodesic: true,
            strokeColor: '#94A3B8',
            strokeOpacity: 0.35,
            strokeWeight: 4,
            zIndex: 2,
            map,
          })
        );
      }

      // Draw each connected leg distinctly (dashed for walk, solid bold for bus/feeder)
      for (const leg of activeConnectedJourney.legs) {
        if (!leg.path || leg.path.length < 2) continue;
        const isWalk = leg.mode === 'walk';
        const line = new google.maps.Polyline({
          path: leg.path,
          geodesic: true,
          strokeColor: leg.color,
          strokeOpacity: isWalk ? 0 : 0.95,
          strokeWeight: isWalk ? 0 : 6,
          icons: isWalk
            ? [
                {
                  icon: {
                    path: 'M 0,-1 0,1',
                    strokeOpacity: 0.9,
                    strokeColor: '#4B5563',
                    scale: 3,
                  },
                  offset: '0',
                  repeat: '12px',
                },
              ]
            : undefined,
          zIndex: isWalk ? 12 : 18,
          map,
        });
        created.push(line);
      }

      if (!isTracking) {
        map.fitBounds(activeConnectedJourney.bounds, {
          top: 150,
          bottom: 240,
          left: 48,
          right: 48,
        });
      }
    } else {
      const groups: RoutingGroup[] = ['DRIVING', 'TWO_WHEELER', 'LOCAL'];
      const ordered = [
        ...groups.filter((g) => g !== activeRoutingGroup),
        activeRoutingGroup,
      ];

      // First render alternate longer routes of the active group in muted gray
      const activeRoute = routesByGroup[activeRoutingGroup];
      if (activeRoute?.alternatives) {
        for (const alt of activeRoute.alternatives) {
          if (alt.path.length < 2) continue;
          created.push(
            new google.maps.Polyline({
              path: alt.path,
              geodesic: true,
              strokeColor: '#64748B',
              strokeOpacity: 0.45,
              strokeWeight: 4,
              zIndex: 4,
              map,
            })
          );
        }
      }

      for (const group of ordered) {
        const route = routesByGroup[group];
        if (!route || route.path.length < 2) continue;
        const isActive = group === activeRoutingGroup;

        // Casing outline for active route (signature Google Maps crisp readability)
        if (isActive) {
          created.push(
            new google.maps.Polyline({
              path: route.path,
              geodesic: true,
              strokeColor: '#FFFFFF',
              strokeOpacity: 0.9,
              strokeWeight: 10,
              zIndex: 18,
              map,
            })
          );
        }

        created.push(
          new google.maps.Polyline({
            path: route.path,
            geodesic: true,
            strokeColor: ROUTE_COLORS[group],
            strokeOpacity: isActive ? 0.98 : 0.25,
            strokeWeight: isActive ? 6 : 3,
            zIndex: isActive ? 20 : 5,
            map,
          })
        );
      }

      if (activeRoute?.bounds && !isTracking) {
        map.fitBounds(
          {
            north: activeRoute.bounds.north,
            south: activeRoute.bounds.south,
            east: activeRoute.bounds.east,
            west: activeRoute.bounds.west,
          },
          { top: 150, bottom: 240, left: 48, right: 48 }
        );
      }
    }

    polylinesRef.current = created;

    return () => {
      created.forEach((p) => p.setMap(null));
    };
  }, [map, routesByGroup, activeRoutingGroup, activeConnectedJourney, activeGoogleTransitOption, isTracking]);

  // Draw live GPS tracked breadcrumb polyline
  useEffect(() => {
    if (trackedPolylineRef.current) {
      trackedPolylineRef.current.setMap(null);
      trackedPolylineRef.current = null;
    }
    if (!map || trackedPath.length < 2) return;

    const line = new google.maps.Polyline({
      path: trackedPath.map((p) => ({ lat: p.lat, lng: p.lng })),
      geodesic: true,
      strokeColor: '#0D6B53',
      strokeOpacity: 1,
      strokeWeight: 6,
      zIndex: 35,
      map,
    });
    trackedPolylineRef.current = line;

    return () => {
      line.setMap(null);
    };
  }, [map, trackedPath]);

  // Auto-follow user dot during live tracking
  useEffect(() => {
    if (!map || !isTracking || !followUser || trackedPath.length === 0) return;
    const last = trackedPath[trackedPath.length - 1];
    map.panTo({ lat: last.lat, lng: last.lng });
  }, [map, isTracking, followUser, trackedPath]);

  // Manual recenter button trigger
  useEffect(() => {
    if (!map || recenterNonce === 0) return;
    if (trackedPath.length > 0) {
      const last = trackedPath[trackedPath.length - 1];
      map.panTo({ lat: last.lat, lng: last.lng });
      map.setZoom(16);
    } else if (origin && destination) {
      const activeBounds =
        activeGoogleTransitOption?.bounds ??
        activeConnectedJourney?.bounds ??
        routesByGroup[activeRoutingGroup]?.bounds;
      if (activeBounds) {
        map.fitBounds(activeBounds, { top: 150, bottom: 240, left: 48, right: 48 });
      }
    } else if (origin) {
      map.panTo({ lat: origin.lat, lng: origin.lng });
      map.setZoom(15);
    } else {
      map.panTo(DHAKA_CENTER);
      map.setZoom(12);
    }
  }, [map, recenterNonce, trackedPath, origin, destination, activeGoogleTransitOption, activeConnectedJourney, routesByGroup, activeRoutingGroup]);

  return null;
}

export function DhakaMapPanel(props: DhakaMapPanelProps) {
  const {
    origin,
    destination,
    userLocation,
    droppedPin,
    pinMode,
    activeRoutingGroup,
    matchedBusRoute,
    activeConnectedJourney,
    activeGoogleTransitOption,
    routesByGroup,
    trackedPath,
    isTracking,
    lang,
    isLoadingRoutes,
    onPinDrop,
    onMapTapDrop,
    onOutOfBounds,
  } = props;
  const copy = UI_COPY[lang];

  const handleMapClick = (event: MapMouseEvent) => {
    if (!event.detail.latLng) return;
    const { lat, lng } = event.detail.latLng;
    if (!isInsideDhakaBounds(lat, lng)) {
      onOutOfBounds();
      return;
    }
    if (pinMode !== 'none') {
      onPinDrop(lat, lng, pinMode);
    } else if (!isTracking) {
      onMapTapDrop(lat, lng);
    }
  };

  const liveUserPoint =
    trackedPath.length > 0
      ? trackedPath[trackedPath.length - 1]
      : userLocation;

  return (
    <div className="relative h-full w-full bg-[#E8EEF0]">
      <GoogleMap
        mapId="DEMO_MAP_ID"
        defaultCenter={DHAKA_CENTER}
        defaultZoom={12}
        minZoom={11}
        maxZoom={19}
        restriction={{
          latLngBounds: DHAKA_BOUNDS,
          strictBounds: false,
        }}
        gestureHandling="greedy"
        streetViewControl={false}
        mapTypeControl={false}
        fullscreenControl={false}
        zoomControl={false}
        internalUsageAttributionIds={['gmp_mcp_codeassist_v1_aistudio']}
        onClick={handleMapClick}
        className={`h-full w-full ${pinMode !== 'none' ? 'cursor-crosshair' : ''}`}
      >
        {origin && (
          <AdvancedMarker
            position={{ lat: origin.lat, lng: origin.lng }}
            title={origin.label}
            zIndex={40}
          >
            <Pin
              background="#0D6B53"
              borderColor="#FFFFFF"
              glyphColor="#FFFFFF"
              glyphText="A"
              scale={0.92}
            />
          </AdvancedMarker>
        )}

        {destination && (
          <AdvancedMarker
            position={{ lat: destination.lat, lng: destination.lng }}
            title={destination.label}
            zIndex={40}
          >
            <Pin
              background="#EA4335"
              borderColor="#FFFFFF"
              glyphColor="#FFFFFF"
              glyphText="B"
              scale={0.92}
            />
          </AdvancedMarker>
        )}

        {droppedPin && pinMode === 'none' && (
          <AdvancedMarker
            position={{ lat: droppedPin.lat, lng: droppedPin.lng }}
            title={copy.droppedPinTitle}
            zIndex={50}
          >
            <Pin
              background="#1A73E8"
              borderColor="#FFFFFF"
              glyphColor="#FFFFFF"
              scale={0.9}
            />
          </AdvancedMarker>
        )}

        {/* Bus chart stops for direct bus match */}
        {!activeGoogleTransitOption &&
          !activeConnectedJourney &&
          matchedBusRoute &&
          matchedBusRoute.stops.map((stop) => (
            <AdvancedMarker
              key={`${matchedBusRoute.id}-${stop.id}`}
              position={{ lat: stop.lat, lng: stop.lng }}
              title={`${stop.name} (${stop.nameBn})`}
              zIndex={25}
            >
              <div className="h-2.5 w-2.5 rounded-full border-2 border-[#0D6B53] bg-white shadow" />
            </AdvancedMarker>
          ))}

        {/* Live Google Maps Transit boarding & alighting stop markers */}
        {activeGoogleTransitOption &&
          activeGoogleTransitOption.steps
            .filter((s) => s.travelMode === 'TRANSIT')
            .flatMap((step, idx) => {
              const pts: Array<{
                key: string;
                pos: { lat: number; lng: number };
                title: string;
                color: string;
              }> = [];
              if (step.departureStopLocation) {
                pts.push({
                  key: `gt-dep-${idx}`,
                  pos: step.departureStopLocation,
                  title: step.departureStop ?? step.lineName ?? 'Stop',
                  color: step.color,
                });
              }
              if (step.arrivalStopLocation) {
                pts.push({
                  key: `gt-arr-${idx}`,
                  pos: step.arrivalStopLocation,
                  title: step.arrivalStop ?? step.lineName ?? 'Stop',
                  color: step.color,
                });
              }
              return pts;
            })
            .map((marker) => (
              <AdvancedMarker
                key={marker.key}
                position={marker.pos}
                title={marker.title}
                zIndex={32}
              >
                <div
                  className="h-3.5 w-3.5 rounded-full border-2 border-white shadow-md"
                  style={{ backgroundColor: marker.color }}
                />
              </AdvancedMarker>
            ))}

        {/* Connected journey transfer/boarding pins */}
        {!activeGoogleTransitOption &&
          activeConnectedJourney &&
          activeConnectedJourney.highlightStops.map((stop) => (
            <AdvancedMarker
              key={`conn-${stop.id}`}
              position={{ lat: stop.lat, lng: stop.lng }}
              title={`${stop.name} (${stop.nameBn})`}
              zIndex={30}
            >
              <div
                className={`flex items-center justify-center rounded-full border-2 border-white shadow-md ${
                  stop.isTransfer
                    ? 'h-5 w-5 bg-[#B45309] text-[10px] font-bold text-white'
                    : 'h-3 w-3 bg-[#0D6B53]'
                }`}
              >
                {stop.isTransfer ? '⇄' : ''}
              </div>
            </AdvancedMarker>
          ))}

        {/* Live GPS blue moving dot marker (visible whenever located or tracking) */}
        {liveUserPoint && (
          <AdvancedMarker
            position={{ lat: liveUserPoint.lat, lng: liveUserPoint.lng }}
            title={copy.yourLocation}
            zIndex={60}
          >
            <div className="relative flex h-7 w-7 items-center justify-center">
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#1A73E8]/30" />
              <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-[2.5px] border-white bg-[#1A73E8] shadow-md" />
            </div>
          </AdvancedMarker>
        )}

        <RouteEngineLayer
          origin={origin}
          destination={destination}
          activeRoutingGroup={activeRoutingGroup}
          activeConnectedJourney={activeConnectedJourney}
          activeGoogleTransitOption={activeGoogleTransitOption}
          transitDepartureTime={props.transitDepartureTime}
          faresConfig={props.faresConfig}
          routesByGroup={routesByGroup}
          trackedPath={trackedPath}
          isTracking={isTracking}
          followUser={props.followUser}
          recenterNonce={props.recenterNonce}
          retryNonce={props.retryNonce}
          onRoutesLoaded={props.onRoutesLoaded}
          onRoutesLoadingChange={props.onRoutesLoadingChange}
          onRouteError={props.onRouteError}
          onGoogleTransitLoaded={props.onGoogleTransitLoaded}
          onGoogleTransitLoadingChange={props.onGoogleTransitLoadingChange}
          onUserDragMap={props.onUserDragMap}
        />
      </GoogleMap>

      {/* Pin mode / loading status pill floating just under search bar */}
      {pinMode !== 'none' && (
        <div className="pointer-events-none fixed left-3 right-3 top-[116px] z-20 flex justify-center lg:left-[400px] lg:top-4">
          <div className="rounded-full bg-[#111827]/90 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-lg backdrop-blur-sm">
            {pinMode === 'origin' ? copy.pinActiveOrigin : copy.pinActiveDest}
          </div>
        </div>
      )}

      {isLoadingRoutes && (
        <div className="pointer-events-none fixed left-3 right-3 top-[116px] z-20 flex justify-center lg:left-[400px] lg:top-4">
          <div className="rounded-full border border-[#DADCE0] bg-white/95 px-3.5 py-1.5 text-[11px] font-medium text-[#111827] shadow-md backdrop-blur-sm">
            {copy.calculatingRoutes}
          </div>
        </div>
      )}
    </div>
  );
}
