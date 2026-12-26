import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { APIProvider } from '@vis.gl/react-google-maps';
import {
  AlertTriangle,
  ArrowLeft,
  ArrowUpDown,
  Bus,
  ChevronDown,
  ChevronRight,
  ChevronUp,
  CornerUpRight,
  FileText,
  Globe,
  Info,
  Loader2,
  LocateFixed,
  Mail,
  Map as MapIcon,
  MapPin,
  Menu,
  Navigation,
  RefreshCw,
  X,
} from 'lucide-react';
import { AboutUsView } from './components/AboutUsView';
import { AdminStudioView } from './components/AdminStudioView';
import { BusRoutesView } from './components/BusRoutesView';
import { DhakaMapPanel, type PinMode } from './components/DhakaMapPanel';
import { FareComparisonList } from './components/FareComparisonList';
import { LiveTrackerBar } from './components/LiveTrackerBar';
import { OfflineIndicator } from './components/OfflineIndicator';
import { OfficialFareGuideView } from './components/OfficialFareGuideView';
import { PlaceInput } from './components/PlaceInput';
import { PWAInstallButton } from './components/PWAInstallButton';
import { TripSummaryModal } from './components/TripSummaryModal';
import {
  buildConnectedJourneys,
  calculateSimpleFareForRule,
  calculateVehicleFare,
  computeTrackedDistanceKm,
  DHAKA_CENTER,
  isInsideDhakaBounds,
  matchMetroTrip,
} from './lib/fareEngine';
import { syncFaresTariff } from './lib/fareSync';
import { GMP_QUOTA_EVENT } from './lib/gmpQuota';
import { formatCurrency, formatDhakaDate, formatNum, UI_COPY } from './lib/i18n';
import { buildTripKey } from './lib/routeCache';
import type {
  CachedTariffRecord,
  CompletedTripSummary,
  FeederChoice,
  GoogleTransitOption,
  Language,
  LocationPoint,
  RouteGeometryData,
  RoutingGroup,
  TrackedPoint,
} from './types/fares';

type AppRoute = 'calculator' | 'routes' | 'fares' | 'admin' | 'about';
type SheetSnap = 'peek' | 'half' | 'full';

const MAPS_API_KEY = (import.meta.env.VITE_GOOGLE_MAPS_API_KEY as string | undefined) ?? '';

function getInitialRoute(): AppRoute {
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/admin') return 'admin';
  if (path === '/routes') return 'routes';
  if (path === '/fares') return 'fares';
  if (path === '/about') return 'about';
  return 'calculator';
}

function getInitialLang(): Language {
  try {
    const saved = window.localStorage.getItem('dhaka_fare_tracker_lang');
    if (saved === 'bn' || saved === 'en') return saved;
  } catch {
    // ignore
  }
  return 'bn';
}

export default function App() {
  const [route, setRoute] = useState<AppRoute>(getInitialRoute);
  const [lang, setLang] = useState<Language>(getInitialLang);
  const [quotaExceeded, setQuotaExceeded] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);

  // Tariff JSON sync state
  const [tariffRecord, setTariffRecord] = useState<CachedTariffRecord | null>(null);
  const [isOfflineFallback, setIsOfflineFallback] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [isSyncing, setIsSyncing] = useState(true);
  const [bootError, setBootError] = useState<string | null>(null);

  // True Google Maps flow: single search pill by default; directions panel only when opened or destination set
  const [directionsOpen, setDirectionsOpen] = useState(false);
  const [origin, setOrigin] = useState<LocationPoint | null>(null);
  const [destination, setDestination] = useState<LocationPoint | null>(null);
  const [userLocation, setUserLocation] = useState<{ lat: number; lng: number } | null>(null);
  const [droppedPin, setDroppedPin] = useState<{ lat: number; lng: number } | null>(null);
  const [pinMode, setPinMode] = useState<PinMode>('none');
  const [geoLoading, setGeoLoading] = useState(false);
  const [tripNotice, setTripNotice] = useState<string | null>(null);

  // Bottom sheet state (ONLY shown once a destination & route are active!)
  const [sheetSnap, setSheetSnap] = useState<SheetSnap>('half');
  const dragStartYRef = useRef<number | null>(null);
  const didDragRef = useRef(false);
  const listDragStartYRef = useRef<number | null>(null);
  const sheetScrollRef = useRef<HTMLDivElement | null>(null);

  // In-memory route geometry keyed strictly to the active trip
  const [activeTripKey, setActiveTripKey] = useState<string | null>(null);
  const [routesByGroup, setRoutesByGroup] = useState<
    Partial<Record<RoutingGroup, RouteGeometryData>>
  >({});
  const [isLoadingRoutes, setIsLoadingRoutes] = useState(false);
  const [routeError, setRouteError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [selectedVehicleId, setSelectedVehicleId] = useState<string>('bus_non_ac');
  const [selectedConnectedId, setSelectedConnectedId] = useState<string | null>(null);
  const [feederChoice, setFeederChoice] = useState<FeederChoice>('auto');

  // Live Google Maps Transit results (strictly in React memory, never cached persistently)
  const [googleTransitOptions, setGoogleTransitOptions] = useState<GoogleTransitOption[]>([]);
  const [isLoadingTransit, setIsLoadingTransit] = useState(false);
  const [selectedGoogleTransitId, setSelectedGoogleTransitId] = useState<string | null>(null);
  const [transitDepartureTime, setTransitDepartureTime] = useState<Date | null>(null);

  // Live ride tracking state
  const [isTracking, setIsTracking] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [isSimulated, setIsSimulated] = useState(false);
  const [trackingVehicleId, setTrackingVehicleId] = useState<string>('bus_non_ac');
  const [trackedPath, setTrackedPath] = useState<TrackedPoint[]>([]);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [startedAt, setStartedAt] = useState<number>(0);
  const [followUser, setFollowUser] = useState(true);
  const [recenterNonce, setRecenterNonce] = useState(0);
  const [tripSummary, setTripSummary] = useState<CompletedTripSummary | null>(null);

  const watchIdRef = useRef<number | null>(null);
  const simIndexRef = useRef<number>(0);

  const copy = UI_COPY[lang];

  useEffect(() => {
    document.documentElement.lang = lang;
    try {
      window.localStorage.setItem('dhaka_fare_tracker_lang', lang);
    } catch {
      // ignore
    }
  }, [lang]);

  useEffect(() => {
    const onPopState = () => setRoute(getInitialRoute());
    window.addEventListener('popstate', onPopState);
    return () => window.removeEventListener('popstate', onPopState);
  }, []);

  useEffect(() => {
    const onQuota = () => setQuotaExceeded(true);
    window.addEventListener(GMP_QUOTA_EVENT, onQuota);
    return () => window.removeEventListener(GMP_QUOTA_EVENT, onQuota);
  }, []);

  // Auto-dismiss transient toast notices after 4s
  useEffect(() => {
    if (!tripNotice) return;
    const t = window.setTimeout(() => setTripNotice(null), 4000);
    return () => window.clearTimeout(t);
  }, [tripNotice]);

  const navigate = useCallback((next: AppRoute) => {
    setRoute(next);
    setMenuOpen(false);
    const nextPath =
      next === 'admin'
        ? '/admin'
        : next === 'routes'
          ? '/routes'
          : next === 'fares'
            ? '/fares'
            : next === 'about'
              ? '/about'
              : '/';
    if (window.location.pathname !== nextPath) {
      window.history.pushState({}, '', nextPath);
    }
  }, []);

  const runTariffSync = useCallback(async (forceRefresh = false, overrideUrl?: string) => {
    setIsSyncing(true);
    setBootError(null);
    try {
      const result = await syncFaresTariff({ forceRefresh, overrideUrl });
      setTariffRecord(result.record);
      setIsOfflineFallback(result.isOfflineFallback);
      setSyncError(result.syncError);
    } catch (err) {
      setBootError(err instanceof Error ? err.message : 'Unable to load fare tariff.');
    } finally {
      setIsSyncing(false);
    }
  }, []);

  useEffect(() => {
    void runTariffSync(false);
  }, [runTariffSync]);

  // Auto-locate GPS helper (used by the prominent Google Maps My Location FAB AND auto-fill when picking destination)
  const locateUser = useCallback(
    (options?: { setAsOrigin?: boolean; recenter?: boolean; silent?: boolean }) => {
      const { setAsOrigin = true, recenter = true, silent = false } = options ?? {};
      if (!navigator.geolocation) {
        if (!silent) setTripNotice(copy.geoDenied);
        return;
      }
      if (!silent) setGeoLoading(true);
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGeoLoading(false);
          const { latitude, longitude } = pos.coords;
          if (!isInsideDhakaBounds(latitude, longitude)) {
            if (!silent) setTripNotice(copy.outsideDhaka);
            return;
          }
          setUserLocation({ lat: latitude, lng: longitude });
          if (setAsOrigin) {
            setOrigin({
              lat: latitude,
              lng: longitude,
              label: copy.yourLocation,
              source: 'gps',
            });
          }
          if (recenter) {
            setFollowUser(true);
            setRecenterNonce((n) => n + 1);
          }
        },
        () => {
          setGeoLoading(false);
          if (!silent) setTripNotice(copy.geoDenied);
        },
        { enableHighAccuracy: true, timeout: 9000 }
      );
    },
    [copy.geoDenied, copy.outsideDhaka, copy.yourLocation]
  );

  const handleRoutesLoaded = useCallback(
    (tripKey: string, routes: Record<RoutingGroup, RouteGeometryData>) => {
      setActiveTripKey(tripKey);
      setRoutesByGroup(routes);
      setRouteError(null);
      setSheetSnap('half');
    },
    []
  );

  const handleGoogleTransitLoaded = useCallback(
    (_tripKey: string, options: GoogleTransitOption[]) => {
      setGoogleTransitOptions(options);
      setSelectedGoogleTransitId((prev) =>
        prev && options.some((o) => o.id === prev) ? prev : null
      );
    },
    []
  );

  useEffect(() => {
    if (!origin || !destination) {
      setRoutesByGroup({});
      setActiveTripKey(null);
      setRouteError(null);
      setIsLoadingRoutes(false);
      setSelectedConnectedId(null);
      setGoogleTransitOptions([]);
      setSelectedGoogleTransitId(null);
      setIsLoadingTransit(false);
      return;
    }
    const nextKey = buildTripKey(origin, destination);
    if (activeTripKey && activeTripKey !== nextKey) {
      setRoutesByGroup({});
      setSelectedConnectedId(null);
      setGoogleTransitOptions([]);
      setSelectedGoogleTransitId(null);
    }
  }, [origin, destination, activeTripKey]);

  const handleSelectDestinationFromSingleBar = (pt: LocationPoint | null) => {
    if (!pt) {
      setDestination(null);
      return;
    }
    setDestination(pt);
    setDroppedPin(null);
    setDirectionsOpen(true);
    setTripNotice(null);

    if (!origin) {
      if (userLocation) {
        setOrigin({
          lat: userLocation.lat,
          lng: userLocation.lng,
          label: copy.yourLocation,
          source: 'gps',
        });
      } else {
        // Attempt GPS silently; if unavailable, user can easily tap pin or search origin
        locateUser({ setAsOrigin: true, recenter: false, silent: true });
      }
    }
  };

  const handlePinDrop = useCallback(
    (lat: number, lng: number, target: 'origin' | 'destination') => {
      const label = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
      const point: LocationPoint = { lat, lng, label, source: 'pin' };
      if (target === 'origin') {
        setOrigin(point);
        setDirectionsOpen(true);
      } else {
        setDestination(point);
        setDirectionsOpen(true);
        if (!origin && userLocation) {
          setOrigin({
            lat: userLocation.lat,
            lng: userLocation.lng,
            label: copy.yourLocation,
            source: 'gps',
          });
        } else if (!origin) {
          locateUser({ setAsOrigin: true, recenter: false, silent: true });
        }
      }
      setDroppedPin(null);
      setPinMode('none');
      setTripNotice(null);
    },
    [origin, userLocation, copy.yourLocation, locateUser]
  );

  const handleMapTapDrop = useCallback((lat: number, lng: number) => {
    setDroppedPin({ lat, lng });
    setTripNotice(null);
  }, []);

  const handleOutOfBounds = useCallback(() => {
    setTripNotice(copy.outsideDhaka);
  }, [copy.outsideDhaka]);

  const handleSwap = () => {
    const prevO = origin;
    setOrigin(destination);
    setDestination(prevO);
  };

  const handleExitDirections = () => {
    setDirectionsOpen(false);
    setDestination(null);
    setOrigin(null);
    setDroppedPin(null);
    setPinMode('none');
    setSelectedConnectedId(null);
    setSelectedGoogleTransitId(null);
    setGoogleTransitOptions([]);
    setRoutesByGroup({});
  };

  const handleLoadRouteOnMap = (o: LocationPoint, d: LocationPoint) => {
    setOrigin(o);
    setDestination(d);
    setDirectionsOpen(true);
    setDroppedPin(null);
    setPinMode('none');
    setTripNotice(null);
    setSheetSnap('half');
    navigate('calculator');
  };

  const calculatedFares = useMemo(() => {
    if (!tariffRecord || !origin || !destination) return [];
    const results = [];
    for (const rule of tariffRecord.data.vehicles) {
      const geo = routesByGroup[rule.routingGroup];
      if (!geo) continue;
      results.push(calculateVehicleFare(rule, geo, origin, destination, tariffRecord.data));
    }
    return results;
  }, [tariffRecord, origin, destination, routesByGroup]);

  const metroMatch = useMemo(() => {
    if (!tariffRecord || !origin || !destination) return null;
    return matchMetroTrip(origin, destination, tariffRecord.data.metroRail);
  }, [tariffRecord, origin, destination]);

  const connectedJourneys = useMemo(() => {
    if (!tariffRecord || !origin || !destination) return [];
    return buildConnectedJourneys(origin, destination, tariffRecord.data, feederChoice);
  }, [tariffRecord, origin, destination, feederChoice]);

  const activeConnectedJourney = useMemo(
    () => connectedJourneys.find((j) => j.id === selectedConnectedId) ?? null,
    [connectedJourneys, selectedConnectedId]
  );

  const activeGoogleTransitOption = useMemo(
    () => googleTransitOptions.find((o) => o.id === selectedGoogleTransitId) ?? null,
    [googleTransitOptions, selectedGoogleTransitId]
  );

  const selectedFare =
    calculatedFares.find((f) => f.rule.id === selectedVehicleId) ?? calculatedFares[0] ?? null;

  // Use road (DRIVING) distance as the canonical actual distance so Split Trip doesn't reset when toggling modes
  const drivingRoute = routesByGroup.DRIVING;
  const primaryDistanceKm = drivingRoute
    ? Number((drivingRoute.distanceMeters / 1000).toFixed(1))
    : selectedFare
      ? Number(selectedFare.distanceKm.toFixed(1))
      : 0;
  const primaryDurationMin = drivingRoute
    ? Math.max(1, Math.round(drivingRoute.durationMillis / 60000))
    : selectedFare
      ? Math.max(1, Math.round(selectedFare.durationMin))
      : 0;

  const handleSelectMetroJourney = useCallback(() => {
    const metroJourney = connectedJourneys.find((j) => j.id.startsWith('metro-'));
    if (metroJourney) {
      setSelectedGoogleTransitId(null);
      setSelectedConnectedId(metroJourney.id);
    }
  }, [connectedJourneys]);

  const activeRoutingGroup: RoutingGroup = selectedFare?.rule.routingGroup ?? 'DRIVING';
  const matchedBusRoute = selectedFare?.matchedBus?.route ?? null;
  const altRoutesCount = routesByGroup[activeRoutingGroup]?.alternatives?.length ?? 0;
  const hasTrip = Boolean(origin && destination);

  // Elapsed clock timer while tracking
  useEffect(() => {
    if (!isTracking || isPaused) return;
    const id = window.setInterval(() => setElapsedSec((s) => s + 1), 1000);
    return () => window.clearInterval(id);
  }, [isTracking, isPaused]);

  // Live GPS watch during active ride
  useEffect(() => {
    if (!isTracking || isPaused || isSimulated) {
      if (watchIdRef.current !== null && navigator.geolocation) {
        navigator.geolocation.clearWatch(watchIdRef.current);
        watchIdRef.current = null;
      }
      return;
    }

    if (!navigator.geolocation) {
      setTripNotice(copy.geoDenied);
      return;
    }

    const id = navigator.geolocation.watchPosition(
      (pos) => {
        const { latitude, longitude, accuracy, speed } = pos.coords;
        if (!isInsideDhakaBounds(latitude, longitude)) return;
        setUserLocation({ lat: latitude, lng: longitude });
        setTrackedPath((prev) => [
          ...prev,
          {
            lat: latitude,
            lng: longitude,
            timestamp: Date.now(),
            accuracy,
            speedKmh: speed && speed > 0 ? speed * 3.6 : undefined,
          },
        ]);
      },
      () => setTripNotice(copy.geoDenied),
      { enableHighAccuracy: true, maximumAge: 3000, timeout: 10000 }
    );
    watchIdRef.current = id;

    return () => {
      if (navigator.geolocation) navigator.geolocation.clearWatch(id);
      watchIdRef.current = null;
    };
  }, [isTracking, isPaused, isSimulated, copy.geoDenied]);

  // Simulated ride stepper for desktop/indoor testing
  useEffect(() => {
    if (!isTracking || isPaused || !isSimulated) return;
    const vehicleRule = tariffRecord?.data.vehicles.find((v) => v.id === trackingVehicleId);
    const activeRoute = routesByGroup[vehicleRule?.routingGroup ?? 'DRIVING'];
    const path = activeRoute?.path ?? [];
    if (path.length < 2) return;

    const stepStride = Math.max(1, Math.floor(path.length / 22));
    const timer = window.setInterval(() => {
      simIndexRef.current += stepStride;
      const clampedIdx = Math.min(simIndexRef.current, path.length - 1);
      const basePt = path[clampedIdx];
      const isMid = clampedIdx > 0 && clampedIdx < path.length - 1;
      const drift = isMid ? 0.00055 * Math.sin(clampedIdx * 0.6) : 0;

      setTrackedPath((prev) => [
        ...prev,
        { lat: basePt.lat + drift, lng: basePt.lng + drift * 0.7, timestamp: Date.now() },
      ]);

      if (clampedIdx >= path.length - 1) window.clearInterval(timer);
    }, 900);

    return () => window.clearInterval(timer);
  }, [isTracking, isPaused, isSimulated, tariffRecord, trackingVehicleId, routesByGroup]);

  const handleStartTracking = (vehicleId: string) => {
    setTrackingVehicleId(vehicleId);
    setSelectedVehicleId(vehicleId);
    setSelectedConnectedId(null);
    setSelectedGoogleTransitId(null);
    setDroppedPin(null);
    setPinMode('none');
    setIsTracking(true);
    setIsPaused(false);
    setIsSimulated(false);
    setElapsedSec(0);
    setStartedAt(Date.now());
    setFollowUser(true);
    simIndexRef.current = 0;

    if (origin) {
      setTrackedPath([{ lat: origin.lat, lng: origin.lng, timestamp: Date.now() }]);
    } else {
      setTrackedPath([]);
    }
  };

  const handleToggleSimulate = () => {
    setIsSimulated((prev) => {
      const next = !prev;
      if (next && trackedPath.length <= 1) {
        simIndexRef.current = 0;
        const vehicleRule = tariffRecord?.data.vehicles.find((v) => v.id === trackingVehicleId);
        const startPt =
          routesByGroup[vehicleRule?.routingGroup ?? 'DRIVING']?.path[0] ?? origin ?? DHAKA_CENTER;
        setTrackedPath([{ lat: startPt.lat, lng: startPt.lng, timestamp: Date.now() }]);
      }
      return next;
    });
    setIsPaused(false);
    setFollowUser(true);
  };

  const trackedDistanceKm = useMemo(() => computeTrackedDistanceKm(trackedPath), [trackedPath]);

  const trackingVehicleRule =
    tariffRecord?.data.vehicles.find((v) => v.id === trackingVehicleId) ??
    tariffRecord?.data.vehicles[0] ??
    null;

  const plannedForTracking =
    calculatedFares.find((f) => f.rule.id === trackingVehicleId) ?? selectedFare;

  const liveFareValue = useMemo(() => {
    if (!trackingVehicleRule) return 0;
    return calculateSimpleFareForRule(
      trackingVehicleRule,
      trackedDistanceKm,
      Math.max(1, elapsedSec / 60)
    ).fare;
  }, [trackingVehicleRule, trackedDistanceKm, elapsedSec]);

  const handleEndTrip = () => {
    if (!trackingVehicleRule || !plannedForTracking) {
      setIsTracking(false);
      return;
    }

    const actualDist = trackedDistanceKm > 0.02 ? trackedDistanceKm : plannedForTracking.distanceKm;
    const actualDurMin = isSimulated
      ? Math.max(elapsedSec / 60, plannedForTracking.durationMin)
      : Math.max(1, elapsedSec / 60);
    const { fare: actualFare } = calculateSimpleFareForRule(
      trackingVehicleRule,
      actualDist,
      actualDurMin
    );

    setTripSummary({
      vehicleId: trackingVehicleRule.id,
      vehicleName: trackingVehicleRule.name,
      vehicleNameBn: trackingVehicleRule.nameBn,
      plannedDistanceKm: plannedForTracking.distanceKm,
      plannedDurationMin: plannedForTracking.durationMin,
      plannedFare: plannedForTracking.fare,
      actualDistanceKm: actualDist,
      actualDurationMin: actualDurMin,
      actualFare,
      usedChartFare: plannedForTracking.usedChartFare,
      isSimulated,
      startedAt,
      endedAt: Date.now(),
      trackedPath,
      originLabel: origin?.label ?? 'Start',
      destLabel: destination?.label ?? 'Destination',
    });

    setIsTracking(false);
    setIsPaused(false);
    setIsSimulated(false);
  };

  const handleResetNewTrip = () => {
    setTripSummary(null);
    setTrackedPath([]);
    handleExitDirections();
  };

  const onSheetTouchStart = (e: React.TouchEvent) => {
    dragStartYRef.current = e.touches[0].clientY;
    didDragRef.current = false;
  };
  const onSheetTouchMove = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    if (Math.abs(e.touches[0].clientY - dragStartYRef.current) > 10) {
      didDragRef.current = true;
    }
  };
  const onSheetTouchEnd = (e: React.TouchEvent) => {
    if (dragStartYRef.current === null) return;
    const deltaY = e.changedTouches[0].clientY - dragStartYRef.current;
    dragStartYRef.current = null;
    if (deltaY < -28) {
      // Pull up: 1st pull -> half screen, 2nd pull -> full screen
      setSheetSnap((s) => (s === 'peek' ? 'half' : 'full'));
    } else if (deltaY > 28) {
      // Pull down: single pull goes straight to bottom (peek)
      setSheetSnap('peek');
    }
  };

  // Also let users collapse straight to peek by pulling down when list is scrolled to top
  const onListTouchStart = (e: React.TouchEvent) => {
    if (sheetSnap !== 'peek' && (sheetScrollRef.current?.scrollTop ?? 0) <= 0) {
      listDragStartYRef.current = e.touches[0].clientY;
    } else {
      listDragStartYRef.current = null;
    }
  };
  const onListTouchEnd = (e: React.TouchEvent) => {
    if (listDragStartYRef.current === null) return;
    const deltaY = e.changedTouches[0].clientY - listDragStartYRef.current;
    listDragStartYRef.current = null;
    if (deltaY > 60 && (sheetScrollRef.current?.scrollTop ?? 0) <= 0) {
      setSheetSnap('peek');
    }
  };

  const cycleSheetSnap = () => {
    if (didDragRef.current) {
      didDragRef.current = false;
      return;
    }
    setSheetSnap((s) => (s === 'peek' ? 'half' : s === 'half' ? 'full' : 'peek'));
  };

  const toggleLanguage = () => setLang((prev) => (prev === 'en' ? 'bn' : 'en'));
  const sym = tariffRecord?.data.currencySymbol ?? '৳';

  // Exact Google Maps-style snap heights: peek at bottom, 50% on 1st pull, 100% full screen on 2nd pull
  const sheetHeightClass =
    sheetSnap === 'full'
      ? 'h-dvh rounded-t-none border-t-0 z-40'
      : sheetSnap === 'half'
        ? 'h-[50dvh] rounded-t-3xl border-t z-30'
        : 'h-[72px] rounded-t-3xl border-t z-30';

  // Bottom position of the Google Maps floating GPS & Directions buttons
  const fabBottomClass = isTracking
    ? 'bottom-[242px]'
    : droppedPin
      ? 'bottom-[138px]'
      : hasTrip
        ? sheetSnap === 'peek'
          ? 'bottom-[84px]'
          : sheetSnap === 'half'
            ? 'bottom-[calc(50dvh+12px)]'
            : 'hidden lg:flex'
        : 'bottom-5';

  const showDirectionsHeader = directionsOpen || Boolean(destination);

  return (
    <APIProvider apiKey={MAPS_API_KEY} libraries={['places', 'routes']} region="BD" language="en">
      <div className="min-h-dvh bg-[#F6F8F9] text-[#111827]">
        {quotaExceeded && (
          <div className="fixed left-0 right-0 top-0 z-[60] border-b border-amber-200 bg-amber-50 px-3 py-1.5 text-center text-[11px] text-amber-900 shadow-sm">
            <span>
              Google Maps Platform quota reached. If you are the app owner, visit{' '}
              <a
                href="https://developers.google.com/maps/ai/ai-studio?utm_campaign=gmp_mcp_codeassist_v1_aistudio#quota_exceeded_errors"
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold text-amber-950 underline"
              >
                maps developer site
              </a>{' '}
              for instructions to update your account.
            </span>
          </div>
        )}

        {/* Google Maps style Navigation Drawer */}
        {menuOpen && (
          <div className="fixed inset-0 z-50 flex">
            <div
              className="fixed inset-0 bg-black/40"
              onClick={() => setMenuOpen(false)}
            />
            <aside className="relative z-10 flex h-full w-72 max-w-[84vw] flex-col bg-white shadow-2xl">
              {/* ONLY place in the entire app displaying the VaraMap logo and name */}
              <div className="flex shrink-0 items-center justify-between border-b border-[#E5E7EB] px-4 py-3">
                <div className="flex items-center gap-2.5">
                  <img
                    src="/varamap-logo.png"
                    alt="VaraMap logo"
                    className="h-8 w-8 rounded-lg object-cover shadow-sm"
                  />
                  <span className="text-base font-extrabold tracking-tight text-[#066F4E]">
                    {copy.brand}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setMenuOpen(false)}
                  aria-label="Close menu"
                  className="flex h-8 w-8 items-center justify-center rounded-full hover:bg-[#F1F3F4]"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto clean-scroll flex flex-col">
                <nav className="flex-1 space-y-1 p-2.5 text-sm font-medium">
                  <button
                    type="button"
                    onClick={() => navigate('calculator')}
                    className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left ${
                      route === 'calculator'
                        ? 'bg-[#E8F0FE] text-[#174EA6]'
                        : 'text-[#3C4043] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    <MapIcon className="h-4 w-4" />
                    <span>{copy.navCalculator}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('routes')}
                    className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left ${
                      route === 'routes'
                        ? 'bg-[#E8F0FE] text-[#174EA6]'
                        : 'text-[#3C4043] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    <Bus className="h-4 w-4" />
                    <span>{copy.navRoutes}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('fares')}
                    className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left ${
                      route === 'fares'
                        ? 'bg-[#E8F0FE] text-[#174EA6]'
                        : 'text-[#3C4043] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    <FileText className="h-4 w-4" />
                    <span>{copy.navFaresGuide}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => navigate('about')}
                    className={`flex min-h-[40px] w-full items-center gap-3 rounded-xl px-3 text-left ${
                      route === 'about'
                        ? 'bg-[#E8F0FE] text-[#174EA6]'
                        : 'text-[#3C4043] hover:bg-[#F1F3F4]'
                    }`}
                  >
                    <Info className="h-4 w-4" />
                    <span>{copy.navAbout}</span>
                  </button>
                </nav>

                <div className="space-y-2.5 border-t border-[#E5E7EB] p-3 text-xs text-[#5F6368]">
                  {tariffRecord && (
                    <>
                      {isOfflineFallback && (
                        <div className="flex items-center gap-1.5 rounded-lg bg-[#FFFBEB] px-2 py-1 text-[11px] font-medium text-[#92400E]">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>{copy.cachedBadge}</span>
                        </div>
                      )}

                      {/* Clickable Tariff Details Button -> Opens Official Fare Rules & Gazette Chart */}
                      <button
                        type="button"
                        onClick={() => navigate('fares')}
                        className="group flex w-full items-center justify-between gap-2 rounded-xl border border-[#C6DCD4] bg-[#F2F8F6] px-2.5 py-2 text-left transition-colors hover:border-[#0D6B53] hover:bg-[#E4F2EC]"
                      >
                        <div className="min-w-0">
                          <div className="flex items-center gap-1 text-[11px] font-bold text-[#0D6B53]">
                            <FileText className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">{copy.fareGuideBtnTitle}</span>
                          </div>
                          <div className="mt-0.5 text-[10px] text-[#3C4043]">
                            {copy.fareGuideBtnSub}
                          </div>
                          <div className="mt-1 font-mono text-[9px] text-[#5F6368]">
                            {copy.tariffMetaVersion}: {tariffRecord.data.version} ·{' '}
                            {formatDhakaDate(tariffRecord.data.effectiveDate, lang)}
                          </div>
                        </div>
                        <ChevronRight className="h-4 w-4 shrink-0 text-[#0D6B53] transition-transform group-hover:translate-x-0.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isSyncing}
                        onClick={() => void runTariffSync(true)}
                        className="inline-flex min-h-[34px] w-full items-center justify-center gap-1.5 rounded-lg border border-[#DADCE0] bg-white px-3 text-xs font-medium text-[#111827] hover:bg-[#F1F3F4]"
                      >
                        <RefreshCw className={`h-3.5 w-3.5 ${isSyncing ? 'animate-spin' : ''}`} />
                        {isSyncing ? copy.refreshing : copy.forceRefresh}
                      </button>
                    </>
                  )}

                  {/* PWA Browser Install Button */}
                  <PWAInstallButton lang={lang} />

                  {/* Developer Attribution: ExamAi width strictly matches "Developed by" */}
                  <div className="border-t border-[#ECEFF1] pt-2.5">
                    <div className="flex flex-col items-center">
                      <div className="w-[100px] text-center">
                        <div className="text-[11px] font-medium leading-none tracking-[0.04em] text-[#5F6368]">
                          {copy.developedBy}
                        </div>
                        <svg
                          viewBox="0 0 100 25"
                          className="mt-0.5 block h-auto w-full"
                          role="img"
                          aria-label="ExamAi"
                        >
                          <text
                            x="50"
                            y="20"
                            textAnchor="middle"
                            textLength="100"
                            lengthAdjust="spacingAndGlyphs"
                            fill="#066F4E"
                            fontFamily="Plus Jakarta Sans, sans-serif"
                            fontWeight="800"
                            fontSize="23"
                          >
                            ExamAi
                          </text>
                        </svg>
                      </div>
                    </div>

                    <div className="mt-2 grid grid-cols-2 gap-1.5">
                      <a
                        href="mailto:hhpranto89@gmail.com?subject=VaraMap%20Feedback"
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-semibold text-[#111827] transition-colors hover:bg-[#F1F3F4]"
                      >
                        <Mail className="h-3.5 w-3.5 shrink-0 text-[#066F4E]" />
                        <span>{copy.emailBtn}</span>
                      </a>
                      <a
                        href="https://examai-org.github.io/"
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex min-h-[34px] items-center justify-center gap-1 rounded-lg border border-[#DADCE0] bg-white px-2 text-[11px] font-semibold text-[#111827] transition-colors hover:bg-[#F1F3F4]"
                      >
                        <Globe className="h-3.5 w-3.5 shrink-0 text-[#1A73E8]" />
                        <span>{copy.websiteBtn}</span>
                      </a>
                    </div>
                  </div>
                </div>
              </div>
            </aside>
          </div>
        )}

        {bootError && (
          <div className="flex min-h-dvh items-center justify-center p-4">
            <div className="max-w-md rounded-2xl border border-[#EF4444]/40 bg-[#FEF2F2] p-5 text-sm text-[#991B1B]">
              <p className="font-semibold">Unable to initialize fare tariff</p>
              <p className="mt-1 text-xs">{bootError}</p>
              <button
                type="button"
                onClick={() => void runTariffSync(true)}
                className="mt-3 rounded-lg bg-[#991B1B] px-3.5 py-2 text-xs font-medium text-white"
              >
                {copy.retryBtn}
              </button>
            </div>
          </div>
        )}

        {/* MAIN ROUTE: Authentic Google Maps Full-Screen Canvas */}
        {!bootError && route === 'calculator' && (
          <div className="relative h-dvh w-full overflow-hidden">
            <DhakaMapPanel
              origin={origin}
              destination={destination}
              userLocation={userLocation}
              droppedPin={droppedPin}
              pinMode={pinMode}
              activeRoutingGroup={activeRoutingGroup}
              matchedBusRoute={matchedBusRoute}
              activeConnectedJourney={activeConnectedJourney}
              activeGoogleTransitOption={activeGoogleTransitOption}
              transitDepartureTime={transitDepartureTime}
              faresConfig={tariffRecord?.data ?? null}
              routesByGroup={routesByGroup}
              trackedPath={trackedPath}
              isTracking={isTracking}
              followUser={followUser}
              recenterNonce={recenterNonce}
              lang={lang}
              isLoadingRoutes={isLoadingRoutes}
              onPinDrop={handlePinDrop}
              onMapTapDrop={handleMapTapDrop}
              onOutOfBounds={handleOutOfBounds}
              onRoutesLoaded={handleRoutesLoaded}
              onRoutesLoadingChange={setIsLoadingRoutes}
              onRouteError={setRouteError}
              onGoogleTransitLoaded={handleGoogleTransitLoaded}
              onGoogleTransitLoadingChange={setIsLoadingTransit}
              onUserDragMap={() => setFollowUser(false)}
              retryNonce={retryNonce}
            />

            {/* Floating Top Search Pill OR Compact Directions Header */}
            {!isTracking && !showDirectionsHeader && (
              <div
                className={`fixed left-2.5 right-2.5 z-30 lg:left-3.5 lg:right-auto lg:w-[376px] ${
                  quotaExceeded ? 'top-10' : 'top-2.5'
                }`}
              >
                <div className="flex h-11 items-center gap-1 rounded-full border border-[#DADCE0] bg-white pl-1 pr-1.5 shadow-[0_2px_10px_rgba(0,0,0,0.14)]">
                  <button
                    type="button"
                    onClick={() => setMenuOpen(true)}
                    aria-label={copy.menuLabel}
                    className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-[#3C4043] hover:bg-[#F1F3F4]"
                  >
                    <Menu className="h-5 w-5" />
                  </button>

                  <PlaceInput
                    id="single-search"
                    placeholder={copy.searchSinglePlaceholder}
                    value={destination}
                    lang={lang}
                    bare
                    onSelect={handleSelectDestinationFromSingleBar}
                    onOutOfBounds={handleOutOfBounds}
                  />

                  <button
                    type="button"
                    onClick={toggleLanguage}
                    className="flex h-7 shrink-0 items-center rounded-full bg-[#E8F0FE] px-2.5 text-[11px] font-semibold text-[#174EA6] hover:bg-[#D2E3FC]"
                  >
                    {copy.langToggle}
                  </button>
                </div>
              </div>
            )}

            {/* Compact Directions Strip (ONLY shown after selecting destination or tapping Directions FAB) */}
            {!isTracking && showDirectionsHeader && (
              <div
                className={`fixed left-2 right-2 z-30 overflow-visible rounded-2xl border border-[#DADCE0] bg-white shadow-[0_3px_14px_rgba(0,0,0,0.14)] lg:left-3.5 lg:right-auto lg:w-[388px] ${
                  quotaExceeded ? 'top-10' : 'top-2'
                }`}
              >
                <div className="flex items-start gap-1 p-2">
                  <button
                    type="button"
                    onClick={handleExitDirections}
                    aria-label="Back"
                    className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-[#3C4043] hover:bg-[#F1F3F4]"
                  >
                    <ArrowLeft className="h-4 w-4" />
                  </button>

                  <div className="flex-1 space-y-1.5 min-w-0">
                    <div className="flex items-center gap-1">
                      <PlaceInput
                        id="origin-input"
                        label={copy.originLabel}
                        placeholder={copy.originPlaceholder}
                        markerBadge="A"
                        markerColor="#0D6B53"
                        value={origin}
                        lang={lang}
                        compact
                        onSelect={(pt) => {
                          setOrigin(pt);
                          setTripNotice(null);
                        }}
                        onOutOfBounds={handleOutOfBounds}
                      />
                      <button
                        type="button"
                        onClick={() => setPinMode((m) => (m === 'origin' ? 'none' : 'origin'))}
                        aria-label={copy.pinOrigin}
                        title={copy.pinOrigin}
                        className={`flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border ${
                          pinMode === 'origin'
                            ? 'border-[#0D6B53] bg-[#0D6B53] text-white'
                            : 'border-[#DADCE0] bg-white text-[#5F6368] hover:bg-[#F1F3F4]'
                        }`}
                      >
                        <MapPin className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-1">
                      <PlaceInput
                        id="dest-input"
                        label={copy.destLabel}
                        placeholder={copy.destPlaceholder}
                        markerBadge="B"
                        markerColor="#EA4335"
                        value={destination}
                        lang={lang}
                        compact
                        autoFocus={!destination}
                        onSelect={(pt) => {
                          setDestination(pt);
                          setDroppedPin(null);
                          setTripNotice(null);
                        }}
                        onOutOfBounds={handleOutOfBounds}
                      />
                      <button
                        type="button"
                        onClick={handleSwap}
                        aria-label={copy.swapLocations}
                        title={copy.swapLocations}
                        className="flex h-9 w-8 shrink-0 items-center justify-center rounded-lg border border-[#DADCE0] bg-white text-[#5F6368] hover:bg-[#F1F3F4]"
                      >
                        <ArrowUpDown className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>

                {routeError && (
                  <div
                    className="mx-2 mb-2 flex items-center justify-between gap-2 rounded-lg bg-[#FFFBEB] px-2.5 py-1 text-[11px] text-[#92400E]"
                    role="alert"
                  >
                    <span>{copy.fareErrorPrefix}</span>
                    <button
                      type="button"
                      onClick={() => setRetryNonce((n) => n + 1)}
                      className="rounded bg-[#92400E] px-2 py-0.5 font-medium text-white"
                    >
                      {copy.retryBtn}
                    </button>
                  </div>
                )}

                {/* Desktop attached scrollable fare comparison list (only when trip active!) */}
                {hasTrip && tariffRecord && (
                  <div className="hidden max-h-[calc(100dvh-130px)] overflow-y-auto border-t border-[#E6EAF0] lg:block clean-scroll">
                    <FareComparisonList
                      items={calculatedFares}
                      connectedJourneys={connectedJourneys}
                      googleTransitOptions={googleTransitOptions}
                      isLoadingTransit={isLoadingTransit}
                      selectedGoogleTransitId={selectedGoogleTransitId}
                      onSelectGoogleTransit={(id) => {
                        setSelectedConnectedId(null);
                        setSelectedGoogleTransitId(id);
                      }}
                      transitDepartureTime={transitDepartureTime}
                      onChangeTransitDepartureTime={setTransitDepartureTime}
                      origin={origin}
                      destination={destination}
                      metroMatch={metroMatch}
                      feederChoice={feederChoice}
                      onChangeFeederChoice={setFeederChoice}
                      primaryDistanceKm={primaryDistanceKm}
                      primaryDurationMin={primaryDurationMin}
                      selectedVehicleId={selectedVehicleId}
                      selectedConnectedId={selectedConnectedId}
                      onSelectVehicle={(id) => {
                        setSelectedVehicleId(id);
                        setSelectedConnectedId(null);
                        setSelectedGoogleTransitId(null);
                      }}
                      onSelectConnected={(id) => {
                        setSelectedGoogleTransitId(null);
                        setSelectedConnectedId(id);
                      }}
                      onSelectMetroJourney={handleSelectMetroJourney}
                      onStartTracking={handleStartTracking}
                      tariffRecord={tariffRecord}
                      isOfflineFallback={isOfflineFallback}
                      altRoutesCount={altRoutesCount}
                      lang={lang}
                      currencySymbol={sym}
                      isLoading={isLoadingRoutes && calculatedFares.length === 0}
                    />
                  </div>
                )}
              </div>
            )}

            {/* Transient floating toast for GPS/bounds notices */}
            {tripNotice && (
              <div className="fixed left-1/2 top-16 z-40 -translate-x-1/2 rounded-full bg-[#202124]/92 px-3.5 py-1.5 text-[11px] font-medium text-white shadow-lg">
                {tripNotice}
              </div>
            )}

            {/* Always-Visible Google Maps Floating Buttons (Bottom Right): Auto-Locate GPS + Directions */}
            <div
              className={`fixed right-3 z-20 flex flex-col items-center gap-2.5 transition-all duration-200 lg:bottom-6 lg:right-4 ${fabBottomClass}`}
            >
              {/* Auto-Locate / My Location button */}
              <button
                type="button"
                onClick={() =>
                  locateUser({
                    setAsOrigin: !hasTrip || !origin,
                    recenter: true,
                    silent: false,
                  })
                }
                aria-label={copy.useMyLocation}
                title={copy.useMyLocation}
                className="flex h-11 w-11 items-center justify-center rounded-full border border-[#DADCE0] bg-white text-[#1A73E8] shadow-[0_2px_8px_rgba(0,0,0,0.18)] active:scale-95 hover:bg-[#F8FAFC]"
              >
                {geoLoading ? (
                  <Loader2 className="h-5 w-5 animate-spin" />
                ) : (
                  <LocateFixed className="h-5 w-5" />
                )}
              </button>

              {/* Signature Google Maps blue Directions button (visible in Explore mode) */}
              {!isTracking && !showDirectionsHeader && !droppedPin && (
                <button
                  type="button"
                  onClick={() => {
                    setDirectionsOpen(true);
                    if (!origin) {
                      locateUser({ setAsOrigin: true, recenter: false, silent: true });
                    }
                  }}
                  aria-label={copy.directionsBtn}
                  title={copy.directionsBtn}
                  className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#1A73E8] text-white shadow-[0_3px_12px_rgba(26,115,232,0.45)] active:scale-95 hover:bg-[#1557B0]"
                >
                  <CornerUpRight className="h-6 w-6" />
                </button>
              )}
            </div>

            {/* Dropped Pin Card (tap anywhere on map!) */}
            {!isTracking && droppedPin && (
              <div className="fixed bottom-3 left-2.5 right-2.5 z-40 rounded-2xl border border-[#DADCE0] bg-white p-3 shadow-2xl lg:left-auto lg:right-4 lg:w-76">
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[13px] font-semibold text-[#111827]">
                      {copy.droppedPinTitle}
                    </div>
                    <div className="font-mono text-[11px] text-[#5F6368] tabular-nums">
                      {droppedPin.lat.toFixed(5)}, {droppedPin.lng.toFixed(5)}
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDroppedPin(null)}
                    aria-label="Close"
                    className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F1F3F4] text-[#3C4043]"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
                <div className="mt-2.5 grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => handlePinDrop(droppedPin.lat, droppedPin.lng, 'origin')}
                    className="min-h-[38px] rounded-xl border border-[#DADCE0] bg-white text-xs font-semibold text-[#0D6B53]"
                  >
                    {copy.setAsOrigin}
                  </button>
                  <button
                    type="button"
                    onClick={() => handlePinDrop(droppedPin.lat, droppedPin.lng, 'destination')}
                    className="inline-flex min-h-[38px] items-center justify-center gap-1 rounded-xl bg-[#1A73E8] text-xs font-semibold text-white"
                  >
                    <Navigation className="h-3.5 w-3.5" />
                    {copy.setAsDest}
                  </button>
                </div>
              </div>
            )}

            {/* Mobile Draggable Bottom Sheet — ONLY appears AFTER a destination & origin are set! */}
            {!isTracking && !droppedPin && hasTrip && tariffRecord && (
              <div
                className={`fixed bottom-0 left-0 right-0 flex flex-col border-[#DADCE0] bg-white shadow-[0_-6px_24px_rgba(0,0,0,0.14)] transition-[height,border-radius] duration-200 ease-out lg:hidden ${sheetHeightClass}`}
              >
                <button
                  type="button"
                  onClick={cycleSheetSnap}
                  onTouchStart={onSheetTouchStart}
                  onTouchMove={onSheetTouchMove}
                  onTouchEnd={onSheetTouchEnd}
                  onTouchCancel={() => {
                    dragStartYRef.current = null;
                  }}
                  className="flex w-full shrink-0 touch-none flex-col items-center px-3.5 pb-2 pt-2 text-left"
                >
                  <span className="mb-1.5 h-1 w-9 rounded-full bg-[#CBD5E1]" aria-hidden="true" />
                  <div className="flex w-full items-center justify-between gap-2">
                    <div className="min-w-0">
                      {selectedFare ? (
                        <>
                          <div className="truncate text-[13px] font-bold text-[#111827]">
                            {activeGoogleTransitOption
                              ? activeGoogleTransitOption.summaryLabel
                              : activeConnectedJourney
                                ? lang === 'bn'
                                  ? activeConnectedJourney.titleBn
                                  : activeConnectedJourney.title
                                : lang === 'bn'
                                  ? selectedFare.rule.nameBn
                                  : selectedFare.rule.name}
                          </div>
                          <div className="truncate text-[11px] text-[#5F6368] tabular-nums">
                            {formatNum(
                              activeGoogleTransitOption
                                ? activeGoogleTransitOption.totalDistanceKm
                                : activeConnectedJourney
                                  ? activeConnectedJourney.totalDistanceKm
                                  : selectedFare.distanceKm,
                              lang,
                              1
                            )}{' '}
                            {copy.distanceUnit} ·{' '}
                            {formatNum(
                              Math.round(
                                activeGoogleTransitOption
                                  ? activeGoogleTransitOption.totalDurationMin
                                  : activeConnectedJourney
                                    ? activeConnectedJourney.totalDurationMin
                                    : selectedFare.durationMin
                              ),
                              lang
                            )}{' '}
                            {copy.minUnit} ·{' '}
                            {activeGoogleTransitOption
                              ? copy.perPersonFare
                              : activeConnectedJourney
                                ? copy.maxTotalFare
                                : selectedFare.rule.category === 'bus'
                                  ? copy.perPersonFare
                                  : copy.fullReserveFare}
                          </div>
                        </>
                      ) : (
                        <div className="text-xs font-medium text-[#5F6368]">
                          {copy.calculatingRoutes}
                        </div>
                      )}
                    </div>

                    <div className="flex shrink-0 items-center gap-1.5">
                      {selectedFare && (
                        <div className="text-right">
                          <div className="font-mono text-lg font-bold leading-none text-[#0D6B53] tabular-nums">
                            {formatCurrency(
                              activeGoogleTransitOption
                                ? activeGoogleTransitOption.totalFare
                                : activeConnectedJourney
                                  ? activeConnectedJourney.totalFare
                                  : selectedFare.fare,
                              sym,
                              lang
                            )}
                          </div>
                          <div className="text-[9px] font-medium text-[#5F6368]">
                            {copy.maxFareLabel}
                          </div>
                        </div>
                      )}
                      {sheetSnap === 'full' ? (
                        <ChevronDown className="h-4 w-4 text-[#5F6368]" />
                      ) : (
                        <ChevronUp className="h-4 w-4 text-[#5F6368]" />
                      )}
                    </div>
                  </div>
                </button>

                <div
                  ref={sheetScrollRef}
                  onTouchStart={onListTouchStart}
                  onTouchEnd={onListTouchEnd}
                  className="flex-1 overflow-y-auto overscroll-contain border-t border-[#F1F3F4] clean-scroll"
                >
                  <FareComparisonList
                    items={calculatedFares}
                    connectedJourneys={connectedJourneys}
                    googleTransitOptions={googleTransitOptions}
                    isLoadingTransit={isLoadingTransit}
                    selectedGoogleTransitId={selectedGoogleTransitId}
                    onSelectGoogleTransit={(id) => {
                      setSelectedConnectedId(null);
                      setSelectedGoogleTransitId(id);
                    }}
                    transitDepartureTime={transitDepartureTime}
                    onChangeTransitDepartureTime={setTransitDepartureTime}
                    origin={origin}
                    destination={destination}
                    metroMatch={metroMatch}
                    feederChoice={feederChoice}
                    onChangeFeederChoice={setFeederChoice}
                    primaryDistanceKm={primaryDistanceKm}
                    primaryDurationMin={primaryDurationMin}
                    selectedVehicleId={selectedVehicleId}
                    selectedConnectedId={selectedConnectedId}
                    onSelectVehicle={(id) => {
                      setSelectedVehicleId(id);
                      setSelectedConnectedId(null);
                      setSelectedGoogleTransitId(null);
                    }}
                    onSelectConnected={(id) => {
                      setSelectedGoogleTransitId(null);
                      setSelectedConnectedId(id);
                    }}
                    onSelectMetroJourney={handleSelectMetroJourney}
                    onStartTracking={handleStartTracking}
                    tariffRecord={tariffRecord}
                    isOfflineFallback={isOfflineFallback}
                    altRoutesCount={altRoutesCount}
                    lang={lang}
                    currencySymbol={sym}
                    isLoading={isLoadingRoutes && calculatedFares.length === 0}
                  />
                </div>
              </div>
            )}

            {/* Live Ride Tracking HUD */}
            {isTracking && trackingVehicleRule && plannedForTracking && (
              <>
                <div className="pointer-events-none fixed left-2.5 right-2.5 top-2.5 z-30 flex justify-center lg:left-3.5 lg:right-auto lg:w-[388px]">
                  <div className="flex items-center gap-2 rounded-full bg-[#111827]/92 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg backdrop-blur-sm">
                    <Navigation className="h-3.5 w-3.5 text-[#60A5FA]" />
                    <span className="truncate">
                      {origin?.label ?? 'Start'} → {destination?.label ?? 'Destination'}
                    </span>
                  </div>
                </div>

                <LiveTrackerBar
                  vehicle={trackingVehicleRule}
                  plannedFare={plannedForTracking.fare}
                  plannedDistanceKm={plannedForTracking.distanceKm}
                  liveFare={liveFareValue}
                  liveDistanceKm={trackedDistanceKm}
                  elapsedSec={elapsedSec}
                  isPaused={isPaused}
                  isSimulated={isSimulated}
                  gpsPointsCount={trackedPath.length}
                  currencySymbol={sym}
                  lang={lang}
                  onTogglePause={() => setIsPaused((p) => !p)}
                  onToggleSimulate={handleToggleSimulate}
                  onEndTrip={handleEndTrip}
                />
              </>
            )}

            {/* Post-Trip Arrival Fare Comparison Summary */}
            {tripSummary && tariffRecord && (
              <TripSummaryModal
                summary={tripSummary}
                fares={tariffRecord.data}
                lang={lang}
                onClose={() => setTripSummary(null)}
                onNewTrip={handleResetNewTrip}
              />
            )}
          </div>
        )}

        {/* Secondary Views: Bus Routes, Official Fare Chart, Admin JSON Studio & About Us */}
        {!bootError &&
          (route === 'about' ||
            (tariffRecord &&
              (route === 'routes' || route === 'fares' || route === 'admin'))) && (
            <div className="min-h-dvh bg-[#F6F8F9]">
              <header className="sticky top-0 z-30 border-b border-[#E2E6EC] bg-white/95 backdrop-blur-md">
                <div className="mx-auto flex h-12 max-w-5xl items-center justify-between gap-4 px-3 sm:px-6">
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setMenuOpen(true)}
                      aria-label={copy.menuLabel}
                      className="flex h-9 w-9 items-center justify-center rounded-full text-[#3C4043] hover:bg-[#F1F3F4]"
                    >
                      <Menu className="h-5 w-5" />
                    </button>
                    <span className="truncate whitespace-nowrap text-sm font-bold tracking-tight text-[#111827]">
                      {route === 'routes'
                        ? copy.navRoutes
                        : route === 'fares'
                          ? copy.navFaresGuide
                          : route === 'admin'
                            ? copy.navAdmin
                            : copy.navAbout}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={toggleLanguage}
                    className="min-h-[30px] whitespace-nowrap rounded-full bg-[#E8F0FE] px-3 text-[11px] font-semibold text-[#174EA6]"
                  >
                    {copy.langToggle}
                  </button>
                </div>
              </header>

              {route === 'about' ? (
                <AboutUsView lang={lang} onBack={() => navigate('calculator')} />
              ) : route === 'routes' && tariffRecord ? (
                <BusRoutesView
                  fares={tariffRecord.data}
                  lang={lang}
                  onLoadRouteOnMap={handleLoadRouteOnMap}
                />
              ) : route === 'fares' && tariffRecord ? (
                <OfficialFareGuideView
                  tariffRecord={tariffRecord}
                  isOfflineFallback={isOfflineFallback}
                  isSyncing={isSyncing}
                  lang={lang}
                  onForceRefresh={() => runTariffSync(true)}
                  onOpenRoutes={() => navigate('routes')}
                  onBack={() => navigate('calculator')}
                />
              ) : tariffRecord ? (
                <AdminStudioView
                  tariffRecord={tariffRecord}
                  isOfflineFallback={isOfflineFallback}
                  syncError={syncError}
                  isSyncing={isSyncing}
                  lang={lang}
                  onForceRefresh={(url) => runTariffSync(true, url)}
                  onTariffUpdated={(record) => {
                    setTariffRecord(record);
                    setIsOfflineFallback(false);
                  }}
                  onBack={() => navigate('calculator')}
                />
              ) : null}
            </div>
          )}

        <OfflineIndicator lang={lang} />
      </div>
    </APIProvider>
  );
}
