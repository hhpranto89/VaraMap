import { useEffect, useRef } from 'react';
import L from 'leaflet';
import 'leaflet/dist/leaflet.css';
import {
  DHAKA_BOUNDS,
  DHAKA_CENTER,
  isInsideDhakaBounds,
} from '../lib/fareEngine';
import { UI_COPY } from '../lib/i18n';
import { computeAllOsmRoutes } from '../lib/osmRouting';
import {
  buildTripKey,
  getCachedRouteGeometry,
  setCachedRouteGeometry,
} from '../lib/routeCache';
import type {
  BusRoute,
  ConnectedJourney,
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
  onUserDragMap: () => void;
  retryNonce: number;
}

const ROUTE_COLORS: Record<RoutingGroup, string> = {
  DRIVING: '#1A73E8',
  TWO_WHEELER: '#EA580C',
  LOCAL: '#0D6B53',
};

function makeBadgeIcon(bg: string, text: string, size = 28): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:${bg};border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:700;font-size:12px;font-family:inherit;">${text}</div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function makePinIcon(bg: string): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="width:22px;height:22px;border-radius:9999px 9999px 9999px 0;transform:rotate(-45deg);background:${bg};border:2.5px solid #ffffff;box-shadow:0 2px 8px rgba(0,0,0,0.3);"></div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 22],
  });
}

function makeDotIcon(bg: string, size = 11): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="width:${size}px;height:${size}px;border-radius:9999px;background:#ffffff;border:2.5px solid ${bg};box-shadow:0 1px 4px rgba(0,0,0,0.25);"></div>`,
    iconSize: [size, size],
    iconAnchor: [size / 2, size / 2],
  });
}

function makeTransferIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="width:22px;height:22px;border-radius:9999px;background:#B45309;border:2px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.28);display:flex;align-items:center;justify-content:center;color:#ffffff;font-weight:700;font-size:11px;">⇄</div>`,
    iconSize: [22, 22],
    iconAnchor: [11, 11],
  });
}

function makeLiveUserIcon(): L.DivIcon {
  return L.divIcon({
    className: '',
    html: `<div style="position:relative;width:28px;height:28px;display:flex;align-items:center;justify-content:center;">
      <span class="animate-ping" style="position:absolute;inset:0;border-radius:9999px;background:rgba(26,115,232,0.32);"></span>
      <span style="position:relative;width:14px;height:14px;border-radius:9999px;background:#1A73E8;border:2.5px solid #ffffff;box-shadow:0 2px 6px rgba(0,0,0,0.3);"></span>
    </div>`,
    iconSize: [28, 28],
    iconAnchor: [14, 14],
  });
}

export function DhakaMapPanel({
  origin,
  destination,
  userLocation,
  droppedPin,
  pinMode,
  activeRoutingGroup,
  matchedBusRoute,
  activeConnectedJourney,
  routesByGroup,
  trackedPath,
  isTracking,
  followUser,
  recenterNonce,
  lang,
  isLoadingRoutes,
  onPinDrop,
  onMapTapDrop,
  onOutOfBounds,
  onRoutesLoaded,
  onRoutesLoadingChange,
  onRouteError,
  onUserDragMap,
  retryNonce,
}: DhakaMapPanelProps) {
  const copy = UI_COPY[lang];

  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<L.Map | null>(null);
  const routeLayerRef = useRef<L.LayerGroup | null>(null);
  const markerLayerRef = useRef<L.LayerGroup | null>(null);
  const trackedLayerRef = useRef<L.LayerGroup | null>(null);

  const pinModeRef = useRef<PinMode>(pinMode);
  const isTrackingRef = useRef<boolean>(isTracking);
  const onPinDropRef = useRef(onPinDrop);
  const onMapTapDropRef = useRef(onMapTapDrop);
  const onOutOfBoundsRef = useRef(onOutOfBounds);
  const onRoutesLoadedRef = useRef(onRoutesLoaded);
  const onRoutesLoadingChangeRef = useRef(onRoutesLoadingChange);
  const onRouteErrorRef = useRef(onRouteError);
  const onUserDragMapRef = useRef(onUserDragMap);

  const lastFetchedKeyRef = useRef<string | null>(null);
  const inFlightKeyRef = useRef<string | null>(null);

  useEffect(() => {
    pinModeRef.current = pinMode;
    isTrackingRef.current = isTracking;
    onPinDropRef.current = onPinDrop;
    onMapTapDropRef.current = onMapTapDrop;
    onOutOfBoundsRef.current = onOutOfBounds;
    onRoutesLoadedRef.current = onRoutesLoaded;
    onRoutesLoadingChangeRef.current = onRoutesLoadingChange;
    onRouteErrorRef.current = onRouteError;
    onUserDragMapRef.current = onUserDragMap;
  });

  // Mount free OpenStreetMap Leaflet map (zero API key, zero billing, zero watermark!)
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const bounds = L.latLngBounds(
      [DHAKA_BOUNDS.south, DHAKA_BOUNDS.west],
      [DHAKA_BOUNDS.north, DHAKA_BOUNDS.east]
    );

    const map = L.map(containerRef.current, {
      center: [DHAKA_CENTER.lat, DHAKA_CENTER.lng],
      zoom: 12,
      minZoom: 11,
      maxZoom: 19,
      zoomControl: false,
      maxBounds: bounds.pad(0.18),
      maxBoundsViscosity: 0.6,
    });

    // Primary OpenStreetMap Germany tiles: 100% free, zero API key, zero watermark,
    // works with or without Referer (Netlify / WebView safe), and renders Bangla + English cleanly.
    const tileLayer = L.tileLayer(
      'https://tile.openstreetmap.de/{z}/{x}/{y}.png',
      {
        attribution:
          '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>',
        maxZoom: 19,
        maxNativeZoom: 19,
      }
    );
    let tileErrors = 0;
    let fallbackAdded = false;
    tileLayer.on('tileerror', () => {
      tileErrors += 1;
      if (tileErrors >= 3 && !fallbackAdded) {
        fallbackAdded = true;
        L.tileLayer(
          'https://server.arcgisonline.com/ArcGIS/rest/services/World_Street_Map/MapServer/tile/{z}/{y}/{x}',
          {
            attribution:
              '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> &copy; Esri',
            maxZoom: 19,
            maxNativeZoom: 18,
          }
        ).addTo(map);
      }
    });
    tileLayer.addTo(map);

    // Subtle bottom-left attribution so it doesn't collide with mobile FABs or bottom sheet
    map.attributionControl.setPosition('bottomleft');
    map.attributionControl.setPrefix(false);

    routeLayerRef.current = L.layerGroup().addTo(map);
    markerLayerRef.current = L.layerGroup().addTo(map);
    trackedLayerRef.current = L.layerGroup().addTo(map);

    map.on('click', (e: L.LeafletMouseEvent) => {
      const { lat, lng } = e.latlng;
      if (!isInsideDhakaBounds(lat, lng)) {
        onOutOfBoundsRef.current();
        return;
      }
      if (pinModeRef.current !== 'none') {
        onPinDropRef.current(lat, lng, pinModeRef.current);
      } else if (!isTrackingRef.current) {
        onMapTapDropRef.current(lat, lng);
      }
    });

    map.on('dragstart', () => {
      onUserDragMapRef.current();
    });

    mapRef.current = map;

    return () => {
      map.remove();
      mapRef.current = null;
      routeLayerRef.current = null;
      markerLayerRef.current = null;
      trackedLayerRef.current = null;
    };
  }, []);

  const oLat = origin?.lat ?? null;
  const oLng = origin?.lng ?? null;
  const dLat = destination?.lat ?? null;
  const dLng = destination?.lng ?? null;

  // Fetch free road-snapped routes via OSRM once per unique origin-destination pair
  useEffect(() => {
    if (oLat === null || oLng === null || dLat === null || dLng === null) {
      lastFetchedKeyRef.current = null;
      inFlightKeyRef.current = null;
      onRoutesLoadingChangeRef.current(false);
      onRouteErrorRef.current(null);
      return;
    }

    const originPt: LocationPoint = { lat: oLat, lng: oLng, label: '', source: 'pin' };
    const destPt: LocationPoint = { lat: dLat, lng: dLng, label: '', source: 'pin' };
    const tripKey = buildTripKey(originPt, destPt);
    const requestKey = `${tripKey}::r${retryNonce}`;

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

    if (lastFetchedKeyRef.current === requestKey || inFlightKeyRef.current === requestKey) {
      return;
    }

    let cancelled = false;
    inFlightKeyRef.current = requestKey;
    onRoutesLoadingChangeRef.current(true);
    onRouteErrorRef.current(null);

    computeAllOsmRoutes(originPt, destPt)
      .then((results) => {
        if (inFlightKeyRef.current === requestKey) {
          inFlightKeyRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        setCachedRouteGeometry(tripKey, 'DRIVING', results.DRIVING);
        setCachedRouteGeometry(tripKey, 'TWO_WHEELER', results.TWO_WHEELER);
        setCachedRouteGeometry(tripKey, 'LOCAL', results.LOCAL);
        if (cancelled) return;
        onRoutesLoadingChangeRef.current(false);
        onRoutesLoadedRef.current(tripKey, results);
      })
      .catch((err: unknown) => {
        if (inFlightKeyRef.current === requestKey) {
          inFlightKeyRef.current = null;
        }
        lastFetchedKeyRef.current = requestKey;
        if (cancelled) return;
        onRoutesLoadingChangeRef.current(false);
        onRouteErrorRef.current(err instanceof Error ? err.message : 'Unable to compute route.');
      });

    return () => {
      cancelled = true;
    };
  }, [oLat, oLng, dLat, dLng, retryNonce]);

  // Draw active route / connected journey polylines
  useEffect(() => {
    const map = mapRef.current;
    const layer = routeLayerRef.current;
    if (!map || !layer) return;

    layer.clearLayers();

    if (activeConnectedJourney) {
      const refRoad = routesByGroup.DRIVING;
      if (refRoad && refRoad.path.length >= 2) {
        L.polyline(
          refRoad.path.map((p) => [p.lat, p.lng] as [number, number]),
          {
            color: '#94A3B8',
            opacity: 0.35,
            weight: 4,
          }
        ).addTo(layer);
      }

      for (const leg of activeConnectedJourney.legs) {
        if (!leg.path || leg.path.length < 2) continue;
        const coords = leg.path.map((p) => [p.lat, p.lng] as [number, number]);
        if (leg.mode === 'walk') {
          L.polyline(coords, {
            color: '#4B5563',
            opacity: 0.9,
            weight: 4,
            dashArray: '6, 8',
          }).addTo(layer);
        } else {
          L.polyline(coords, {
            color: '#FFFFFF',
            opacity: 0.9,
            weight: 9,
          }).addTo(layer);
          L.polyline(coords, {
            color: leg.color,
            opacity: 0.95,
            weight: 5.5,
          }).addTo(layer);
        }
      }

      if (!isTracking) {
        const b = activeConnectedJourney.bounds;
        map.fitBounds(
          [
            [b.south, b.west],
            [b.north, b.east],
          ],
          { paddingTopLeft: [40, 120], paddingBottomRight: [40, 220] }
        );
      }
    } else {
      const groups: RoutingGroup[] = ['DRIVING', 'TWO_WHEELER', 'LOCAL'];
      const ordered = [
        ...groups.filter((g) => g !== activeRoutingGroup),
        activeRoutingGroup,
      ];

      const activeRoute = routesByGroup[activeRoutingGroup];
      if (activeRoute?.alternatives) {
        for (const alt of activeRoute.alternatives) {
          if (alt.path.length < 2) continue;
          L.polyline(
            alt.path.map((p) => [p.lat, p.lng] as [number, number]),
            {
              color: '#64748B',
              opacity: 0.45,
              weight: 4,
            }
          ).addTo(layer);
        }
      }

      for (const group of ordered) {
        const route = routesByGroup[group];
        if (!route || route.path.length < 2) continue;
        const isActive = group === activeRoutingGroup;
        const coords = route.path.map((p) => [p.lat, p.lng] as [number, number]);

        if (isActive) {
          L.polyline(coords, {
            color: '#FFFFFF',
            opacity: 0.92,
            weight: 10,
          }).addTo(layer);
        }

        L.polyline(coords, {
          color: ROUTE_COLORS[group],
          opacity: isActive ? 0.98 : 0.22,
          weight: isActive ? 5.5 : 3,
        }).addTo(layer);
      }

      if (activeRoute?.bounds && !isTracking) {
        const b = activeRoute.bounds;
        map.fitBounds(
          [
            [b.south, b.west],
            [b.north, b.east],
          ],
          { paddingTopLeft: [40, 120], paddingBottomRight: [40, 220] }
        );
      }
    }
  }, [routesByGroup, activeRoutingGroup, activeConnectedJourney, isTracking]);

  // Draw markers (origin A, dest B, dropped pin, stops, transfer badges, live GPS dot)
  useEffect(() => {
    const layer = markerLayerRef.current;
    if (!layer) return;

    layer.clearLayers();

    if (!activeConnectedJourney && matchedBusRoute) {
      for (const stop of matchedBusRoute.stops) {
        L.marker([stop.lat, stop.lng], {
          icon: makeDotIcon('#0D6B53', 10),
          title: `${stop.name} (${stop.nameBn})`,
        }).addTo(layer);
      }
    }

    if (activeConnectedJourney) {
      for (const stop of activeConnectedJourney.highlightStops) {
        L.marker([stop.lat, stop.lng], {
          icon: stop.isTransfer ? makeTransferIcon() : makeDotIcon('#0D6B53', 12),
          title: `${stop.name} (${stop.nameBn})`,
        }).addTo(layer);
      }
    }

    if (origin) {
      L.marker([origin.lat, origin.lng], {
        icon: makeBadgeIcon('#0D6B53', 'A', 28),
        title: origin.label,
        zIndexOffset: 400,
      }).addTo(layer);
    }

    if (destination) {
      L.marker([destination.lat, destination.lng], {
        icon: makeBadgeIcon('#EA4335', 'B', 28),
        title: destination.label,
        zIndexOffset: 400,
      }).addTo(layer);
    }

    if (droppedPin && pinMode === 'none') {
      L.marker([droppedPin.lat, droppedPin.lng], {
        icon: makePinIcon('#1A73E8'),
        title: copy.droppedPinTitle,
        zIndexOffset: 500,
      }).addTo(layer);
    }

    const liveUserPoint =
      trackedPath.length > 0 ? trackedPath[trackedPath.length - 1] : userLocation;

    if (liveUserPoint) {
      L.marker([liveUserPoint.lat, liveUserPoint.lng], {
        icon: makeLiveUserIcon(),
        title: copy.yourLocation,
        zIndexOffset: 600,
        interactive: false,
      }).addTo(layer);
    }
  }, [
    origin,
    destination,
    droppedPin,
    pinMode,
    matchedBusRoute,
    activeConnectedJourney,
    trackedPath,
    userLocation,
    copy.droppedPinTitle,
    copy.yourLocation,
  ]);

  // Draw live GPS tracked breadcrumb polyline
  useEffect(() => {
    const layer = trackedLayerRef.current;
    if (!layer) return;

    layer.clearLayers();
    if (trackedPath.length < 2) return;

    L.polyline(
      trackedPath.map((p) => [p.lat, p.lng] as [number, number]),
      {
        color: '#0D6B53',
        opacity: 1,
        weight: 6,
      }
    ).addTo(layer);
  }, [trackedPath]);

  // Auto-follow user dot during live tracking
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !isTracking || !followUser || trackedPath.length === 0) return;
    const last = trackedPath[trackedPath.length - 1];
    map.panTo([last.lat, last.lng], { animate: true });
  }, [isTracking, followUser, trackedPath]);

  // Manual recenter trigger
  useEffect(() => {
    const map = mapRef.current;
    if (!map || recenterNonce === 0) return;
    if (trackedPath.length > 0) {
      const last = trackedPath[trackedPath.length - 1];
      map.setView([last.lat, last.lng], 16, { animate: true });
    } else if (origin && destination) {
      const activeBounds =
        activeConnectedJourney?.bounds ?? routesByGroup[activeRoutingGroup]?.bounds;
      if (activeBounds) {
        map.fitBounds(
          [
            [activeBounds.south, activeBounds.west],
            [activeBounds.north, activeBounds.east],
          ],
          { paddingTopLeft: [40, 120], paddingBottomRight: [40, 220] }
        );
      }
    } else if (userLocation) {
      map.setView([userLocation.lat, userLocation.lng], 15, { animate: true });
    } else if (origin) {
      map.setView([origin.lat, origin.lng], 15, { animate: true });
    } else {
      map.setView([DHAKA_CENTER.lat, DHAKA_CENTER.lng], 12, { animate: true });
    }
  }, [
    recenterNonce,
    trackedPath,
    origin,
    destination,
    userLocation,
    activeConnectedJourney,
    routesByGroup,
    activeRoutingGroup,
  ]);

  return (
    <div className="relative h-full w-full bg-[#E8EEF0]">
      <div
        ref={containerRef}
        className={`h-full w-full z-0 ${pinMode !== 'none' ? 'cursor-crosshair' : ''}`}
      />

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
