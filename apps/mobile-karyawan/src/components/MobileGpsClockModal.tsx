import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'framer-motion';
import {
  AlertTriangle,
  Camera,
  CheckCircle2,
  Loader2,
  MapPin,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  X,
} from 'lucide-react';
import {
  type Employee,
  type GpsAnchor,
  type GpsSample,
  type WorkLocation,
  analyzeGpsSamples,
  captureSquareThumbnail,
  detectAndExtractFace,
  haversineDistanceMeters,
  loadFaceModels,
  readGpsAnchor,
  updateGpsAnchor,
} from '@absensi/shared';

interface MobileGpsClockModalProps {
  employee: Employee;
  workLocation: WorkLocation;
  actionType: 'IN' | 'OUT';
  onClose: () => void;
  onSuccess: (message: string, motivation?: string) => void;
}

export function MobileGpsClockModal({
  employee,
  workLocation,
  actionType,
  onClose,
  onSuccess,
}: MobileGpsClockModalProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const [camReady, setCamReady] = useState(false);
  const [camError, setCamError] = useState<string | null>(null);
  const [faceModelsReady, setFaceModelsReady] = useState(false);
  const [liveDescriptor, setLiveDescriptor] = useState<number[] | null>(null);
  const [faceDetected, setFaceDetected] = useState(false);
  const [samples, setSamples] = useState<GpsSample[]>([]);
  const [anchor, setAnchor] = useState<GpsAnchor | null>(() => readGpsAnchor());
  const [gpsError, setGpsError] = useState<string | null>(null);
  const [gpsSpinning, setGpsSpinning] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const startGpsWatch = () => {
    setGpsError(null);
    if (!navigator.geolocation) {
      setGpsError('Perangkat/browser tidak mendukung GPS.');
      return () => undefined;
    }

    const pushPosition = (pos: GeolocationPosition) => {
      const sample: GpsSample = {
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
        altitude: pos.coords.altitude,
        altitudeAccuracy: pos.coords.altitudeAccuracy,
        heading: pos.coords.heading,
        speed: pos.coords.speed,
        timestamp: pos.timestamp,
      };
      const prevAnchor = updateGpsAnchor(sample);
      if (prevAnchor) setAnchor(prevAnchor);
      setSamples((prev) => [...prev.slice(-4), sample]);
    };

    const watchId = navigator.geolocation.watchPosition(
      pushPosition,
      (err) => {
        if (err.code === 1) {
          setGpsError('Izin lokasi ditolak. Aktifkan izin lokasi di browser/HP.');
        } else if (err.code === 2) {
          setGpsError('Sinyal GPS tidak tersedia. Pastikan GPS HP aktif.');
        } else {
          setGpsError('Waktu pencarian sinyal GPS habis. Coba muat ulang lokasi.');
        }
      },
      { enableHighAccuracy: true, maximumAge: 0, timeout: 12000 }
    );

    return () => navigator.geolocation.clearWatch(watchId);
  };

  useEffect(() => {
    let cancelled = false;
    async function openCamera() {
      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: 'user', width: { ideal: 480 }, height: { ideal: 360 } },
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play();
        }
        setCamReady(true);
      } catch {
        setCamError('Kamera HP wajib diizinkan untuk mengambil foto selfie langsung.');
      }
    }
    void openCamera();
    void loadFaceModels()
      .then(() => {
        if (!cancelled) setFaceModelsReady(true);
      })
      .catch(() => {});
    const stopWatch = startGpsWatch();

    return () => {
      cancelled = true;
      stopWatch();
      if (streamRef.current) {
        streamRef.current.getTracks().forEach((t) => t.stop());
        streamRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (!camReady || !faceModelsReady) return;
    let active = true;
    let busy = false;
    const timer = setInterval(async () => {
      if (!active || busy || !videoRef.current || videoRef.current.readyState < 2) return;
      busy = true;
      try {
        const res = await detectAndExtractFace(videoRef.current);
        if (!active) return;
        if (res && res.descriptor?.length >= 64) {
          setFaceDetected(true);
          setLiveDescriptor(res.descriptor);
        } else {
          setFaceDetected(false);
        }
      } catch {
        // ignore transient frame errors
      } finally {
        busy = false;
      }
    }, 700);
    return () => {
      active = false;
      clearInterval(timer);
    };
  }, [camReady, faceModelsReady]);

  const latest = samples[samples.length - 1] || null;
  const guardReport = useMemo(() => analyzeGpsSamples(samples, anchor), [samples, anchor]);
  const distanceMeters = useMemo(() => {
    if (!latest) return null;
    return Math.round(
      haversineDistanceMeters(latest.lat, latest.lng, workLocation.lat, workLocation.lng)
    );
  }, [latest, workLocation.lat, workLocation.lng]);

  const withinRadius = distanceMeters !== null && distanceMeters <= workLocation.radius_meters;
  const canSubmit =
    camReady &&
    faceDetected &&
    liveDescriptor !== null &&
    latest !== null &&
    withinRadius &&
    !guardReport.isSuspect &&
    !gpsError &&
    !submitting;

  const handleSubmit = async () => {
    if (!videoRef.current || !latest || !liveDescriptor) return;
    const selfie = captureSquareThumbnail(videoRef.current, 280);
    if (!selfie) {
      setSubmitError('Gagal mengambil foto kamera. Coba lagi.');
      return;
    }
    setSubmitting(true);
    setSubmitError(null);
    try {
      const res = await fetch('/api/attendance/mobile-gps', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          employee_id: employee.id,
          lat: latest.lat,
          lng: latest.lng,
          accuracy: latest.accuracy,
          samples,
          clientSuspect: guardReport.isSuspect,
          clientReasons: guardReport.reasons,
          selfie_in: selfie,
          face_descriptor: liveDescriptor,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSubmitError(data.error || 'Gagal mencatat absensi GPS');
        return;
      }
      onSuccess(data.message || 'Absensi GPS & Foto berhasil dicatat', data.motivation);
    } catch {
      setSubmitError('Koneksi gagal saat mengirim data absen.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <motion.div
      initial={{ opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      className="absolute inset-0 z-50 flex items-end bg-[#0F172A]/55 backdrop-blur-xs"
    >
      <motion.div
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', stiffness: 360, damping: 32 }}
        className="max-h-[92vh] w-full space-y-3 overflow-y-auto rounded-t-3xl bg-white p-5 shadow-2xl"
      >
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-sm font-bold text-[#0F172A]">
              {actionType === 'IN' ? 'Absen Masuk — GPS & Vermuk' : 'Absen Pulang — GPS & Vermuk'}
            </h3>
            <p className="text-[11px] text-[#78716C]">
              {workLocation.name} • Radius maks {workLocation.radius_meters}m
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-1.5 text-[#78716C] hover:bg-[#F8FAFC]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Camera Feed */}
        <div className="relative flex aspect-[4/3] w-full items-center justify-center overflow-hidden rounded-2xl bg-[#0F172A]">
          <video
            ref={videoRef}
            playsInline
            muted
            className={`h-full w-full -scale-x-100 object-cover ${camReady ? 'block' : 'hidden'}`}
          />
          {!camReady && (
            <div className="p-4 text-center text-xs text-white/80">
              <Camera className="mx-auto mb-1.5 h-7 w-7 text-[#2563EB]" />
              {camError || 'Mengaktifkan kamera selfie langsung...'}
            </div>
          )}
          {camReady && (
            <div
              className={`absolute top-2.5 left-2.5 right-2.5 flex items-center justify-center rounded-full px-3 py-1 text-[11px] font-bold shadow-md backdrop-blur-md ${
                faceDetected
                  ? 'bg-emerald-600/90 text-white'
                  : 'bg-slate-900/80 text-amber-300'
              }`}
            >
              {!faceModelsReady
                ? 'Memuat Vermuk...'
                : faceDetected
                  ? '✓ Wajah Terdeteksi'
                  : 'Arahkan wajah ke kamera'}
            </div>
          )}
          {distanceMeters !== null && (
            <div
              className={`font-mono-num absolute bottom-2.5 left-2.5 rounded-full px-3 py-1 text-[11px] font-bold shadow-md backdrop-blur-md ${
                withinRadius
                  ? 'bg-emerald-600/90 text-white'
                  : 'bg-rose-600/90 text-white'
              }`}
            >
              {distanceMeters}m / {workLocation.radius_meters}m
            </div>
          )}
        </div>

        {/* Distance & GPS Info Bar */}
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#E2E8F0] bg-[#F8FAFC] px-3.5 py-2.5 text-xs">
          <div className="flex min-w-0 items-center gap-2">
            <MapPin
              className={`h-4 w-4 shrink-0 ${
                withinRadius ? 'text-emerald-600' : 'text-[#2563EB]'
              }`}
            />
            <div className="min-w-0">
              <div className="truncate font-bold text-[#0F172A]">
                {gpsError
                  ? 'Sinyal GPS Bermasalah'
                  : latest
                    ? withinRadius
                      ? `Dalam Radius (${distanceMeters}m dari lokasi)`
                      : `Di Luar Radius (${distanceMeters}m / maks ${workLocation.radius_meters}m)`
                    : 'Mencari koordinat GPS...'}
              </div>
              <div className="font-mono-num truncate text-[10px] text-[#78716C]">
                {gpsError ||
                  (latest
                    ? `${latest.lat.toFixed(5)}, ${latest.lng.toFixed(5)} • Akurasi ±${Math.round(latest.accuracy)}m`
                    : 'Pastikan GPS perangkat aktif & akurat')}
              </div>
            </div>
          </div>
          <motion.button
            whileTap={{ scale: 0.9 }}
            type="button"
            onClick={() => {
              setGpsSpinning(true);
              setSamples([]);
              startGpsWatch();
              setTimeout(() => setGpsSpinning(false), 700);
            }}
            className="shrink-0 rounded-xl border border-[#E2E8F0] bg-white p-1.5 text-[#57534E]"
            title="Refresh GPS"
          >
            <RefreshCw className={`h-3.5 w-3.5 ${gpsSpinning ? 'animate-spin text-blue-600' : ''}`} />
          </motion.button>
        </div>

        {/* Anti-Fake-GPS Guard Matrix */}
        <div className="rounded-2xl border border-[#E2E8F0] bg-white p-3">
          <div className="mb-2 flex items-center justify-between text-[11px]">
            <span className="flex items-center gap-1.5 font-bold text-[#0F172A]">
              {guardReport.isSuspect && latest ? (
                <ShieldAlert className="h-3.5 w-3.5 text-rose-600" />
              ) : (
                <ShieldCheck className="h-3.5 w-3.5 text-emerald-600" />
              )}
              Proteksi Anti-Fake GPS ({samples.length} sampel)
            </span>
            <span
              className={`rounded-md px-1.5 py-0.5 text-[10px] font-bold ${
                !latest
                  ? 'bg-[#F8FAFC] text-[#78716C]'
                  : guardReport.isSuspect
                    ? 'bg-rose-50 text-rose-700'
                    : 'bg-emerald-50 text-emerald-700'
              }`}
            >
              {!latest ? 'Memindai...' : guardReport.isSuspect ? 'Dicurigai' : 'Valid'}
            </span>
          </div>
          <div className="grid grid-cols-2 gap-1.5">
            {guardReport.checks.map((c) => (
              <div
                key={c.id}
                className={`rounded-xl px-2.5 py-1.5 text-[10px] ${
                  c.ok
                    ? 'bg-emerald-50/70 text-emerald-900'
                    : 'bg-rose-50 text-rose-800'
                }`}
              >
                <div className="flex items-center gap-1 font-bold">
                  {c.ok ? (
                    <CheckCircle2 className="h-3 w-3 shrink-0 text-emerald-600" />
                  ) : (
                    <AlertTriangle className="h-3 w-3 shrink-0 text-rose-600" />
                  )}
                  <span className="truncate">{c.label}</span>
                </div>
                <div className="mt-0.5 truncate opacity-80">{c.detail}</div>
              </div>
            ))}
          </div>
        </div>

        {submitError && (
          <div className="rounded-2xl border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-semibold text-rose-800">
            {submitError}
          </div>
        )}

        <button
          type="button"
          disabled={!canSubmit}
          onClick={() => void handleSubmit()}
          className={`flex w-full items-center justify-center gap-2 rounded-2xl py-3 text-xs font-bold transition ${
            canSubmit
              ? 'bg-[#0F172A] text-white hover:bg-[#1E293B]'
              : 'cursor-not-allowed bg-[#E2E8F0] text-[#78716C]'
          }`}
        >
          {submitting ? (
            <Loader2 className="h-4 w-4 animate-spin text-[#2563EB]" />
          ) : (
            <Camera className="h-4 w-4 text-[#2563EB]" />
          )}
          {submitting
            ? 'Memverifikasi GPS & Foto...'
            : actionType === 'IN'
              ? 'Ambil Foto & Absen Masuk'
              : 'Ambil Foto & Absen Pulang'}
        </button>
      </motion.div>
    </motion.div>
  );
}
