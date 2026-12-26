import type { CachedTariffRecord, FaresConfig, SyncResult } from '../types/fares';

const DB_NAME = 'dhaka-fare-tracker-db';
const DB_VERSION = 1;
const STORE_NAME = 'tariff_cache';
const CACHE_KEY = 'active_tariff';
const LS_CACHE_KEY = 'dhaka_fare_tracker_tariff_v1';
const LS_URL_OVERRIDE_KEY = 'dhaka_fare_tracker_json_url_v1';

const DEFAULT_SEED_PATH = '/fares.json';
export const DEFAULT_REMOTE_FARES_URL =
  'https://raw.githubusercontent.com/H2Pranto/VaraMap-data-file/main/VMdata.json';

/**
 * Converts a GitHub web blob URL (which returns HTML) into a CORS-safe raw JSON URL.
 * Example:
 *   https://github.com/user/repo/blob/main/VMdata.json
 *   -> https://raw.githubusercontent.com/user/repo/main/VMdata.json
 */
export function normalizeGithubJsonUrl(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  const match = trimmed.match(
    /^https?:\/\/(?:www\.)?github\.com\/([^/]+)\/([^/]+)\/blob\/(.+)$/i
  );
  if (match) {
    const [, owner, repo, rest] = match;
    return `https://raw.githubusercontent.com/${owner}/${repo}/${rest}`;
  }
  return trimmed;
}

/**
 * Returns the current cycle key in YYYY-MM format using Asia/Dhaka timezone (UTC+6).
 */
export function getDhakaCycleKey(date: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Dhaka',
    year: 'numeric',
    month: '2-digit',
  }).formatToParts(date);

  const year = parts.find((p) => p.type === 'year')?.value ?? '2026';
  const month = parts.find((p) => p.type === 'month')?.value ?? '01';
  return `${year}-${month}`;
}

export function getEnvFaresUrl(): string {
  const raw = import.meta.env.VITE_GITHUB_FARES_JSON_URL;
  return typeof raw === 'string' ? normalizeGithubJsonUrl(raw) : '';
}

export function getConfiguredFaresUrl(): string {
  try {
    const saved = window.localStorage.getItem(LS_URL_OVERRIDE_KEY);
    if (saved && saved.trim().length > 0) {
      return normalizeGithubJsonUrl(saved);
    }
  } catch {
    // ignore storage errors
  }
  return getEnvFaresUrl() || DEFAULT_REMOTE_FARES_URL;
}

export function saveConfiguredFaresUrl(url: string): string {
  const normalized = normalizeGithubJsonUrl(url);
  try {
    if (!normalized) {
      window.localStorage.removeItem(LS_URL_OVERRIDE_KEY);
    } else {
      window.localStorage.setItem(LS_URL_OVERRIDE_KEY, normalized);
    }
  } catch {
    // ignore storage errors
  }
  return normalized;
}

export function validateFaresConfig(input: unknown): { valid: boolean; error?: string; data?: FaresConfig } {
  if (!input || typeof input !== 'object') {
    return { valid: false, error: 'Root JSON must be an object.' };
  }
  const obj = input as Record<string, unknown>;

  if (typeof obj.version !== 'string' || !obj.version.trim()) {
    return { valid: false, error: 'Missing required string field: "version".' };
  }
  if (typeof obj.effectiveDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(obj.effectiveDate)) {
    return { valid: false, error: '"effectiveDate" must use YYYY-MM-DD format.' };
  }
  if (!Array.isArray(obj.vehicles) || obj.vehicles.length === 0) {
    return { valid: false, error: '"vehicles" must be a non-empty array.' };
  }
  for (const v of obj.vehicles) {
    if (!v || typeof v !== 'object') {
      return { valid: false, error: 'Each entry in "vehicles" must be an object.' };
    }
    const vr = v as Record<string, unknown>;
    if (typeof vr.id !== 'string' || typeof vr.name !== 'string') {
      return { valid: false, error: 'Every vehicle rule needs string "id" and "name".' };
    }
    for (const numField of ['baseFare', 'baseDistanceKm', 'perKm', 'perMin', 'minFare']) {
      if (typeof vr[numField] !== 'number' || Number.isNaN(vr[numField] as number)) {
        return { valid: false, error: `Vehicle "${vr.id}" must have numeric "${numField}".` };
      }
    }
  }
  if (!Array.isArray(obj.busRoutes)) {
    return { valid: false, error: '"busRoutes" must be an array.' };
  }
  for (const r of obj.busRoutes) {
    if (!r || typeof r !== 'object') {
      return { valid: false, error: 'Each entry in "busRoutes" must be an object.' };
    }
    const br = r as Record<string, unknown>;
    if (typeof br.id !== 'string' || typeof br.name !== 'string' || !Array.isArray(br.stops)) {
      return { valid: false, error: 'Every bus route needs "id", "name", and "stops" array.' };
    }
    for (const s of br.stops) {
      if (!s || typeof s !== 'object') {
        return { valid: false, error: `Route "${br.id}" contains an invalid stop.` };
      }
      const st = s as Record<string, unknown>;
      if (
        typeof st.name !== 'string' ||
        typeof st.lat !== 'number' ||
        typeof st.lng !== 'number' ||
        typeof st.fareFromStart !== 'number'
      ) {
        return {
          valid: false,
          error: `Route "${br.id}" stops require "name", "lat", "lng", and numeric "fareFromStart".`,
        };
      }
    }
  }

  return { valid: true, data: input as FaresConfig };
}

function openDb(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    if (typeof indexedDB === 'undefined') {
      resolve(null);
      return;
    }
    try {
      const request = indexedDB.open(DB_NAME, DB_VERSION);
      request.onupgradeneeded = () => {
        const db = request.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

async function readCachedTariff(): Promise<CachedTariffRecord | null> {
  const db = await openDb();
  if (db) {
    const idbRecord = await new Promise<CachedTariffRecord | null>((resolve) => {
      try {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.get(CACHE_KEY);
        req.onsuccess = () => resolve((req.result as CachedTariffRecord) ?? null);
        req.onerror = () => resolve(null);
      } catch {
        resolve(null);
      }
    });
    if (idbRecord && validateFaresConfig(idbRecord.data).valid) {
      return idbRecord;
    }
  }

  try {
    const raw = window.localStorage.getItem(LS_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedTariffRecord;
    if (parsed && validateFaresConfig(parsed.data).valid) {
      return parsed;
    }
  } catch {
    // ignore corrupted cache
  }
  return null;
}

async function writeCachedTariff(record: CachedTariffRecord): Promise<void> {
  // Mirror to localStorage for fast synchronous fallback and transparency
  try {
    window.localStorage.setItem(LS_CACHE_KEY, JSON.stringify(record));
  } catch {
    // ignore quota errors
  }

  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      store.put(record, CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function clearTariffCache(): Promise<void> {
  try {
    window.localStorage.removeItem(LS_CACHE_KEY);
  } catch {
    // ignore
  }
  const db = await openDb();
  if (!db) return;
  await new Promise<void>((resolve) => {
    try {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(CACHE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    } catch {
      resolve();
    }
  });
}

export async function saveLocalOverrideTariff(data: FaresConfig): Promise<CachedTariffRecord> {
  const record: CachedTariffRecord = {
    data,
    fetchedAt: new Date().toISOString(),
    cycleKey: getDhakaCycleKey(),
    sourceUrl: 'local://admin-preview',
    sourceType: 'local-override',
  };
  await writeCachedTariff(record);
  return record;
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 9000): Promise<FaresConfig> {
  const controller = new AbortController();
  const timer = window.setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      cache: 'no-store',
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status} fetching fare JSON`);
    }
    const json = await res.json();
    const validation = validateFaresConfig(json);
    if (!validation.valid || !validation.data) {
      throw new Error(validation.error ?? 'Invalid fare JSON schema');
    }
    return validation.data;
  } finally {
    window.clearTimeout(timer);
  }
}

export async function loadSeedTariff(): Promise<FaresConfig> {
  return fetchJsonWithTimeout(DEFAULT_SEED_PATH, 5000);
}

/**
 * Monthly sync engine:
 * - Only auto-fetches from GitHub/CDN when no cache exists, configured URL changed,
 *   or Asia/Dhaka YYYY-MM cycleKey rolled over to a new month.
 * - Force refresh always fetches from remote (or bundled /fares.json if no remote URL set).
 * - Never stores Google Maps data; only stores tariff JSON + sync metadata.
 */
export async function syncFaresTariff(options?: {
  forceRefresh?: boolean;
  overrideUrl?: string;
}): Promise<SyncResult> {
  const forceRefresh = options?.forceRefresh ?? false;
  const currentCycleKey = getDhakaCycleKey();
  const configuredUrl = normalizeGithubJsonUrl(
    options?.overrideUrl !== undefined ? options.overrideUrl : getConfiguredFaresUrl()
  );
  const targetUrl = configuredUrl || DEFAULT_REMOTE_FARES_URL;
  const isRemoteTarget = /^https?:\/\//i.test(targetUrl);

  const cachedRaw = await readCachedTariff();
  let cached = cachedRaw;
  if (cached && (!cached.data.metroRail || cached.data.metroRail.length === 0)) {
    try {
      const seed = await loadSeedTariff();
      if (seed.metroRail && seed.metroRail.length > 0) {
        cached = {
          ...cached,
          data: { ...cached.data, metroRail: seed.metroRail },
        };
      }
    } catch {
      // keep existing cache if seed fetch fails
    }
  }

  // If user saved a local admin preview and didn't click Force Refresh, preserve it
  if (!forceRefresh && cached?.sourceType === 'local-override' && cached.cycleKey === currentCycleKey) {
    return {
      record: cached,
      isOfflineFallback: false,
      servedFromCache: true,
      syncError: null,
    };
  }

  // Monthly refresh rule: only re-fetch when new Dhaka month starts or URL changed
  const cacheIsFreshForMonth =
    cached !== null &&
    cached.cycleKey === currentCycleKey &&
    cached.sourceUrl === targetUrl;

  if (!forceRefresh && cacheIsFreshForMonth && cached) {
    return {
      record: cached,
      isOfflineFallback: false,
      servedFromCache: true,
      syncError: null,
    };
  }

  // Attempt fetch from configured GitHub/jsDelivr URL (or local /fares.json seed)
  try {
    const freshData = await fetchJsonWithTimeout(targetUrl);
    const freshRecord: CachedTariffRecord = {
      data: freshData,
      fetchedAt: new Date().toISOString(),
      cycleKey: currentCycleKey,
      sourceUrl: targetUrl,
      sourceType: isRemoteTarget ? 'remote' : 'seed',
    };
    await writeCachedTariff(freshRecord);
    return {
      record: freshRecord,
      isOfflineFallback: false,
      servedFromCache: false,
      syncError: null,
    };
  } catch (err) {
    const message = err instanceof Error ? err.message : 'Unable to reach fare JSON source.';

    // Fallback 1: silently serve last cached JSON with Offline/Cached badge
    if (cached) {
      return {
        record: cached,
        isOfflineFallback: true,
        servedFromCache: true,
        syncError: message,
      };
    }

    // Fallback 2: load bundled seed JSON if remote URL failed on very first visit
    try {
      const seedData = await loadSeedTariff();
      const seedRecord: CachedTariffRecord = {
        data: seedData,
        fetchedAt: new Date().toISOString(),
        cycleKey: currentCycleKey,
        sourceUrl: DEFAULT_SEED_PATH,
        sourceType: 'seed',
      };
      await writeCachedTariff(seedRecord);
      return {
        record: seedRecord,
        isOfflineFallback: true,
        servedFromCache: false,
        syncError: message,
      };
    } catch (seedErr) {
      throw new Error(
        `Failed to load both remote tariff (${message}) and local seed (${
          seedErr instanceof Error ? seedErr.message : 'unknown error'
        }).`
      );
    }
  }
}
