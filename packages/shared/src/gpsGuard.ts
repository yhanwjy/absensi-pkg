export interface GpsSample {
  lat: number;
  lng: number;
  accuracy: number;
  altitude: number | null;
  altitudeAccuracy: number | null;
  heading: number | null;
  speed: number | null;
  timestamp: number;
}

export interface GpsAnchor {
  lat: number;
  lng: number;
  timestamp: number;
}

export interface GpsGuardCheck {
  id: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface GpsGuardReport {
  isSuspect: boolean;
  reasons: string[];
  checks: GpsGuardCheck[];
  medianAccuracy: number;
  sampleCount: number;
}

export function haversineDistanceMeters(
  lat1: number,
  lng1: number,
  lat2: number,
  lng2: number
): number {
  const R = 6371000;
  const toRad = (deg: number) => (deg * Math.PI) / 180;
  const dLat = toRad(lat2 - lat1);
  const dLng = toRad(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRad(lat1)) * Math.cos(toRad(lat2)) * Math.sin(dLng / 2) ** 2;
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function countDecimals(num: number): number {
  const s = String(num);
  const idx = s.indexOf('.');
  return idx === -1 ? 0 : s.length - idx - 1;
}

const GPS_ANCHOR_KEY = 'pkg_gps_anchor_v1';
const GPS_ANCHOR_WINDOW_MS = 20 * 60 * 1000;

export function isImpossibleGpsJump(
  prev: { lat: number; lng: number; timestamp: number },
  curr: { lat: number; lng: number; timestamp: number }
): { teleported: boolean; speedKmh: number } {
  const dtSec = Math.max(0.2, (curr.timestamp - prev.timestamp) / 1000);
  if (curr.timestamp - prev.timestamp > GPS_ANCHOR_WINDOW_MS) {
    return { teleported: false, speedKmh: 0 };
  }
  const jumpM = haversineDistanceMeters(prev.lat, prev.lng, curr.lat, curr.lng);
  const speedMs = jumpM / dtSec;
  const speedKmh = Math.round(speedMs * 3.6);
  // Short-burst jump (>150m @ >162 km/h) or cross-refresh jump (>500m @ >200 km/h)
  const teleported =
    (dtSec <= 30 && jumpM > 150 && speedMs > 45) ||
    (jumpM > 500 && speedMs > 55);
  return { teleported, speedKmh };
}

export function readGpsAnchor(): GpsAnchor | null {
  try {
    if (typeof localStorage === 'undefined') return null;
    const raw = localStorage.getItem(GPS_ANCHOR_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as GpsAnchor;
    if (
      !Number.isFinite(parsed?.lat) ||
      !Number.isFinite(parsed?.lng) ||
      !Number.isFinite(parsed?.timestamp)
    ) {
      return null;
    }
    if (Date.now() - parsed.timestamp > GPS_ANCHOR_WINDOW_MS) {
      localStorage.removeItem(GPS_ANCHOR_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

/**
 * Persist real GPS coordinate anchor across page refreshes.
 * If the new coordinate jumps impossibly far from the recent anchor, keep the older anchor
 * so refreshing the browser cannot erase Fake GPS teleportation history.
 */
export function updateGpsAnchor(sample: GpsSample): GpsAnchor | null {
  const existing = readGpsAnchor();
  if (existing && isImpossibleGpsJump(existing, sample).teleported) {
    return existing;
  }
  try {
    if (typeof localStorage !== 'undefined') {
      const next: GpsAnchor = {
        lat: sample.lat,
        lng: sample.lng,
        timestamp: sample.timestamp,
      };
      localStorage.setItem(GPS_ANCHOR_KEY, JSON.stringify(next));
    }
  } catch {
    // ignore storage quota errors
  }
  return existing;
}

/**
 * Multi-layer client-side Anti-Fake-GPS analyzer.
 * Evaluates coordinate precision, sensor telemetry (altitude/heading/speed),
 * multi-sample & cross-refresh drift / teleportation speed, timestamp skew, and automation flags.
 */
export function analyzeGpsSamples(
  samples: GpsSample[],
  anchor: GpsAnchor | null = null
): GpsGuardReport {
  const checks: GpsGuardCheck[] = [];
  const reasons: string[] = [];

  if (!samples || samples.length === 0) {
    return {
      isSuspect: true,
      reasons: ['Belum ada sampel koordinat GPS'],
      checks: [{ id: 'signal', label: 'Sinyal GPS', ok: false, detail: 'Belum diterima' }],
      medianAccuracy: 9999,
      sampleCount: 0,
    };
  }

  const latest = samples[samples.length - 1];
  const sortedAcc = [...samples].map((s) => s.accuracy).sort((a, b) => a - b);
  const medianAccuracy = sortedAcc[Math.floor(sortedAcc.length / 2)] || latest.accuracy;

  // 1. Accuracy sanity & mock-exact integer check
  const invalidAcc = !Number.isFinite(latest.accuracy) || latest.accuracy <= 0 || latest.accuracy > 250;
  const mockZeroTelemetry =
    latest.accuracy <= 1.5 &&
    (latest.altitude === 0 || latest.altitude === null) &&
    (latest.speed === 0 || latest.speed === null) &&
    latest.heading === null;

  if (invalidAcc) {
    reasons.push(`Akurasi GPS tidak valid atau terlalu lemah (±${Math.round(latest.accuracy)}m)`);
  } else if (mockZeroTelemetry) {
    reasons.push('Pola akurasi & telemetri statis menyerupai aplikasi Mock/Fake GPS');
  }
  checks.push({
    id: 'accuracy',
    label: 'Kualitas & Telemetri GPS',
    ok: !invalidAcc && !mockZeroTelemetry,
    detail: invalidAcc
      ? `Lemah (±${Math.round(latest.accuracy)}m)`
      : mockZeroTelemetry
        ? 'Anomali mock sensor'
        : `Normal (±${Math.round(medianAccuracy)}m)`,
  });

  // 2. Truncated / suspiciously rounded coordinates (classic mock injector)
  const minDec = Math.min(countDecimals(latest.lat), countDecimals(latest.lng));
  const roundedCoord = minDec <= 3;
  if (roundedCoord) {
    reasons.push('Koordinat GPS terlalu bulat / tidak natural');
  }
  checks.push({
    id: 'precision',
    label: 'Presisi Koordinat Asli',
    ok: !roundedCoord,
    detail: roundedCoord ? `${minDec} desimal (janggal)` : 'Presisi alami',
  });

  // 3. Teleportation / impossible jump between sequential samples AND persisted anchor across refreshes
  let teleported = false;
  let maxJumpKmh = 0;
  if (anchor) {
    const res = isImpossibleGpsJump(anchor, samples[0]);
    if (res.teleported) {
      teleported = true;
      maxJumpKmh = Math.max(maxJumpKmh, res.speedKmh);
    }
  }
  for (let i = 1; i < samples.length; i++) {
    const res = isImpossibleGpsJump(samples[i - 1], samples[i]);
    if (res.teleported) {
      teleported = true;
      maxJumpKmh = Math.max(maxJumpKmh, res.speedKmh);
    }
  }
  if (teleported) {
    reasons.push(`Lonjakan lokasi tidak wajar (${maxJumpKmh} km/jam)`);
  }
  checks.push({
    id: 'velocity',
    label: 'Stabilitas Perpindahan',
    ok: !teleported,
    detail: teleported ? 'Terdeteksi lompatan lokasi' : 'Stabil & wajar',
  });

  // 4. Timestamp freshness & WebDriver automation check
  const skewMs = Math.abs(Date.now() - latest.timestamp);
  const staleTs = skewMs > 120000;
  const isAutomated = typeof navigator !== 'undefined' && Boolean((navigator as { webdriver?: boolean }).webdriver);
  if (staleTs) reasons.push('Timestamp lokasi tidak sinkron / kadaluarsa');
  if (isAutomated) reasons.push('Lingkungan browser otomatis terdeteksi');
  checks.push({
    id: 'clock',
    label: 'Keaslian Waktu & Perangkat',
    ok: !staleTs && !isAutomated,
    detail: staleTs ? 'Jam lokasi kadaluarsa' : isAutomated ? 'Terdeteksi emulator/bot' : 'Sinkron & valid',
  });

  return {
    isSuspect: reasons.length > 0,
    reasons,
    checks,
    medianAccuracy: Math.round(medianAccuracy),
    sampleCount: samples.length,
  };
}
