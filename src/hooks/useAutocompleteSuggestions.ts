import { useCallback, useEffect, useRef, useState } from 'react';
import { isInsideDhakaBounds } from '../lib/fareEngine';
import type { BusStop, FaresConfig, Language } from '../types/fares';

export interface PlaceSuggestion {
  id: string;
  mainText: string;
  secondaryText?: string;
  lat: number;
  lng: number;
  source: 'local-stop' | 'osm';
}

interface PhotonFeature {
  properties?: {
    osm_id?: number;
    osm_type?: string;
    name?: string;
    street?: string;
    district?: string;
    city?: string;
    state?: string;
    county?: string;
    suburb?: string;
  };
  geometry?: {
    coordinates?: [number, number];
  };
}

interface PhotonResponse {
  features?: PhotonFeature[];
}

export interface UseAutocompleteSuggestionsReturn {
  suggestions: PlaceSuggestion[];
  isLoading: boolean;
  error: Error | null;
  retry: () => void;
  resetSession: () => void;
}

function matchLocalDhakaStops(
  query: string,
  fares: FaresConfig | null,
  lang: Language
): PlaceSuggestion[] {
  if (!fares) return [];
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];

  const results: PlaceSuggestion[] = [];
  const seen = new Set<string>();

  const checkStop = (stop: BusStop, badge: string) => {
    const key = `${stop.name.toLowerCase()}|${stop.lat.toFixed(3)}|${stop.lng.toFixed(3)}`;
    if (seen.has(key)) return;
    const haystack = [stop.name, stop.nameBn, ...(stop.aliases ?? [])]
      .join(' ')
      .toLowerCase();
    if (haystack.includes(q)) {
      seen.add(key);
      results.push({
        id: `stop-${stop.id}-${badge}`,
        mainText: lang === 'bn' ? stop.nameBn : stop.name,
        secondaryText: `${lang === 'bn' ? stop.name : stop.nameBn} · ${badge}`,
        lat: stop.lat,
        lng: stop.lng,
        source: 'local-stop',
      });
    }
  };

  for (const metro of fares.metroRail ?? []) {
    for (const st of metro.stations) {
      checkStop(st, metro.code);
    }
  }

  for (const route of fares.busRoutes ?? []) {
    for (const st of route.stops) {
      checkStop(st, route.code);
    }
  }

  return results.slice(0, 5);
}

/**
 * Free, open-source autocomplete combining:
 * 1) Instant local Dhaka bus & Metro Rail (MRT-6) stops from active VMdata.json (works offline too!)
 * 2) Live Photon OpenStreetMap geocoder biased strictly to Greater Dhaka (no API key required)
 */
export function useAutocompleteSuggestions(
  inputString: string,
  lang: Language,
  enabled: boolean,
  fares: FaresConfig | null = null
): UseAutocompleteSuggestionsReturn {
  const lastFetchedKeyRef = useRef<string | null>(null);
  const [suggestions, setSuggestions] = useState<PlaceSuggestion[]>([]);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  const [retryCount, setRetryCount] = useState(0);

  const trimmed = inputString.trim();

  useEffect(() => {
    if (!enabled || trimmed.length < 2) {
      lastFetchedKeyRef.current = null;
      setSuggestions((prev) => (prev.length > 0 ? [] : prev));
      setError(null);
      setIsLoading(false);
      return;
    }

    const localMatches = matchLocalDhakaStops(trimmed, fares, lang);
    const requestKey = `${trimmed}::${lang}::${retryCount}`;

    if (lastFetchedKeyRef.current === requestKey) {
      return;
    }

    // Show instant local Dhaka bus/metro stop matches while querying OpenStreetMap Photon
    if (localMatches.length > 0) {
      setSuggestions(localMatches);
    }

    let cancelled = false;
    const controller = new AbortController();

    const timerId = window.setTimeout(() => {
      if (cancelled) return;
      lastFetchedKeyRef.current = requestKey;
      setIsLoading(true);
      setError(null);

      // Greater Dhaka bounding box: minLon,minLat,maxLon,maxLat
      const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(
        trimmed
      )}&lat=23.7806&lon=90.4071&bbox=90.22,23.58,90.62,23.98&limit=8`;

      fetch(url, { signal: controller.signal })
        .then(async (res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return (await res.json()) as PhotonResponse;
        })
        .then((data) => {
          if (cancelled) return;
          const osmMatches: PlaceSuggestion[] = [];
          const seen = new Set(
            localMatches.map((m) => m.mainText.trim().toLowerCase())
          );

          for (const feat of data.features ?? []) {
            const coords = feat.geometry?.coordinates;
            const props = feat.properties;
            if (!coords || !props) continue;
            const [lng, lat] = coords;
            if (!isInsideDhakaBounds(lat, lng)) continue;

            const name = (props.name ?? props.street ?? '').trim();
            if (!name) continue;
            const dedupeKey = `${name.toLowerCase()}|${lat.toFixed(3)}|${lng.toFixed(3)}`;
            if (seen.has(dedupeKey) || seen.has(name.toLowerCase())) continue;
            seen.add(dedupeKey);

            const parts = [props.street, props.suburb, props.district, props.city]
              .filter((p): p is string => Boolean(p && p.trim() && p.trim() !== name))
              .slice(0, 3);

            osmMatches.push({
              id: `osm-${props.osm_type ?? 'n'}-${props.osm_id ?? `${lat}-${lng}`}`,
              mainText: name,
              secondaryText: parts.length > 0 ? parts.join(', ') : 'Dhaka, Bangladesh',
              lat,
              lng,
              source: 'osm',
            });
          }

          setSuggestions([...localMatches, ...osmMatches].slice(0, 9));
          setIsLoading(false);
        })
        .catch((err: unknown) => {
          if (cancelled) return;
          setIsLoading(false);
          if (localMatches.length > 0) {
            setSuggestions(localMatches);
            setError(null);
          } else {
            setError(err instanceof Error ? err : new Error(String(err)));
          }
        });
    }, 280);

    return () => {
      cancelled = true;
      window.clearTimeout(timerId);
      controller.abort();
    };
  }, [trimmed, lang, enabled, retryCount, fares]);

  const retry = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setRetryCount((c) => c + 1);
  }, []);

  const resetSession = useCallback(() => {
    lastFetchedKeyRef.current = null;
    setError(null);
    setSuggestions([]);
    setIsLoading(false);
  }, []);

  return {
    suggestions,
    isLoading,
    error,
    retry,
    resetSession,
  };
}
