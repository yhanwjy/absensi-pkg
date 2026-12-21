import { useCallback, useEffect, useRef, useState } from 'react';

const DB_NAME = 'pkg_absensi_fast_cache';
const STORE_KV = 'kv_cache';
const STORE_OUTBOX = 'offline_outbox';
const AUTH_TOKEN_KEY = 'pkg_auth_token';
const KIOSK_KEY_STORAGE = 'pkg_kiosk_key';
const PORTAL_ROLE_KEY = 'pkg_portal_role_mode';

export function getPortalRoleMode(): 'SUPER_USER' | 'EMPLOYEE' {
  try {
    const val = typeof localStorage !== 'undefined' ? localStorage.getItem(PORTAL_ROLE_KEY) : null;
    return val === 'EMPLOYEE' ? 'EMPLOYEE' : 'SUPER_USER';
  } catch {
    return 'SUPER_USER';
  }
}

export function setPortalRoleMode(mode: 'SUPER_USER' | 'EMPLOYEE' | null) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (mode) {
        localStorage.setItem(PORTAL_ROLE_KEY, mode);
      } else {
        localStorage.removeItem(PORTAL_ROLE_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

const authListeners = new Set<() => void>();

export function getKioskKey(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(KIOSK_KEY_STORAGE) : null;
  } catch {
    return null;
  }
}

export function setKioskKey(key: string | null) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (key && key.trim()) {
        localStorage.setItem(KIOSK_KEY_STORAGE, key.trim());
      } else {
        localStorage.removeItem(KIOSK_KEY_STORAGE);
      }
    }
  } catch {
    // ignore storage errors
  }
  // Mirror to IndexedDB so device token survives localStorage clears
  void idbSet({
    key: '__kiosk_device_token__',
    data: key && key.trim() ? key.trim() : null,
    updatedAt: Date.now(),
  });
}

export async function hydrateKioskKeyFromIdb(): Promise<string | null> {
  const existing = getKioskKey();
  if (existing) return existing;
  const entry = await idbGet<string | null>('__kiosk_device_token__');
  if (entry?.data && typeof entry.data === 'string' && entry.data.trim()) {
    try {
      localStorage.setItem(KIOSK_KEY_STORAGE, entry.data.trim());
    } catch {
      // ignore
    }
    return entry.data.trim();
  }
  return null;
}

export function getAuthToken(): string | null {
  try {
    return typeof localStorage !== 'undefined' ? localStorage.getItem(AUTH_TOKEN_KEY) : null;
  } catch {
    return null;
  }
}

export function setAuthToken(token: string | null) {
  try {
    if (typeof localStorage !== 'undefined') {
      if (token) {
        localStorage.setItem(AUTH_TOKEN_KEY, token);
      } else {
        localStorage.removeItem(AUTH_TOKEN_KEY);
      }
    }
  } catch {
    // ignore storage errors
  }
}

export function onApiUnauthorized(cb: () => void) {
  authListeners.add(cb);
  return () => {
    authListeners.delete(cb);
  };
}

let fetchInterceptorInstalled = false;

export function installApiAuthInterceptor() {
  if (typeof window === 'undefined' || fetchInterceptorInstalled) return;
  fetchInterceptorInstalled = true;
  const origFetch = window.fetch.bind(window);
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit) => {
    const urlStr = typeof input === 'string' ? input : input instanceof URL ? input.pathname : input.url;
    const isApiCall = typeof urlStr === 'string' && urlStr.startsWith('/api/');
    if (!isApiCall) {
      return origFetch(input, init);
    }

    const token = getAuthToken();
    const kioskKey = getKioskKey();
    const portalRole = getPortalRoleMode();
    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined));
    if (token && !headers.has('Authorization')) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (kioskKey && !headers.has('X-Kiosk-Key')) {
      headers.set('X-Kiosk-Key', kioskKey);
    }
    if (portalRole && !headers.has('X-Portal-Role')) {
      headers.set('X-Portal-Role', portalRole);
    }

    const res = await origFetch(input, { ...init, headers });
    if (res.status === 401 && !urlStr.startsWith('/api/auth/login') && token) {
      setAuthToken(null);
      for (const fn of authListeners) fn();
    }
    return res;
  };
}

interface CacheEntry<T = unknown> {
  key: string;
  data: T;
  updatedAt: number;
  etag?: string;
}

export interface CacheTelemetry {
  l1Hits: number;
  l2Hits: number;
  networkFetches: number;
  lastReadMs: number;
  lastServerCache: string;
  offlineQueueCount: number;
}

// --- L1 Memory Store (0.01ms reads) ---
const l1Memory = new Map<string, CacheEntry>();
const inFlight = new Map<string, Promise<unknown>>();
const listeners = new Map<string, Set<() => void>>();

const telemetry: CacheTelemetry = {
  l1Hits: 0,
  l2Hits: 0,
  networkFetches: 0,
  lastReadMs: 0,
  lastServerCache: 'WARM',
  offlineQueueCount: 0,
};
const telemetryListeners = new Set<() => void>();

function notifyTelemetry() {
  for (const fn of telemetryListeners) fn();
}

// --- L2 IndexedDB Engine ---
let dbPromise: Promise<IDBDatabase> | null = null;

function openCacheDb(): Promise<IDBDatabase> {
  if (typeof indexedDB === 'undefined') {
    return Promise.reject(new Error('No IndexedDB'));
  }
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, 1);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_KV)) {
          db.createObjectStore(STORE_KV, { keyPath: 'key' });
        }
        if (!db.objectStoreNames.contains(STORE_OUTBOX)) {
          db.createObjectStore(STORE_OUTBOX, { keyPath: 'localId' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

async function idbGet<T>(key: string): Promise<CacheEntry<T> | null> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_KV, 'readonly');
      const req = tx.objectStore(STORE_KV).get(key);
      req.onsuccess = () => resolve((req.result as CacheEntry<T>) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    try {
      const raw = localStorage.getItem(`pkg_c_${key}`);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  }
}

async function idbSet<T>(entry: CacheEntry<T>): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_KV, 'readwrite');
      tx.objectStore(STORE_KV).put(entry);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    try {
      localStorage.setItem(`pkg_c_${entry.key}`, JSON.stringify(entry));
    } catch {
      // ignore quota errors
    }
  }
}

function notifyKey(key: string) {
  const subs = listeners.get(key);
  if (subs) {
    for (const fn of subs) fn();
  }
}

export function subscribeKey(key: string, fn: () => void) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key)!.add(fn);
  return () => {
    listeners.get(key)?.delete(fn);
  };
}

export async function revalidateKey<T>(key: string, url: string): Promise<T | null> {
  if (inFlight.has(key)) {
    return (await inFlight.get(key)) as T;
  }

  const p = (async () => {
    try {
      const existing = l1Memory.get(key);
      const headers: Record<string, string> = {};
      if (existing?.etag) {
        headers['If-None-Match'] = existing.etag;
      }
      const token = getAuthToken();
      if (token) {
        headers['Authorization'] = `Bearer ${token}`;
      }
      const kioskKey = getKioskKey();
      if (kioskKey) {
        headers['X-Kiosk-Key'] = kioskKey;
      }
      const portalRole = getPortalRoleMode();
      if (portalRole) {
        headers['X-Portal-Role'] = portalRole;
      }

      const res = await fetch(url, { headers, cache: 'no-cache' });
      telemetry.networkFetches++;
      const serverCache = res.headers.get('X-Cache');
      if (serverCache) telemetry.lastServerCache = serverCache;

      if (res.status === 304 && existing) {
        existing.updatedAt = Date.now();
        notifyTelemetry();
        return existing.data as T;
      }

      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = (await res.json()) as T;
      const etag = res.headers.get('ETag') || undefined;
      const entry: CacheEntry<T> = { key, data, updatedAt: Date.now(), etag };
      l1Memory.set(key, entry);
      void idbSet(entry);
      notifyKey(key);
      notifyTelemetry();
      return data;
    } finally {
      inFlight.delete(key);
    }
  })();

  inFlight.set(key, p);
  return p;
}

export function invalidateCachePrefix(prefix: string, refetchUrls?: Record<string, string>) {
  for (const key of l1Memory.keys()) {
    if (key.startsWith(prefix)) {
      if (refetchUrls && refetchUrls[key]) {
        void revalidateKey(key, refetchUrls[key]);
      } else {
        notifyKey(key);
      }
    }
  }
}

export function setOptimisticData<T>(key: string, updater: (prev: T | undefined) => T) {
  const prev = l1Memory.get(key)?.data as T | undefined;
  const next = updater(prev);
  const entry: CacheEntry<T> = { key, data: next, updatedAt: Date.now() };
  l1Memory.set(key, entry);
  void idbSet(entry);
  notifyKey(key);
}

// --- Active Query Registry for Instant SSE Revalidation ---
const activeUrls = new Map<string, string>();

export function triggerPrefixRevalidation(prefixes: string[]) {
  for (const [key, url] of activeUrls.entries()) {
    if (prefixes.some((p) => key.startsWith(p))) {
      void revalidateKey(key, url);
    }
  }
}

/**
 * Satset SWR Hook:
 * 1. Reads L1 memory synchronously (<0.05ms) -> Zero loading flash on navigation
 * 2. Hydrates from L2 IndexedDB if L1 empty (<5ms)
 * 3. Background revalidates via ETag / HTTP 304
 */
export function useFastQuery<T>(key: string | null, url: string | null, options?: { pollMs?: number }) {
  const [, setTick] = useState(0);
  const [loading, setLoading] = useState<boolean>(() => (key ? !l1Memory.has(key) : false));
  const [error, setError] = useState<string | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const refresh = useCallback(async () => {
    if (!key || !url) return;
    try {
      setError(null);
      await revalidateKey<T>(key, url);
    } catch (err) {
      if (mountedRef.current) {
        setError(err instanceof Error ? err.message : 'Network error');
      }
    } finally {
      if (mountedRef.current) setLoading(false);
    }
  }, [key, url]);

  useEffect(() => {
    if (!key || !url) return;
    activeUrls.set(key, url);

    const t0 = performance.now();
    const cached = l1Memory.get(key);
    if (cached) {
      telemetry.l1Hits++;
      telemetry.lastReadMs = Number((performance.now() - t0).toFixed(3));
      setLoading(false);
      notifyTelemetry();
    } else {
      // Try L2 IndexedDB first
      void idbGet<T>(key).then((l2) => {
        if (l2 && !l1Memory.has(key)) {
          l1Memory.set(key, l2);
          telemetry.l2Hits++;
          telemetry.lastReadMs = Number((performance.now() - t0).toFixed(2));
          if (mountedRef.current) {
            setLoading(false);
            setTick((n) => n + 1);
          }
          notifyTelemetry();
        }
      });
    }

    const unsub = subscribeKey(key, () => {
      if (mountedRef.current) setTick((n) => n + 1);
    });

    void refresh();

    let timer: ReturnType<typeof setInterval> | undefined;
    if (options?.pollMs) {
      timer = setInterval(() => {
        void refresh();
      }, options.pollMs);
    }

    return () => {
      unsub();
      if (timer) clearInterval(timer);
    };
  }, [key, url, refresh, options?.pollMs]);

  const entry = key ? (l1Memory.get(key) as CacheEntry<T> | undefined) : undefined;
  return {
    data: entry?.data,
    loading: loading && !entry?.data,
    isStale: Boolean(entry),
    updatedAt: entry?.updatedAt,
    error,
    refresh,
  };
}

// --- Offline Outbox Queue ---
export interface OfflineClockItem {
  localId: string;
  employee_id: number;
  date: string;
  time: string;
  work_mode: string;
  method: string;
  location: string;
  distance_meters: number;
}

export async function queueOfflineClock(item: OfflineClockItem): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_OUTBOX, 'readwrite');
      tx.objectStore(STORE_OUTBOX).put(item);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    const cur = JSON.parse(localStorage.getItem('pkg_outbox') || '[]');
    cur.push(item);
    localStorage.setItem('pkg_outbox', JSON.stringify(cur));
  }
  await refreshOutboxCount();
}

export async function getOfflineQueue(): Promise<OfflineClockItem[]> {
  try {
    const db = await openCacheDb();
    return await new Promise((resolve) => {
      const tx = db.transaction(STORE_OUTBOX, 'readonly');
      const req = tx.objectStore(STORE_OUTBOX).getAll();
      req.onsuccess = () => resolve((req.result as OfflineClockItem[]) || []);
      req.onerror = () => resolve([]);
    });
  } catch {
    return JSON.parse(localStorage.getItem('pkg_outbox') || '[]');
  }
}

export async function clearOfflineQueue(): Promise<void> {
  try {
    const db = await openCacheDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_OUTBOX, 'readwrite');
      tx.objectStore(STORE_OUTBOX).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    localStorage.removeItem('pkg_outbox');
  }
  await refreshOutboxCount();
}

export async function refreshOutboxCount(): Promise<number> {
  const items = await getOfflineQueue();
  telemetry.offlineQueueCount = items.length;
  notifyTelemetry();
  return items.length;
}

export async function flushOfflineQueue(apiBase = ''): Promise<number> {
  const items = await getOfflineQueue();
  if (items.length === 0) return 0;
  const res = await fetch(`${apiBase}/api/attendance/sync`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ items }),
  });
  if (res.ok) {
    await clearOfflineQueue();
    triggerPrefixRevalidation(['dashboard', 'att', 'emp']);
    return items.length;
  }
  return 0;
}

export function useCacheTelemetry(): CacheTelemetry {
  const [, setTick] = useState(0);
  useEffect(() => {
    const fn = () => setTick((n) => n + 1);
    telemetryListeners.add(fn);
    void refreshOutboxCount();
    return () => {
      telemetryListeners.delete(fn);
    };
  }, []);
  return { ...telemetry };
}

export function useRealtimeEvents(apiBase = '', onEvent?: (type: string, payload: unknown) => void) {
  const [connected, setConnected] = useState(false);
  const cbRef = useRef(onEvent);
  cbRef.current = onEvent;

  useEffect(() => {
    const es = new EventSource(`${apiBase}/api/events`);
    es.addEventListener('connected', () => setConnected(true));

    const handle = (type: string, prefixes: string[]) => (e: MessageEvent) => {
      triggerPrefixRevalidation(prefixes);
      try {
        const parsed = JSON.parse(e.data);
        cbRef.current?.(type, parsed.payload);
      } catch {
        cbRef.current?.(type, {});
      }
    };

    es.addEventListener('attendance_updated', handle('attendance_updated', ['dashboard', 'att', 'bundle']));
    es.addEventListener('overtime_updated', handle('overtime_updated', ['dashboard', 'ot', 'bundle', 'att']));
    es.addEventListener('request_updated', handle('request_updated', ['dashboard', 'req', 'bundle']));
    es.addEventListener('employee_updated', handle('employee_updated', ['dashboard', 'emp', 'face', 'bundle']));
    es.addEventListener('announcement_updated', handle('announcement_updated', ['announcement', 'bundle', 'dashboard']));
    es.addEventListener('settings_updated', handle('settings_updated', ['settings']));

    es.onerror = () => setConnected(false);

    const onOnline = () => {
      void flushOfflineQueue(apiBase);
    };
    window.addEventListener('online', onOnline);

    return () => {
      es.close();
      window.removeEventListener('online', onOnline);
    };
  }, [apiBase]);

  return { connected };
}
